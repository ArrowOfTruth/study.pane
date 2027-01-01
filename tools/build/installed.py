"""What's installed on a device, at any commit: our own code, and the parts others made.

    python tools/build/installed.py [<from> [<to>]]    what changed in it between two commits. Left
        out: from the last release, to the files as they are here

package.py names the newer parts in the changelog with it, and offer.py decides by it whether
there's a reason for a release. Tests, tools, and words aren't in it, so a change to those alone
changes nothing that's installed.

A part is known by the file that names its version: Electron in get_program.py, koffi in
package-lock.json, Google's and JetBrains' libraries in libs.txt, and what only makes the packages
(esbuild, Android's build tools) in package-lock.json and build_app.py. Those files are found by
their names, since they were in other folders in older versions.
"""

import hashlib
import json
import re
import sys
from collections.abc import Iterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import repo
from repo import PANE, git
from where import utf8

FOLDERS = ('apps/windows/', 'apps/shared/', 'apps/android/')
SCRIPTS = (  # they say what goes in the packages, and how the pages are put together
    'tools/build/get_program.py',
    'tools/build/build_app.py',
    'tools/build/build_pages.py',
)
NAMED = ('get_program.py', 'build_app.py', 'libs.txt', 'package-lock.json')  # who names versions
ELECTRON = 'Electron'
KOFFI = 'koffi'  # what the pane asks Windows with, for its hotkeys
MAKERS = ('esbuild', "Android's build tools", "Android's platform")  # none of it is on a device
VERSIONS = (  # what in our own files is only the version of a part
    rb"(?m)^VERSION = '[^']+'",
    rb'build-tools/[\d.]+',
    rb'platforms/android-[\d.]+',
)
type Newer = tuple[str, str, str]  # a part, the version it had, and the one it has now


def ours(name: str) -> bool:
    """Say whether a file is our own code in the packages, as package.py's made() has it."""
    if name in SCRIPTS:
        return True
    parts = name.split('/')
    return (
        name.startswith(FOLDERS)
        and parts[-1] not in ('readme.md', 'libs.txt')
        and not {'signing', '__pycache__'} & set(parts)
    )


def files(commit: str | None) -> Iterator[tuple[str, bytes]]:
    """Give the files that say what's installed, of a commit, or as they are here (None)."""

    def wanted(name: str) -> bool:
        made = name.startswith('tests/') or '/installer/' in name  # and no part of the packages
        return ours(name) or (name.rsplit('/', 1)[-1] in NAMED and not made)

    if commit is not None:
        yield from repo.of_commit(('-C', str(PANE)), commit, wanted)
        return
    for name in repo.files():
        if wanted(name):
            yield name, (PANE / name).read_bytes()


def of(its: dict[str, bytes]) -> dict[str, str]:
    """Return { each part: its version }, from the files that name them."""
    out: dict[str, str] = {}
    for name, says in its.items():
        text, file = says.decode('utf-8', 'replace'), name.rsplit('/', 1)[-1]
        if file == 'get_program.py' and (m := re.search(r"(?m)^VERSION = '([^']+)'", text)):
            out[ELECTRON] = m[1]
        elif file == 'build_app.py':
            for part, what in zip(
                MAKERS[1:], (r'build-tools/([\d.]+)', r'platforms/android-([\d.]+)'), strict=True
            ):
                if m := re.search(what, text):
                    out[part] = m[1]
        elif file == 'libs.txt':
            for m in re.finditer(r'(?m)^([\w.-]+:[\w.-]+):(\S+) ', text):
                out[m[1]] = m[2]
        elif file == 'package-lock.json':
            lock = json.loads(text)['packages']
            for part in (KOFFI, MAKERS[0]):
                if (found := lock.get(f'node_modules/{part}')) is not None:
                    out[part] = str(found['version'])
    return out


def parts(commit: str | None) -> dict[str, str]:
    """Return { each part that others made: its version } at a commit, or as it is here."""
    return of(dict(files(commit)))


def newer(old: str, new: str | None) -> list[Newer]:
    """Return the parts with another version than before: (part, before, now).

    One that both have. What a library needs can come and go with it, and is no newer part.
    """
    was, now = parts(old), parts(new)
    return [(k, was[k], v) for k, v in now.items() if k in was and was[k] != v]


def code(commit: str | None) -> str:
    """One hash of our own code in the packages, whatever the versions of the other parts."""
    h = hashlib.sha256()
    for name, says in sorted(files(commit)):
        if ours(name):
            its = says.replace(b'\r\n', b'\n')
            for version in VERSIONS:
                its = re.sub(version, b'', its)
            h.update(f'{name} {hashlib.sha256(its).hexdigest()}\n'.encode())
    return h.hexdigest()


def last(at: str = 'HEAD') -> str:
    """Return the tag of the last release that's in this commit, or ''."""
    tags = git('tag', '--list', 'v2*', '--sort=-refname', '--merged', at).split()
    return tags[0] if tags else ''


def main(a: list[str]) -> None:
    """Say what changed."""
    if len(a) > 2 or a[:1] == ['--help']:
        sys.exit(__doc__)
    old = a[0] if a else last()
    new = a[1] if len(a) > 1 else None
    print('Our own code: ' + ('the same' if code(old) == code(new) else 'changed'))
    for part, was, now in newer(old, new):
        print(f'{part}: {was} -> {now}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])
