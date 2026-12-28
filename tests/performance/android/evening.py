"""A long evening leaves nothing behind. Part of tablet.py, which runs it."""

import re

from device import APP, FILM, KEY, ROOT, push, sh, until
from kit import leave, movie, opened, press, screen, top
from where import sure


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
