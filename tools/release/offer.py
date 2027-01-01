"""Say whether a release is offered now, and why: what changed decides, and at most once in 7 days.

    python tools/release/offer.py            for the code and the parts as they are here. GitHub
                                             asks it each night, with the newest parts in place
    python tools/release/offer.py <commit>   for a commit

    our own code changed                             offered, from the 7th day after the last one
    a commit has the footer Urgent (changelog.py)    offered at once: something could be lost
    a commit has the footer Security                 offered at once
    a newer part corrects a security fault           offered at once
    a newer part comes after a version we left out   offered at once (updates.held.json)
    it can't be told what a newer part corrects      it counts as security
    other newer parts                                none: they come along with the next one
    only tests, tools, or words changed              none

The days are counted by the date (UTC), from the last release, whatever that one was for. So one on
a Wednesday is followed by the next on a Wednesday, at whatever time of the day.

Whether a newer part corrects a security fault, and how far that can be trusted:

- GitHub's list of security faults (free, and without a key) names those of Electron and of the
  libraries, with the versions they're in. When it says so, it's so. When it says nothing, that
  proves nothing: Chromium's own faults, which come with most versions of Electron, aren't in it,
  and a new one can be missing for days.
- Electron's notes for each version say when it has a newer Chromium or Node.js, or corrections
  from them. Those nearly always correct security faults, so they count as one. Only when every
  version's notes are there and none says so, it's told to be something else.
- Google and JetBrains say nothing a program can read about a version of a library. So a newer one
  counts as security, whatever it is.
- esbuild and Android's build tools make the packages and aren't on a device, so they never count.

A newer part is only in place once it has been out for 3 days, or was let in with the human
developer's yes (updates.py). So one that corrects something is offered at once from then on, and
not before. While it waits, this says so, and how it's let in. It lets nothing in by itself.

It decides nothing. What may be released, may_be_released.py says, and each release waits for the
human developer's Approve on GitHub.
"""

import datetime as dt
import json
import re
import sys
from collections.abc import Callable
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import installed
import may_be_released
import package
import updates
from repo import git
from where import utf8

API = 'https://api.github.com/'
# what a line of Electron's notes has in it when the version corrects, or can correct, such a fault
SAFER = re.compile(r'(?i)CVE-|secur|vulnerab|sandbox|backported|updated (chromium|node)')
AT_ONCE, NOW, NOT = 'at once', 'now', 'not'
APART = dt.timedelta(days=7)  # an ordinary release comes so long after the last one, at least
FLAW = r'(?:CVE-\d{4}-\d{4,}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})'  # a flaw's number
type Offer = tuple[str, str]  # when, and why


def known(part: str, version: str) -> set[str]:
    """Return the security faults that GitHub's list has for a version of a part."""
    kind, name = ('maven', part) if ':' in part else ('npm', part.lower())
    affects = quote(f'{name}@{version}', safe='')
    found = json.loads(
        updates.get(f'{API}advisories?per_page=100&ecosystem={kind}&affects={affects}')
    )
    return {str(x['cve_id'] or x['ghsa_id']) for x in found}


def notes_say(was: str, now: str) -> str | None:
    """Return what Electron's notes say of security from one version to another, '' for nothing.

    None when the notes of one of them aren't there, so it can't be told.
    """
    found = json.loads(updates.get(f'{API}repos/electron/electron/releases?per_page=100'))
    notes = {x['tag_name'].removeprefix('v'): x['body'] or '' for x in found}
    low, high = updates.order(was), updates.order(now)
    if was not in notes or notes.get(now, '') == '':
        return None
    between = [v for v in notes if low < updates.order(v) <= high and updates.finished(v)]
    lines = [x.strip('* ') for v in between for x in notes[v].splitlines() if x[:1] == '*']
    said = [re.sub(r'\s*(\[#|<sup).*', '', x) for x in lines if SAFER.search(x)]
    named = [x for x in said if re.search(FLAW, x)]  # which flaw it is says the most
    return (named or said or [''])[0]


