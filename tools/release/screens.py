"""Show every screen that changed since the last release: before, after, and its drawing.

The human developer sees them once, at the release, on one page. A program finds them, so nobody
has to remember to list one. No ready-made tool is used: the ones there are (Percy, Chromatic, and
so on) are paid services that get the pictures, or belong to another way of testing.

    python tools/release/screens.py keep <folder> <to>      on GitHub: make the pictures that a
        job's tests took (PANE_SCREENS) smaller, as <where>/<test>/<picture>.webp
    python tools/release/screens.py pack <folder> <zip>     on GitHub: those of every job in one
        file, screens.zip. A release has it beside its packages, for the next one
    python tools/release/screens.py page <run> <folder> [--drawings <folder>]
        before a release, on your own computer: get the pictures of the run that it goes out from,
        and of the last release, and write <folder>/changed.screens.html. --drawings: where the
        drawings are, if there are any

Nothing is lost in the pictures: they're lossless. Two of them are the same screen when they
differ by less than what drawing it twice does (LEVEL, DOTS, and EDGE).
"""

import html
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import downloads
import repo
from where import utf8

PACKED = 'screens.zip'
PAGE = 'changed.screens.html'
WHERE = {'windows': 'Computer', 'tablet': 'Tablet and phone'}
# The same screen drawn twice isn't always the same to the last bit: the edge of a round button or
# a soft light comes out a little different. So a color may differ by LEVEL of 255, and DOTS dots
# by more than that. A round edge differs in more dots, but none of them by more than EDGE.
LEVEL = 8
DOTS = 40
EDGE = 32
EDGES = 200
# GitHub's virtual tablets draw without a graphics card, and parts of what was there before can
# stay on a page then. Most are the same each time, so they don't show as a change, and neither
# does a change under one. A low strip comes and goes by itself: up to STRIP dots high, and at
# least WIDE dots wide. When nothing else differs, the screen is in a group of its own on the page
# (ONLY). It's never left out, since a real change can be as low as that
STRIP = 37
WIDE = 300
ONLY = 'only a strip'


class Changed(NamedTuple):
    """One screen: what happened to it, and where in the picture, as parts of it.

    what: changed, new, gone, or only a strip (ONLY).
    """

    name: str
    what: str
    box: tuple[float, float, float, float] | None = None


def keep(at: Path, to: Path) -> None:
    """Keep them, each as small as it gets without losing anything."""
    from PIL import Image  # noqa: PLC0415 - not every environment has it

    size, its = 0, sorted(at.rglob('*.png'))
    for f in its:
        new = to / f.relative_to(at).with_suffix('.webp')
        new.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(f) as i:
            i.convert('RGB').save(new, lossless=True, quality=20, method=1)
        size += new.stat().st_size
    print(f'{len(its)} pictures, {size / 1e6:.1f} MB')


def pictures(at: Path) -> dict[str, Path]:
    """Return each picture there by its name: <where>/<test>/<picture>."""
    return {
        f.relative_to(at).with_suffix('').as_posix(): f
        for f in sorted(at.rglob('*.webp'))
        if len(f.relative_to(at).parts) == 3
    }


def every(its: dict[str, Path]) -> dict[str, Path]:
    """Return them, or stop when a kind of device has none: that's a fault, and no change."""
    if gone := [x for x in WHERE if not any(n.startswith(f'{x}/') for n in its)]:
        sys.exit(f'No pictures from: {", ".join(gone)}')
    return its


def pack(at: Path, to: Path) -> None:
    """Put them all in one file."""
    its = every(pictures(at))
    with zipfile.ZipFile(to, 'w') as z:  # they're packed already
        for n, f in its.items():
            z.write(f, f'{n}.webp')
    print(f'{len(its)} pictures, {to.stat().st_size / 1e6:.1f} MB')


