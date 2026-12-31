"""Where in the book each flashcard's answer is, so "Open the book" can mark the very spot.

    python course.data/places.py suggest <course>/lec/ch.NN [--all]     find a spot for each
        flashcard that has none yet (--all: for every one), and print them to be read
    python course.data/places.py settle  <course>/lec/ch.NN <file>      write down what was
                                          decided: a line for each, "<id> yes", "<id> 2" (the
                                          second suggestion), "<id> 1+2" (both, on one page), or "*
                                          yes" (every other one that was printed; last), or "<id>
                                          none <why>"
    python course.data/places.py check                                  every spot's words are
        still there, and every flashcard is still the one it was found for
    python course.data/places.py test                                   try it on a page made up
        for it

Run it with an environment that has pymupdf (envs/whispervenv). A script can find where the words
are, but not whether that passage explains the flashcard: a wrong spot is worse than none, because
it's believed. So a suggestion is only taken by itself when the answer is there word for word and
nowhere else (a row of a table, a definition). Every other one is read first, by an agent, and
settled.

They're kept beside the flashcards, in agent/<unit>/flashcards/course/<course>.<scope>.places.json,
one line for each:

    "<id>": { "of": a hash of the question and the answer, "page": the page of the book's chapter
        in its PDF, from 1, "at": [[left, top, right, bottom], ...], "words": what is there }
    "<id>": { "of": ..., "none": why there is none }

"at" is in parts of the page as it shows, 0 to 1: a book's pages can have a wider hidden edge.
cards.py brings them to the pane.
"""

import contextlib
import hashlib
import io
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from collections import Counter
from functools import cached_property, lru_cache
from pathlib import Path
from typing import Any, NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/common'))
import where
from where import HOME as ROOT
from where import sure

SMALL = {
    'a',
    'an',
    'the',
    'of',
    'to',
    'in',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'and',
    'or',
    'not',
    'that',
    'this',
    'these',
    'those',
    'it',
    'its',
    'by',
    'for',
    'with',
    'from',
    'as',
    'at',
    'on',
    'which',
    'what',
    'how',
    'why',
    'who',
    'when',
    'where',
    'do',
    'does',
    'did',
    'can',
    'may',
    'would',
    'will',
    'has',
    'have',
    'had',
    'each',
    'into',
    'than',
    'then',
    'if',
    'they',
    'their',
    'them',
    'there',
    'also',
    'only',
    'one',
    'two',
    'three',
    'four',
    'five',
    'name',
    'define',
    'identify',
    'describe',
    'list',
    'following',
    'between',
    'called',
    'because',
    'during',
    'through',
    'most',
    'more',
    'other',
    'both',
    'all',
    'any',
    'such',
    'some',
}


def words(text: str) -> list[str]:
    """Return a text's words, in small letters and without accents."""
    text = unicodedata.normalize('NFKD', text.replace('\u00ad', '')).lower()
    return list(re.findall(r'[a-z0-9]+', re.sub(r'[\u0300-\u036f\u2070-\u209f]', '', text)))


def stem(w: str) -> str:
    """Return a word without its ending."""
    for end in (
        'ization',
        'ations',
        'ation',
        'ings',
        'ing',
        'ies',
        'ied',
        'es',
        'ed',
        's',
        'ly',
        'e',
    ):
        if w.endswith(end) and len(w) - len(end) > 3:
            return w[: -len(end)]
    return w


def telling(text: str) -> set[str]:
    """Return the words of a text that say something, without their endings."""
    return {stem(w) for w in words(text) if w not in SMALL and (len(w) > 1 or w.isdigit())}


def of(c: dict[str, Any]) -> str:
    """Return a hash of a flashcard's text, which says whether it was reworded."""
    return hashlib.sha256(f'{c["q"]}\n{c["a"]}\n{c.get("o", "")}'.encode()).hexdigest()[:10]


class Line(NamedTuple):
    """A line of a book's page: where it is, its text, and the words in it that are bold."""

    box: tuple[float, float, float, float]
    text: str
    bold: str


