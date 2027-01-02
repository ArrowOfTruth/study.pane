"""What each test is, by the folder it's in: its type, and what it needs to run.

The type (unit, integration, functional ...) is the folder in tests/, and the one in that says what
it tests. What a test needs is one of NEEDS, and follows from both. No list has to be kept: what's
in the folders is what there is.

    python tests/run.py kinds              a table of how many there are of each
    python tests/run.py kinds windows      the tests that need that, or of that type
"""

import ast
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
AT = HERE.parent
NONE = 'acceptance'  # the one type that no program does
TYPES = (
    'unit',
    'integration',
    'functional',
    'end.to.end',
    NONE,
    'performance',
    'smoke',
)  # each folder's readme says what it's for
APPS = ('functional', 'performance', 'end.to.end')  # the ones with a test of a whole app
NEEDS = {
    'linux': 'nothing but the tools: on GitHub, and here',
    'windows': "a Windows with a screen, such as for the pane's windows: on GitHub, and here",
    'tablet': 'a virtual tablet or phone: on GitHub, and here, three at most',
    'clean windows': "a Windows that's thrown away, since it installs and uninstalls the pane: "
    'only on GitHub, and never here',
}
# it leaves a part of itself out on Linux, which only Windows can do
ALSO_WINDOWS = {'unit/pane': ('update', 'whole')}
SEVERAL = {  # a program with more than one test in it
    'integration/syncing/sync': ('app.every.step', 'rounds', 'rules'),
    'smoke/android/install_update_uninstall': (
        'a new install opens',
        'an update keeps what was written',
        'it is uninstalled',
    ),
    'smoke/windows/install.update.uninstall': (
        'install, update, uninstall',
        'the released pane updates to this one, and keeps everything',
        'the installed pane opens',
    ),
}


def parts(kind: str) -> list[str]:
    """Return the parts that a type has tests of: the folders in its own."""
    return sorted(d.name for d in (AT / kind).glob('*/') if d.name != '__pycache__')


def need(folder: str, name: str) -> str:
    """Return what a test needs, by its folder."""
    kind, part = folder.split('/')
    if folder == 'smoke/windows':
        return 'clean windows'
    if part == 'android' and kind != 'unit':
        return 'tablet'
    return (
        'windows'
        if part in ('windows', 'packed') or name in ALSO_WINDOWS.get(folder, ())
        else 'linux'
    )


def listed(file: Path, name: str) -> list[ast.expr]:
    """Return what's in a list of a Python file, without running it."""
    for n in ast.parse(file.read_text(encoding='utf-8')).body:
        target = n.target if isinstance(n, ast.AnnAssign) else None
        if isinstance(n, ast.Assign):
            target = n.targets[0]
        value = n.value if isinstance(n, (ast.Assign, ast.AnnAssign)) else None
        if isinstance(target, ast.Name) and target.id == name and isinstance(value, ast.List):
            return value.elts
    raise LookupError(f'{file.name} has no list {name}')


def inside() -> set[str]:
    """Return the tests that run inside the app: the names in the list in inside.py."""
    its = listed(AT / 'integration/android/inside.py', 'INSIDE')
    names = [n.value for x in its for n in ast.walk(x) if isinstance(n, ast.Constant)]
    return {f'inside_{n}' for n in names}


def on_a_tablet() -> dict[str, set[str]]:
    """Return the tests in tablet.py's list, by the folder that has them.

    phone runs one at a phone's size too. Its name then says so.
    """
    at: dict[str, str] = {}
    small: set[str] = set()
    for kind in APPS:
        for file in (AT / kind).glob('android/*.py'):
            for n in ast.parse(file.read_text(encoding='utf-8')).body:
                if isinstance(n, ast.FunctionDef):
                    at[n.name] = f'{kind}/android'
                    if any(isinstance(d, ast.Name) and d.id == 'phone' for d in n.decorator_list):
                        small.add(n.name)
    out: dict[str, set[str]] = {}
    for x in listed(HERE / 'tablet.py', 'TESTS'):
        names = [n.id for n in ast.walk(x) if isinstance(n, ast.Name) and n.id in at]
        phone = isinstance(x, ast.Starred)
        for n in names:
            its = f'phone_{n}' if (phone or n in small) and not n.startswith('phone_') else n
            out.setdefault(at[n], set()).add(its)
    return out


