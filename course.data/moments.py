"""Find when in the vids, and on which slides, each flashcard's answer is.

The slides are the professor's. So "Where this is" under an answer can go right there.

    python course.data/moments.py suggest <course>/lec/ch.NN [--all]     find them for each
        flashcard that has none yet (--all: for every one), and print them to be read
    python course.data/moments.py settle  <course>/lec/ch.NN <file>      write down what was
                                           decided: a line for each, "<id> vid", "<id> vid 2" (the
                                           second suggestion), "<id> slide", or "<id>" alone (none
                                           is right). "* vid" or "* slide" takes every other one
                                           that was printed; what isn't named has none
    python course.data/moments.py check                                  every moment's words are
        still said there, no vid or slides came since, and every flashcard is still the one it was
        found for
    python course.data/moments.py test                                   try it on a vid made up
        for it

A script can find where the words are said, but not whether that explains the flashcard: a wrong
place is worse than none, because it's believed. So nothing is taken by itself: an agent reads
every suggestion. Slides need an environment that has pymupdf (envs/whispervenv). A vid needs its
word times (*.transcript.words.md).

They're kept beside the flashcards, in
agent/<unit>/flashcards/course/<course>.<scope>.moments.json:

    "_from": the vids and slides that were looked through
    "<id>": { "of": a hash of the question and the answer, "vid": [its ID in the pane, the second
        it starts at, the words said there], "slide": [the file's name, its page from 1, its title]
        }

What isn't known isn't there. cards.py brings them to the pane.
"""

import contextlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from places import brief, of, some, telling, words
from where import HOME as ROOT

LONG, STEP, BEFORE = (
    45,
    6,
    2.5,
    # words in a look, how far the next one is, and how many seconds earlier it starts, so the
    # sentence isn't cut
)
LEAST = 0.62  # below this, the answer is hardly said


@lru_cache(None)
def said(file: Path) -> tuple[list[tuple[float, str]], str | None]:
    """Everything said in a vid: [[second, word], ...], and its ID in the pane."""
    out = [
        (int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]), str(m[4]))
        for m in re.finditer(
            r'^(\d+):(\d\d):(\d\d\.\d+) (\S+)',
            Path(file).read_text(encoding='utf-8'),
            re.MULTILINE,
        )
    ]
    t = Path(str(file).replace('.transcript.words.md', '.transcript.md'))
    m = re.search(
        r'youtube\.com/watch\?v=([\w-]{11})|youtu\.be/([\w-]{11})|^- Pane: (\S+)',
        t.read_text(encoding='utf-8') if t.exists() else '',
        re.MULTILINE,
    )
    return out, str(m[3] or f'vid:{m[1] or m[2]}') if m else None