class Guess(NamedTuple):
    """A spot that can say a flashcard's answer."""

    sure: float
    bits: list['Bit']
    exact: bool  # the answer is there word for word
    fits: bool
    cell: bool  # a table's cell that is the answer
    most: bool  # nearly all of a longer answer is there
    take: bool = False  # it can be taken as it is, or else has to be read first


class Bit:
    """A paragraph, a cell of a table, or a label.

    Lines right under each other that start at the same place.
    """

    def __init__(self, page: int, line: Line) -> None:
        """Start a paragraph with its first line."""
        self.page, self.lines = page, [line]

    def takes(self, line: Line) -> bool:
        """Say whether a line belongs to this paragraph too."""
        b, t = self.lines[-1].box, line.box
        high = b[3] - b[1]
        return (
            abs(t[0] - self.lines[0].box[0]) < 14
            and -3 < t[1] - b[3] < 0.22 * high
            and abs((t[3] - t[1]) - high) < 2.5
            and t[2] > b[0]
        )

    @property
    def text(self) -> str:
        """Return its words, with the ones cut at a line's end put together."""
        return joined(self.lines)

    @property
    def bold(self) -> str:
        """Return the words in it that are bold."""
        return ' '.join(x.bold.strip() for x in self.lines)

    @property
    def box(self) -> tuple[float, float, float, float]:
        """Return the rectangle around all its lines."""
        return (
            min(x.box[0] for x in self.lines),
            min(x.box[1] for x in self.lines),
            max(x.box[2] for x in self.lines),
            max(x.box[3] for x in self.lines),
        )


def joined(lines: list[Line]) -> str:
    """Return the text of these lines, with the words cut at a line's end put together."""
    return re.sub(r'(\w)- (?=[a-z])', r'\1', ' '.join(x.text.strip() for x in lines))


@lru_cache(None)
def book(file: str) -> tuple[list[tuple[float, float]], list[Bit]]:
    """Its pages' size, and the bits on them."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    d = pymupdf.open(file)
    size: list[tuple[float, float]] = []
    bits: list[Bit] = []
    for n, p in enumerate(d.pages()):
        size.append((p.rect.width, p.rect.height))
        lines: list[Line] = []
        for b in p.get_text('dict')['blocks']:
            for x in b.get('lines', []):
                t = ''.join(s['text'] for s in x['spans'])
                if t.strip() and abs(x['dir'][0]) > 0.9:
                    lines.append(
                        Line(
                            tuple(x['bbox']),
                            t,
                            ' '.join(
                                s['text']
                                for s in x['spans']
                                if s['flags'] & 16 or re.search('Bold|Black|Heavy|Semi', s['font'])
                            ),
                        )
                    )
        # parts of one line that touch: a word in bold is a line of its own in some books
        whole: list[Line] = []
        for x in lines:
            y = whole[-1] if whole else None
            if y is None or abs(y.box[3] - x.box[3]) >= 4 or not -1 < x.box[0] - y.box[2] < 5:
                whole.append(x)
                continue
            box = y.box[0], min(y.box[1], x.box[1]), x.box[2], max(y.box[3], x.box[3])
            whole[-1] = Line(box, y.text + x.text, f'{y.bold} {x.bold}')
        its: list[Bit] = []
        for x in whole:
            to = next((b for b in reversed(its[-12:]) if b.takes(x)), None)
            if to is not None:
                to.lines.append(x)
            else:
                its.append(Bit(n + 1, x))
        bits += its
    return size, bits


def row(bits: list[Bit], b: Bit) -> list[Bit]:
    """Return what is beside a cell, at its height: the table's row."""
    x = b.box
    return [o for o in bits if o.page == b.page and o is not b and abs(o.box[1] - x[1]) < 4]