def differs(before: Path, now: Path) -> tuple[bool, tuple[float, float, float, float]] | None:
    """Return where the second picture isn't the first, or None.

    Whether that's as low and wide as a strip, and then the place, as parts of the picture.
    """
    from PIL import Image, ImageChops  # noqa: PLC0415 - not every environment has it

    with Image.open(before) as x, Image.open(now) as y:
        a, b = x.convert('RGB'), y.convert('RGB')
    if a.size != b.size:
        return False, (0, 0, 1, 1)
    bands = ImageChops.difference(a, b).split()
    most = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), bands[2])
    far = most.point([255 * (n > LEVEL) for n in range(256)])
    box = far.getbbox()
    if not box:
        return None
    only_edges = not any(most.histogram()[EDGE + 1 :])
    if far.histogram()[255] <= (EDGES if only_edges else DOTS):
        return None
    w, h = a.size
    low = box[3] - box[1] <= STRIP and box[2] - box[0] >= WIDE
    return low, (box[0] / w, box[1] / h, box[2] / w, box[3] / h)


def compare(before: dict[str, Path], now: dict[str, Path]) -> list[Changed]:
    """Return every screen that differs, is new, or is gone."""
    out = []
    for n in sorted({*before, *now}):
        if n not in now:
            out.append(Changed(n, 'gone'))
        elif n not in before:
            out.append(Changed(n, 'new'))
        elif before[n].read_bytes() != now[n].read_bytes() and (its := differs(before[n], now[n])):
            low, box = its
            out.append(Changed(n, ONLY if low and n.startswith('tablet/') else 'changed', box))
    return out


TOOK = re.compile(
    r'`((?:[\w.-]+/)*)(built\.[\w.-]+)\.png`: '
    r'`tests/([\w./-]+)\.(ts|py)` took it(?:, as `([\w.-]+)\.png`)?'
)


def drawn(at: Path | None) -> dict[str, Path]:
    """Return the drawing of each screen that has one.

    The readme beside a drawing says which test took which screen of it: "`built.<screen>.
    <device>.png`: `tests/<its file>` took it, as `<picture>.png`". Its drawing is called mockup in
    place of built. Without "as", the picture is called as the screen. On a tablet, a picture's
    name is its own in all tests, and a file has several of them: so there the file isn't asked.
    """
    its: dict[str, Path] = {}
    for f in sorted(at.rglob('*.md')) if at else []:
        for folder, built, test, kind, name in TOOK.findall(f.read_text(encoding='utf-8')):
            drawing = f.parent / folder / f'{built.replace("built.", "mockup.", 1)}.png'
            if drawing.is_file():
                screen = name or built.removeprefix('built.').rpartition('.')[0]
                where = f'windows/{test.rpartition("/")[2]}' if kind == 'ts' else 'tablet/*'
                its[f'{where}/{screen}'] = drawing
    return its


STRIPS = (
    '<h2>Tablet and phone: only a strip is different</h2><p>In these, nothing but one low strip '
    "across the page differs. It's most likely not the app: GitHub's virtual tablets draw without "
    'a graphics card, and sometimes leave a strip of what was there before. A real change can be '
    "as low as that, so they're shown too.</p>"
)
STYLE = """
body { margin: 32px; font: 16px/1.5 'Segoe UI', sans-serif; color: #22313a; background: #f4f1ea; }
h2 { margin-top: 48px; } h3 { margin: 32px 0 8px; }
.three { display: flex; gap: 16px; align-items: flex-start; }
figure { margin: 0; flex: 1; min-width: 0; } figcaption { font-weight: 600; }
.its { position: relative; } img { width: 100%; display: block; border: 1px solid #b9b3a5; }
.its i { position: absolute; outline: 3px solid #d1122e; outline-offset: 3px; }
"""


