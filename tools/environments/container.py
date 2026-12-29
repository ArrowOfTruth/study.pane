"""Check, test, and build in a Linux container, which is gone afterwards.

    python tools/environments/container.py image            make the image: the only one with the
                                                            internet
    python tools/environments/container.py checks [FOLDER]  standards.py check, on this repo or
                                                            on another one
    python tools/environments/container.py fix [FOLDER]     standards.py fix: what a tool can
                                                            correct safely
    python tools/environments/container.py tools            plant a fault for each check, which has
                                                            to find it
    python tools/environments/container.py unit             the unit tests that need only the tools
    python tools/environments/container.py integration      the integration tests that do
    python tools/environments/container.py performance      and the ones for speed and size
    python tools/environments/container.py coverage         what all of those reach, which is put
                                                            with covered.py's numbers here
    python tools/environments/container.py build windows    the pages
    python tools/environments/container.py build android    the app, never signed
    python tools/environments/container.py build android measured    the app that writes down what
                                                            runs, for covered.py. Its key is made
                                                            for it, and gone with the container
    python tools/environments/container.py clear            remove our old images, and what stayed
                                                            behind

linux/Dockerfile has the tools, and linux/compose.yaml the limits. The container gets a copy of the
files that are in the repo, or would be after a commit, and can't change it. What it made is in
containers/<task>/ of the folder for what is tried (AWAY in where.py), and what it said in log.txt.

After a type of tests, what run.py takes for it, or only the names: unit pane, unit container
updates, integration syncing 4000 300. Whatever isn't in kinds.json stops it before it starts.

A container never writes to the code, for fix either: it gives out a patch, which is put in here.
Only if it changes nothing but files that were handed over, and those are still as they were.

Another repo can be private. So only the files that a check reads are handed over, what it says is
printed and kept nowhere, and its name isn't told either: in the container it's called another.

An image is named after the lists it was made from. When one of those changes, make it again.
A task uses 6 processors at most, or fewer with PANE_PROCESSORS=4.
"""

import argparse
import filecmp
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'release'))
import find_private  # it puts the folder of the next two on the path
import repo
from where import AWAY, PANE, utf8

HERE = Path(__file__).resolve().parent
LINUX = HERE / 'linux'
LABEL = 'study.pane.tools'
OUTSIDE = AWAY / 'containers'
MOST = 6  # processors. PANE_PROCESSORS can ask for fewer, never for more
LONGEST = '30m'  # then a task that hangs is ended, also when nobody waits for it anymore
LISTS = (
    'package-lock.json',
    'tools/code.standards/standards.txt',
    'tools/code.standards/standards.lock.json',
    'tests/helpers/requirements.txt',
    'apps/android/libs.txt',
)
# Never handed over, and neither is what find_private.py keeps out of the repo: signing/,
# cloud.sync/, and every file that a key could be in
NEVER = {'.git', 'keys', 'node_modules', 'built', '__pycache__'}
ROUNDS = 'syncing'  # the part whose random rounds have a number
ROUND = re.compile(r'[0-9]{1,9}')
# Of another repo, only what a check reads goes in: never its pictures, notes, or vids
READ = re.compile(
    r'(^|/)\.gitattributes$|\.(py|ts|js|mjs|cjs|css|html|kts?|java|ya?ml|json|xml|toml)$'
)
SCRIPTS = re.compile(r'^\.claude/scripts/.+\.py$')  # what the scripts of every repo can use
OWN, OTHER = 'study.pane', 'another'  # what the two are called in the container
# What stands before each task: its own copy of the code, as Git has it: a file from Windows would
# come as a program. And some tools ask Git which files there are
READY = 'cp -r --no-preserve=mode /code/. .. && git init -q && '
# For another repo Git knows every file, also one that .gitignore names and that's in it anyway.
# And for a patch it knows how each was handed over
KNOWN = (
    'git init -q {at} && git -C {at} config core.fileMode false && '
    'git --git-dir="$PWD/{at}/.git" -C /code/{name} --work-tree=. add -Af . && '
)
TASKS = {
    'checks': 'python tools/code.standards/standards.py check {at}',
    'fix': (
        'python tools/code.standards/standards.py fix {at} && '
        'git -C {at} diff --no-color --no-ext-diff --no-renames > /out/fix.patch'
    ),
    'tools': 'python tools/code.standards/standards.py test',
    'unit': 'python tests/run.py {tests}',
    'integration': 'python tests/run.py {tests}',
    'performance': 'python tests/run.py {tests}',
    # measured inside: writing thousands of small files to this computer would take minutes
    'coverage': (
        'PANE_MEASURED=/tmp/measured python tests/helpers/covered.py run '
        'python tests/run.py {every} && cp -r /tmp/measured/. /out'
    ),
    'build windows': 'python tools/build/build_pages.py && cp -r built/. /out',
    'build android': 'python tools/build/build_app.py --unsigned --out /out',
    'build android measured': 'python tools/build/build_app.py --measured --out /out',
}


