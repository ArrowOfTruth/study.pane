"""The device's log: why the app ended, what ended it, and that it goes where the computer has it.

An error that ends the app, and what a save and the notes write in it, are tried inside the app
(inside.py, Logged.kt). Part of tablet.py, which runs it.
"""

import re
from urllib.parse import unquote

from device import APP, ROOT, sh, until
from drive import Microsoft, cloud, drive, settled, sync
from kit import WKSHT, begin, leave, logged, opened, pen, says, settle
from pens import has_ended


def ended(how: str) -> str:
    """End the app in this way and open it again. Return why it ended, as the log has it."""
    was = len(logged('ended'))
    app = sh(f'pidof {APP}').strip()
    assert app, 'the app was not there'
    until(lambda: has_ended(app) or (sh(how), False)[1], 'the end of the app')
    begin()
    now = logged('ended')
    assert len(now) == was + 1, f'after {how}: {now}'
    return now[-1]


def log_ends() -> None:
    """Say why Android ended the app, at the next start: by force, or for memory in the back."""
    begin()
    its = ended(f'am force-stop {APP}')
    assert 'in front: USER_REQUESTED' in its and 'stop' in its, its
    sh('input keyevent HOME')
    settle(1)
    sh(f'am send-trim-memory {APP} COMPLETE')
    its = ended(f'am kill {APP}')
    print('ended in the back:', its)
    assert 'in the back: ' in its and 'kill background' in its, its


def log_writing() -> None:
    """Say how many strokes were put back, and when what reads the PDF has ended."""
    opened()
    pen(*(('p=0.5', (300, y), (900, y)) for y in (300, 340, 380)))
    app = sh(f'pidof {APP}').strip()
    sh(f'kill -9 {app}')
    until(lambda: has_ended(app), 'the end of the app')
    opened()
    until(lambda: logged('put back'), 'what was put back, in the log')
    assert logged('put back') == [f"{WKSHT}: 3 strokes, 0 couldn't be"]
    reads = sh("ps -A -o PID,NAME | grep 'PdfDocumentService'").split()[0]
    sh(f'kill -9 {reads}')
    until(lambda: logged('pdf ended'), 'that what reads the PDF has ended, in the log', 60)
    (its,) = logged('pdf ended')
    assert re.fullmatch(rf'{re.escape(WKSHT)}: \d+ steps waited', its), its
    leave()


def log_syncs() -> None:
    """Take the log to OneDrive, where the computer has it from, and say nowhere that it waits."""
    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        sync()

        def there_now() -> bytes:
            return b''.join(x for p, x in m.files().items() if '/cloud.sync/logs/' in p)

        here = sh(f'cat {ROOT}/study.pane/cloud.sync/logs/*/*.txt')
        assert there_now().decode() == here, 'the log in OneDrive is not the one here'
        assert ' | started | Android ' in here, here
        assert '/logs/' not in sh(f'cat /data/data/{APP}/shared_prefs/sync.xml'), 'it waits'

        # all that's yours goes up before it, when both wait
        n = len(m.asked)
        m.line(False)
        sh(f'am force-stop {APP}')
        opened()
        pen(('p=0.5', (300, 500), (700, 500)))
        leave()
        until(lambda: len(logged('started')) == 2, 'another line in the log')
        m.line(True)
        sync()
        went = [
            unquote(at[2]) if at[2] else m.show(at[1])['name']
            for _, p in m.asked[n:]
            if (at := re.search(r'/items/([^/:]+)(?::/([^/:]+):)?/createUploadSession', p))
        ]
        logs = [bool(re.fullmatch(r'\d{4}\.\d\d\.txt', x)) for x in went]
        assert WKSHT.rsplit('/', 1)[1] in went and any(logs), went
        assert logs == sorted(logs), f'the log went before what is yours: {went}'
        keys = [x for x in re.findall(r'>([^<]{8,})<', m.kept()) if x in here]
        assert not keys, 'a part of the sign-in is in the log'
        assert not m.wrong, m.wrong