class Chapter:
    """A chapter or exercise: its flashcards, and its book's pages."""

    def __init__(self, unit: str, root: Path | str = ROOT) -> None:
        """Read the flashcards, and find the book."""
        import cards  # noqa: PLC0415 - these two use each other, or few runs need it

        self.course, self.side, self.name = unit.strip('/').split('/')
        self.at = Path(root) / self.course / 'agent' / self.side / self.name
        deck = self.at / 'flashcards/course' / f'{self.course}.{self.name}.flashcards.md'
        self.file = deck.with_name(deck.name.replace('.flashcards.md', '.places.json'))
        info = json.loads(
            sure(where.its(Path(root) / self.course, 'course.json')).read_text(encoding='utf-8')
        )
        self.book = next(
            p
            for p in sorted(
                (Path(root) / self.course / 'source/reading').glob(f'*/chapters/{self.name}.*.pdf')
            )
            if p.parts[-3] not in info.get('other_books', {})
        )
        topics = cards.topics_of(deck.read_text(encoding='utf-8'))
        sections = cards.where((self.at / 'readme.md').read_text(encoding='utf-8'))
        self.cards = [
            {**cards.one(c, n, lambda x: x), 'topic': name}
            for n, (name, its) in enumerate(topics)
            for c in its
        ]
        readme = (self.book.parents[1] / 'readme.md').read_text(encoding='utf-8')
        self.rows = {}  # a section's pages, printed and in the PDF
        part = next(
            p
            for p in re.split(r'^## ', readme, flags=re.MULTILINE)
            if p.startswith(f'{self.name}: ')
        )
        for m in re.finditer(
            r'^\| *([^|]+?) *\| *[^|]+\| *(\d+)(?:-(\d+))? *\| *(\d+)(?:-(\d+))? *\|',
            part,
            re.MULTILINE,
        ):
            self.rows[m[1]] = [int(m[k] or m[k - 1]) for k in (2, 3, 4, 5)]
        first = next(iter(self.rows.values()))
        self.off = first[2] - first[0]  # from a printed page to the PDF's
        self.sections = {
            name: {
                p
                for s, r in self.rows.items()
                if re.search(rf'(?<![\w-]){re.escape(s)}(?![\w-])', sections.get(name, ''))
                for p in range(r[2], r[3] + 1)
            }
            for name, _ in topics
        }

    @cached_property
    def asked(self) -> set[Any]:
        """The pages of its questions, and what else is at its end."""
        size, bits = book(str(self.book))
        return set(
            range(
                min(
                    [
                        b.page
                        for b in bits
                        if re.search(
                            'Questions for Review|Reviewing Facts and Terms', b.text, re.IGNORECASE
                        )
                    ]
                    or [len(size) + 1]
                ),
                len(size) + 1,
            )
        )

    def pages(self, c: dict[str, Any]) -> tuple[set[int], bool]:
        """Return the PDF's pages its source names.

        And whether they are where the answer is, not only the question.
        """
        s = c['s']
        ans = re.search(r'answers?\b(.*)', s)
        size = len(book(str(self.book))[0])

        def find(t: str) -> set[int]:
            return {
                p + self.off
                for a, b in re.findall(r'pp?\. (\d+)(?:-(\d+))?', t)
                for p in range(int(a), int(b or a) + 1)
                if 0 < p + self.off <= size
            }

        own = find(str(ans[1])) if ans else find('')
        if own != set():
            return own, True
        asks = r'Checkpoint|Question|choice|Matching|blanks|Visualize|Mapping|false|Wrap-Up'
        return find(s), not ans and not re.search(asks, s)

    def suggest(self, c: dict[str, Any]) -> list[Guess]:
        """Return the likeliest spots, best first."""
        size, bits = book(str(self.book))
        said, there = self.pages(c)
        plain = re.sub(r'[*_]', '', c['a'])
        a, q = telling(plain), telling(c['q'])
        rare = self.rare

        def weigh(ws: set[str]) -> float:
            return sum(rare.get(w, 0) for w in ws)

        full_a, full = weigh(a) or 1, weigh(a | q) or 1
        pages = (
            said
            if there
            else (self.sections.get(c['topic']) or set(range(1, len(size) + 1))) - self.asked
        )
        out: list[Guess] = []
        flat, asks = ' '.join(words(plain)), words(c['q'])
        for b in bits:
            if b.page not in pages:
                continue
            t = b.text
            own = telling(t)
            if not own & (a | q):
                continue
            exact = len(flat) > 3 and f' {flat} ' in f' {" ".join(words(t))} '
            beside = row(bits, b) if there else []
            all_ = own.union(*(telling(o.text) for o in beside)) if beside else own
            term = (
                exact
                and (
                    f' {flat} ' in f' {" ".join(words(b.bold))} '
                    or f' {flat}s ' in f' {" ".join(words(b.bold))} '
                )
                and len(own) > 6
                and not re.match(r'^(Figure|Table)', t)
            )  # where the book says what it is
            got = 0.62 * weigh(a & own) / full_a + 0.38 * weigh((a | q) & all_) / full
            if exact:
                got += 0.25
            if term:
                got += 0.2
            if '?' in t[-3:] or re.search(
                r'^\(?[a-e1-9]\)|^[A-Oa-e]\. |^_+|^\d+\.\s*[A-Z]|Learning '
                r'Outcome|\b([Dd]escribe|[Cc]ompare|[Ee]xplain|[Ii]dentify|[Ll]ist|'
                r'[Dd]iscuss|[Dd]efine) (the|and|how|what|each|a|two|three|four|five)\b',
                t,
            ):  # a question, not what explains it
                got -= 0.3
            if any(
                f' {" ".join(asks[i : i + 6])} ' in f' {" ".join(words(t))} '
                for i in range(len(asks) - 5)
            ):  # it is the question
                got -= 0.6
            if len(own) < 3 and not there:
                got -= 0.25
            got -= min(0.15, len(own) / 900)
            who = [o for o in beside if telling(o.text) & q] if beside else []
            cell = (
                there and bool(who) and flat == ' '.join(words(t))
            )  # a table's cell that is the answer, in the row the question is about
            if there and who and re.search('Table', c['s']):
                got += 0.12
            if cell:
                got += 0.15
            label = (
                re.match(r'(Name|On) the .*\b(letter|structure|gland|tissue|membrane)\b', c['q'])
                and exact
                and got > 1
                and len(own) > 5
            )
            most = bool(label) or (
                len(a) >= 4
                and got >= 0.62
                and weigh(a & own) > 0.7 * full_a
                and b.page not in self.asked
            )  # nearly all of a longer answer
            out.append(
                Guess(
                    round(got, 3),
                    [b, *who[:1]] if who else [b],
                    exact,
                    (bool(weigh(q & all_) > 0.45 * (weigh(q) or 1)) and (len(a) > 2 or bool(who)))
                    or bool(term),
                    cell,
                    most,
                )
            )
        out.sort(key=lambda x: -x.sure)
        if out:  # to be taken as it is, or to be read first
            best = out[0]
            alone = not any(x.exact and x.fits and best.sure - x.sure < 0.12 for x in out[1:])
            take = best.cell or best.most or (best.exact and best.fits and there and alone)
            out[0] = best._replace(take=take)
        return out[:4]

    @cached_property
    def rare(self) -> Counter[str]:
        """Return how rare each word of the book is."""
        n = Counter(w for b in book(str(self.book))[1] for w in telling(b.text))
        total = len(book(str(self.book))[1])
        return Counter({w: math.log(1 + total / k) for w, k in n.items()})

    def spot(self, bits: list[Bit], c: dict[str, Any]) -> dict[str, Any]:
        """Return what is kept: the lines that say it.

        Of a long paragraph only the sentences that do.
        """
        size, _ = book(str(self.book))
        page, boxes = bits[0].page, []
        w, h = size[page - 1]
        for b in bits:
            boxes.extend(
                [
                    round(max(0, min(1, v / k)), 4)
                    for v, k in zip(
                        (x[0] - 2, x[1] - 1, x[2] + 2, x[3] + 1), (w, h, w, h), strict=False
                    )
                ]
                for x in (line.box for line in self.sentences(b, c))
            )
        return {
            'of': of(c),
            'page': page,
            'at': boxes,
            'words': ' / '.join(
                ' '.join(x.text.strip() for x in self.sentences(b, c)) for b in bits
            )[:400],
        }

    def sentences(self, b: Bit, c: dict[str, Any]) -> list[Line]:
        """Return the sentences of a long paragraph that say the answer."""
        want, rare = telling(c['a'] + ' ' + c['q']), self.rare
        flat = ' '.join(words(re.sub(r'[*_]', '', c['a'])))

        def say(i: int, j: int) -> str:
            return ' '.join(words(joined(b.lines[i:j])))

        def value(i: int, j: int) -> float:
            return sum(rare.get(w, 0) for w in telling(joined(b.lines[i:j])) & want)

        whole, n = value(0, len(b.lines)) or 1, len(b.lines)
        for far in range(1, n):  # the fewest lines that say it
            fits = [
                i
                for i in range(n - far + 1)
                if value(i, i + far) >= (0.97 if n < 6 else 0.8) * whole
                and (flat not in say(0, n) or flat in say(i, i + far))
            ]
            if fits:
                i = max(fits, key=lambda i: value(i, i + far))
                return b.lines[i : i + far]
        return b.lines

    def had(self) -> dict[str, dict[str, Any]]:
        """Return what was found before."""
        its: dict[str, dict[str, Any]] = {}
        if self.file.exists():
            its.update(json.loads(self.file.read_text(encoding='utf-8')))
        return its

    def write(self, places: dict[str, dict[str, Any]]) -> None:
        """Write down where each flashcard's spot is, one on a line."""
        order = [c['id'] for c in self.cards if c['id'] in places]
        text = (
            '{\n'
            + ',\n'.join(
                f'{json.dumps(i)}: {json.dumps(places[i], ensure_ascii=False)}' for i in order
            )
            + '\n}\n'
        )
        if not self.file.exists() or self.file.read_text(encoding='utf-8') != text:
            self.file.write_text(text, encoding='utf-8', newline='\n')


