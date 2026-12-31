"""Tests that run inside the app itself (the Kotlin here), in a build that has them in it.

That build never goes out: tools/build/build_app.py --measured. With PANE_MEASURED it's
measured too.

They hand it what a finger or Android gives it only now and then: a call that comes in, a vid
that's broken, a save that fails. Part of tablet.py, which runs them.
"""

import json
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, wait
from types import FunctionType

from device import APP, FILM, KEY, ROOT, SAID, Frozen, adb, push, until
from kit import kept, movie, sh

LINES = [
    [1, 9, 'The flyer holds the reel, and the wind', 1],
    [9, 19, 'does the rest.'],
    [21, 30, 'The bridle sets the angle', 1],
    [30, 39, 'of the whole kite.'],
]

CALLER = '5550100'  # a number that's kept for made-up calls
ASKS = f'/data/data/{APP}/files/ask'  # what a test asks of this computer (Inside.asks)


def film() -> None:
    """Put the vid and its captions there, and have the main screen make its list."""
    push(json.dumps({'format': 1, 'captions': LINES}), f'{ROOT}/{SAID}')
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: KEY in kept('vids').get('all', ''), 'the list of vids')


def called() -> None:
    """Have the phone ring."""
    film()
    adb('emu', 'gsm', 'call', CALLER)
    until(lambda: 'mCallState=1' in sh('dumpsys telephony.registry'), 'the call')


def over() -> None:
    """End the call, also when the test didn't get that far."""
    adb('emu', 'gsm', 'cancel', CALLER, check=False)


def helps() -> None:
    """Do what an app may not do itself, such as switching the Wi-Fi off, when its test asks."""
    if asked := sh(f'cat {ASKS} 2>/dev/null').split():
        try:
            adb(*asked)
        finally:  # or the next test would ask it too
            sh(f'rm {ASKS}')


def runs(name: str) -> str:
    """Run this one there, and give what it said."""
    with ThreadPoolExecutor() as beside:
        its = beside.submit(adb, 'shell', f'am instrument -w -e test {name} {APP}/.Inside')
        while not its.done():
            helps()
            wait([its], timeout=0.2)
    try:
        return its.result().decode()
    except Frozen:  # this one takes too long, unless the tablet doesn't answer this either
        assert 'here' not in sh('echo here'), 'it takes too long, on a tablet that answers'
        raise


def stopped() -> None:
    """Run its first half, which ends the app in the middle of a save, as Android can."""
    said = runs('stopped')
    assert 'said=' not in said, f"it wasn't ended: {said}"


def test(
    name: str, before: Callable[[], None], after: Callable[[], None] | None = None
) -> FunctionType:
    """Make the test that runs this one there."""

    def run() -> None:
        try:
            before()
            if name.startswith('away_'):  # it looks again afterwards, also if the app was ended
                runs(name)
            said = runs(name)
            assert 'said=fine' in said, said
        finally:
            if after:
                after()

    run.__name__ = f'inside_{name}'
    run.__doc__ = f'Run {name.capitalize()}.kt inside the app.'
    return run


def begun() -> None:
    """Have the app open once: it needs nothing more."""


INSIDE = [
    *(test(name, film) for name in ('alone', 'film', 'docked', 'turned', 'quiet')),
    test('called', called, over),
    test('stopped', stopped),
    *(
        test(name, begun)
        for name in ('choosing', 'asking', 'panel', 'reading', 'sharing', 'writing')
    ),
    *(test(name, begun) for name in ('shapes', 'even', 'redoing', 'saving')),
    *(test(name, begun) for name in ('lending', 'listing')),
    *(test(name, begun) for name in ('fingers', 'showing', 'parting')),
    *(test(name, begun) for name in ('hearing', 'toolbox', 'unlikely', 'between', 'setting')),
    *(
        test(name, begun)
        for name in (
            'late',
            'rubs',
            'moves',
            'moved',
            'behind',
            'fitted',
            'sent',
            'soon',
            'kept',
            'handing',
            'raced',
            'resized',
        )
    ),
    *(
        test(name, begun)
        for name in (
            'ended',
            'later',
            'lead',
            'faults',
            'faults_anew',
            'cut',
            'meantime',
            'meantime_tools',
            'meantime_long',
            'lent',
            'elsewhere',
            'gone',
            'gone_long',
            'closed',
            'written',
            'written_long',
            'anew',
            'lost',
            'parts',
            'parts_long',
            'giving',
            'giving_anew',
            'shades',
            'shades_long',
            'reads',
            'reads_long',
            'erasing',
            'away_5_0_none_home',
            'away_5_0_none_icon',
            'away_5_0_1000_home',
            'away_5_0_1000_icon',
            'away_5_1_none_home',
            'away_5_1_none_icon',
            'away_5_1_none_end',
            'away_5_1_1000_home',
            'away_5_1_1000_icon',
            'away_5_1_1000_end',
            'away_10_1_none_end',
            'away_10_1_1000_end',
            'away_20_1_none_end',
            'away_20_1_1000_end',
            'away_20_0_none_home',
            'away_20_0_none_icon',
            'away_20_0_none_back',
            'away_20_0_1000_home',
            'away_20_0_1000_icon',
            'away_20_0_1000_back',
            'away_20_0_3000_home',
            'away_20_0_3000_icon',
            'away_20_0_3000_back',
            'away_20_1_none_home',
            'away_20_1_none_icon',
            'away_20_1_none_back',
            'away_20_1_1000_home',
            'away_20_1_1000_icon',
            'away_20_1_1000_back',
            'away_20_1_3000_home',
            'away_20_1_3000_icon',
            'away_20_1_3000_back',
            'away_10_0_none_home',
            'away_10_0_none_icon',
            'away_10_0_none_back',
            'away_10_0_1000_home',
            'away_10_0_1000_icon',
            'away_10_0_1000_back',
            'away_10_0_3000_home',
            'away_10_0_3000_icon',
            'away_10_0_3000_back',
            'away_10_1_none_home',
            'away_10_1_none_icon',
            'away_10_1_none_back',
            'away_10_1_1000_home',
            'away_10_1_1000_icon',
            'away_10_1_1000_back',
            'away_10_1_3000_home',
            'away_10_1_3000_icon',
            'away_10_1_3000_back',
            'chance',
            'chance_on',
            'pause',
            'names',
        )
    ),
]
