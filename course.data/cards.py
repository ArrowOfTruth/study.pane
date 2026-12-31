"""The flashcards for the study pane.

One list of every course's cards, for the computer and the Android app both.

    python course.data/cards.py            make it again, if anything in it changed
    python course.data/cards.py --check    only say whether it's out of date
    python course.data/cards.py check [<course>/<unit> ...]    what's wrong in the flashcard files
        (all of them, or those), before they're used
    python course.data/cards.py test       try it on cards made up for it

Run it with an environment that has pillow (envs/whispervenv); check needs nothing but Python.
deps.py runs it after a flashcard file is stamped, and cstm-git-commit-and-sync too.

A flashcard file is agent/<unit>/flashcards/course/<course>.<scope>.flashcards.md:

    # A title, and any introduction (left out)

    ## 03 Bridles and Lift                   a topic of the chapter's readme.md, in its order

    ### CP-07                                the flashcard's ID; never change or reuse it
    Q: The question
    - (a) a choice, or any more lines
    A: The answer
    Front image: [name](relative/path.png)   if it has one
    Back image: [name](relative/path.png)    if it has one
    Note: small text under the answer        if it has one
    Source: where it came from               if it has one, small text on the back

A field runs until the next field's name, so an answer can take several lines. **X** is bold and
__X__ is underlined; all else is plain text, a ______ blank too. **Bold** is the part to recall, so
check makes sure that it's in the answer of the question it came from (RQ-08.A is checked against
RQ-08), word for word: never something the book doesn't say.

It reads every one and writes study.pane/cloud.sync/tablet/cards/:

    cards.json     { format, courses: { "<course>": { "<unit>": { topics: [[name, its sections in
                   the book]], cards: [...] } } } } A card: id, t (its topic, from 0), q, a, s
                   (where it's from), and if it has them o (the choices), r (the right one, from
                   0), n (a note), f and b (the pictures on its front and back), like (cards with
                   the same number are look-alikes: the same answer, or the same question), at
                   (where the book says it: [the page of the chapter's PDF, from 1, [[left, top,
                   right, bottom], ...] as parts of that page], from places.py), v (when a vid says
                   it: [the vid's ID in the pane, the second, the words]) and p (which of the
                   professor's slides has it: [the file's name, its page, its title]), from
                   moments.py.
    *.jpg          the pictures, made small enough for a tablet. The name has a hash of the one it
                   was made from.

A card's ID never changes, and your answers are kept by it, so a card can be reworded without
losing them.
"""

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from collections.abc import Callable, Collection
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/common'))
from where import HOME as ROOT
from where import YOURS

OUT = YOURS / 'tablet' / 'cards'
FORMAT = 1  # add one when an older app couldn't show it
LONGEST = 1400  # a picture's longer side, in pixels
FIELD = re.compile(r'^(Q|A|Front image|Back image|Note|Source): ?(.*)$')
PICTURE = re.compile(r'^\[.*\]\((.+)\)$')
FILES = '*/agent/*/*/flashcards/course/*.flashcards.md'
CHOICE = re.compile(r'^\(([a-z])\) ?(.*)$')


def started(line: str) -> dict[str, Any]:
    """Return a new flashcard, from its heading."""
    return {'id': line[4:].strip()}


def topics_of(text: str) -> list[tuple[str, list[dict[str, Any]]]]:
    """Return a card file's topics.

    [(name, [card, ...]), ...], each card with its fields as lists of lines. wrong() checks the
    file; this only reads it.
    """
    out: list[tuple[str, list[dict[str, Any]]]] = []
    card: dict[str, Any] | None = None
    field = ''
    for line in text.splitlines():
        if line.startswith('## '):
            card = None
            out.append((line[3:].strip(), []))
        elif line.startswith('### ') and out:
            field = ''
            card = started(line)
            out[-1][1].append(card)
        elif card is not None and line.strip():
            m = FIELD.match(line)
            if m:
                field = str(m[1])
                card[field] = [m[2]] if m[2] else []
            elif field != '':
                card[field].append(re.sub(r'^- ', '', line.strip()))
    return out


