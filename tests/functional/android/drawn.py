"""Pictures of the app in the very states of the drawings, at their sizes.

Part of tablet.py, which runs it.
"""

import json
import re

from device import APP, BOOK, MADE_UP, ROOT, push, sh, shot, size, until
from drive import Microsoft, drive
from kit import dump, rainbow, says, screen, tap, tap_like
from where import sure

# a phone as large as the drawing's: 375 x 813 dp, two dots to each
DRAWN_PHONE = 750, 1626, 320
MAP = 'kite.101/product/maps/lec/ch.18/kite.101.ch.18.concept.map.html'
LONG = 'Farther up the line: side fins, spars, the bridle'
SHORT = 'Flyer to tail'


def concept_map(title: str) -> None:
    """Put KITE 101's chapter 18 on the device, with this name for the map's first diagram.

    Every other part of the map gets a short name too: a list is as wide as its longest one.
    """
    html = (MADE_UP / 'kite.101.ch.18.concept.map.html').read_text(encoding='utf-8')
    head = html.index('const P=') + len('const P=')
    parts, end = json.JSONDecoder().raw_decode(html[head:])
    first = next(n for n, p in enumerate(parts) if p['type'] == 'panel')
    for n, p in enumerate(parts):
        p['title'] = title if n == first else f'Part {n + 1}'
    push(html[:head] + json.dumps(parts) + html[head + end :], f'{ROOT}/{MAP}')
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    c = s['courses'][0]
    c['code'], c['name'] = 'kite.101', 'KITE 101'
    u = c['groups'][0]['units'][0]
    u['path'], u['scope'], u['label'] = 'kite.101/lec/ch.18', 'ch.18', 'Ch 18'
    u['title'] = 'The Parts of a Kite'
    u['items'][0]['section'] = '18-1'
    u['items'][0]['printed'] = '638-641'
    u['links'] = [{'kind': 'concept.map', 'label': 'Concept map', 'by': '', 'file': MAP}]
    u['fits'] = {
        '18-1': {
            'panel': first,
            'title': title,
            'main': [0],
            'chain': [['Flyer', 'leads the rest', True], ['Lift', 'what comes of it', False]],
            'lit': [0, 1, 2],
            'arrows': [0, 4],
            'words': {
                'id': 'CP-01',
                'q': 'What is the flyer for?',
                'a': 'The flyer and the wind keep a kite in the air together.',
                'page': 638,
            },
        }
    }
    push(json.dumps(s), f)


def chapter() -> None:
    """Open the chapter from the list of them, which shows its title too."""

    def there() -> bool | None:
        if 'Test, part 1' in screen():  # one of its vids: only the chapter's own screen has it
            return True
        tap_like('Ch 18, Exam 1')  # the card of the chapter to go on with
        return None

    until(there, 'the chapter', 60)


def map_drawn() -> None:
    """On a phone, the concept map's title has its line, and the list of parts the one under it.

    With a long name of a part, which is cut, and with short names only.
    """
    size(*DRAWN_PHONE)
    try:
        push(rainbow(), f'{ROOT}/{BOOK}')
        # signed in, as the drawing has it: nothing above the page says anything
        with Microsoft() as microsoft:
            drive()
            microsoft.sign_in()
            until(lambda: 'name="token"' in microsoft.kept(), 'signed in')
            for name, title in (('long', LONG), ('short', SHORT)):
                sh(f'am force-stop {APP}')
                concept_map(title)
                sh(f'am start -W -n {APP}/.MainActivity')
                chapter()
                tap('Concept map')
                says('Where 18-1 fits')
                assert 'signed out' not in screen(), name
                shot(f'map.drawn.{name}')
                for arrow in ('The part before', 'The next part'):  # both are on the screen
                    found = sure(re.search(rf'{arrow}[^>]*bounds="\[\d+,\d+\]\[(\d+),', dump()))
                    assert int(found[1]) <= DRAWN_PHONE[0], (name, arrow, found[1])
    except Exception:
        shot('map_drawn.failed.phone')  # before the screen has its own size again
        raise
    finally:
        size()