TESTS = [task for task, command in TASKS.items() if '{tests}' in command]


def docker(*a: str) -> list[str]:
    """Ask Docker something, and return the lines of its answer."""
    p = subprocess.run(['docker', *a], capture_output=True, text=True, check=False)
    if p.returncode:
        sys.exit(f'docker {a[0]}: {p.stderr.strip()}')
    return p.stdout.split()


def image() -> str:
    """Return the name of the image that belongs to the lists as they are now."""
    h = hashlib.sha256()
    for file in (LINUX / 'Dockerfile', *(PANE / name for name in LISTS)):
        h.update(repo.digest(file).encode())
    builder = (PANE / 'tools/build/build_app.py').read_text(encoding='utf-8')
    h.update(''.join(re.findall(r'(?:build-tools|platforms)/[\w.-]+', builder)).encode())
    return f'study-pane-tools:{h.hexdigest()[:12]}'


def processors() -> int:
    """Return how many processors a container may use. Docker would take 0 as all of them."""
    return max(1, min(MOST, int(os.environ.get('PANE_PROCESSORS') or MOST)))


def compose(code: Path, out: Path, *a: str) -> subprocess.Popen[str]:
    """Start docker compose with what compose.yaml leaves open."""
    its = {'IMAGE': image(), 'CODE': str(code), 'OUT': str(out)}
    its['PROCESSORS'] = str(processors())
    return subprocess.Popen(
        ['docker', 'compose', '-f', str(LINUX / 'compose.yaml'), *a],
        env={**os.environ, **its, 'RECIPE': str(LINUX / 'Dockerfile')},
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding='utf-8',
        errors='replace',
    )


def told(p: subprocess.Popen[str], log: Path) -> int:
    """Print what a program says, and keep it. Return how it ended."""
    with log.open('w', encoding='utf-8', newline='\n') as kept:
        for line in p.stdout or ():
            print(line, end='', flush=True)
            kept.write(line)
    return p.wait()


def tests(kind: str, asked: Sequence[str] = ()) -> str:
    """Return what run.py is asked for: that type's tests that need nothing but the tools.

    asked: only this part of them, or these names. For syncing also the first round, and how many.
    """
    said = json.loads((PANE / 'tests/helpers/kinds.json').read_text(encoding='utf-8'))
    every = {f.split('/')[1]: its for f, its in said['tests'].items() if f.startswith(f'{kind}/')}
    some = {
        part: here
        for part, its in every.items()
        if (here := [name for name, (need, *_) in its.items() if need == 'linux'])
    }
    left = list(asked)
    if left and left[0] in some:
        some = {left[0]: some[left.pop(0)]}
    rounds = [word for word in left if ROUND.fullmatch(word)] if ROUNDS in some else []
    named = [word for word in left if word not in rounds]
    here = [*some, *(name for its in some.values() for name in its)]
    if unknown := [word for word in named if word not in here[len(some) :]]:
        sys.exit(
            f'No {kind} test that a container can run is called {", ".join(unknown)}. '
            f'There are: {", ".join(here)}'
        )
    if len(rounds) > 2:
        sys.exit('Of the rounds: the first one, and how many')
    words: list[str] = []
    for part, its in some.items():
        mine = [name for name in named if name in its] + (rounds if part == ROUNDS else [])
        if mine or not left:
            words += [kind, part, *(mine or ([] if len(its) == len(every[part]) else its))]
    return shlex.join(words)