def wrong(file: Path) -> list[str]:
    """What's wrong in a flashcard file, a line for each. Nothing when it can be used."""
    out: list[str] = []
    seen: dict[str, dict[str, Any]] = {}
    card: dict[str, Any] | None = None
    field, chapter = '', file.parents[2]
    topics: list[str] = []
    for n, line in enumerate(file.read_text(encoding='utf-8').splitlines(), 1):
        if line.startswith('## '):
            topics.append(line[3:].strip())
            card = None
        elif line.startswith('### '):
            field = ''
            card = started(line)
            if not topics:
                out.append(f'line {n}: {card["id"]} is under no topic')
            if card['id'] in seen:
                out.append(f'line {n}: {card["id"]} is there twice')
            seen[card['id']] = card
        elif card is not None and line.strip():
            m = FIELD.match(line)
            if m and m[1] in card:
                out.append(f"line {n}: {card['id']} has two '{m[1]}'")
            elif m:
                field = str(m[1])
                card[field] = [m[2]] if m[2] else []
            elif field != '':
                card[field].append(line)
            else:
                out.append(f'line {n}: {card["id"]} has text before its question')
    for c in seen.values():
        if not c.get('Q') or not c.get('A'):
            out.append(f'{c["id"]} needs a question and an answer')
        for x in c.get('Front image', []) + c.get('Back image', []):
            m = PICTURE.match(x)
            if not m or not (file.parent / m[1]).is_file():
                out.append(f"{c['id']}'s picture isn't there: {x}")
    out += [
        f'{name} has no flashcards'
        for name, its in topics_of(file.read_text(encoding='utf-8'))
        if not its
    ]
    readme = chapter / 'readme.md'
    want = list(where(readme.read_text(encoding='utf-8'))) if readme.exists() else []
    questions = {
        q: q.read_text(encoding='utf-8') for q in sorted(chapter.glob('reading/*/*.questions.md'))
    }
    for name, used in [(file.name, topics)] + [
        (q.name, re.findall(r'^## (\d\d .+)$', t, re.MULTILINE)) for q, t in questions.items()
    ]:
        if not want or used != [t for t in want if t in used]:
            out.append(
                f"{name}: its topics aren't those of the Topics table in the chapter's "
                'readme.md: '
                f'{", ".join(t for t in used if t not in want) or "another order"}'
            )
    if questions:

        def plain(s: str) -> str:
            return re.sub(r'\s+', ' ', re.sub(r'\*\*|__', '', s)).strip().lower()

        entries = {}
        for part in re.split(r'^### ', next(iter(questions.values())), flags=re.MULTILINE)[1:]:
            a = re.search(r'^A:(.*?)(?=^#|\Z)', part, re.MULTILINE | re.DOTALL)
            entries[re.split(r'[|\n]', part)[0].strip()] = plain(a[1] if a else part)
        for c in seen.values():
            e = c['id']
            while e not in entries and '.' in e:
                e = e.rsplit('.', 1)[0]
            for b in re.findall(r'\*\*(.+?)\*\*', '\n'.join(c.get('A', []))):
                if e not in entries:
                    out.append(f'{c["id"]}: no such question in {next(iter(questions)).name}')
                    break
                if plain(b) not in entries[e]:
                    out.append(f"{c['id']}: **{b}** isn't in the answer of {e}")
    return out


def check(units: Collection[str] = (), root: Path = ROOT) -> tuple[int, list[str]]:
    """How many flashcards there are and what's wrong in their files, a line for each."""
    n, left = 0, {u.strip('/') for u in units}
    out: list[str] = []
    for f in sorted(Path(root).glob(FILES)):
        course, _, side, unit = f.relative_to(root).parts[:4]
        at = f'{course}/{side}/{unit}'
        if course.startswith('_') or (units and at not in left):
            continue
        left.discard(at)
        n += sum(len(its) for _, its in topics_of(f.read_text(encoding='utf-8')))
        out += [f'{at}: {x}' for x in wrong(f)]
    return n, out + [f'{u}: it has no flashcard file' for u in sorted(left)]


def where(readme: str) -> dict[str, str]:
    """Each topic's sections in the book, from the chapter's Topics table.

    {"01 Parts": "18-1, 18-2"}.
    """
    m = re.search(r'^## Topics\n(.*?)(?=^## |\Z)', readme, re.MULTILINE | re.DOTALL)
    return {
        a.strip(): b.strip()
        for a, b in re.findall(
            r'^\| (\d\d [^|]+?) \| ([^|]*?) \|', m[1] if m else '', re.MULTILINE
        )
    }