def some(ids: list[str], most: int = 8) -> str:
    """Return the first few of these, and how many more there are."""
    more = f' and {len(ids) - most} more' if len(ids) > most else ''
    return ', '.join(ids[:most]) + more


def brief(text: str, n: int) -> str:
    """Return a text on one line, cut to n characters."""
    text = ' '.join(text.split())
    return text if len(text) <= n else text[: n - 1] + '…'


def suggest(unit: str, every: bool = False, root: Path | str = ROOT) -> None:
    """List the likeliest spots of each flashcard, and take the plain ones."""
    ch = Chapter(unit, root)
    had, took = ch.had(), 0
    now: dict[str, dict[str, Any]] = {}
    for c in ch.cards:
        old = had.get(c['id'])
        if old is not None and old['of'] == of(c) and not every:
            now[c['id']] = old
            continue
        got = ch.suggest(c)
        if got and got[0].take:
            now[c['id']] = ch.spot(got[0].bits, c)
            took += 1
            continue
        if not got or got[0].sure < 0.34:  # hardly any of its words are together anywhere
            now[c['id']] = {'of': of(c), 'none': 'no passage says it in one place'}
            continue
        print(f'{c["id"]} | {brief(c["q"], 90)} | {brief(re.sub("[*]", "", c["a"]), 90)}')
        for n, x in enumerate(got[:2], 1):
            s = ch.spot(x.bits, c)
            print(f'   {n}: {x.sure} p{s["page"]} {brief(s["words"], 150 if n == 1 else 90)}')
    ch.write(now)
    print(
        f'{unit}: {took} taken because the words are there and nowhere else, '
        f'{len(now) - took} had one or have none, {len(ch.cards) - len(now)} to read'
    )


