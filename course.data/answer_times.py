"""Match the pages of answers with their vids and books.

When each answer page and slide page of a vid wksht goes with its vid, and which page of its book
each page of a txtbk or lab manual wksht goes with, for the study pane's answers window and the
tablet.

    python course.data/answer_times.py [<wksht.pdf> ...]    make or update the times of every
        wksht, or only these
    python course.data/answer_times.py --check      only say which are missing or out of date
    python course.data/answer_times.py --score      how well the times agree with words they
        weren't made from
    python course.data/answer_times.py test

Run it with an environment that has pymupdf. It writes one file per wksht, beside the wksht's draft
in the course's agent/: <wksht name>.pdf.times.json. Nothing else in the course is touched. A copy
for working on the code only says what it would do (--check, --score).

    built   the hash of the answers PDF the builder made (its .pdf.sha256), so the pane can tell
            when a rebuild made these old.
    pages   one per answer page: its page in the answers PDF (….wksht.answers.pdf), its label, and
            the seconds it is for. One with "after" instead has nothing on it that is said (e.g.
            only practice questions): it's for after the slide.
    slides_built, slides    the same for the slides PDF (….wksht.slides.pdf), if there is one: each
                            page's slide and the seconds it was on screen, both from the page's
                            title. Only the slides the speaker wrote or drew on have a page.

Every answer page's title gives its slide's times. A slide with one answer page needs no more. For
a slide with several, this finds the order and the moments to turn the page that fit best: where
the words said match the words on the page, answers counting most. The order is nearly always the
wksht's, but a figure on page 1 is sometimes explained last. A figure's labels are part of its
picture, so those come from the wksht's source and its chapter's figures spec.

A book's wksht (2026.12.23) works the same way, with the book's pages in place of seconds: "at" is
in pages of the chapter's PDF, where page 5 is from 5 to 6. Several wksht pages for one book page
share it, in the wksht's order. "section" is the section in the book's Reading table, and "reading"
the hash of that table, so a change to it shows as out of date. Each page goes with the book page
its answers cite (the small gray number after each), in the order that fits them best without ever
going back. Practice questions go at the section's end.
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import math
import re
import sys
import tempfile
from collections import Counter
from itertools import accumulate, pairwise, permutations
from pathlib import Path
from typing import TYPE_CHECKING, Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/common'))
import where
from where import HOME as ROOT
from where import sure, utf8

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

    import pymupdf

STEP = 5  # seconds
SHORTEST = 15  # a page shows at least this long, when its slide is long enough
# how much better a page order other than the wksht's has to fit, for each pair of pages swapped
SWAP = 6
TITLE = re.compile(
    r'^\s*((?:Slides?|Views?) [\d–-]+): WKSHT ([QA]) (\d+)(?:/(\d+))?: (.*?)\s*'
    r'\((\d+:\d\d:\d\d)–(\d+:\d\d:\d\d)\)',
    re.DOTALL,
)
SLIDE = re.compile(
    r'^\s*((?:Slides?|Views?) [\d–-]+): Slide: (.*?)\s*\((\d+:\d\d:\d\d)–(\d+:\d\d:\d\d)\)\s*\n',
    re.DOTALL,
)
CAPTION = re.compile(
    r'Figure (\d+)[–-](\d+)\..*?\(p\.\s*\d+(?:,\s*part (\d+) of \d+)?\)', re.DOTALL
)
COMMON = {
    'answer',
    'practice',
    'about',
    'after',
    'again',
    'also',
    'because',
    'been',
    'before',
    'being',
    'between',
    'both',
    'called',
    'cause',
    'could',
    'does',
    'down',
    'each',
    'even',
    'every',
    'from',
    'going',
    'gonna',
    'have',
    'here',
    'into',
    "it's",
    'just',
    'know',
    'like',
    'look',
    'made',
    'make',
    'many',
    'means',
    'more',
    'most',
    'much',
    'need',
    'only',
    'other',
    'over',
    'people',
    'really',
    'right',
    'same',
    'should',
    'show',
    'some',
    'something',
    'still',
    'such',
    'than',
    'that',
    "that's",
    'their',
    'them',
    'then',
    'there',
    'these',
    'they',
    'thing',
    'things',
    'this',
    'those',
    'through',
    'under',
    'very',
    'want',
    'well',
    'were',
    'what',
    'when',
    'where',
    'which',
    'while',
    'will',
    'with',
    'would',
    'your',
    "you're",
}


def seconds(t: str) -> float:
    """Return h:mm:ss as seconds."""
    h, m, s = t.split(':')
    return int(h) * 3600 + int(m) * 60 + float(s)


def words(text: str) -> list[str]:
    """Return the words worth matching, without their endings, so "secretes" matches "secreted"."""
    return [
        re.sub(r'(ations?|ating|ated|ates?|ings?|ed|es|s|e)$', '', part)
        if len(part) > 5
        else part.rstrip('s')
        for w in re.findall(r"[a-z][a-z'’-]+", text.lower())
        for part in re.split(r"[-'’]", w)
        if len(part) > 3 and part not in COMMON
    ]


def said(path: Path) -> list[tuple[float, str]]:
    """[(second, word)] from a transcript's word times."""
    out: list[tuple[float, str]] = []
    for t, w in re.findall(
        r'^(\d+:\d\d:\d\d(?:\.\d+)?) (\S+)', path.read_text(encoding='utf-8'), re.MULTILINE
    ):
        out += [(seconds(t), x) for x in words(w)]
    return out