def themselves() -> set[str]:
    """Return the scripts with a test of their own, on the real files: their command test."""
    return {
        f.relative_to(AT.parent).as_posix()
        for folder in ('tools', 'course.data', 'tests/helpers')
        for f in (AT.parent / folder).rglob('*.py')
        if re.search(r'(?m)^def test\(\)', f.read_text(encoding='utf-8'))
    }


def names(folder: str) -> set[str]:
    """Return the tests there are in a folder, such as functional/android."""
    kind, part = folder.split('/')
    if folder == 'unit/android':
        return {f.stem.removesuffix('Test') for f in (AT / folder).rglob('*Test.kt')}
    if folder == 'unit/tools':
        return themselves() | {
            f.stem.removeprefix('test_') for f in (AT / folder).glob('test_*.py')
        }
    if part == 'android' and kind != 'smoke':
        return inside() if kind == 'integration' else on_a_tablet().get(folder, set())
    its = {f.stem for f in (AT / folder).glob('*.py' if part == 'android' else '*.ts')}
    several = {k.rsplit('/', 1)[1]: v for k, v in SEVERAL.items() if k.startswith(f'{folder}/')}
    return (its - set(several)) | {name for more in several.values() for name in more}


def there() -> dict[str, dict[str, str]]:
    """Return every test, by its folder, with what it needs."""
    return {
        folder: {n: need(folder, n) for n in sorted(names(folder))}
        for folder in (f'{kind}/{part}' for kind in TYPES if kind != NONE for part in parts(kind))
    }


def of(kind: str) -> list[str]:
    """Return the tests of a whole app in windows, on a tablet, or from inside the app."""
    if kind == 'inside':
        return sorted(inside())
    part = 'android' if kind == 'tablet' else kind
    its = [n for app in APPS if part in parts(app) for n in names(f'{app}/{part}')]
    if len(its) != len(set(its)):
        raise ValueError(f'two tests in {part}/ have the same name')
    return sorted(its)


def words(its: list[str], part: str) -> str:
    """Return what to give run.py for these tests of windows or android, whatever their type."""
    said: list[str] = []
    for kind in APPS:
        here = names(f'{kind}/{part}') if part in parts(kind) else set[str]()
        if chosen := [n for n in its if n in here]:
            said += [kind, part, *chosen]
    known = set(said)
    return ' '.join([*said, *(n for n in its if n not in known)])


def table() -> None:
    """Print how many tests there are of each type, by what they need."""
    every = [(f.split('/')[0], x) for f, its in there().items() for x in its.values()]
    types = [kind for kind in TYPES if kind != NONE]
    wide = max(map(len, NEEDS)) + 2
    print(' ' * wide + ''.join(f'{kind:>13}' for kind in types))
    for label in NEEDS:
        counts = [sum(kind == k and label == x for k, x in every) for kind in types]
        print(f'{label:{wide}}' + ''.join(f'{n or "-":>13}' for n in counts))


def main(a: list[str]) -> None:
    """Do what the command says."""
    asked = ' '.join(a)
    if not asked:
        table()
    elif asked not in {*NEEDS, *TYPES}:
        sys.exit(f'No type, and nothing a test needs: {asked}. {", ".join([*TYPES, *NEEDS])}')
    for folder, its in there().items() if asked else ():
        if found := [n for n, x in its.items() if asked in (x, folder.split('/')[0])]:
            print(f'{folder}: {", ".join(found)}')


if __name__ == '__main__':
    main(sys.argv[1:])