def one(c: dict[str, Any], topic: int, picture: Callable[[str], str]) -> dict[str, Any]:
    """Return a card as the pane has it."""
    lines, choices = [], []
    for x in c['Q']:
        m = CHOICE.match(x)
        if m:
            choices.append(m)
        else:
            lines.append(x)
    a = '\n'.join(c['A'])
    out = {
        'id': c['id'],
        't': topic,
        'q': '\n'.join(lines),
        'a': a,
        's': ' '.join(c.get('Source', [])),
    }
    right = CHOICE.match(a)
    letters = [m[1] for m in choices]
    if len(choices) > 1 and right and right[1] in letters:
        out.update(o=[m[2] for m in choices], r=letters.index(right[1]), a=right[2])
    elif choices:
        out['q'] = '\n'.join(c['Q'])
    if c.get('Note'):
        out['n'] = '\n'.join(c['Note'])
    for k, name in (('f', 'Front image'), ('b', 'Back image')):
        its = [m[1] for x in c.get(name, []) if (m := PICTURE.match(x))]
        if its:
            out[k] = [picture(x) for x in its]
    return out


def alike(cards: list[dict[str, Any]]) -> None:
    """Give the flashcards that look alike a number.

    Those have the same answer, or the same question about the same picture.
    """
    same = defaultdict(list)
    for c in cards:
        key = ' '.join(sorted(re.findall(r'\*\*(.+?)\*\*', c['a']))) or c['a']
        key = re.sub(r'\W+', ' ', key).strip().lower()
        if len(key) > 2:  # not the letter of a choice
            same['a ' + key].append(c)
        same[f'q {re.sub(r"[^a-z]+", " ", c["q"].lower())} {c.get("f")}'].append(c)
    n = 0
    for group in same.values():
        if len(group) > 1:
            old = next((c['like'] for c in group if 'like' in c), None)
            if old is None:
                n += 1
                old = n
            for c in group:
                c.setdefault('like', old)


def small(file: Path) -> bytes:
    """Return a picture as small as it can be without looking different."""
    from PIL import Image  # noqa: PLC0415 - not every environment has it

    i = Image.open(file)
    if i.mode != 'RGB':
        i = i.convert('RGBA')
        white = Image.new('RGBA', i.size, 'white')
        white.alpha_composite(i)
        i = white.convert('RGB')
    i.thumbnail((LONGEST, LONGEST), Image.Resampling.LANCZOS)
    b = io.BytesIO()
    i.save(b, 'JPEG', quality=84, optimize=True)
    return b.getvalue()


def make(root: Path = ROOT, out: Path = OUT, check: bool = False) -> bool:
    """Return True if anything changed."""
    courses, pictures = {}, {}
    for f in sorted(Path(root).glob(FILES)):
        course, _, side, unit = f.relative_to(root).parts[:4]
        if course.startswith('_'):
            continue
        topics = topics_of(f.read_text(encoding='utf-8'))
        places = (
            where((f.parents[2] / 'readme.md').read_text(encoding='utf-8'))
            if (f.parents[2] / 'readme.md').exists()
            else {}
        )

        def picture(link: str, f: Path = f, pictures: dict[str, Any] = pictures) -> str:
            file = (f.parent / link).resolve()
            name = f'{file.stem}.{hashlib.sha256(file.read_bytes()).hexdigest()[:8]}.jpg'
            pictures[name] = file
            return name

        cards = [one(c, n, picture) for n, (_, its) in enumerate(topics) for c in its]
        spots = f.with_name(f.name.replace('.flashcards.md', '.places.json'))
        spots = json.loads(spots.read_text(encoding='utf-8')) if spots.exists() else {}
        for c in cards:
            if (spots.get(c['id']) or {}).get('at'):  # none is marked: the page still opens
                c['at'] = [spots[c['id']]['page'], spots[c['id']]['at']]
        moments = f.with_name(f.name.replace('.flashcards.md', '.moments.json'))
        moments = json.loads(moments.read_text(encoding='utf-8')) if moments.exists() else {}
        for c in cards:
            c.update(
                {
                    k: its[kind]
                    for k, kind in (('v', 'vid'), ('p', 'slide'))
                    if (its := moments.get(c['id'], {})).get(kind)
                }
            )
        alike(cards)
        courses.setdefault(course, {})[f'{course}/{side}/{unit}'] = {
            'topics': [[name, places.get(name, '')] for name, _ in topics],
            'cards': cards,
        }
    text = (
        json.dumps(
            {'format': FORMAT, 'courses': courses}, ensure_ascii=False, separators=(',', ':')
        )
        + '\n'
    )
    list_, out = Path(out) / 'cards.json', Path(out)
    had = {p.name for p in out.glob('*.jpg')} if out.exists() else set()
    changed = (
        not list_.exists() or list_.read_text(encoding='utf-8') != text or had != set(pictures)
    )
    if check or not changed:
        return changed
    out.mkdir(parents=True, exist_ok=True)
    for name in sorted(set(pictures) - had):
        (out / name).write_bytes(small(pictures[name]))
    part = out / f'cards.{os.getpid()}.tmp'
    part.write_text(text, encoding='utf-8', newline='\n')
    part.replace(list_)
    for name in had - set(
        pictures
    ):  # its card has another picture now, or none. It can be made again
        (out / name).unlink()
    return True