@lru_cache(None)
def pages(file: Path) -> list[list[str]]:
    """Return what each page of a PDF of slides says: [title, text]."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    out: list[list[str]] = []
    for p in pymupdf.open(file):
        spans = [
            (round(s['size']), s['text'].strip())
            for b in p.get_text('dict')['blocks']
            for x in b.get('lines', [])
            for s in x['spans']
            if s['text'].strip()
        ]
        top = max((z for z, _ in spans), default=0)
        out.append(
            [brief(' '.join(t for z, t in spans if z == top), 70), ' '.join(t for _, t in spans)]
        )
    return out


class Unit:
    """A chapter or exercise: its flashcards, its vids' words, and the professor's slides."""

    def __init__(self, unit: str, root: Path | str = ROOT) -> None:
        """Read all of it from the course's files."""
        import cards  # noqa: PLC0415 - these two use each other, or few runs need it

        self.name = unit.strip('/')
        course, side, scope = self.name.split('/')
        self.at = Path(root) / course / 'agent' / side / scope
        deck = self.at / 'flashcards/course' / f'{course}.{scope}.flashcards.md'
        self.file = deck.with_name(deck.name.replace('.flashcards.md', '.moments.json'))
        self.cards = [
            cards.one(c, n, lambda x: x)
            for n, (_, its) in enumerate(cards.topics_of(deck.read_text(encoding='utf-8')))
            for c in its
        ]
        self.vids = [
            f
            for f in sorted(self.at.glob('vids/*/*.transcript.words.md'))
            if said(f)[1] is not None
        ]
        self.slides = sorted(
            p
            for p in (Path(root) / course / 'source/slides' / side / scope).glob('*/*.pdf')
            if re.search(r'\.(lecture|class\.notes)\b', p.name)
        )
        self.looks = []  # what each look holds: [kind, file, from, to, its telling words]
        for f in self.vids:
            all_ = said(f)[0]
            stems = [telling(w) for _, w in all_]
            for i in range(0, max(1, len(all_) - LONG // 2), STEP):
                self.looks.append(
                    ('vid', f, i, min(len(all_), i + LONG), set().union(*stems[i : i + LONG]))
                )
        for f in self.slides:
            for n, (_, text) in enumerate(pages(f)):
                self.looks.append(('slide', f, n, n + 1, telling(text)))
        count = Counter(w for x in self.looks for w in x[4])
        self.rare = {w: math.log(1 + len(self.looks) / k) for w, k in count.items()}

    @property
    def sources(self) -> list[str]:
        """Return the names of the files that are looked through."""
        return [f.name for f in (*self.vids, *self.slides)]

    def weigh(self, ws: set[str]) -> float:
        """Return how much these words say together: the rarer, the more."""
        return sum(self.rare.get(w, 7) for w in ws)  # a word that's never said weighs most

    def suggest(self, c: dict[str, Any], kind: str) -> list[tuple[float, list[Any], str]]:
        """Return the likeliest places, best first.

        [how sure, what's kept of it, all that's said there].
        """
        a = telling(re.sub(r'[*_]', '', c['a']))
        q = telling(re.sub(r'_{3,}', ' ', c['q'])) - a
        if not a or (
            kind == 'vid' and re.search(r'\b(letters?|numbers?) \(?[a-z0-9]\b', c['q'])
        ):  # a part of a picture isn't said
            return []
        out = []
        for k, f, i, j, own in self.looks:
            if k == kind and own & a:
                got = 0.65 * self.weigh(a & own) / self.weigh(a) + 0.35 * (
                    self.weigh(q & own) / self.weigh(q) if q else 1
                )
                out.append((got, f, i, j))
        out.sort(key=lambda x: -x[0])
        best = []
        for got, f, i, j in out:
            if got < LEAST or len(best) == 2:
                break
            if any(f == g and abs(i - m) < 2 * LONG for _, g, m, _ in best) and kind == 'vid':
                continue
            best.append((got, f, i, j))
        places: list[tuple[float, list[Any], str]] = []
        for got, f, i, j in best:
            if kind == 'vid':
                kept, there = self.moment(f, i, j, a, q)
            else:
                title, there = pages(f)[i]
                kept = [f.name, i + 1, title]
            places.append((round(got, 2), kept, there))
        return places

    def moment(self, f: Path, i: int, j: int, a: set[str], q: set[str]) -> tuple[list[Any], str]:
        """Of what's said there.

        The fewest words that have it, from the start of what comes before them.
        """
        all_, vid = said(f)
        stems = [telling(w) for _, w in all_[i:j]]

        def value(m: int, n: int) -> float:
            return self.weigh(set().union(*stems[m:n]) & a) + 0.4 * self.weigh(
                set().union(*stems[m:n]) & q
            )

        whole, k = value(0, j - i), j - i
        for far in range(3, k):
            m = max(range(k - far + 1), key=lambda m: value(m, m + far))
            if value(m, m + far) >= 0.9 * whole:
                break
        else:
            m, far = 0, k
        start = i + m
        for b in range(
            start, max(0, start - 14), -1
        ):  # back to where the sentence begins, or a pause
            if b == 0 or re.search(r'[.?!]$', all_[b - 1][1]) or all_[b][0] - all_[b - 1][0] > 1.2:
                start = b
                break
        text = ' '.join(w for _, w in all_[i + m : i + m + min(far, 12)])
        return [
            vid,
            max(0, round(all_[start][0] - (BEFORE if start == i + m else 0.6), 1)),
            text,
        ], ' '.join(w for _, w in all_[start : max(j, start + 30)])

    def had(self) -> dict[str, Any]:
        """Return what was found before."""
        return json.loads(self.file.read_text(encoding='utf-8')) if self.file.exists() else {}

    def write(self, its: dict[str, dict[str, Any]]) -> None:
        """Write down where each flashcard's answer is."""
        rows = [f'"_from": {json.dumps(self.sources)}'] + [
            f'{json.dumps(c["id"])}: {json.dumps(its[c["id"]], ensure_ascii=False)}'
            for c in self.cards
            if c['id'] in its
        ]
        text = '{\n' + ',\n'.join(rows) + '\n}\n'
        if not self.file.exists() or self.file.read_text(encoding='utf-8') != text:
            self.file.write_text(text, encoding='utf-8', newline='\n')

    def left(self, every: bool = False) -> list[dict[str, Any]]:
        """Return the flashcards still to look for."""
        had = self.had()
        return [
            c
            for c in self.cards
            if every or had.get('_from') != self.sources or had.get(c['id'], {}).get('of') != of(c)
        ]


def clock(s: str | float) -> str:
    """Return seconds as m:ss."""
    return f'{int(s) // 60}:{int(s) % 60:02}'


def suggest(unit: str, every: bool = False, root: Path | str = ROOT) -> None:
    """List the likeliest places of each flashcard that has none yet."""
    u, n, nothing = Unit(unit, root), 0, 0
    if not u.sources:
        print(f'{unit}: no vid with word times, and no slides')
        return
    for c in u.left(every):
        got = [(kind, u.suggest(c, kind)) for kind in ('vid', 'slide')]
        if not any(x for _, x in got):
            nothing += 1
            continue
        n += 1
        print(
            f'{c["id"]} | {brief(re.sub("[*]", "", c["q"]), 110)} | '
            f'{brief(re.sub("[*]", "", c["a"]), 110)}'
        )
        for kind, its in got:
            for k, (sure, keep, all_) in enumerate(
                its if its and its[0][0] < 0.88 else its[:1], 1
            ):
                print(
                    f'  {kind} {k}: {sure} '
                    f'{clock(keep[1]) if kind == "vid" else f"p{keep[1]} {keep[2]}:"} '
                    f'{brief(all_, 170 if k == 1 else 90)}'
                )
    print(f'{unit}: {n} to read, {nothing} that nothing says')


def settle(unit: str, file: Path | str, root: Path | str = ROOT, every: bool = False) -> None:
    """Take the places picked by hand, or none for the rest."""
    u = Unit(unit, root)
    told, rest = {}, set()
    for line in Path(file).read_text(encoding='utf-8').splitlines():
        i, *its = line.split() or ['']
        picks: dict[str, int] = {}
        last = ''
        for x in its:
            if x in ('vid', 'slide'):
                last = x
                picks[x] = 1
            else:
                picks[last] = int(x)
        if i == '*':
            rest = set(picks)
        elif i:
            told[i] = picks
    unknown = set(told) - {c['id'] for c in u.cards}
    if unknown:
        sys.exit(f'{unit}: no such flashcard: {", ".join(sorted(unknown))}')
    had, left = (
        {k: v for k, v in u.had().items() if k != '_from'},
        {c['id'] for c in u.left(every)},
    )
    for c in u.cards:
        if c['id'] not in left and c['id'] not in told:
            continue
        had[c['id']] = {'of': of(c)}
        for kind, n in told.get(c['id'], dict.fromkeys(rest, 1)).items():
            got = u.suggest(c, kind)
            if len(got) >= n:
                had[c['id']][kind] = got[n - 1][1]
    u.write({c['id']: had[c['id']] for c in u.cards if c['id'] in had})
    print(
        f'{unit}: {sum("vid" in v for v in had.values())} moments in vids, '
        f'{sum("slide" in v for v in had.values())} slides, of {len(u.cards)} flashcards'
    )


def check(root: Path | str = ROOT) -> list[str]:
    """What's wrong, a line for each chapter or exercise. Nothing when all is well."""
    wrong = []
    for deck in sorted(Path(root).glob('*/agent/*/*/flashcards/course/*.flashcards.md')):
        course, _, side, scope = deck.relative_to(root).parts[:4]
        if course.startswith('_'):
            continue
        u = Unit(f'{course}/{side}/{scope}', root)
        had, new, moved = u.had(), [], []
        if not had and not u.sources:
            continue
        if had.get('_from', []) != u.sources:
            wrong.append(f'{u.name}: a vid or slides came since, or left: moments.py suggest')
            continue
        by = {said(f)[1]: said(f)[0] for f in u.vids}
        for c in u.cards:
            s = had.get(c['id'])
            if not s or s['of'] != of(c):
                new.append(c['id'])
            elif 'vid' in s:
                vid, at, text = s['vid']
                there, want = (
                    Counter(
                        words(' '.join(w for t, w in by.get(vid, []) if at - 3 <= t <= at + 40))
                    ),
                    Counter(words(text)),
                )
                if sum((want & there).values()) < 0.8 * sum(want.values()):
                    moved.append(c['id'])
        for ids, what in (
            (new, 'have not been looked for yet, or were reworded: moments.py suggest'),
            (moved, "'s words aren't said there: moments.py suggest --all"),
        ):
            if ids:
                wrong.append(f'{u.name}: {some(ids)} {what}')
    return wrong


def test() -> None:
    """Check this script on made-up cases."""
    with tempfile.TemporaryDirectory() as d:
        at = Path(d) / 'test.1/agent/lec/ch.01'
        (at / 'flashcards/course').mkdir(parents=True)
        (at / 'vids/extracurricular.x').mkdir(parents=True)
        deck, stem = (
            at / 'flashcards/course/test.1.ch.01.flashcards.md',
            at / 'vids/extracurricular.x/test.1.ch.01.extracurricular.x',
        )
        text = (
            '## 01 One\n\n### SA-01\nQ: What does the zorble gland secrete?\nA: '
            '**Blinkin**, which slows the heartbeat\n\n### SA-02\nQ: What is a quasar?\n'
            'A: A bright **galaxy**\n'
        )
        deck.write_text(text, encoding='utf-8')
        talk = (
            'Welcome back to all of you. ' * 30
            + (
                'So remember this one now. The zorble gland will secrete blinkin and '
                'that slows down the heartbeat at night. '
            )
            + 'Next we look at rivers and mills. ' * 30
        )

        def times(s: str) -> str:
            return ''.join(
                f'{int(t // 3600)}:{int(t // 60 % 60):02}:{t % 60:05.2f} {w}\n'
                for t, w in ((n * 0.4, w) for n, w in enumerate(s.split()))
            )

        words_ = Path(f'{stem}.transcript.words.md')
        words_.write_text('# Word times\n\n' + times(talk), encoding='utf-8')
        Path(f'{stem}.transcript.md').write_text(
            '- Video: <https://www.youtube.com/watch?v=abcdefghijk>\n', encoding='utf-8'
        )
        file, unit, out = Path(d) / 'how.txt', 'test.1/lec/ch.01', io.StringIO()
        file.write_text('* vid\n', encoding='utf-8')
        with contextlib.redirect_stdout(out):
            assert len(check(d)) == 1, 'nothing was looked for yet'
            suggest(unit, root=d)
            settle(unit, file, root=d)
        got = json.loads(deck.with_name('test.1.ch.01.moments.json').read_text(encoding='utf-8'))
        begins = (30 * 6 + 5) * 0.4  # where "The zorble" is said
        vid, second, quote = got['SA-01']['vid']
        assert (
            vid == 'vid:abcdefghijk'
            and begins - 3 <= second <= begins + 0.1
            and 'blinkin' in quote
        ), got['SA-01']
        assert 'vid' not in got['SA-02'] and check(d) == [], (got, check(d))
        assert 'SA-01 |' in out.getvalue() and 'SA-02' not in out.getvalue(), (
            'what nothing says is not asked about'
        )
        deck.write_text(text.replace('bright', 'far, bright'), encoding='utf-8')
        assert 'SA-02' in check(d)[0] and 'SA-01' not in check(d)[0], check(d)
        deck.write_text(text, encoding='utf-8')
        words_.write_text(
            '# Word times\n\n' + times('Now something else is said here. ' * 60), encoding='utf-8'
        )
        said.cache_clear()
        assert 'SA-01' in check(d)[0], 'its words are not said there'
        words_.rename(words_.with_name('test.1.ch.01.extracurricular.y.transcript.words.md'))
        said.cache_clear()
        assert 'came since' in check(d)[0]
        with contextlib.redirect_stdout(out):
            file.write_text('SA-01\n', encoding='utf-8')
            settle(unit, file, root=d)
    test_slides_and_picks()
    print('moments.py: all right')


def test_slides_and_picks() -> None:
    """Check slides, a choice made by hand, and what the command says."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with tempfile.TemporaryDirectory() as d:
        c = Path(d) / 'test.1'
        at, slides = c / 'agent/lec/ch.01', c / 'source/slides/lec/ch.01/professor'
        for x in (at / 'flashcards/course', at / 'vids/extracurricular.x', slides):
            x.mkdir(parents=True)
        (at / 'flashcards/course/test.1.ch.01.flashcards.md').write_text(
            '## 01 One\n\n### SA-01\nQ: What does the zorble gland secrete?\nA: **Blinkin**\n\n'
            '### SA-02\nQ: The zorble gland is which letter a?\nA: **Blinkin**\n',
            encoding='utf-8',
        )
        pdf = pymupdf.open()
        for title, body in (
            ('Rivers and mills', 'Barley grows on both banks.'),
            ('The zorble gland', 'It secretes blinkin at night.'),
        ):
            page = pdf.new_page()
            page.insert_text((72, 80), title, fontsize=28)
            page.insert_text((72, 200), body, fontsize=12)
        pdf.save(slides / 'test.1.ch.01.professor.lecture.pdf')
        pdf.close()
        stem = at / 'vids/extracurricular.x/test.1.ch.01.extracurricular.x'
        talk = (
            'Welcome back to all of you. ' * 20
            + 'The zorble gland will secrete blinkin. '
            + 'Next we look at rivers and mills. ' * 40
            + 'Once more, the zorble gland secretes blinkin. '
        ).split()
        Path(f'{stem}.transcript.words.md').write_text(
            '# Word times\n\n'
            + ''.join(
                f'0:{int(n * 0.5 // 60):02}:{n * 0.5 % 60:05.2f} {w}\n' for n, w in enumerate(talk)
            ),
            encoding='utf-8',
        )
        Path(f'{stem}.transcript.md').write_text(
            '- Video: <https://youtu.be/abcdefghijk>\n', encoding='utf-8'
        )
        unit, file = 'test.1/lec/ch.01', Path(d) / 'how.txt'
        kept = at / 'flashcards/course/test.1.ch.01.moments.json'

        def say(*args: str) -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                [sys.executable, __file__, *args],
                env={**os.environ, 'STUDY_PANE_COURSES': d},
                capture_output=True,
                text=True,
                encoding='utf-8',
                check=False,
            )

        def settled(picks: str) -> dict[str, Any]:
            file.write_text(picks, encoding='utf-8')
            done = say('settle', unit, str(file))
            assert done.returncode == 0, done.stderr
            return json.loads(kept.read_text(encoding='utf-8'))

        assert say('check').returncode == 1, 'nothing was looked for yet'
        assert 'slide 1:' in say('suggest', unit).stdout
        first = settled('* vid slide\n')
        # the slide that says it, by its own title
        assert first['SA-01']['slide'] == [
            'test.1.ch.01.professor.lecture.pdf',
            2,
            'The zorble gland',
        ], first
        # a part of a picture isn't said in a vid
        assert 'vid' not in first['SA-02'] and first['SA-02']['slide'][1] == 2, first
        assert say('check').returncode == 0, say('check').stdout
        # the other place is taken when it's asked for, and the rest stays
        other = settled('SA-01 vid 2\n\n')
        assert abs(other['SA-01']['vid'][1] - first['SA-01']['vid'][1]) > 60, (first, other)
        assert other['SA-02'] == first['SA-02'], other
        file.write_text('SA-09\n', encoding='utf-8')
        assert 'no such flashcard: SA-09' in say('settle', unit, str(file)).stderr
        # a course that's put away, and one with nothing to look through, are left out
        for name in ('_old', 'test.2'):
            deck = Path(d) / name / 'agent/lec/ch.01/flashcards/course'
            deck.mkdir(parents=True)
            (deck / f'{name}.ch.01.flashcards.md').write_text(
                '## 01 One\n\n### SA-01\nQ: Why?\nA: **So**\n', encoding='utf-8'
            )
        put_away = Path(d) / '_old/source/slides/lec/ch.01/professor'
        put_away.mkdir(parents=True)
        shutil.copy(slides / 'test.1.ch.01.professor.lecture.pdf', put_away)
        assert say('check').returncode == 0, say('check').stdout
        assert 'no vid with word times' in say('suggest', 'test.2/lec/ch.01').stdout
        assert 'moments.py suggest' in say('no such command').stderr


def main() -> None:
    """Do what the command line asks for."""
    how, *rest = sys.argv[1:] or ['check']
    every = '--all' in rest
    rest = [r for r in rest if r != '--all']
    if how == 'suggest':
        suggest(rest[0], every)
    elif how == 'settle':
        settle(*rest, every=every)
    elif how == 'check':
        wrong = check()
        print('\n'.join(wrong) or "Every flashcard's moment in the vids is where it says.")
        sys.exit(bool(wrong))
    elif how == 'test':
        test()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