def settle(unit: str, file: Path | str, root: Path | str = ROOT) -> None:
    """Take the places picked by hand, or none for the rest."""
    ch = Chapter(unit, root)
    had, by = ch.had(), {c['id']: c for c in ch.cards}
    for line in Path(file).read_text(encoding='utf-8').splitlines():
        if not line.strip():
            continue
        i, how, *why = line.split(None, 2)
        if i == '*':  # every other one that was printed
            for c in ch.cards:
                if c['id'] not in had:
                    had[c['id']] = ch.spot(ch.suggest(c)[0].bits, c)
            continue
        c = by[i]
        if how == 'none':
            had[i] = {'of': of(c), 'none': why[0]}
        else:
            got = ch.suggest(c)
            its = [got[int(n) - 1].bits for n in ('1' if how == 'yes' else how).split('+')]
            had[i] = ch.spot(
                list(dict.fromkeys(b for bits in its for b in bits if b.page == its[0][0].page)), c
            )
    ch.write(had)
    print(
        f'{unit}: {sum("at" in v for v in had.values())} spots, '
        f'{sum("none" in v for v in had.values())} without one, {len(ch.cards) - len(had)} '
        'not looked at'
    )


def check(root: Path | str = ROOT) -> list[str]:
    """What's wrong, a line for each chapter or exercise. Nothing when all is well."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    wrong = []
    for deck in sorted(Path(root).glob('*/agent/*/*/flashcards/course/*.flashcards.md')):
        course, _, side, name = deck.relative_to(root).parts[:4]
        if course.startswith('_'):
            continue
        ch, new, moved = Chapter(f'{course}/{side}/{name}', root), [], []
        had, d = ch.had(), pymupdf.open(str(ch.book))
        for c in ch.cards:
            s = had.get(c['id'])
            if s is None or s['of'] != of(c):
                new.append(c['id'])
            elif 'at' in s:
                w, h = d[s['page'] - 1].rect.br if s['page'] <= len(d) else (0, 0)
                there = (
                    Counter(
                        x
                        for b in s['at']
                        for x in words(
                            d[s['page'] - 1].get_text(
                                clip=(b[0] * w, b[1] * h, b[2] * w, b[3] * h)
                            )
                        )
                    )
                    if w
                    else Counter()
                )
                want = Counter(words(s['words']))
                if sum((want & there).values()) < 0.8 * sum(want.values()):
                    moved.append(c['id'])
        gone = sorted(set(had) - {c['id'] for c in ch.cards})
        for ids, what in (
            (new, 'have no spot looked for yet, or were reworded: places.py suggest'),
            (moved, "'s spot isn't where it says"),
            (gone, 'are no flashcards now'),
        ):
            if ids:
                wrong.append(f'{ch.course}/{ch.side}/{ch.name}: {some(ids)} {what}')
    return wrong


def test() -> None:
    """Check this script on made-up cases."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        c = Path(d) / 'test.1'
        cards_, chapters = (
            c / 'agent/lec/ch.01/flashcards/course',
            c / 'source/reading/test/chapters',
        )
        for x in (cards_, chapters, c / '.claude'):
            x.mkdir(parents=True)
        (c / 'agent/course').mkdir(parents=True)
        (c / 'agent/course/course.json').write_text('{}', encoding='utf-8')
        (c / 'agent/lec/ch.01/readme.md').write_text(
            '## Topics\n\n| Topic | Book sections | Covers |\n|---|---|---|\n| 01 One | 1-1 '
            '| x |\n',
            encoding='utf-8',
        )
        (chapters.parent / 'readme.md').write_text(
            '## ch.01: One\n\n| Section | Title | Pages | PDF pages |\n|---|---|---|---|\n| '
            '1-1 | All | 10-11 | 1-2 |\n',
            encoding='utf-8',
        )
        pdf = pymupdf.open()
        pdf.new_page(width=612, height=792)
        pdf.new_page(width=612, height=792)
        a, b = pdf[0], pdf[1]
        for n, t in enumerate(
            [
                'The river runs past the old mill in spring.',
                'Farmers grow barley on both of its banks.',
            ]
        ):
            a.insert_text((72, 100 + 13 * n), t)
        for n, t in enumerate(
            [
                'The zorble gland secretes blinkin, a juice',
                'that slows the heartbeat during deep sleep.',
            ]
        ):
            b.insert_text((72, 300 + 13 * n), t)
        a.set_mediabox((-20, -20, 632, 812))  # a wider edge than what shows, as some books have
        a.set_cropbox(pymupdf.Rect(0, 0, 612, 792))
        pdf.save(chapters / 'ch.01.one.pdf')
        pdf.close()
        deck = cards_ / 'test.1.ch.01.flashcards.md'
        text = (
            '## 01 One\n\n### SA-01\nQ: What does blinkin do, and what secretes it?\nA: The '
            '**zorble gland** secretes it, and it slows the heartbeat during sleep\nSource: '
            'Test 1e, Checkpoint 1, p. 10\n\n'
            '### SA-02\nQ: What is a quasar?\nA: A bright **galaxy**\nSource: General\n'
        )
        deck.write_text(text, encoding='utf-8')
        said, unit, file = io.StringIO(), 'test.1/lec/ch.01', Path(d) / 'how.txt'
        file.write_text('* yes\n', encoding='utf-8')
        with contextlib.redirect_stdout(said):
            assert len(check(d)) == 1, 'two without a spot'
            suggest(unit, root=d)
            settle(unit, file, root=d)
        got = json.loads((cards_ / 'test.1.ch.01.places.json').read_text(encoding='utf-8'))
        s = got['SA-01']
        assert s['page'] == 2 and len(s['at']) == 2 and 'zorble gland' in s['words'], s
        assert abs(s['at'][0][0] - 70 / 612) < 0.005 and 280 / 792 < s['at'][0][1] < 300 / 792, s
        assert 'none' in got['SA-02'] and check(d) == [], (got, check(d))
        deck.write_text(
            text.replace('deep sleep', 'sleep').replace(
                'What is a quasar', 'Say what a quasar is'
            ),
            encoding='utf-8',
        )
        assert 'SA-02' in check(d)[0] and 'SA-01' not in check(d)[0], check(d)
        deck.write_text(text, encoding='utf-8')
        s['at'] = [[0.1, 0.1, 0.5, 0.12]]
        (cards_ / 'test.1.ch.01.places.json').write_text(json.dumps(got), encoding='utf-8')
        assert 'SA-01' in check(d)[0], 'its words are somewhere else'
        book.cache_clear()
    test_choosing()
    print('places.py: all right')


