"""Tests that run inside the app itself (the Kotlin here), in a build that has them in it.

That build never goes out: tools/build/build_app.py --measured. With PANE_MEASURED it's
measured too.

They hand it what a finger or Android gives it only now and then: a call that comes in, a vid
that's broken, a save that fails. Part of tablet.py, which runs them.
"""

import json
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, wait
from types import FunctionType

from device import APP, FILM, KEY, ROOT, SAID, Frozen, adb, push, timed, until
from kit import LOGS, begin, kept, logged, movie, sh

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


@timed('inside the app')
def there(name: str) -> str:
    """Run this one inside the app, as one command, and return what it says.

    A command may only take so long (adb), so this time is what the run says apart.
    """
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


def test(
    name: str, before: Callable[[], None], after: Callable[[], None] | None = None
) -> FunctionType:
    """Make the test that runs this one there."""

    def run() -> None:
        try:
            before()
            said = there(name)
            for line in said.splitlines():
                if ': found.' in line:  # what it found out, such as how long something took
                    print(f'  inside_{name}: {line.partition("=")[2]}', flush=True)
            assert 'said=fine' in said, said
        finally:
            if after:
                after()

    run.__name__ = f'inside_{name}'
    run.__doc__ = f'Run {name.capitalize()}.kt inside the app.'
    return run


def ends(name: str) -> FunctionType:
    """Make the test that has the app end itself in the middle of this, and then opens it again."""

    def run() -> None:
        said = there(name)
        assert 'Process crashed' in said, said  # or it never came to that
        said = there('back')
        assert 'said=fine' in said, said

    run.__name__ = f'inside_{name}'
    run.__doc__ = f'End the app ({name}), and see that all that was written is there.'
    return run


def begun() -> None:
    """Have the app open once: it needs nothing more."""


def crashes(name: str) -> FunctionType:
    """Make the test that ends the app with an error nobody catches, and then reads its log."""

    def run() -> None:
        begin()
        said = there(name)
        assert 'Process crashed' in said, said
        assert not logged('crash'), 'it wrote more than one short file as it ended'
        begin()
        (its,) = logged('crash')
        assert 'IllegalStateException at study.pane.app.Logged' in its, its
        assert re.search(r'\(SourceFile:\d+\)', its), its  # so the built app calls each file
        assert any(': CRASH' in x for x in logged('ended')), logged('ended')
        assert 'typed' not in sh(f'cat {LOGS}/*/*.txt'), 'the log has what the error says'

    run.__name__ = f'inside_{name}'
    run.__doc__ = 'End the app with an error. The log says where, and never what it says.'
    return run


INSIDE = [
    crashes('throws'),
    *(test(name, film) for name in ('alone', 'film', 'docked', 'docked_vid', 'turned', 'quiet')),
    test('called', called, over),
    *(
        test(name, begun)
        for name in ('choosing', 'asking', 'panel', 'reading', 'sharing', 'writing')
    ),
    *(test(name, begun) for name in ('shapes', 'even', 'redoing', 'saving')),
    *(test(name, begun) for name in ('lending', 'listing')),
    *(test(name, begun) for name in ('fingers', 'showing', 'parting')),
    *(
        test(name, begun)
        for name in ('hearing', 'toolbox', 'unlikely', 'between', 'setting', 'logged')
    ),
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
            'undoing',
            'halves',
            'untold',
            'handing',
            'raced',
            'resized',
        )
    ),
    *(
        test(name, begun)
        for name in (
            'turns',
            'ended',
            'missing',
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
            'closed_pencil',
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
            'giving_soon',
            'journal_lands',
            'journal_fails',
            'journal_unsure',
            'journal_pens',
            'journal_slow',
            'journal_button',
            'journal_cut',
            'journal_lifted',
            'journal_goes',
            'journal_without',
            'journal_stayed',
            'journal_edge',
            'journal_words',
            'journal_writing',
            'journal_late',
            'journal_late_next',
            'journal_late_unsaved',
            'journal_late_turned',
            'journal_marks',
            'journal_late_home',
            'journal_refused',
            'journal_another',
            'rounds_1',
            'rounds_2',
            'rounds_3',
        )
    ),
    # only: with nothing that was written during the save
    *(
        ends(name)
        for name in (
            'ends_resting',
            'ends_lifted',
            'ends_drawn',
            'ends_waiting',
            'ends_program',
            'ends_failed',
            'ends_untold',
            'ends_writing',
            'ends_writing_only',
            'ends_written',
            'ends_written_only',
            'ends_named',
            'ends_named_only',
            'ends_placed',
            'ends_placed_only',
            'ends_over',
            'ends_over_only',
        )
    ),
]
