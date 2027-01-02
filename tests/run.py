"""Every test of the study pane starts here: by its type, and then by what it tests.

    python tests/run.py                          every unit test (about a minute)
    python tests/run.py <type> [<part> [<names>]]    the tests in that folder, or only these

    python tests/run.py unit pane                the pane's own rules, one part at a time
    python tests/run.py unit android Ink Rub     the app's, without a tablet
    python tests/run.py unit tools               the scripts: each one's own test, and unit/tools/
    python tests/run.py integration syncing      how the pane and the app sync, with a OneDrive in
        memory. With two numbers only the app's: from that random round on, and that many
    python tests/run.py functional windows calendar notes    the pane itself, in hidden windows
    python tests/run.py functional android writes            the app, on virtual tablets
    python tests/run.py functional android phone             the same, only at a phone's size
    python tests/run.py performance, end.to.end              as the others
    python tests/run.py integration android --apk measured.apk    the ones that run inside the
        app, in the build that has them (tools/build/build_app.py --measured)
    python tests/run.py smoke android            whether the app installs and opens at all
    python tests/run.py smoke packed             whether the pane opens at all as it's packed

    python tests/run.py local                    everything that this computer may run, one kind
        after the other. With what a test needs after it, only those: local linux. With --look it
        only says which they are
    python tests/run.py kinds [<a word>]         what each test is: how many there are of each
                                                 type and need, or the ones it fits
    python tests/run.py clear                    remove what this copy's tests left on this
                                                 computer, once the work is finished. With
                                                 --everyone: every copy's, if older than a day

More than one type can be named, each with its part and its names. What one program runs then goes
in one run: functional windows notes performance windows speed.

The tests in windows and on a tablet can also take --left (what hasn't passed yet on this very
code): local windows --left has every type. Those on a tablet take --tablets, --apk, --device,
--times, and --slow too. A type by itself is all of its parts, but for what can't
run just then, which it says. What runs each of them is in helpers/, and says more.
"""

import contextlib
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / 'helpers'))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/build'))
import build_pages
import kinds
import passed_tests
import temporary

PANE = Path(__file__).resolve().parents[1]
HELPERS = PANE / 'tests/helpers'

HOW = {'kinds': 'kinds.py', 'clear': 'clear.py'}
TYPES = [kind for kind in kinds.TYPES if kind != kinds.NONE]
FLAGS = ('--left', '--slow', '--look')
VALUES = ('--tablets', '--apk', '--device', '--times')  # each with what comes after it
SOME = ('--left',)  # what the windows take too
KEY = passed_tests.KEY  # it presses a real key, so it runs only when it's named
HERE = [need for need in kinds.NEEDS if need != 'clean windows']  # what this computer may run
Asks = list[tuple[str, str, list[str]]]
Asked = list[tuple[str, list[str]]]  # each folder, and its tests. None named: all of them


def waits(folder: str, options: list[str]) -> str:
    """Say why a folder's tests can't run now, or ''."""
    if folder == 'smoke/windows' and 'GITHUB_ACTIONS' not in os.environ:
        return "it installs and uninstalls the pane, so it's only for GitHub's computers"
    if folder == 'smoke/android' and 'PANE_MEASURED' in os.environ:
        return "the app that's made for measuring can't take the place of the released one"
    if folder == 'integration/android' and not ('--apk' in options and has_them(options)):
        return (
            'they run inside the app, and need the one with them in it: '
            'python tools/build/build_app.py --measured, and then --apk measured.apk'
        )
    return ''


def has_them(options: list[str]) -> bool:
    """Say whether the app that's given (--apk) has the tests in it that run inside the app."""
    apk = [*options, ''][options.index('--apk') + 1]
    return bool(passed_tests.builder().has_tests(Path(apk)))