# second a slide starts: [(figure number, [the covered labels of each part])]
type Labels = dict[float, list[tuple[str, list[list[str]]]]]


def figure_labels(pdf: Path, data: Path) -> Labels:
    """Return the covered labels of each slide's figures.

    { second a slide starts: [(figure number, [the covered labels of each part])] }, in the wksht's
    order.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    source = data / f'{pdf.stem}.md'
    specs = list(
        data.parent.glob('*.figures.json')
    )  # one for the chapter, beside its wkshts' folders
    if not source.exists() or not specs:
        return {}
    spec = json.loads(specs[0].read_text(encoding='utf-8'))
    out: Labels = {}
    with pymupdf.open(data.parents[4] / spec['pdf']) as book:  # a path from the repo's root
        for section in re.split(r'^## ', source.read_text(encoding='utf-8'), flags=re.MULTILINE)[
            1:
        ]:
            times = re.search(r'\((\d+:\d\d:\d\d)–', section.split('\n')[0])
            if not times:
                continue
            for name in re.findall(r'\]\(figure:([\w.-]+)\)', section):
                f = spec['figures'].get(name)
                if not f:
                    continue
                # a box drawn by hand is a rectangle, not a label: it has no words to match
                page = book[f['page'] - spec['first_page']]
                blank = [x for x in f.get('blank', []) if isinstance(x, str)]
                parts = [
                    [x for x in blank if page.search_for(x, clip=pymupdf.Rect(c))]
                    for c in f.get('parts', [])
                ]
                number = re.match(r'\d+-\d+', name)
                out.setdefault(seconds(times[1]), []).append(
                    (str(number[0]) if number else name, parts if any(parts) else [blank])
                )
    return out


def answer_pages(pdf: Path, labels: Labels) -> list[dict[str, Any]]:
    """Every answer page: its place, its slide, and its words.

    "new" are the ones its question page doesn't have.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    out, asked = [], {}
    with pymupdf.open(pdf) as doc:  # the questions: each page's words, by its slide and number
        for page in doc:
            text = page.get_text()
            m = TITLE.match(text)
            if m:
                asked.setdefault((m[1], m[6], m[3]), []).append(Counter(words(text[m.end() :])))
    with pymupdf.open(answers_of(pdf)) as doc:
        for n, page in enumerate(doc, 1):
            text = page.get_text()
            m = TITLE.match(text)
            if not m:
                continue
            body = text[m.end() :]
            have = Counter(words(body))
            question = (asked.get((m[1], m[6], m[3])) or [Counter()]).pop(0)
            start, label = seconds(m[6]), []
            for c in CAPTION.finditer(body):
                k, waiting = int(c[3] or 1), labels.get(start, [])
                at = next(
                    (i for i, (number, _) in enumerate(waiting) if number == f'{c[1]}-{c[2]}'),
                    None,
                )
                if at is None:
                    continue
                parts = waiting[at][1]
                label += parts[min(k, len(parts)) - 1]
                if k >= len(parts):
                    waiting.pop(
                        at
                    )  # the same figure again on this slide is the next one in the source
            label = set(words(' '.join(label)))
            out.append(
                {
                    'page': n,
                    'slide': m[1],
                    'n': int(m[3]),
                    'title': ' '.join(m[5].split()),
                    'from': seconds(m[6]),
                    'to': seconds(m[7]) + 1,
                    'words': set(have) | label,
                    'new': set(have - question) | label,
                    'figure': bool(label),
                    'practice': bool(re.match(r'\s*PRACTICE\b', body)),
                }
            )
    return out


