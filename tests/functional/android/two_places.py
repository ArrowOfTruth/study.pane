"""The same note open in two places on one device loses nothing, and has nothing twice.

Those places are what you type beside the written part, and the main screen or the class notes'
own screen. Part of tablet.py, which runs it.
"""

import re
from typing import Any

from device import sh, shot, tablet, until
from kit import (
    ask_page,
    bounds,
    dump,
    more,
    one_day,
    press,
    reach,
    says,
    settle,
    small,
    tap,
    tap_at,
    tap_first,
    top,
    type_,
    white,
)
from waits import FOLDER, TRY, classes, end, notes, start, unwritable

BESIDE = 'typed.html'  # the page of what you type beside the written part
NOTES = 'part=class.notes'  # the class notes on a screen of their own
MAIN = 'app.html'
PAIRS = (('bravo', 'banana'), ('charlie', 'cherry'), ('delta', 'daisy'), ('echo', 'eagle'))


def asked(page: str, does: str) -> Any:  # noqa: ANN401 - whatever the page answers
    """Have one of the app's pages do this, by the end of its address. None when it isn't there."""
    only = f"""(() => {{
      if (!location.href.split('#')[0].endsWith('{page}')) return null;
      {does}
    }})()"""
    for its in ask_page(['Runtime.evaluate', {'expression': only, 'returnByValue': True}]):
        said = its['answers'][0]
        assert 'exceptionDetails' not in said, said
        if said['result'].get('value') is not None:
            return said['result']['value']
    return None


def shown(page: str) -> str:
    """Return the words on a page to type on."""
    its = asked(page, "return document.querySelector('.typed')?.innerText ?? '';")
    return str(its or '').replace('\u00a0', ' ').lower()