def split(a: list[str]) -> tuple[list[str], list[str]]:
    """Return the words of the command line, and its options, each with what belongs to it."""
    words: list[str] = []
    options: list[str] = []
    rest = iter(a)
    for word in rest:
        if word in FLAGS:
            options.append(word)
        elif word in VALUES:
            options += [word, next(rest, '')]
        elif word.startswith('-'):
            sys.exit(f'There is no option {word}.')
        else:
            words.append(word)
    return words, options


def read(words: list[str]) -> Asks:
    """Return what's asked for: each type, with its part (or '') and the names of its tests."""
    asks: Asks = []
    for word in words:
        if word in TYPES:
            asks.append((word, '', []))
            continue
        if not asks:
            sys.exit(__doc__)
        kind, part, names = asks[-1]
        if part:
            names.append(word)
        elif word in (parts := kinds.parts(kind)):
            asks[-1] = (kind, word, [])
        else:
            sys.exit(f'{kind} has no part {word}. There are: {", ".join(parts)}')
    return asks


def chosen(folder: str, its: list[str]) -> list[str]:
    """Return the tests that are meant by these names, which have to be in that folder."""
    there = kinds.names(folder)
    numbers = [n for n in its if n.isdigit()] if folder == 'integration/syncing' else []
    if folder == 'smoke/windows':
        return its  # two folders, with what it installs
    if 'phone' in its:
        its = [n for n in its if n != 'phone'] + sorted(n for n in there if n[:6] == 'phone_')
    if unknown := [n for n in its if n not in there and n not in numbers]:
        sys.exit(
            f'{folder} has no test {", ".join(unknown)}. There are: {", ".join(sorted(there))}'
        )
    return its


def folders(asks: Asks, options: list[str]) -> Asked:
    """Return the folders that are asked for. Of a whole type, only what can run now."""
    out: Asked = []
    for kind, part, its in asks:
        for one in [part] if part else kinds.parts(kind):
            folder = f'{kind}/{one}'
            why = waits(folder, options)
            if why and part:
                sys.exit(f'Not {folder} now: {why}.')
            if why:
                print(f'Not {folder} now: {why}.', flush=True)
            else:
                out.append((folder, chosen(folder, its)))
    return out


def commands(asked: Asked, options: list[str], *, just: bool = False) -> list[list[str]]:
    """Return what to start, the quick ones first. What one program runs is one command.

    just: with the windows' tests, not the ones without a window too.
    """
    node: list[str] = []
    tablet: list[str] = []
    out: list[list[str]] = []
    smoke = [str(PANE / 'tests/smoke/android/install_update_uninstall.py')]
    for folder, its in asked:
        part = folder.split('/')[1]
        if folder == 'smoke/windows':
            out.append(
                [sys.executable, str(PANE / 'tools/build/package.py'), 'try-installer', *its]
            )
        elif folder == 'smoke/packed':
            out.append([sys.executable, str(PANE / 'tools/build/package.py'), 'try-packed'])
        elif folder == 'smoke/android':  # all of it: each part goes on from the one before
            at = options.index('--apk') if '--apk' in options else len(options)
            out.append([sys.executable, *smoke, *options[at : at + 2]])
        elif folder == 'unit/android':
            out.append([sys.executable, str(HELPERS / 'app.py'), *its])
        elif folder == 'unit/tools':
            scripts = [n for n in its if '/' in n]  # one that tests itself
            files = [n for n in its if n not in scripts]
            out += [[sys.executable, str(PANE / n), 'test'] for n in scripts]
            if files:
                out.append([sys.executable, str(HELPERS / 'python.py'), *files])
            if not its:
                out.append([sys.executable, str(PANE / 'tools/release/github.py'), 'own'])
        elif folder == 'integration/syncing':
            rounds = [n for n in its if n.isdigit()]
            named = kinds.names(folder) if not its else set(its) - set(rounds)
            own = set(kinds.SEVERAL['integration/syncing/sync'])
            steps = {'app.every.step'}
            if named & steps:
                out.append([sys.executable, str(HELPERS / 'sync.py'), 'every', 'step'])
            if rounds or named & (own - steps):
                out.append([sys.executable, str(HELPERS / 'sync.py'), *rounds])
            node += [f'{folder}/{n}' for n in sorted(named - own)]
        elif part == 'android':
            tablet += its or sorted(kinds.names(folder))
        else:
            node += [f'{folder}/{n}' for n in its] or [folder]
    if node:
        more = [x for x in options if x in SOME] + (['--just'] if just else [])
        out.insert(0, ['node', str(HELPERS / 'windows.ts'), *node, *more])
    if tablet:
        out.append([sys.executable, str(HELPERS / 'tablet.py'), *tablet, *options])
    elif any(x not in SOME for x in options) and not any(x[1:2] == smoke for x in out):
        sys.exit(f'Only tests on a tablet take this: {" ".join(options)}')
    return out


