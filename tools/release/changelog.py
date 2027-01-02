"""Write changelog.md, which says what changed in each version, for whoever uses the pane.

    python tools/release/changelog.py          write it again, from the commits
    python tools/release/changelog.py check    whether it's what the commits say
    python tools/release/changelog.py next     only what isn't released yet

Nobody writes in it by hand: it comes from the commits' titles, tools/build/release.notes.json, and
the versions of the parts others made, as the notes of each release on GitHub do, so both say the
same (history in tools/build/package.py). Its form is Keep a Changelog 1.1.0. Two footers of a
commit go in it as well:

    Security: <what>    the security fault it corrects, also in a newer part
    Urgent: <what>      what could be lost until this is out, such as writing

With either of them, a release is offered at once (offer.py).

github.py check writes it and commits it, and the tools' own tests refuse a commit whose changelog
isn't right. So a merge needs no care: Git keeps the lines of both sides (.gitattributes), and then
it's written again. A release gets its tag after its commit, so until the next commit the changelog
can't know the newest one yet, and still calls it Unreleased. That's let through.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import package
from repo import PANE, REPO
from where import utf8

FILE = PANE / 'changelog.md'
HEAD = """# Changelog

What changed in each version of Study Pane, for whoever uses it. A version is called by the date \
and time (UTC) it was made. The form is [Keep a Changelog 1.1.0]\
(https://keepachangelog.com/en/1.1.0/).

A program writes this from the commits (`tools/release/changelog.py`), so don't change it by \
hand. A version gets its name only after its last commit: on the branch `release`, what's under \
Unreleased is in the version that's out.
"""


def links(tags: list[str]) -> str:
    """Return where each heading leads: every change in that version, on GitHub."""
    at = f'https://github.com/{REPO}'
    out = [f'[Unreleased]: {at}/compare/{tags[0]}...main'] if tags else []
    for new, old in zip(tags, [*tags[1:], None], strict=False):
        where = f'compare/{old}...{new}' if old is not None else f'tree/{new}'
        out.append(f'[{new[1:]}]: {at}/{where}')
    return '\n'.join(out)


def text(unknown: str = '') -> str:
    """Return all of it. unknown: a release that's left out, as if it weren't out yet."""
    tags = [x for x in package.released() if x != unknown]
    return f'{HEAD}\n{package.history("", unknown=unknown)}\n\n{links(tags)}\n'


def wrong() -> str:
    """Return what's wrong with the file that's here, or ''."""
    has = FILE.read_text(encoding='utf-8') if FILE.is_file() else ''
    newest = next(iter(package.released()), '')
    if has in (text(), text(newest)):
        return ''
    return (
        f"{FILE.name} isn't what the commits say. A program writes it: "
        'python tools/release/changelog.py, and then a commit with only that'
    )


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['next']:
        print(package.history('').split('\n\n## ', 1)[0])
    elif a == ['check']:
        if why := wrong():
            sys.exit(why)
        print('changelog.py: the changelog is what the commits say')
    elif not a:
        FILE.write_text(text(), encoding='utf-8', newline='\n')
        print(FILE)
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])
