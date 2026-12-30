"""Make the readme's pictures of the pane.

The tests themselves take them, so they always show the version that was released last.

    python tools/release/pictures.py readme         put them in readme.md again, each at its place,
        after a change to SHOW
    python tools/release/pictures.py keep <folder> <to>     on GitHub: the ones in SHOW, from what
        a job's tests left in that folder. The other jobs have none
    python tools/release/pictures.py send <folder>  on GitHub, after a release: all of them
        together, to the branch `release-readme-pictures`, in place of the ones before
    python tools/release/pictures.py all <folder>   whether every one is there, before a release
    python tools/release/pictures.py test

It's renewed only by a release: main can be ahead of what's out, and both have the same readme.
The pictures of what isn't released yet are kept with the run of the night, for 14 days.

The test called semester takes them, on the made-up courses, while it checks that all of it is
there and nothing is over another thing. So nothing runs only for them. The branch has a single
commit, so the repo doesn't grow with each release.
"""

import os
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import repo
from repo import PANE, git
from where import utf8

BRANCH = 'release-readme-pictures'
WHERE = f'https://raw.githubusercontent.com/{repo.REPO}/{BRANCH}'
KINDS = ('Computer', 'Tablet', 'Phone')
# what it shows, and the picture's name. One test takes all of them, on each kind of screen: the
# same day in the same made-up semester (tests/helpers/made.up/made_semester.py)
SHOW = {
    'Main screen': 'main',
    'Vid player': 'vid',
    'Worksheet': 'worksheet',
    'Textbook': 'textbook',
    'Flashcards': 'flashcards',
    'Typed class notes': 'typed.notes',
    'Written class notes': 'written.notes',
    'Class notes by date': 'class.notes',
    'Concept map': 'concept.map',
    'Course map': 'course.map',
    'Study guide': 'study.guide',
    'Calendar': 'calendar',
}
AT = {
    'Computer': 'semester/{}',
    'Tablet': 'semester.{}',
    'Phone': 'phone.semester.{}',
}  # its file: on the computer, <test>/<picture>


def name(what: str, kind: str) -> str:
    """Return a picture's file name."""
    return f'{re.sub(r"[^a-z]+", ".", what.lower())}.{kind.lower()}.webp'


def row(what: str) -> str:
    """Return the three of them side by side, about as high as each other."""
    return (
        '<p>'
        + '\n'.join(
            (
                f'<a href="{WHERE}/{name(what, k)}"><img src="{WHERE}/{name(what, k)}" '
                f'width="{w}%" alt="{what}, {k.lower()}"></a>'
            )
            for k, w in zip(KINDS, (42, 42, 12), strict=False)
        )
        + '</p>'
    )


def readme(text: str) -> str:
    """readme.md, with each `<!-- pictures: what -->` followed by its own."""
    return re.sub(
        r'(?s)(<!-- pictures: (.+?) -->\n).*?(<!-- end -->)',
        lambda m: f'{m[1]}{row(m[2])}\n{m[3]}',
        text,
    )


def keep(at: Path, to: Path) -> None:
    """Copy the ones a job took. A test that ran twice left two, and the later one counts."""
    from PIL import Image  # noqa: PLC0415 - not every environment has it

    to.mkdir(parents=True, exist_ok=True)
    for what, its in SHOW.items():
        for kind in KINDS:
            got = sorted(at.rglob(f'{AT[kind].format(its)}.png'), key=lambda f: f.stat().st_mtime)
            if got:
                i = Image.open(got[-1]).convert('RGB')
                i.thumbnail((1440, 1440))
                i.save(to / name(what, kind), quality=88)
                print(what, kind)


def every(at: Path) -> set[str]:
    """Return the names of all of them, or stop when one isn't there."""
    want = {name(what, k) for what in SHOW for k in KINDS}
    if gone := sorted(want - {f.name for f in at.glob('*.webp')}):
        sys.exit(f'No test took these: {", ".join(gone)}')
    return want


def send(at: Path) -> None:
    """Put the pictures on their branch on GitHub."""
    want = every(at)
    me = {
        f'GIT_{x}_{k}': v
        for x in ('AUTHOR', 'COMMITTER')
        for k, v in (
            ('NAME', 'github-actions[bot]'),
            ('EMAIL', '41898282+github-actions[bot]@users.noreply.github.com'),
        )
    }
    with tempfile.TemporaryDirectory() as t:
        env = {'GIT_INDEX_FILE': str(Path(t) / 'index'), **me}
        for n in sorted(want):
            git(
                'update-index',
                '--add',
                '--cacheinfo',
                f'100644,{git("hash-object", "-w", "--no-filters", str((at / n).resolve()))},{n}',
                env=env,
            )
        new = git(
            'commit-tree',
            git('write-tree', env=env),
            '-m',
            "docs: the readme's pictures, from the tests of "
            f'{os.environ.get("GITHUB_SHA", "this version")[:7]}\n\nThe version '
            'that was released last. Each release puts its own in place of these.',
            env=env,
        )
    git('push', '-q', '--force', 'origin', f'{new}:refs/heads/{BRANCH}')
    print(f'{len(want)} pictures')


def test() -> None:
    """Check this script on made-up cases."""
    says = {
        k: (PANE / 'tests/end.to.end' / f).read_text(encoding='utf-8')
        for k, f in (('Computer', 'windows/semester.ts'), ('Tablet', 'android/semester.py'))
    }
    for what, n in SHOW.items():
        assert not (
            gone := [
                k for k, t in says.items() if f"'{n}'" not in t and f"'semester.{n}'" not in t
            ]
        ), f'{what}: no test takes {n} on a {gone}'
    text = (PANE / 'readme.md').read_text(encoding='utf-8')
    assert sorted(re.findall(r'<!-- pictures: (.+?) -->', text)) == sorted(SHOW), (
        'readme.md has a place for each'
    )
    assert readme(text) == text, (
        'the pictures in readme.md are an older list: python tools/release/pictures.py readme'
    )
    print('pictures.py: all right')


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['test']:
        test()
    elif a == ['readme']:
        f = PANE / 'readme.md'
        f.write_text(readme(f.read_text(encoding='utf-8')), encoding='utf-8', newline='\n')
    elif a[:1] == ['keep'] and len(a) == 3:
        keep(Path(a[1]), Path(a[2]))
    elif a[:1] == ['all'] and len(a) == 2:
        print(f'{len(every(Path(a[1])))} pictures, all there')
    elif a[:1] == ['send'] and len(a) == 2:
        send(Path(a[1]))
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])