def touch(right: bool) -> None:
    """Put the cursor at the end of the note on this side of the screen.

    A screen reader only hears of the half that was touched last. So that's touched first.
    """
    tap_at(int(tablet.w * (0.75 if right else 0.4)), int(tablet.h * 0.42))
    settle(1)

    def at() -> list[int] | None:
        its = re.findall(
            r'class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump()
        )
        m = [int(n) for n in its[-1]] if its else None
        return m if m is not None and (m[0] >= tablet.w // 2) == right else None

    m = until(at, 'the page to type on')
    tap_at((m[0] + m[2]) // 2, m[1] + 20)
    settle(1)
    sh(
        'input keycombination CTRL_LEFT MOVE_END'
    )  # the end of all of it: a line can be in two rows


def typed(words: str, key: str) -> None:
    """Type this where the cursor is, and wait until it's in the file."""
    type_(words)
    until(lambda: words.strip() in notes(key), f'{words} in the file')


def once(key: str, *words: str) -> None:
    """Check that each of these is in the note, and only once."""
    its = notes(key)
    assert [its.count(w) for w in words] == [1] * len(words), its


def both_show(*words: str, pages: tuple[str, ...] = (NOTES, BESIDE)) -> None:
    """Check that each of these places shows all of these, once."""
    for page in pages:
        until(lambda p=page: all(shown(p).count(w) == 1 for w in words), f'all of it on {page}')


def at_once(key: str, left: str, right: str) -> None:
    """Type in both places before either has kept it: at the end of the first line of each."""
    does = f"""
      const page = document.querySelector('.typed');
      if (!page) return null;
      page.focus();
      const end = getSelection();
      end.selectAllChildren(page.firstElementChild);
      end.collapseToEnd();
      document.execCommand('insertText', false, page.closest('#fit') ? '{right}' : '{left}');
      return true;
    """
    ask_page(['Runtime.evaluate', {'expression': f'(() => {{{does}}})()', 'returnByValue': True}])
    until(lambda: all(w.strip() in notes(key) for w in (left, right)), 'both in the file')


def cursor() -> list[object]:
    """Return where the cursor is in the class notes: its line, its place in it, and how high."""
    return list(
        asked(
            NOTES,
            """const at = getSelection();
            const r = at.getRangeAt(0).getBoundingClientRect();
            return [at.anchorNode.textContent, at.anchorOffset, Math.round(r.top)];""",
        )
        or []
    )


def side_by_side() -> str:
    """Open a note on the class notes' own screen, and beside the written part. Return its key."""
    one_day()
    key = classes()
    start()
    says('Start notes')
    reach('Type notes')
    says('Bold')
    touch(right=True)
    typed('alpha', key)
    asked(MAIN, """document.querySelector('[data-k="pop.class.notes"]').click(); return true;""")
    until(lambda: 'alpha' in shown(NOTES), 'the note on a screen of its own')
    settle(2)
    written(MAIN)
    until(written_in_front, 'the written part in front')
    more('Typed')
    until(lambda: 'alpha' in shown(BESIDE), 'the note beside the written part')
    settle(1)
    return key


def written_in_front(right: bool = False) -> bool:
    """Touch this half, and say whether what's asked of the screen next is for that one.

    Android calls the written part in front before it's there to be read out. Until then the other
    half is, which has a "Typed" too. So its own button, the menu, has to be there, in this half.
    """
    tap_at(tablet.w * (5 if right else 2) // 8, tablet.h // 2)
    menu = bounds('Menu')
    return top() == 'WkshtActivity' and menu is not None and (menu[0] > tablet.w // 2) == right


def written(page: str) -> None:
    """Open the written part, from the main screen or the class notes'."""
    button = 'classnow' if page == MAIN else 'aspen'
    asked(page, f"""document.querySelector('[data-k="{button}"]').click(); return true;""")
    until(lambda: '/.WkshtActivity' in sh('dumpsys activity activities'), 'the written part')
    settle(2)


def two_places_beside() -> None:
    """Keep what's typed in two places that are beside each other, however often you change.

    The class notes' own screen is at the right, and what you type beside the written part at the
    left. Each shows what was typed in the other.
    """
    key = side_by_side()
    for right, (word, more_) in enumerate(PAIRS):
        touch(right=bool(right % 2))
        typed(f' {word}', key)
        typed(f' {more_}', key)
        both_show(word, more_)
    shot('two.places.beside')
    words = ['alpha', *(w for pair in PAIRS for w in pair)]
    once(key, *words)
    both_show(*words)
    # each word is where it was typed: at the end of the line, which both had
    assert ' '.join(words) in notes(key).replace('&nbsp;', ' '), notes(key)


def two_places_at_once() -> None:
    """Keep what's typed in both places before either has kept it, and leave the cursor alone."""
    key = side_by_side()
    at_once(key, left=' bravo', right=' charlie')
    once(key, 'alpha', 'bravo', 'charlie')
    at_once(key, left=' delta', right=' echo')
    once(key, 'alpha', 'bravo', 'charlie', 'delta', 'echo')
    both_show('alpha', 'bravo', 'charlie', 'delta', 'echo')
    # the cursor is at the end of the note at the right. What comes above it from the other
    # place doesn't move it, and the next letter goes where it was
    touch(right=True)
    was = cursor()
    asked(
        BESIDE,
        """const page = document.querySelector('.typed');
        page.focus();
        getSelection().collapse(page.firstElementChild, 0);
        document.execCommand('insertText', false, 'foxtrot');
        document.execCommand('insertParagraph');
        return true;""",
    )
    until(lambda: 'foxtrot' in notes(key), 'the line above it in the file')
    both_show('foxtrot')
    shot('two.places.cursor')
    assert cursor()[:2] == was[:2], (was, cursor())
    typed(' golf', key)
    once(key, 'foxtrot', 'alpha', 'bravo', 'charlie', 'delta', 'echo', 'golf')
    its = shown(NOTES).split('\n')
    assert f'{was[0]} golf' in its, (was, its)


def two_places_takes_out() -> None:
    """Leave out what's taken out in one place after a pause, when both were typed in before."""
    key = side_by_side()
    touch(right=True)
    typed(' bravo', key)
    touch(right=False)
    typed(' charlie', key)
    both_show('bravo', 'charlie')
    sh('; '.join(['input keyevent KEYCODE_DEL'] * 4))
    until(lambda: 'charlie' not in notes(key), 'the letters gone from the file')
    for page in (NOTES, BESIDE):
        until(lambda p=page: shown(p).split() == ['alpha', 'bravo', 'cha'], f'the rest on {page}')
    shot('two.places.takes.out')
    typed(' delta', key)
    both_show('delta')
    once(key, 'alpha', 'bravo', 'cha', 'delta')
    assert 'charlie' not in notes(key), notes(key)


def two_places_cursor() -> None:
    """Leave the cursor where it is when the other place types in the same line."""
    key = side_by_side()
    touch(right=True)
    typed(' bravo', key)
    was = cursor()
    touch(right=False)
    typed(' charlie', key)
    both_show('charlie')
    now = cursor()
    assert now[1:] == was[1:], (was, now)
    # and in front of it, so the cursor is further on, after the same letter
    sh('input keycombination CTRL_LEFT MOVE_HOME')
    typed('delta ', key)
    both_show('delta')
    shot('two.places.same.line')
    now = cursor()
    assert str(now[0])[: int(str(now[1]))].replace('\u00a0', ' ').endswith('alpha bravo'), (
        was,
        now,
    )


def two_places_written() -> None:
    """Keep what's typed beside the written part when that is open in both halves of the screen."""
    key = side_by_side()
    touch(right=False)
    typed(' bravo', key)
    written(NOTES)
    until(lambda: written_in_front(right=True), 'the written part in front at the right')
    more('Typed')
    settle(2)
    for right, (word, more_) in enumerate(PAIRS[1:]):
        m = (0.45, 0.95)[right % 2]
        tap_at(int(tablet.w * m), int(tablet.h * 0.42))
        settle(1)
        sh('input keyevent KEYCODE_MOVE_END')
        typed(f' {word}', key)
        typed(f' {more_}', key)
    shot('two.places.written')
    once(key, 'alpha', 'bravo', *(w for pair in PAIRS[1:] for w in pair))


def two_places_turns() -> None:
    """Keep what's typed beside the written part, and then on the main screen, which was behind it.

    You type there before the main screen has read the note again.
    """
    one_day()
    key = classes()
    start()
    says('Start notes')
    if small():
        tap_first('Calendar')
    reach('Type notes')
    says('Bold')
    asked(MAIN, TYPE.format(words='alpha'))
    until(lambda: 'alpha' in notes(key), 'the first word in the file')
    for word in ('bravo', 'charlie'):
        tap('Written')
        until(lambda: top() == 'WkshtActivity' and white(), 'the written part')
        settle(1)
        if not asked(BESIDE, 'return true;'):
            more('Typed')
        until(lambda: 'alpha' in shown(BESIDE), 'the note beside it')
        asked(BESIDE, TYPE.format(words=f' {word}'))
        until(lambda w=word: w in notes(key), 'what was typed beside it in the file')
        asked(MAIN, TYPE.format(words=f' {word}2'))
        press('back')
        until(lambda: top() == 'MainActivity', 'back')
        until(lambda w=word: f'{w}2' in notes(key), 'that in the file')
        asked(MAIN, TYPE.format(words=f' {word}3'))
        until(lambda w=word: f'{w}3' in notes(key), 'and what came after it')
    shot('two.places.turns')
    once(key, 'alpha', 'bravo ', 'bravo2', 'bravo3', 'charlie ', 'charlie2', 'charlie3')


def two_places_waits() -> None:
    """Keep what was typed in both places while neither could be written, also after a start."""
    key = side_by_side()
    with unwritable():
        for right, word in enumerate(('bravo', 'charlie', 'delta')):
            touch(right=bool(right % 2))
            type_(f' {word}')
            until(lambda w=word: w in sh(f'cat {FOLDER}/*'), 'what was typed waiting')
        end()
        assert 'bravo' not in notes(key), 'it was written after all, so this shows nothing'
    start()
    until(lambda: 'delta' in notes(key), 'the note in its file', TRY)
    once(key, 'alpha', 'bravo', 'charlie', 'delta')


TYPE = """
  const page = document.querySelector('.typed');
  page.focus();
  const end = getSelection();
  end.selectAllChildren(page.firstElementChild);
  end.collapseToEnd();
  document.execCommand('insertText', false, '{words}');
  return true;
"""