def corrects(part: str, was: str, now: str) -> str:
    """Return why a newer part is a reason for a release, or '' when it can wait."""
    if part in installed.MAKERS:
        return ''
    left_out = updates.held().get(part, {})
    ours = [v for v in left_out if updates.order(was) < updates.order(v) < updates.order(now)]
    if ours:
        return f'it comes after {ours[0]}, which was left out: {left_out[ours[0]]}'
    try:
        gone = known(part, was) - known(part, now)
        if gone:
            return f'it corrects a security fault: {", ".join(sorted(gone))}'
        said = notes_say(was, now) if part == installed.ELECTRON else None
    except (OSError, KeyError, TypeError, ValueError) as e:
        return f"it can't be told what it corrects ({type(e).__name__}), so it counts as security"
    if said is None:
        return "it can't be told what it corrects, so it counts as security"
    return f'its notes say "{said}", which counts as security' if said else ''


def cannot_wait(commits: str) -> list[str]:
    """Return what these commits correct that can't wait for its day, by their footers."""
    its = ((package.URGENT, 'what could be lost'), (package.SECURITY, 'a security fault'))
    return [f'{what}: {x}' for name, what in its for x in package.footers(name, commits, git)]


def offers(at: str | None, day: dt.date, why: Callable[..., str] | None = None) -> list[Offer]:
    """Return each reason for a release, and when it would be offered.

    at: a commit, or None for what's here. day: today's.
    """
    commit = at or 'HEAD'
    if not (tag := installed.last(commit)):
        return [(NOW, 'nothing has been released yet')]
    out = [(AT_ONCE, x) for x in cannot_wait(f'{tag}..{commit}')]
    for part, was, now in installed.newer(tag, at):
        says = f'{part}, from {was} to {now}'
        its = (why or corrects)(part, was, now)
        out.append((AT_ONCE, f'{says}: {its}') if its else (NOT, f'{says}: comes along'))
    if installed.code(tag) != installed.code(at):
        last = dt.datetime.strptime(tag[1:11], '%Y.%m.%d').replace(tzinfo=dt.UTC).date()
        waits = f', and the last release was on {last:%Y.%m.%d}: from {last + APART:%Y.%m.%d} on'
        soon = day < last + APART
        out.append((NOT if soon else NOW, f'our own code changed{waits if soon else ""}'))
    return out


def says(its: list[Offer]) -> str:
    """Return it in words, the most pressing first."""
    when = [x for x, _ in its]
    head = (
        'A release is offered at once.'
        if AT_ONCE in when
        else 'A release is offered.'
        if NOW in when
        else 'No release is offered.'
    )
    lines = [f'- {why}' for x in (AT_ONCE, NOW, NOT) for at, why in its if at == x]
    if AT_ONCE in when or NOW in when:
        lines += ['', f'{may_be_released.YES}.']
    return '\n'.join([head, '', *(lines or ['- nothing changed in what is installed'])])


def not_in_main() -> list[str]:
    """Return the newer parts that are only here, and in no commit yet."""
    return package.named(installed.newer('HEAD', None))


def waiting() -> list[str]:
    """Return the newer parts that wait for their 3 days, and would be a reason for a release."""
    out: list[str] = []
    for kind in ('electron', 'libraries'):  # what's on a device
        found = updates.versions(kind)
        now = {name: v for _, name, v, _ in found.parts}
        out += [f"it can't be told what waits: {x}" for x in found.wrong]
        for part, version, day in found.waits:
            if why := corrects(part, now[part], version):
                ends = f'{day + updates.WAIT:%Y.%m.%d %H:%M} UTC' if day else 'it is let in'
                out.append(f'{part}, from {now[part]} to {version}, until {ends}: {why}')
    return out


def main(a: list[str]) -> None:
    """Say it."""
    if len(a) > 1 or a[:1] == ['--help']:
        sys.exit(__doc__)
    at = a[0] if a else None
    print(says(offers(at, dt.datetime.now(dt.UTC).date())))
    if at is None and (its := not_in_main()):
        print("\nNot in the code yet, so it can't be released as it is. A check takes them in:\n")
        print('\n'.join(f'- {x}' for x in its))
    if at is None and (its := waiting()):
        print("\nWaits for its 3 days, or for the human developer's yes to go in now:\n")
        print('\n'.join(f'- {x}' for x in its))
        print('\nWith that yes: python tools/build/updates.py let-in <name> <version> <why> <yes>')
    print(f'\n{package.history("").split("\n\n## ", 1)[0]}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])
