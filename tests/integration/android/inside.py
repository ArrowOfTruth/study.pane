"""Tests that run inside the app itself (the Kotlin here), in the app that's made for measuring.

They hand it what a finger or Android gives it only now and then: a call that comes in, a vid
that's broken, a save that fails. Part of tablet.py, which runs them.
"""

import json
from collections.abc import Callable
from types import FunctionType

from device import APP, FILM, KEY, ROOT, SAID, adb, push, until
from kit import kept, movie, sh

LINES = [
    [1, 9, 'The flyer holds the reel, and the wind', 1],
    [9, 19, 'does the rest.'],
    [21, 30, 'The bridle sets the angle', 1],
    [30, 39, 'of the whole kite.'],
]


def film() -> None:
    """Put the vid and its captions there, and have the main screen make its list."""
    push(json.dumps({'format': 1, 'captions': LINES}), f'{ROOT}/{SAID}')
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: KEY in kept('vids').get('all', ''), 'the list of vids')


def test(name: str, before: Callable[[], None]) -> FunctionType:
    """Make the test that runs this one there."""

    def run() -> None:
        before()
        said = adb('shell', f'am instrument -w -e test {name} {APP}/.Inside').decode()
        assert 'said=fine' in said, said

    run.__name__ = f'inside_{name}'
    run.__doc__ = f'Run {name.capitalize()}.kt inside the app.'
    return run


def begun() -> None:
    """Have the app open once: it needs nothing more."""


INSIDE = [
    *(test(name, film) for name in ('alone', 'film', 'docked', 'quiet')),
    *(test(name, begun) for name in ('choosing', 'panel', 'reading', 'sharing', 'writing')),
    *(test(name, begun) for name in ('shapes', 'redoing', 'saving')),
    *(test(name, begun) for name in ('hearing', 'toolbox', 'unlikely', 'between', 'setting')),
]
