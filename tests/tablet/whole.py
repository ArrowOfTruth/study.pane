"""What holds for every screen of the app.

A screen reader can say each button, a finger can hit it, and a long evening leaves nothing behind.
Part of tablet.py, which runs it.
"""

import re
import xml.etree.ElementTree as ET

from device import APP, FILM, KEY, ROOT, push, sh, tablet, until
from kit import chapter, dump, leave, movie, opened, press, screen, settle, tap, top, unfold
from where import sure


def buttons(where: str) -> list[str]:
    """Every button on the screen.

    Each has a name of its own or in it, and is large enough for a finger. Android's own bars don't
    count, nor what's cut off by the edge of what scrolls.
    """
    root = ET.fromstring(  # noqa: S314 - what the virtual tablet itself says is on it
        dump()[dump().index('<?xml') if '<?xml' in dump() else 0 :]
    )
    bad, n, dp = (
        [],
        0,
        min(tablet.w, tablet.h) / (750 if min(tablet.w, tablet.h) == 1200 else 411),
    )  # pixels to a dp
    for e in root.iter('node'):
        if (
            e.get('clickable') != 'true'
            or e.get('enabled') == 'false'
            or not e.get('package', '').startswith(APP)
        ):
            continue
        x1, y1, x2, y2 = map(int, re.findall(r'\d+', sure(e.get('bounds'))))
        if (
            x2 - x1 < 3 or y2 - y1 < 3 or (x1 <= 0 and x2 >= tablet.w and y2 - y1 > tablet.h / 3)
        ):  # not on the screen, or the page itself
            continue
        name = ' '.join(
            t
            for x in e.iter('node')
            for t in (x.get('content-desc'), x.get('text'), x.get('hint'))
            if t is not None and t
        ).strip()
        n += 1
        if not name:
            bad.append(f'no name: {e.get("class")} at {e.get("bounds")}')
        elif (
            min(x2 - x1, y2 - y1) < 23.5 * dp
            and y1 > 0
            and y2 < tablet.h - 2
            and 'SeekBar' not in e.get('class', '')
        ):  # 24 dp is the least that WCAG 2.2 asks for. A slider is dragged from beside it too
            bad.append(
                f'"{name[:40]}" is only {round((x2 - x1) / dp)} by {round((y2 - y1) / dp)} dp'
            )
    assert n, f'{where}: no button at all'
    return [f'{where}: {b}' for b in bad]


def spoken() -> None:
    """Check that every button has a name a screen reader can say, and a finger can hit it.

    On the main screen, in Settings, on a wksht, in its menu, and on a vid and a book.
    """
    bad = []
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    unfold()  # first: on a phone the menus are under the list, and a chapter takes its place
    bad += buttons('the menu')
    press('back')
    settle(1)
    bad += buttons('the list')
    chapter()
    bad += buttons('a chapter')
    sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")
    until(lambda: 'Play or pause' in screen(), 'the vid')
    bad += buttons('a vid')
    press('back')
    opened()
    bad += buttons('a wksht')
    tap('Menu')
    bad += buttons("a wksht's menu")
    press('back')
    leave()
    assert not bad, '\n'.join(bad)


def evening() -> None:
    """Return a long evening.

    A wksht, a vid, and the main screen, opened and closed again and again. Android holds no more
    of the app's screens after it than before.
    """
    push(movie(), f'{ROOT}/{FILM}')

    def round_() -> None:
        opened()
        leave()
        sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")
        until(lambda: 'Play or pause' in screen(), 'the vid')
        press('back')
        until(lambda: top() != 'VidActivity', 'leaving the vid')

    def holds() -> dict[str, int]:
        sh(f'am send-trim-memory {APP} RUNNING_CRITICAL')
        s = sh(f'dumpsys meminfo {APP}')
        return {
            k: int(sure(re.search(rf'\b{k}:\s+(\d+)', s))[1])
            for k in ('Activities', 'Views', 'ViewRootImpl')
        }

    round_()
    was = holds()
    for _ in range(5):
        round_()
    now = None

    def same_again() -> bool:
        nonlocal now
        now = holds()
        return (
            now['Activities'] <= was['Activities'] + 1
            and now['Views'] <= was['Views'] * 1.5 + 60
            and now['ViewRootImpl'] <= was['ViewRootImpl'] + 1
        )

    until(same_again, f'Android letting go of what was closed: {was} before', 40)
    print(f'     {was} -> {now}', flush=True)