def page(
    to: Path,
    before: dict[str, Path] | None,
    now: dict[str, Path],
    last: str,
    drawings: dict[str, Path],
) -> list[Changed]:
    """Write the page, with its pictures beside it. before: None when that release has none."""
    its = [] if before is None else compare(before, now)
    out = [f'<p>{len(now)} pictures of this version were looked at.</p>']
    if before is None:
        out.append(
            f'<p>The last release, {html.escape(last)}, kept no pictures of its screens, so '
            'nothing can be compared yet. This version keeps its own, for the next release.</p>'
        )
    elif not its:
        out.append(f'<p>No screen changed since {html.escape(last)}.</p>')
    else:
        counts = ', '.join(
            f'{n} {what}'
            for what in ('changed', 'new', 'gone', ONLY)
            if (n := sum(c.what == what for c in its))
        )
        out.append(f'<p>Since {html.escape(last)}: {counts}.</p>')

    def shown(of: str, c: Changed, f: Path) -> str:
        new = to / of / f'{c.name}{f.suffix}'
        new.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, new)
        mark = ''
        if c.box and of == 'after':
            x, y, x2, y2 = (100 * v for v in c.box)
            size = f'width:{x2 - x:.2f}%;height:{y2 - y:.2f}%'
            mark = f'<i style="left:{x:.2f}%;top:{y:.2f}%;{size}"></i>'
        src = html.escape(new.relative_to(to).as_posix())
        return (
            f'<figure><figcaption>{of.capitalize()}</figcaption><a href="{src}">'
            f'<div class="its"><img src="{src}" alt="">{mark}</div></a></figure>'
        )

    groups = [
        (f'<h2>{device}</h2>', [c for c in its if c.name.startswith(f'{x}/') and c.what != ONLY])
        for x, device in WHERE.items()
    ]
    groups.append((STRIPS, [c for c in its if c.what == ONLY]))
    for head, here in groups:
        if here:
            out.append(head)
        for c in here:
            where, test, screen = c.name.split('/')
            # a drawing is for a screen that's there now
            drawing = drawings.get(c.name) or drawings.get(f'{where}/*/{screen}')
            figures = [
                shown(of, c, f)
                for of, f in (
                    ('before', (before or {}).get(c.name)),
                    ('after', now.get(c.name)),
                    ('drawing', drawing if c.what != 'gone' else None),
                )
                if f
            ]
            out.append(
                f'<h3>{html.escape(screen)}, {c.what} (the test {html.escape(test)})</h3>'
                f'<div class="three">{"".join(figures)}</div>'
            )
    to.mkdir(parents=True, exist_ok=True)
    (to / PAGE).write_text(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Screens that changed</title>'
        f'<style>{STYLE}</style><h1>Screens that changed</h1>{"".join(out)}</html>\n',
        encoding='utf-8',
    )
    return its


def of_run(run: str, to: Path) -> dict[str, Path]:
    """Get the pictures that a run on GitHub kept. Each of its jobs has a file of its own."""
    p = downloads.run(
        ['gh', 'run', 'download', run, '-R', repo.REPO, '-p', 'screens.*', '-D', str(to)]
    )
    if p.returncode:
        sys.exit(f'Run {run}: {p.stderr.decode("utf-8", "replace").strip()}')
    return every({n: f for job in sorted(to.iterdir()) for n, f in pictures(job).items()})


def of_last(to: Path) -> tuple[str, dict[str, Path] | None]:
    """Return what the last release is called, and its pictures. None when it has none."""
    last = repo.api('releases/latest')
    if not last:
        sys.exit('GitHub did not say what the last release is.')
    name = str(last['tag_name'])
    if not any(a['name'] == PACKED for a in last['assets']):
        return name, None
    p = downloads.run(
        ['gh', 'release', 'download', name, '-R', repo.REPO, '-p', PACKED, '-D', str(to)]
    )
    if p.returncode:
        sys.exit(f'{name}: {p.stderr.decode("utf-8", "replace").strip()}')
    with zipfile.ZipFile(to / PACKED) as z:
        z.extractall(to / 'its')
    return name, every(pictures(to / 'its'))


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a[:1] == ['keep'] and len(a) == 3:
        keep(Path(a[1]), Path(a[2]))
    elif a[:1] == ['pack'] and len(a) == 3:
        pack(Path(a[1]), Path(a[2]))
    elif a[:1] == ['page'] and (len(a) == 3 or (len(a) == 5 and a[3] == '--drawings')):
        to = Path(a[2])
        if to.exists() and any(to.iterdir()):
            sys.exit(f"{to} isn't empty")
        drawings = drawn(Path(a[4]) if len(a) == 5 else None)
        with tempfile.TemporaryDirectory() as t:
            now = of_run(a[1], Path(t) / 'now')
            last, before = of_last(Path(t) / 'last')
            its = page(to, before, now, last, drawings)
        for c in its:
            print(f'{c.what}: {c.name}')
        print(f'{len(its)} screens, in {to / PAGE}')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])