class Another(NamedTuple):
    """Another repo: where its files are, and how Git is told that it's the one."""

    top: Path
    git: tuple[str, ...]


def another(at: Path) -> Another:
    """Return the repo that a folder belongs to. Its history and its files can be in two places."""
    asked = ('-C', str(at.resolve()), 'rev-parse')
    top, history = repo.git(*asked, '--show-toplevel'), repo.git(*asked, '--absolute-git-dir')
    return Another(Path(top).resolve(), ('-C', top, f'--git-dir={history}', f'--work-tree={top}'))


def meant(asked: Sequence[str]) -> Another | None:
    """Return the repo that's named, or None for this one."""
    if len(asked) > 1:
        sys.exit(f'One folder at a time, and not {" ".join(asked)}')
    its = another(Path(asked[0])) if asked else None
    return None if its is None or its.top == PANE.resolve() else its


def hand_over(to: Path, its: Another | None = None, only: re.Pattern[str] | None = None) -> None:
    """Copy the code to where the container reads it, and nothing that isn't code."""
    at = its.top if its else PANE
    if its:
        listed = ('ls-files', '-z', '-co', '--exclude-standard')
        said = repo.git(*its.git, '-c', 'core.quotepath=off', *listed)
        names = sorted({name for name in said.split('\0') if name and (at / name).is_file()})
    elif (PANE / '.git').exists():
        names = repo.files()
    else:
        names = [f.relative_to(PANE).as_posix() for f in PANE.rglob('*') if f.is_file()]
    to.mkdir()
    for name in names:
        if only and not only.search(name):
            continue
        if not NEVER & set(Path(name).parts) and not find_private.FILES.search(name):
            (to / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(at / name, to / name)


def hand_over_another(its: Another, code: Path) -> None:
    """Hand over another repo, and the scripts that every repo beside this one can use."""
    hand_over(code / OTHER, its, READ)
    for n, scripts in enumerate(sorted(PANE.parent.glob('*/.claude/scripts'))):
        beside = scripts.parents[1]
        if beside.resolve() != its.top and (beside / '.git').exists():
            hand_over(code / f'shared.{n}', another(beside), SCRIPTS)


def empty(folder: Path) -> Path:
    """Return this folder, new and empty."""
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    return folder


def understood(words: list[str]) -> tuple[str, list[str]]:
    """Return the task that's asked for, and what's said about it after its name."""
    its = [task for task in TASKS if words[: len(task.split())] == task.split()]
    task = max(its, key=len, default='')
    more = words[len(task.split()) :]
    if not task or (more and not {'{tests}', '{at}'} & set(TASKS[task].split())):
        sys.exit(
            f'There is no task {" ".join(words)}. There are: image, clear, {", ".join(TASKS)}'
        )
    return task, more


def put_in(patch: Path, was: Path, its: Another) -> int:
    """Correct the files here as the container did. was: what it was given. Return how it ended.

    All of it or nothing, and never a file that's new, gone, or renamed.
    """
    if not patch.stat().st_size:
        print('Nothing to correct')
        return 0
    # line ends stay as they are, whatever this computer's Git does with them
    apply = (*its.git, '-c', 'core.autocrlf=false', 'apply')
    counted = repo.git(*apply, '--numstat', '-z', str(patch)).split('\0')
    names = [line.split('\t', 2)[2] for line in counted if line]
    more = repo.git(*apply, '--summary', str(patch))
    if more or not all((was / name).is_file() for name in names):
        sys.exit(
            f'NOT CORRECTED. It does more than change the files it was given: {patch}\n{more}'
        )
    if since := [
        name
        for name in names
        if not (its.top / name).is_file()
        or not filecmp.cmp(was / name, its.top / name, shallow=False)
    ]:
        sys.exit(f'NOT CORRECTED. These changed meanwhile, so run it again: {", ".join(since)}')
    repo.git(*apply, str(patch))
    print('\n'.join(f'corrected {name}' for name in names))
    return 0


def add_numbers(out: Path) -> None:
    """Put what was measured beside covered.py's numbers here, in place of a container's last."""
    to = Path(os.environ.get('PANE_MEASURED') or AWAY / 'covered').resolve()
    for language in ('javascript', 'kotlin', 'python'):
        shutil.copytree(out / language, empty(to / language / 'container'), dirs_exist_ok=True)
    judge = 'python tools/code.standards/standards.py coverage --since <commit>'
    print(f'The numbers are in {to}: {judge}')


def run(task: str, more: Sequence[str] = ()) -> int:
    """Do one task in a container of its own. Return how it ended."""
    kind, called = task.split(maxsplit=1)[0], task.replace(' ', '.')
    its = meant(more) if '{at}' in TASKS[task] else None
    where = {'at': f'../{OTHER}', 'name': OTHER} if its else {'at': '.', 'name': OWN}
    command = READY + (KNOWN if its or task == 'fix' else '') + TASKS[task]
    command = command.format(
        tests=tests(kind, more) if '{tests}' in command else '',
        every=' '.join(map(tests, TESTS)) if '{every}' in command else '',
        **where,
    )
    if not docker('images', '-q', image()):
        sys.exit('There is no image for these lists yet: container.py image')
    name = f'study-pane-{called.replace(".", "-")}{f"-{OTHER}" if its else ""}'
    if docker('ps', '-aq', '--filter', f'name=^{name}$'):
        sys.exit(f'{task} is running already. If it was left behind: container.py clear')
    code = empty(OUTSIDE / f'code.{os.getpid()}')
    out = empty(OUTSIDE / (f'{code.name}.out' if its else called))
    try:
        hand_over(code / OWN)
        if its:
            hand_over_another(its, code)
        inside = ('timeout', LONGEST, 'bash', '-c', command)
        p = compose(code, out, 'run', '--rm', '-T', '--name', name, 'tools', *inside)
        ended = told(p, Path(os.devnull) if its else out / 'log.txt')
        if task == 'fix' and not ended:
            return put_in(out / 'fix.patch', code / where['name'], its or another(PANE))
        if task == 'coverage' and not ended:
            add_numbers(out)
        return ended
    finally:  # also when it's stopped: docker's own --rm does the rest
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True, check=False)
        for folder in (code, *([out] if its else [])):
            shutil.rmtree(folder, ignore_errors=True)