def made_up_book(c: Path, deck: str) -> Path:
    """Make a course with one chapter, whose book has a table, a question, and a definition."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    at, chapters = c / 'agent/lec/ch.01/flashcards/course', c / 'source/reading/test/chapters'
    for x in (at, chapters, c / 'agent/course'):
        x.mkdir(parents=True)
    (c / 'agent/course/course.json').write_text('{}', encoding='utf-8')
    (c / 'agent/lec/ch.01/readme.md').write_text(
        '## Topics\n\n| Topic | Book sections | Covers |\n|---|---|---|\n| 01 One | 1-1 | x |\n',
        encoding='utf-8',
    )
    (chapters.parent / 'readme.md').write_text(
        '## ch.01: One\n\n| Section | Title | Pages | PDF pages |\n|---|---|---|---|\n| '
        '1-1 | All | 10-11 | 1-2 |\n',
        encoding='utf-8',
    )
    pdf = pymupdf.open()
    pdf.new_page()
    pdf.new_page()
    table, prose = pdf[0], pdf[1]
    for y, row in ((100, ('Gland', 'Juice')), (130, ('Zorble gland', 'blinkin'))):
        table.insert_text((72, y), row[0])
        table.insert_text((250, y), row[1])
    # a word in bold that the book sets as a piece of its own
    wide = pymupdf.get_text_length
    table.insert_text((72, 300), 'A ')
    x = pymupdf.Point(72 + wide('A ', 'helv', 11), 300)
    table.insert_text(x, 'slithy tove', fontname='hebo', morph=(x, pymupdf.Matrix(3)))
    table.insert_text(
        (x.x + wide('slithy tove', 'hebo', 11) + 2.5, 300), ' is a badger with a corkscrew nose.'
    )
    table.insert_text((72, 400), 'Gardeners fear that a slithy tove digs under every sundial.')
    prose.insert_text((72, 100), 'Explain how the mimsy node warms the borogoves at night.')
    prose.insert_text(
        (72, 160), 'Say what does the mimsy node do for the borogoves as it warms them at night.'
    )
    prose.insert_text((72, 220), 'At night the mimsy node warms the borogoves as they sleep.')
    for n, t in enumerate(
        [
            'Hunters walk the hills in autumn and carry',
            'long nets, heavy boots and bright lanterns.',
            'The jubjub bird sings only before thunder.',
            'Nobody in the village has drawn its portrait,',
            'though many painters have waited all summer',
            'beside the river with their brushes ready.',
        ]
    ):
        prose.insert_text((72, 400 + 13 * n), t)
    pdf.save(chapters / 'ch.01.one.pdf')
    pdf.close()
    (at / f'{c.name}.ch.01.flashcards.md').write_text(deck, encoding='utf-8')
    return at / f'{c.name}.ch.01.places.json'


def test_choosing() -> None:
    """Check which spot is chosen, what stays as it was settled, and what the command says."""
    cards_ = [
        ('What juice does the zorble gland secrete?', 'blinkin', 'Table 1-1'),
        (
            'What does the mimsy node do for the borogoves?',
            'It **warms** them at night',
            'Checkpoint 4',
        ),
        ('What is the badger with a corkscrew nose?', 'slithy tove', 'Checkpoint 1'),
        ('When does the jubjub bird sing?', 'only before thunder', 'Checkpoint 2'),
        ('What is a quasar?', 'A bright galaxy', 'Checkpoint 3'),
    ]
    deck = '## 01 One\n\n' + ''.join(
        f'### SA-0{n}\nQ: {q}\nA: {a}\nSource: Test 1e, {where_}, p. 10\n\n'
        for n, (q, a, where_) in enumerate(cards_, 1)
    )
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        kept = made_up_book(Path(d) / 'test.1', deck)
        unit, file = 'test.1/lec/ch.01', Path(d) / 'how.txt'

        def say(*args: str) -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                [sys.executable, __file__, *args],
                env={**os.environ, 'STUDY_PANE_COURSES': d},
                capture_output=True,
                text=True,
                encoding='utf-8',
                check=False,
            )

        def spots() -> dict[str, Any]:
            return json.loads(kept.read_text(encoding='utf-8'))

        assert say('check').returncode == 1, 'no spot yet'
        assert say('suggest', unit).returncode == 0
        file.write_text('\nSA-02 yes\n\nSA-03 yes\nSA-04 yes\nSA-05 none never said\n', 'utf-8')
        done = say('settle', unit, str(file))
        assert done.returncode == 0, done.stderr
        got = spots()
        # a table's cell is marked together with the name in its row
        assert got['SA-01']['words'] == 'blinkin / Zorble gland', got['SA-01']
        # what explains it, never the question the book asks
        assert (
            got['SA-02']['words'] == 'At night the mimsy node warms the borogoves as they sleep.'
        ), got
        # where the book says what it is, with the bold word's line in one piece
        assert got['SA-03']['words'].startswith('A slithy tove is a badger'), got['SA-03']
        # of a long paragraph only the sentence that says it
        assert len(got['SA-04']['at']) == 1 and 'jubjub' in got['SA-04']['words'], got['SA-04']
        assert got['SA-05']['none'] == 'never said', got['SA-05']
        assert say('check').returncode == 0, say('check').stdout
        # a course that's put away is left out
        made_up_book(Path(d) / '_old', deck)
        assert say('check').returncode == 0, say('check').stdout
        # what was settled stays, unless every one is looked for again
        got['SA-01']['words'] = 'by hand'
        kept.write_text(json.dumps(got), encoding='utf-8')
        say('suggest', unit)
        assert spots()['SA-01']['words'] == 'by hand'
        say('suggest', unit, '--all')
        assert spots()['SA-01']['words'] == 'blinkin / Zorble gland'
        assert 'places.py suggest' in say('no such command').stderr


def main() -> None:
    """Do what the command line asks for."""
    how, *rest = sys.argv[1:] or ['check']
    if how == 'suggest':
        suggest(rest[0], '--all' in rest)
    elif how == 'settle':
        settle(*rest)
    elif how == 'check':
        wrong = check()
        print('\n'.join(wrong) or "Every flashcard's spot in the book is where it says.")
        sys.exit(bool(wrong))
    elif how == 'test':
        test()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