def split(
    pages: list[dict[str, Any]],
    spoken: list[tuple[float, str]],
    hide: Callable[..., Any] = lambda _: False,
) -> list[tuple[dict[str, Any], float, float]]:
    """[(page, from, to)] for one slide's pages, in the order that fits what is said best.

    Every page gets one turn.
    """
    a, b, k = pages[0]['from'], pages[0]['to'], len(pages)
    bins = max(1, math.ceil((b - a) / STEP))
    least = max(1, min(SHORTEST // STEP, bins // k))
    if bins < k:
        return [(p, a + (b - a) * i / k, a + (b - a) * (i + 1) / k) for i, p in enumerate(pages)]
    on = Counter(w for p in pages for w in p['words'])
    value = [
        {
            w: math.log((k + 1) / on[w]) * (3 if w in p['new'] else 1)
            for w in p['words']
            if not (w in p['new'] and hide(w))
        }
        for p in pages
    ]
    total = []  # what each page's words add up to, from the slide's start
    for v in value:
        line = [0.0] * bins
        for t, w in spoken:
            if a <= t < b:
                line[min(bins - 1, int((t - a) / STEP))] += v.get(w, 0)
        total.append([0.0, *accumulate(line)])
    order, backs = tuple(range(k)), list[list[int]]()
    most = -math.inf
    for way in permutations(range(k)):
        best = [0.0] + [-1e9] * bins  # best[e]: the pages so far, the last one ending at e
        its: list[list[int]] = []
        for x in way:
            now, back, top, at = [-1e9] * (bins + 1), [0] * (bins + 1), -1e9, 0
            for e in range(least, bins + 1):
                if (
                    best[e - least] - total[x][e - least] >= top
                ):  # on a tie, stay on the page before for longer
                    top, at = best[e - least] - total[x][e - least], e - least
                now[e], back[e] = top + total[x][e], at
            best = now
            its.append(back)
        swaps = sum(way[i] > way[j] for i in range(k) for j in range(i + 1, k))
        got = best[bins] - SWAP * swaps  # another order than the wksht's has to be worth it
        if got > most:
            most, order, backs = got, way, its
    out, e = [], bins
    for i in range(k - 1, -1, -1):
        s = backs[i][e]
        out.append((pages[order[i]], a + s * STEP, min(b, a + e * STEP)))
        e = s
    return out[::-1]


def timed(
    pages: list[dict[str, Any]],
    spoken: list[tuple[float, str]],
    hide: Callable[..., Any] = lambda _: False,
) -> list[dict[str, Any]]:
    """Give every page its seconds, or mark it for after its slide.

    Only practice questions, or nothing on it is said.
    """
    slides = {}
    for p in pages:
        slides.setdefault((p['slide'], p['from']), []).append(p)
    for group in slides.values():
        heard = {w for t, w in spoken if group[0]['from'] <= t < group[0]['to']}
        follow = [p for p in group if not p['practice'] and p['new'] & heard] or [group[0]]
        for p in group:
            p.pop('at', None)
            p['after'] = p not in follow
            p['of'], p['label'] = len(group), f'{p["slide"]}: {p["title"]}'
        for p, a, b in split(follow, spoken, hide):
            p['at'] = [round(a), round(b)]
    return pages


def wkshts() -> Iterator[tuple[Path, Path, Path]]:
    """(PDF, the folder of its draft and hash, the transcript's word times) for every vid wksht."""
    for repo in where.courses(ROOT):
        for draft in sorted(repo.glob('agent/l[ea][cb]/*/wkshts/extracurricular.*/*.wksht.md')):
            data, unit = draft.parent, draft.parents[2]  # agent/lec/ch.18
            pdf = repo / 'product' / 'wkshts' / unit.parent.name / unit.name / f'{draft.stem}.pdf'
            if pdf.exists():
                yield (
                    pdf,
                    data,
                    unit
                    / 'vids'
                    / data.name
                    / f'{pdf.name.removesuffix(".wksht.pdf")}.transcript.words.md',
                )


# ---- a book's wksht

BOOK_TITLE = re.compile(
    r'^\s*(.{1,60}?): WKSHT A (\d+)(?:/(\d+))?: (.*?)\s*\(([^()]*\d[^()]*)\)', re.DOTALL
)
CITED = 10.5, 0x8A8494  # how build_worksheet_pdf.py prints an answer's page: its size and color


def reading(book: Path, scope: str) -> tuple[list[dict[str, Any]], Path | None]:
    """Return the rows of a chapter's Reading table.

    Its sections, with their pages in the chapter's PDF, and the PDF. Only its first PDF.
    """
    text = (book / 'readme.md').read_text(encoding='utf-8')
    part = re.search(
        rf'^## {re.escape(scope)}: .*?\n(.*?)(?=^## |\Z)', text, re.MULTILINE | re.DOTALL
    )
    pdf = part and re.search(r'`(chapters/[^`]+\.pdf)`', part[1])
    if not pdf:
        return [], None
    rows = []
    for r in re.findall(
        r'^\| *([^|]+?) *\| *([^|]+?) *\| *([^|]+?) *\| *(\d+)(?:[-–](\d+))? *\|',
        part[1],
        re.MULTILINE,
    ):
        printed = re.match(r'\d+', r[2])  # PhysioEx pages have no plain number, and no wksht
        rows.append(
            {
                'section': r[0],
                'first': int(r[3]),
                'last': int(r[4] or r[3]),
                'from': int(printed[0]) if printed else None,
            }
        )
    return rows, book / pdf[1]


def cited(page: pymupdf.Page, body: str) -> list[int]:
    """Return the book's pages that an answer page cites.

    After its answers, or else at its figures, or else anywhere on it.
    """
    after = [
        int(n)
        for b in page.get_text('dict')['blocks']
        for line in b.get('lines', [])
        for s in line['spans']
        if abs(s['size'] - CITED[0]) < 0.3 and s['color'] == CITED[1]
        for n in re.findall(r'\d+', s['text'])
    ]
    return (
        after
        or [int(n) for n in re.findall(r'Figure \d+[^()]*?\(p\.\s*(\d+)', body)]
        or [int(n) for n in re.findall(r'\(p\.\s*(\d+)', body)]
    )


def book_pages(pdf: Path, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return every answer page of a book's wksht.

    Each with its section and the pages of the chapter's PDF it cites.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    named, out = {r['section']: r for r in rows}, []
    with pymupdf.open(answers_of(pdf)) as doc:
        for n, page in enumerate(doc, 1):
            text = page.get_text()
            m = BOOK_TITLE.match(text)
            if not m:
                continue  # the first page, and notes at the end
            body, label = text[m.end() :], ' '.join(m[1].split())
            row = (
                named.get(label)
                or named.get(re.sub(r'^Activities (\S+) and .*', r'Activity \1', label))
                or named.get(re.sub(r'^Section ', '', label))
            )
            out.append(
                {
                    'page': n,
                    'n': int(m[2]),
                    'of': int(m[3] or 1),
                    'label': f'{label}: {" ".join(m[4].split())}',
                    'row': row,
                    'cites': cited(page, body),
                    'practice': bool(re.match(r'\s*PRACTICE\b', body, re.IGNORECASE)),
                    'words': Counter(words(body)),
                }
            )
    # a part of its own (an introduction, a table) goes with the section it leads to, if it's from
    # there, or else the one before
    for i, p in enumerate(out):
        if p['row']:
            continue
        before = next((q['row'] for q in out[i::-1] if q['row']), None)
        after = next((q['row'] for q in out[i:] if q['row']), None)
        mine = sorted(
            c
            for q in out
            if q['label'].split(':')[0] == p['label'].split(':')[0]
            for c in q['cites']
        )
        p['go'] = (
            after
            if after
            and (not before or (mine and after['from'] and mine[len(mine) // 2] >= after['from']))
            else before
        )
    for p in out:
        p['row'] = p['row'] or p.pop('go')
    return [p for p in out if p['row']]


def placed(pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Give every page of a book's wksht its place in the book.

    [from, to], in pages of the chapter's PDF.
    """
    groups = {}
    for p in pages:
        groups.setdefault(p['row']['section'], []).append(p)
    for group in groups.values():
        r = group[0]['row']
        span = range(r['first'], r['last'] + 1)
        best, backs = [0.0] * len(span), []
        for p in group:  # the least distance from what the pages cite, never going back
            at = [c - r['from'] + r['first'] for c in p['cites']] if r['from'] else []
            at = [c for c in at if c in span]
            cost = [
                span[-1] - x
                if p['practice']
                else sum(abs(c - x) for c in at) / len(at)
                if at
                else 0
                for x in span
            ]
            now, back, low = [], [], 0
            for i in range(len(span)):
                low = i if best[i] < best[low] - 1e-9 else low
                now.append(best[low] + cost[i])
                back.append(low)
            best = now
            backs.append(back)
        i = min(range(len(span)), key=lambda k: (best[k], k))
        for p, back in zip(reversed(group), reversed(backs), strict=False):
            p['book'] = span[i]
            i = back[i]
    on = Counter(p['book'] for p in pages)
    done, order = Counter(), sorted(pages, key=lambda p: (p['book'], p['page']))
    for p in order:
        p['start'] = p['book'] + done[p['book']] / on[p['book']]
        done[p['book']] += 1
    ends = 0
    for p, q in zip(
        order, [*order[1:], None], strict=False
    ):  # a section's first page is there from the section's start
        start = (
            min(p['start'], max(ends, p['row']['first']))
            if p is groups[p['row']['section']][0]
            else p['start']
        )
        last = p['row']['last'] + 1
        ends = max(start, last if q is None else min(last, q['start']))
        p['at'] = [round(start, 3), round(ends, 3)]
    return pages


def book_score(pages: list[dict[str, Any]], book: Path) -> tuple[int, int, int]:
    """How many pages are placed where the book's own words fit them best, or next to it.

    The words had no part in placing them.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with pymupdf.open(book) as doc:
        text = [Counter(words(p.get_text())) for p in doc]
    rare = {w: math.log(len(text) / sum(w in t for t in text)) for w in set().union(*text)}
    hit = n = even = 0
    for p in pages:
        r = p['row']
        same = [q for q in pages if q['row'] is r]
        if p['practice'] or r['last'] - r['first'] < 2:
            continue  # nowhere else to be
        fit = {
            x: sum(rare.get(w, 0) for w in p['words'] if w in text[x - 1])
            for x in range(r['first'], r['last'] + 1)
        }
        best = max(fit, key=lambda x: fit[x])
        n += 1
        hit += int(abs(best - p['book']) <= 1)
        shared = r['first'] + int(same.index(p) * (r['last'] - r['first'] + 1) / len(same))
        even += int(abs(best - shared) <= 1)
    return hit, n, even


def book_wkshts() -> Iterator[tuple[Path, Path, Path, str]]:
    """Return where every txtbk and lab manual wksht's files are.

    For each: (PDF, the folder of its draft and hash, its book's folder, its chapter).
    """
    for repo in where.courses(ROOT):
        for draft in sorted(repo.glob('agent/l[ea][cb]/*/wkshts/*/*.wksht.md')):
            data, unit = draft.parent, draft.parents[2]
            pdf, book = (
                repo / 'product' / 'wkshts' / unit.parent.name / unit.name / f'{draft.stem}.pdf',
                repo / 'source' / 'reading' / data.name,
            )
            if pdf.exists() and (book / 'readme.md').exists():
                yield pdf, data, book, unit.name


def books(only: set[str], check: bool, score: bool) -> int:
    """Do the same for the books' wkshts. How many need something."""
    late = 0
    for pdf, data, book, scope in book_wkshts():
        if only and pdf.stem not in only:
            continue
        rows, chapter = reading(book, scope)
        if not answers_of(pdf).exists() or not rows:
            late += 1
            print(f'{"NO ANSWERS PDF" if rows else "NO READING TABLE"}  {pdf.name}')
            continue
        out = data / f'{pdf.name}.times.json'
        now = {
            'built': built(answers_of(pdf), data),
            'reading': hashlib.sha256(json.dumps(rows).encode()).hexdigest(),
        }
        if check:
            old = json.loads(out.read_text(encoding='utf-8')) if out.exists() else {}
            state = (
                'ok'
                if old and all(old.get(k) == v for k, v in now.items())
                else 'out of date'
                if old
                else 'missing'
            )
            late += state != 'ok'
            print(f'{state:12} {pdf.name}')
            continue
        pages = placed(book_pages(pdf, rows))
        if score:
            hit, n, even = book_score(pages, sure(chapter))
            print(
                f"{hit} of {n} pages are where the book's words fit them best, within a "
                f"page ({even} if a section's pages just shared it evenly)  {pdf.name}"
            )
            continue
        if not pages:
            late += 1
            print(f'NO ANSWER PAGES FOUND  {pdf.name}')
            continue
        body = ',\n  '.join(
            json.dumps(
                {
                    **{k: p[k] for k in ('page', 'label', 'n', 'of')},
                    'section': p['row']['section'],
                    'at': p['at'],
                },
                ensure_ascii=False,
            )
            for p in pages
        )
        text = (
            f'{{"built": {json.dumps(now["built"])},\n "reading": '
            f'{json.dumps(now["reading"])},\n "pages": [\n  {body}\n]}}\n'
        )
        if not out.exists() or out.read_text(encoding='utf-8') != text:
            out.write_text(text, encoding='utf-8', newline='\n')
        without = [r['section'] for r in rows if not any(p['row'] is r for p in pages)]
        print(
            f'{len(pages)} answer pages by book '
            f'page{", none for " + ", ".join(without) if without else ""}  {pdf.name}'
        )
    return late


def beside(pdf: Path, what: str) -> Path:
    """Return a wksht's other PDFs.

    Product/wkshts/lec/ch.18/x.pdf -> product/wksht.answers/lec/ch.18/x.answers.pdf.
    """
    return (
        pdf.parents[3]
        / f'wksht.{what}'
        / pdf.parents[1].name
        / pdf.parent.name
        / f'{pdf.stem}.{what}.pdf'
    )


def answers_of(pdf: Path) -> Path:
    """Return the path of a wksht's answers."""
    return beside(pdf, 'answers')


def slides_of(pdf: Path) -> Path:
    """Return the path of a wksht's slides."""
    return beside(pdf, 'slides')


def slide_pages(pdf: Path) -> tuple[list[dict[str, Any]], list[int]]:
    """[{page, label, at}] for the slides PDF, and the pages whose title can't be read."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    out, lost = [], []
    if slides_of(pdf).exists():
        with pymupdf.open(slides_of(pdf)) as doc:
            for n, page in enumerate(doc, 1):
                m = SLIDE.match(page.get_text())
                if m:
                    out.append(
                        {
                            'page': n,
                            'label': f'{m[1]}: {" ".join(m[2].split())}',
                            'at': [round(seconds(m[3])), round(seconds(m[4]) + 1)],
                        }
                    )
                else:
                    lost.append(n)
    return out, lost


def built(made: Path, data: Path) -> str:
    """Return the hash of a PDF the builder made, or '' if there is none."""
    f = data / (made.name + '.sha256')
    return f.read_text(encoding='utf-8').split()[0] if f.exists() else ''


def main() -> None:
    """Do what the command line asks for."""
    utf8()
    check, score = '--check' in sys.argv, '--score' in sys.argv
    late, only = 0, {Path(a).stem for a in sys.argv[1:] if not a.startswith('--')}
    for pdf, data, transcript in wkshts():
        if only and pdf.stem not in only:
            continue
        if not answers_of(pdf).exists():
            late += 1
            print(f'NO ANSWERS PDF  {pdf.name}: build the wksht again')
            continue
        out = data / f'{pdf.name}.times.json'
        old = json.loads(out.read_text(encoding='utf-8')) if out.exists() else {}
        slides_hash = built(slides_of(pdf), data) if slides_of(pdf).exists() else ''
        if check:
            same = (
                old
                and old['built'] == built(answers_of(pdf), data)
                and old.get('slides_built', '') == slides_hash
            )
            state = 'ok' if same else 'out of date' if old else 'missing'
            late += state != 'ok'
            print(f'{state:12} {pdf.name}')
            continue
        spoken = said(transcript) if transcript.exists() else []
        pages = answer_pages(pdf, figure_labels(pdf, data))
        if score:
            hit = n = even = 0
            for half in (
                0,
                1,
            ):  # place the pages without half of the answers, then see when those are said

                def hide(w: str, half: int = half) -> bool:
                    return sum(map(ord, w)) % 2 == half

                for p in timed(pages, spoken, hide):
                    same = [
                        x
                        for x in pages
                        if x['slide'] == p['slide'] and x['from'] == p['from'] and 'at' in x
                    ]
                    if len(same) < 2 or 'at' not in p:
                        continue
                    i, wide = same.index(p), (p['to'] - p['from']) / len(same)
                    for w in p['new'] - set().union(*(x['words'] for x in same if x is not p)):
                        at = [t for t, x in spoken if x == w and p['from'] <= t < p['to']]
                        if at and hide(w):
                            n += 1
                            hit += any(p['at'][0] - 10 <= t <= p['at'][1] + 10 for t in at)
                            even += any(
                                p['from'] + i * wide - 10 <= t <= p['from'] + (i + 1) * wide + 10
                                for t in at
                            )
            print(
                f'{hit} of {n} answer words are said while their page shows ({even} if a '
                "slide's pages just shared its time "
                f'evenly)  {pdf.name}'
            )
            continue
        timed(pages, spoken)
        if not pages:
            print(f'NO ANSWER PAGES FOUND  {pdf.name}')
            continue
        keep = ('page', 'label', 'n', 'of', 'after', 'at')
        body = ',\n  '.join(
            json.dumps({k: p[k] for k in keep if p.get(k)}, ensure_ascii=False) for p in pages
        )
        slides, lost = slide_pages(pdf)
        shown = ',\n  '.join(json.dumps(s, ensure_ascii=False) for s in slides)
        text = (
            f'{{"built": {json.dumps(built(answers_of(pdf), data))},\n "pages": [\n  {body}\n],\n'
            f' "slides_built": {json.dumps(slides_hash)},\n "slides": [\n  {shown}\n]}}\n'
        )
        if not out.exists() or out.read_text(encoding='utf-8') != text:
            out.write_text(text, encoding='utf-8', newline='\n')
        if lost:
            late += 1
            print(f'SLIDE PAGES WITH NO TIMES  {lost}  {slides_of(pdf).name}')
        print(
            f'{len(pages)} answer pages, {sum(p["after"] for p in pages)} for after their '
            f'slide, {len(slides)} slides'
            f'{"" if spoken else ", NO TRANSCRIPT: slides only"}  {pdf.name}'
        )
    late += books(only, check, score)
    if late:
        sys.exit(1)


def test() -> None:
    """Both kinds of wksht, in a made-up course in a temporary folder.

    When each page goes with its vid, and which page of its book each goes with.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    def pdf(at: Path, *pages: list[str] | list[int | str]) -> None:
        """Make a PDF whose pages are lines of text.

        One that is a number is printed as an answer's page in the book is.
        """
        at.parent.mkdir(parents=True, exist_ok=True)
        with pymupdf.open() as doc:
            for lines in pages:
                page = doc.new_page()
                for i, x in enumerate(lines):
                    w = pymupdf.TextWriter(page.rect)
                    w.append(
                        (50, 60 + 20 * i), str(x), fontsize=CITED[0] if isinstance(x, int) else 12
                    )
                    w.write_text(
                        page,
                        color=tuple((CITED[1] >> s & 255) / 255 for s in (16, 8, 0))
                        if isinstance(x, int)
                        else (0, 0, 0),
                    )
            doc.save(at)

    def run(*args: str) -> tuple[int | str | None, str]:
        global ROOT
        was, sys.argv, ROOT, out, bad = (
            (sys.argv, ROOT),
            ['answer_times.py', *args],
            home,
            io.TextIOWrapper(io.BytesIO(), encoding='utf-8'),
            0,
        )
        try:
            with contextlib.redirect_stdout(out):
                main()
        except SystemExit as e:
            bad = e.code
        finally:
            sys.argv, ROOT = was
        out.flush()
        return bad, out.buffer.getvalue().decode('utf-8')

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        home = Path(d)
        c = home / 'kite.101'
        vid, own = (
            c / 'agent/lec/ch.01/wkshts/extracurricular.moss',
            c / 'agent/lec/ch.01/wkshts/hale',
        )
        words_, book = c / 'agent/lec/ch.01/vids/extracurricular.moss', c / 'source/reading/hale'
        for x in (vid, own, words_, book, c / 'agent/course'):
            x.mkdir(parents=True)
        (c / 'agent/course/course.json').write_text('{}', encoding='utf-8')

        def at(name: str) -> Path:
            return c / f'product/wkshts/lec/ch.01/{name}.wksht.pdf'

        for data, name in ((vid, 'moss'), (own, 'hale')):
            (data / f'{name}.wksht.md').write_text('a draft\n', encoding='utf-8')
            (data / f'{name}.wksht.answers.pdf.sha256').write_text('abc  it\n', encoding='utf-8')

        # a vid: its second page is what is said first, and its third is only practice
        def title(kind: str, n: int, says: str) -> str:
            return f'Slide 1: WKSHT {kind} {n}: {says} (0:00:00–0:01:59)'

        pdf(
            at('moss'),
            [title('Q', 1, 'Tails'), 'What steadies it?'],
            [title('Q', 2, 'Spars'), 'What is the frame?'],
            [title('Q', 3, 'More')],
        )
        pdf(
            answers_of(at('moss')),
            [title('A', 1, 'Tails'), 'What steadies it?', 'ribbon knots streamer'],
            [title('A', 2, 'Spars'), 'What is the frame?', 'wooden bamboo dowel'],
            [title('A', 3, 'More'), 'PRACTICE', 'ribbon'],
        )
        pdf(slides_of(at('moss')), ['Slide 1: Slide: A kite (0:00:00–0:01:59)'], ['no title'])
        (words_ / 'moss.transcript.words.md').write_text(
            ''.join(
                f'0:{s // 60:02}:{s % 60:02}.50 {w}\n'
                for s, w in [
                    *zip(range(2, 58, 5), ['wooden', 'bamboo', 'dowel'] * 4, strict=False),
                    *zip(range(62, 118, 5), ['ribbon', 'knots', 'streamer'] * 4, strict=False),
                ]
            ),
            encoding='utf-8',
        )
        # a book: two sections that share a page, and a table of its own that goes with the one it
        # leads to
        (book / 'readme.md').write_text(
            '## ch.01: Kites\n\n`chapters/01.pdf`\n\n| Section | Title | Printed | PDF |\n'
            '|---|---|---|---|\n| 1-1 | Sails | 10-12 | 1-3 |\n| 1-2 | Lines | 12-15 | 3-6 '
            '|\n',
            encoding='utf-8',
        )
        says = ('canvas', 'nylon', 'paper', 'thread', 'reels', 'swivel')
        pdf(book / 'chapters/01.pdf', *([w, 'kite'] for w in says))
        pdf(at('hale'), ['the questions'])
        pdf(
            answers_of(at('hale')),
            ['the first page'],
            ['1-1: WKSHT A 1/2: Cloth (p. 10)', 'canvas', 10],
            ['1-1: WKSHT A 2/2: Paper (p. 12)', 'paper', 12],
            ['Table 1: WKSHT A 1: Kinds (p. 13)', 'thread', 13],
            ['1-2: WKSHT A 1/2: Reels (p. 14)', 'reels', 14],
            ['1-2: WKSHT A 2/2: More (p. 15)', 'PRACTICE'],
        )

        bad, out = run('--check')
        assert bad == 1 and out.count('missing') == 2, out
        bad, out = run()
        assert (
            bad == 1
            and 'SLIDE PAGES WITH NO TIMES  [2]' in out
            and '3 answer pages, 1 for after their slide, 1 slides' in out
        ), out
        got = json.loads((vid / 'moss.wksht.pdf.times.json').read_text(encoding='utf-8'))
        one, two, three = got['pages']
        assert (
            two['at'][0] == 0
            and one['at'][1] == 120
            and two['at'][1] == one['at'][0]
            and abs(one['at'][0] - 60) <= STEP
        ), got
        assert (
            three['after']
            and 'at' not in three
            and got['built'] == 'abc'
            and got['slides'] == [{'page': 1, 'label': 'Slide 1: A kite', 'at': [0, 120]}]
        ), got
        got = json.loads((own / 'hale.wksht.pdf.times.json').read_text(encoding='utf-8'))['pages']
        assert [(p['page'], p['section']) for p in got] == [
            (2, '1-1'),
            (3, '1-1'),
            (4, '1-2'),
            (5, '1-2'),
            (6, '1-2'),
        ], got
        assert (
            [int(p['at'][0]) for p in got] == [1, 3, 4, 5, 6]
            and got[-1]['at'][1] == 7
            and all(p['at'][1] <= q['at'][0] for p, q in pairwise(got))
        ), got
        assert run('--check')[0] == 0
        bad, out = run('--score')
        assert (
            bad == 0
            and re.search(r'^(\d+) of \1 answer words are said', out, re.MULTILINE)
            and re.search(r"^(\d+) of \1 pages are where the book's words", out, re.MULTILINE)
        ), out
        (own / 'hale.wksht.answers.pdf.sha256').write_text('def\n', encoding='utf-8')
        bad, out = run('--check', 'hale.wksht.pdf')
        assert bad == 1 and out.split()[:3] == ['out', 'of', 'date'] and out.count('\n') == 1, out
        answers_of(at('moss')).unlink()
        assert 'NO ANSWERS PDF  moss' in run()[1]

        # a covered figure: each part's page goes where its own labels are said, not the order
        # they're in. And a slide too short for its pages is shared evenly
        own_data = c / 'agent/lec/ch.01/wkshts/extracurricular.lark'
        spoken = c / 'agent/lec/ch.01/vids/extracurricular.lark'
        for x in (own_data, spoken):
            x.mkdir(parents=True)
        (own_data / 'lark.wksht.md').write_text(
            '## Before\n\n[a](figure:1-1.frame)\n\n## Slide 1: Frame (0:00:00–0:01:59)\n\n'
            '![a](figure:9-9.gone)\n\n![b](figure:1-1.frame)\n',
            encoding='utf-8',
        )
        (own_data.parent / 'ch.01.figures.json').write_text(
            json.dumps(
                {
                    'pdf': 'source/figures.pdf',
                    'first_page': 10,
                    'figures': {
                        '1-1.frame': {
                            'page': 10,
                            'blank': ['spar', 'spool'],
                            'parts': [[0, 0, 300, 100], [0, 150, 300, 260]],
                        }
                    },
                }
            ),
            encoding='utf-8',
        )
        with pymupdf.open() as doc:
            page = doc.new_page()
            page.insert_text((50, 60), 'spar')
            page.insert_text((50, 200), 'spool')
            doc.save(c / 'source/figures.pdf')

        def covered(k: int) -> list[str]:
            return [
                f'Slide 1: WKSHT A {k}: Frame (0:00:00–0:01:59)',
                f'Figure 1-1. The frame (p. 10, part {k} of 2)',
            ]

        quick = 'WKSHT A {}/2: Quick (0:02:00–0:02:03)'
        pdf(at('lark'), ['the questions'])
        pdf(
            answers_of(at('lark')),
            covered(1),
            covered(2),
            [f'Slide 2: {quick.format(1)}', 'swivel'],
            [f'Slide 2: {quick.format(2)}', 'thread'],
        )
        (spoken / 'lark.transcript.words.md').write_text(
            ''.join(
                f'0:{s // 60:02}:{s % 60:02}.50 {"spool" if s < 60 else "spar"}\n'
                for s in range(2, 118, 4)
            )
            + '0:02:00.50 swivel\n0:02:02.50 thread\n',
            encoding='utf-8',
        )
        assert run('lark.wksht.pdf')[0] == 0
        got = json.loads((own_data / 'lark.wksht.pdf.times.json').read_text(encoding='utf-8'))
        first, second, third, fourth = (p['at'] for p in got['pages'])
        assert second[1] <= first[0], 'the part whose label is said first comes first'
        assert (third, fourth) == ([120, 122], [122, 124]), got

        # a wksht that nothing can be found for is named
        pdf(answers_of(at('lark')), ['no title'])
        assert 'NO ANSWER PAGES FOUND  lark' in run('lark.wksht.pdf')[1]
        pdf(answers_of(at('hale')), ['the first page'])
        assert 'NO ANSWER PAGES FOUND  hale' in run('hale.wksht.pdf')[1]
        answers_of(at('hale')).unlink()
        bad, out = run('hale.wksht.pdf')
        assert bad == 1 and out.startswith('NO ANSWERS PDF  hale'), out
        other, its = c / 'agent/lec/ch.01/wkshts/reed', c / 'source/reading/reed'
        for x in (other, its):
            x.mkdir(parents=True)
        (other / 'reed.wksht.md').write_text('a draft\n', encoding='utf-8')
        (its / 'readme.md').write_text('## ch.02: Another\n', encoding='utf-8')
        pdf(at('reed'), ['the questions'])
        assert run('reed.wksht.pdf')[1].startswith('NO READING TABLE  reed')
    print('answer_times.py: all right')


if __name__ == '__main__':
    test() if sys.argv[1:] == ['test'] else main()