def own_folder(command: list[str]) -> bool:
    """Say whether it makes its folder itself: windows.ts, and what needs a tablet or GitHub."""
    name = Path(command[1]).name
    return (
        name in ('windows.ts', 'tablet.py', 'install_update_uninstall.py')
        or 'try-installer' in command
    )


def start(them: list[list[str]]) -> list[str]:
    """Run these, one after the other. Return the names of those that failed.

    What each makes for a while is in one folder, and goes with it (temporary.py). Not for those
    on a tablet: its own programs go on after them.
    """
    temporary.clear_old(Path(tempfile.gettempdir()))
    failed = []
    for command in them:
        if command[0] == 'node':
            build_pages.build()  # the pages, as they are now
        with contextlib.nullcontext() if own_folder(command) else temporary.own() as where:
            code = subprocess.run(command, check=False, env=where).returncode
        if code:
            failed.append(Path(command[1]).name)
    return failed


def local(a: list[str]) -> int:
    """Run everything that this computer may, by what it needs. Return how it ended."""
    if 'clean' in a:
        sys.exit("Never here: a test for a clean Windows would touch this computer's own pane.")
    needs, given = split(a)
    if unknown := [word for word in needs if word not in HERE]:
        sys.exit(f'No test needs {", ".join(unknown)}. There are: {", ".join(HERE)}')
    look = '--look' in given
    given = [x for x in given if x != '--look']
    went: dict[str, list[str]] = {}
    for need in needs or HERE:
        asked: Asked = []
        print(f'\n==== {need}', flush=True)
        for folder, its in kinds.there().items():
            some = [n for n, what in its.items() if what == need]
            if not some:
                continue
            print(f'{folder}: {", ".join(some)}', flush=True)
            if why := waits(folder, given):
                print(f'    not now: {why}', flush=True)
                continue
            if KEY in some:
                print(f'    not {KEY}: it presses a real key, so only when it is named')
            asked.append((folder, [] if len(some) == len(its) else some))
        if not look:
            takes = {'linux': [], 'windows': [x for x in given if x in SOME], 'tablet': given}
            left = set(given) & set(SOME)  # a release asks for the ones without a window too
            went[need] = start(commands(asked, takes[need], just=not left))
    if look:
        return 0
    print('\n==== how it went', flush=True)
    for need, failed in went.items():
        print(f'{need}: {"FAILED in " + ", ".join(failed) if failed else "all passed"}')
    return 1 if any(went.values()) else 0


def main(a: list[str]) -> int:
    """Do what the command line asks for. Return how it ended."""
    if a and a[0] in HOW:
        its = [sys.executable, '-X', 'utf8', str(HELPERS / HOW[a[0]]), *a[1:]]
        return subprocess.run(its, check=False).returncode
    if a[:1] == ['local']:
        return local(a[1:])
    words, options = split(a)
    if '--look' in options:
        sys.exit('--look comes after local, or after clear.')
    failed = start(commands(folders(read(words or ['unit']), options), options))
    if failed:
        print(f'FAILED in {", ".join(failed)}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