def test() -> None:
    """Check this script on made-up cases."""
    from PIL import Image  # noqa: PLC0415 - not every environment has it

    with tempfile.TemporaryDirectory() as temporary:
        d = Path(temporary)
        home = d / 'test.1/agent/lec/ch.01'
        cards = home / 'flashcards/course'
        cards.mkdir(parents=True)
        Image.new('RGBA', (3000, 1000), (255, 0, 0, 0)).save(home / 'a.png')
        (home / 'readme.md').write_text(
            '# x\n\n## Topics\n\n| Topic | Book sections | Covers |\n|---|---|---|\n| 01 '
            'One | 1-1, 1-2 | x |\n| 02 Two | pp. 4-9 | y |\n\n## Work done\n',
            encoding='utf-8',
        )
        file = cards / 'test.1.ch.01.flashcards.md'
        text = (
            '# Cards\n\n## 01 One\n\n### MC-01\nQ: Which?\n- (a) this\n- (b) that\nA: (b) '
            '**that**\nSource: Book, p. 3\n\n'
            '### CP-01\nQ: Name it.\nA: It is **that**\nFront image: [a](../../a.png)\n'
            'Note: Careful.\n\n## 02 Two\n\n### SA-01\nQ: Give two:\n- one\n- two\nA: '
            'First\nSecond\n'
        )
        file.write_text(text, encoding='utf-8')
        (cards / 'test.1.ch.01.places.json').write_text(
            '{"MC-01": {"of": "x", "page": 3, "at": [[0.1, 0.2, 0.5, 0.25]], "words": '
            '"this"}, "CP-01": {"of": "x", "none": "why"}}',
            encoding='utf-8',
        )
        (cards / 'test.1.ch.01.moments.json').write_text(
            '{"_from": [], "MC-01": {"of": "x"}, "CP-01": {"of": "x", "vid": ["vid:a", '
            '61.5, "it is that"], "slide": ["a.pdf", 2, "That"]}}',
            encoding='utf-8',
        )
        assert check((), d) == (3, []), check((), d)
        assert check(['test.1/lec/ch.09'], d)[1] == ['test.1/lec/ch.09: it has no flashcard file']
        asked = home / 'reading/book/test.1.ch.01.book.questions.md'
        asked.parent.mkdir(parents=True)
        asked.write_text(
            '## 01 One\n\n### MC-01 | 1-1\nQ: Which?\nA: (b) that\n\n### CP-01 | 1-1\nQ: '
            'Name it.\nA: It is that\n',
            encoding='utf-8',
        )
        assert check((), d)[1] == [], 'the bold words are in the answers'
        for old, new, what in (
            ('**that**\nSource', '**those**\nSource', "**those** isn't in the answer of MC-01"),
            ('### CP-01', '### MC-01', 'MC-01 is there twice'),
            ('A: First', 'Q: First', "has two 'Q'"),
            ('../../a.png', '../../c.png', "picture isn't there"),
            ('## 02 Two', '## 02 Too', "aren't those of the Topics table"),
            ('Q: Name it.\n', '', 'needs a question'),
            ('### SA-01\n', '### SA-01\nWell\n', 'text before its question'),
            ('## 01 One', '### SA-09\nQ: a\nA: b\n\n## 01 One', 'SA-09 is under no topic'),
            (
                '### CP-01',
                '### CP-09',
                'CP-09: no such question in test.1.ch.01.book.questions.md',
            ),
        ):
            assert old in text
            file.write_text(text.replace(old, new), encoding='utf-8')
            assert any(what in x for x in check((), d)[1]), (what, check((), d))
        # a part of a question goes by that question
        file.write_text(text.replace('### CP-01', '### CP-01.a'), encoding='utf-8')
        assert check((), d)[1] == [], check((), d)
        file.write_text(text, encoding='utf-8')
        # another chapter is left alone when one is named, and a course that's put away always
        for name, unit in (('test.1', 'ch.02'), ('_old', 'ch.01')):
            other = d / name / 'agent/lec' / unit / 'flashcards/course'
            other.mkdir(parents=True)
            (other / f'{name}.{unit}.flashcards.md').write_text(
                '### SA-01\nQ: a\nA: b\n', encoding='utf-8'
            )
        assert check(['test.1/lec/ch.01'], d) == (3, [])
        bad = check((), d)[1]
        assert bad and all(x.startswith('test.1/lec/ch.02: ') for x in bad), bad

        def say(*args: str) -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                [sys.executable, __file__, *args],
                env={**os.environ, 'STUDY_PANE_COURSES': temporary},
                capture_output=True,
                text=True,
                encoding='utf-8',
                check=False,
            )

        done = say('check', 'test.1/lec/ch.01')
        assert done.returncode == 0 and '3 flashcards: all right.' in done.stdout, done
        done = say('check')
        assert done.returncode == 1 and '3 flashcards: 2 to fix.' in done.stdout, done
        assert 'cards.py check' in say('no such command').stderr
        shutil.rmtree(d / 'test.1/agent/lec/ch.02')
        out = d / 'out'
        assert make(d, out, check=True) and not out.exists()
        assert make(d, out) and not make(d, out), 'the second time there is nothing to do'
        got = json.loads((out / 'cards.json').read_text(encoding='utf-8'))
        assert list(got['courses']) == ['test.1'], 'a course that was put away has no flashcards'
        u = got['courses']['test.1']['test.1/lec/ch.01']
        assert u['topics'] == [['01 One', '1-1, 1-2'], ['02 Two', 'pp. 4-9']], u['topics']
        a, b, c = u['cards']
        assert (a['q'], a['o'], a['r'], a['a']) == ('Which?', ['this', 'that'], 1, '**that**'), a
        assert a['at'] == [3, [[0.1, 0.2, 0.5, 0.25]]] and 'at' not in b, (
            'the spot in the book, if there is one'
        )
        assert (
            b['v'] == ['vid:a', 61.5, 'it is that']
            and b['p'] == ['a.pdf', 2, 'That']
            and 'v' not in a
        ), 'when a vid says it, and its slide'
        assert b['n'] == 'Careful.' and b['like'] == a['like'], 'the same answer'
        assert (c['q'], c['a'], c['t'], 'like' in c) == (
            'Give two:\none\ntwo',
            'First\nSecond',
            1,
            False,
        ), c
        first = b['f'][0]
        i = Image.open(out / first)
        assert i.size == (1400, 467) and i.crop((5, 5, 6, 6)).tobytes()[1] > 250, (
            'small, and white where it could be seen through'
        )
        i.close()
        written = one(
            {'id': 'MC-02', 'Q': ['Which?', '(a) this', '(b) that'], 'A': ['both']}, 0, str
        )
        assert written['q'] == 'Which?\n(a) this\n(b) that' and 'o' not in written, written
        Image.new('RGB', (10, 10)).save(home / 'a.png')
        assert make(d, out)
        assert [p.name for p in out.glob('*.jpg')] != [first] and len(
            list(out.glob('*.jpg'))
        ) == 1, 'a new picture takes the place of the old one'
    print('cards.py: all right')


if __name__ == '__main__':
    if sys.argv[1:] == ['test']:
        test()
    elif sys.argv[1:2] == ['check']:
        n, bad = check(sys.argv[2:])
        print(*bad, f'{n} flashcards: {f"{len(bad)} to fix" if bad else "all right"}.', sep='\n')
        sys.exit(1 if bad else 0)
    elif sys.argv[1:] in ([], ['--check']):
        changed = make(check=bool(sys.argv[1:]))
        print(
            'The flashcards: '
            + (
                ('out of date.' if sys.argv[1:] else 'updated.')
                if changed
                else 'nothing in them changed.'
            )
        )
    else:
        sys.exit(__doc__)
