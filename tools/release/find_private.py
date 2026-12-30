"""Look for anything private before it goes to GitHub, where everyone can read it.

    python tools/release/find_private.py         in every file, and in every commit that
        GitHub doesn't have yet: its files, its message, and who it says made it
    python tools/release/find_private.py hook    have Git do that before each push, in this copy
        of the repo
    python tools/release/find_private.py text    in the text on its standard input, such as a
        comment or a branch's name. It says where, and never what
    python tools/release/find_private.py test

It looks for email addresses, keys, and folders of someone's own, and for the words in private.txt,
which is in the folder for what is tried (AWAY in tools/common/where.py) and never here: people,
courses, books, and computers. Each course in the courses folder adds its own names by itself. A
push stops when it finds one, or when there is no private.txt.
"""

import json
import re
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import repo
from repo import AWAY, HOME, PANE, git
from where import courses, its, sure

WORDS = AWAY / 'private.txt'  # one on each line. #: a remark
SHAPES = {
    'an email address': (
        r'(?!noreply@)\b[\w.+-]+@(?!(?:users\.)?noreply\.)(?:[\w-]+\.)+(?:com|net|org|'
        r'edu|gov|io|me)\b'
    ),
    'a key': (
        r'-----BEGIN [A-Z ]*PRIVATE '
        r'KEY|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}|\bAKIA[0-9A-Z]{16}\b|'
        r'\beyJ[\w-]{20,}\.eyJ[\w-]{20,}'
    ),
    "someone's own folder": (
        r'(?i)\bC:[\\/]+(?:Users|OneDrive|Documents)\b|/(?:home|Users)/(?!runner\b)'
        r'[a-z]\w+/'
    ),
}
FILES = re.compile(
    r'(?i)\.(?:jks|keystore|p12|pfx|pem|key|apk|pdf|docx?|pptx?)$|(?:^|/)(?:password\.txt|'
    r'key\.json|signing|cloud\.sync|progress)(?:/|$)'
)  # these never belong here


def words() -> list[str]:
    """Return what nobody else should read: the list, and every course's own names."""
    if not WORDS.exists():
        sys.exit(
            f'There is no list of private words ({WORDS}), so nothing can be pushed from here.'
        )
    its_words: list[str | None] = [
        w
        for w in (x.split('#')[0].strip() for x in WORDS.read_text(encoding='utf-8').splitlines())
        if w
    ]
    for d in courses(HOME):
        c = json.loads(sure(its(d, 'course.json')).read_text(encoding='utf-8'))
        books = [c[k] for k in ('lecture_book', 'lab_book') if isinstance(c.get(k), dict)]
        its_words += [
            d.name,
            c.get('code'),
            c.get('name'),
            *(b.get(k) for b in books for k in ('id', 'short')),
            *(k for k in c.get('other_books', {}) if k[0] != '_'),
        ]
        for k, s in c.get('extracurricular_sources', {}).items():
            if isinstance(s, dict):
                its_words += [
                    k if '.' in k else None,
                    *re.split(r'[()]', re.sub(r'^Professor ', '', s.get('name', ''))),
                ]
        its_words += [c.get('professor')]
    return sorted(
        {w.strip() for w in its_words if w is not None and len(w.strip()) > 2}, key=str.lower
    )


def finder(some: list[str]) -> re.Pattern[str]:
    """Return a pattern for all of these words, whole and in any case.

    With a dot, a space, both, or nothing between their parts.
    """
    return re.compile(
        '|'.join(
            r'(?<![a-z0-9])'
            + r'[\W_]{0,2}'.join(map(re.escape, re.split(r'[\W_]+', w)))
            + r'(?![a-z0-9])'
            for w in some
        )
        or r'(?!)',
        re.IGNORECASE,
    )


def found(text: str, private: re.Pattern[str]) -> Iterator[tuple[int, str]]:
    """What's in this text that shouldn't be: (the line's number, what it is)."""
    for i, line in enumerate(text.splitlines(), 1):
        for m in private.finditer(line):
            yield i, f'a private word: {m[0]}'
        for what, shape in SHAPES.items():
            if m := re.search(shape, line):
                yield i, f'{what}: {m[0][:60]}'