def make() -> int:
    """Make the image from the lists, with the newest of what has no list."""
    OUTSIDE.mkdir(parents=True, exist_ok=True)
    ended = told(compose(PANE, OUTSIDE, 'build', '--pull', 'tools'), OUTSIDE / 'image.txt')
    if not ended:
        old_images()
    return ended


def old_images() -> None:
    """Remove our images, by our own label, but for the one that's used now."""
    now = docker('images', '-q', '--no-trunc', image())
    ours = docker('images', '-q', '--no-trunc', '--filter', f'label={LABEL}')
    if old := sorted(set(ours) - set(now)):
        docker('rmi', '-f', *old)
    print(f'removed {len(old)} old images of ours')


def clear() -> int:
    """Remove what stayed behind: our containers, also one that's still at work, and old images."""
    if left := docker('ps', '-aq', '--filter', f'label={LABEL}'):
        docker('rm', '-f', *left)
    print(f'removed {len(left)} containers of ours')
    for code in OUTSIDE.glob('code.*'):
        shutil.rmtree(code, ignore_errors=True)
    old_images()
    return 0


def main() -> int:
    """Do what the command line asks for."""
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument('task', nargs='+', help='its name, never a command')
    words = p.parse_args().task
    if shutil.which('docker') is None:
        sys.exit('Docker is missing: https://docs.docker.com/get-started/get-docker/')
    if words == ['image']:
        return make()
    if words == ['clear']:
        return clear()
    return run(*understood(words))


if __name__ == '__main__':
    utf8()
    sys.exit(main())