def in_text(text: str) -> list[str]:
    """What's in a text or a name that shouldn't be, a line each: where it is, and never the word.

    A word is found across two lines too.
    """
    bad: list[tuple[int, str]] = []
    shapes = {what: re.compile(x) for what, x in SHAPES.items()}
    for what, shape in {'a private word': finder(words()), **shapes}.items():
        for m in shape.finditer(text):
            line = text.count('\n', 0, m.start()) + 1
            at = m.start() - text.rfind('\n', 0, m.start())
            letters = f'letters {at} to {at + len(m[0]) - 1}'
            bad.append((m.start(), f'line {line}, {letters}: {what}'))
    return [says for _, says in sorted(bad)]


def stop_text(what: str, text: str) -> None:
    """End here if there's anything private in a text that's about to be sent."""
    if bad := in_text(text):
        sys.exit(f'NOT SENT. In {what} is something private:\n  ' + '\n  '.join(bad))


def look() -> list[str]:
    """Everything that shouldn't be there, a line each."""
    private = finder(words())
    bad: list[str] = []
    new = list(git('rev-list', '--all', '--not', '--remotes').splitlines())
    seen = {}
    for n in repo.files():
        seen[git('hash-object', str(PANE / n))] = (n, (PANE / n).read_bytes())
    for c in new:
        for i, what in found(git('show', '-s', '--format=%an <%ae>%n%cn <%ce>%n%B', c), private):
            bad.append(f'{c[:7]}, its {"author" if i < 3 else "message"}: {what}')
        for line in git('-c', 'core.quotepath=off', 'ls-tree', '-r', c).splitlines():
            (_, _, h), n = line.split('\t')[0].split(), line.split('\t')[1]
            if h not in seen:
                seen[h] = (
                    f'{n} ({c[:7]})',
                    subprocess.run(
                        ['git', '-C', str(PANE), 'cat-file', 'blob', h],
                        capture_output=True,
                        check=False,
                    ).stdout,
                )
    for n, b in seen.values():
        if FILES.search(n.split(' (')[0]):
            bad.append(f"{n}: that kind of file doesn't belong here")
        bad += [f'{n}: its name has {what}' for _, what in found(n, private)]
        bad += [
            f'{n}:{i}: {what}'
            for i, what in found(
                b.decode('utf-8', 'replace')
                if b'\0' not in b[:8000]
                else re.sub(rb'[^\x20-\x7e]+', b'\n', b).decode(),
                private,
            )
        ]
    return bad


def stop() -> None:
    """End here if there's anything private."""
    bad = look()
    if bad:
        sys.exit(
            'NOT PUSHED. This would be private no more:\n  '
            + '\n  '.join(bad[:60])
            + (f'\n  and {len(bad) - 60} more' if len(bad) > 60 else '')
        )


def test() -> None:
    """Check this script on made-up cases."""
    f = finder(['dr.lark', 'KITE 101', 'Ox'])

    def hits(t: str) -> list[str]:
        return [w.split(': ', 1)[1] for _, w in found(t, f)]

    assert hits('by Dr. Lark') == ['Dr. Lark'] and hits('by dr lark') == ['dr lark']
    assert (
        hits('kite.101.ch.01') == ['kite.101']
        and hits('KITE101') == ['KITE101']
        and not hits('kite.1015')
        and not hits('oxen, larks')
        and hits('the ox')
    )
    at = '@'
    assert (
        hits(f'me{at}example.com')
        and not hits(f'1+x{at}users.noreply.github.com')
        and not hits(f'noreply{at}noreply.github.com')
    )
    assert (
        hits('C:' + '/' + 'Users/x')
        and hits('-----BEGIN ' + 'RSA PRIVATE KEY')
        and not hits('C:/Android/x')
    )
    assert (
        FILES.search('a/study.pane.jks')
        and FILES.search('apps/android/signing/x')
        and FILES.search('b.pdf')
        and not FILES.search('apps/windows/page/pdf.ts')
        and not FILES.search('apps/windows/progress.ts')
    )
    print('find_private.py: all right')


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['test']:
        test()
    elif a == ['hook']:
        f = PANE / '.git/hooks/pre-push'
        f.write_text(
            f'#!/bin/sh\nexec "{sys.executable.replace(chr(92), "/")}" -X utf8 '
            'tools/release/find_private.py\n',
            encoding='utf-8',
            newline='\n',
        )
        print('Git looks before each push now.')
    elif a == ['text']:
        stop_text('the text', sys.stdin.read())
        print('Nothing private.')
    elif not a:
        stop()
        print('Nothing private.')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
