"""What the study pane's tests passed on, so only a tested pane, and only the very app that was tested, is put in use (2026.12.24).

The rule (the user's, 2026.12.25): every test has to have passed on the very app and code that go out. Not all in one run: when a few fail because of
the tests themselves, only those run again, and so does any test whose own code, or a helper it uses, changed since. A change to the app or the pane
makes them all due again. A test that failed and then passed with nothing changed counts, but it's named each time, since it can be a fault that shows only now and then.

run.js and tablet.py write down each test in pane.trial/tested.json, in the folder for what is tried (AWAY in source/where.py), as soon as it has ended, so a run that's stopped loses nothing:

    { "windows": { "app": a hash of the pane's code, "passed": { test: a hash of what it's made of }, "failed": the same, "again": [the ones that failed, and then passed unchanged] },
      "tablet":  { the same, with "apk": the hash of what's in the app (contents in build_app.py), which is APK here } }

On GitHub's computers (.github/workflows/tests.yml) each test is written in the file PANE_RESULTS names instead, and `tools/github.py check` takes that up here. It's the same rule, wherever a test ran.

    python tools/tested.py                  what has passed on the code as it is now, and what is left
    python tools/tested.py before windows   what is to be tested, and what's left of it, for run.js to ask before it starts
    python tools/tested.py went windows     and how it went, on the standard input: { before, went: { test: whether it passed } }
    python tools/tested.py test
"""
import hashlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

from repo import DEV, PANE, SYNC, TRIAL

SOURCE = 'source/'
APP = 'cloud.sync/tablet/study.pane.apk'  # where the tablet gets it from, in the pane in use
APK = SYNC / 'tablet/study.pane.apk'  # and here: the one the tests have been running on
YOURS = 'source/tests/unit/courses.js'  # what the pane needs of a course's files
RECORD = TRIAL / 'tested.json'
RESULTS = os.environ.get('PANE_RESULTS')
RUN = {'windows': 'node source/tests/run.js --windows --left', 'tablet': 'python source/tests/tablet.py --left'}


def load(name, at):
    """A script of that copy's pane, by its path in source/."""
    s = importlib.util.spec_from_file_location(Path(name).stem, at / SOURCE / name)
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


def builder(at=PANE):
    """That copy's build_app.py."""
    return load('android/build_app.py', at)


def sha(f):
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def pane(at=PANE, without=()):
    """One hash of all the pane's code, the app's and the tests' too, unless it's without those folders. Line endings don't count: git can change them."""
    h, top = hashlib.sha256(), at / SOURCE
    for f in sorted((p for p in top.rglob('*') if p.is_file()), key=lambda p: p.relative_to(top).as_posix()):  # the same order on every computer
        n = f.relative_to(top)
        if not {'signing', '__pycache__'} & set(n.parts) and n.name != 'updates.skipped.json' and n.parts[0] not in without:
            h.update(f'{n.as_posix()}\n'.encode() + f.read_bytes().replace(b'\r\n', b'\n'))
    return h.hexdigest()


def code(kind, at=PANE):
    """What's to be tested, as it is now: { app: a hash of it, tests: { test: a hash of what it's made of } }."""
    its = load('tests/covers.py', at).tests(kind)
    if kind == 'tablet':
        return {'app': builder(at).fingerprint(), 'tests': its}
    around = b''.join((at / SOURCE / 'tests' / f).read_bytes().replace(b'\r\n', b'\n') for f in ('harness.js', 'run.js'))
    its = {t: hashlib.sha256(h.encode() + around).hexdigest() for t, h in its.items() if t != 'hotkeys'}  # that one presses a real key, so it runs only when it's named
    return {'app': pane(at, ('android', 'tests')), 'tests': {**its, 'unit': pane(at)}}  # the unit tests are one: they take a second, and read the tests and the Android app too


def read(record=RECORD):
    return json.loads(record.read_text(encoding='utf-8')) if record.exists() else {}


def write(what, entry, record=RECORD):
    r = read(record)
    r.pop(what, None)
    if entry:
        r[what] = {**entry, 'when': time.strftime('%Y.%m.%d %H:%M')}
    record.parent.mkdir(parents=True, exist_ok=True)
    new = record.with_suffix('.new')
    new.write_text(json.dumps(r, indent=1) + '\n', encoding='utf-8')
    new.replace(record)


def went(kind, before, how, record=RECORD, now=None, apk=None):
    """Write down how some tests went. before: code() when they began. how: { test: whether it passed }. apk: the hash of the app's file they ran on.
    What changed while they ran isn't written down. False when that's the app itself."""
    now = now or code(kind)
    if now['app'] != before['app']:
        return False
    r = read(record).get(kind, {})
    if r.get('app') != before['app'] or r.get('apk') != apk:
        r = {'app': before['app'], **({'apk': apk} if apk else {}), 'passed': {}, 'failed': {}, 'again': []}  # another app: nothing has passed on it yet
    for t, ok in how.items():
        h = before['tests'].get(t)
        if not h or now['tests'].get(t) != h:
            continue
        if ok:
            if r['failed'].pop(t, None) == h and t not in r['again']:
                r['again'].append(t)
            r['passed'][t] = h
        else:
            r['passed'].pop(t, None)
            r['failed'][t] = h
    write(kind, r, record)
    return True


def tell(kind, before, how, apk=None, took=None):
    """How some tests went, just now: into the record here, or into GitHub's results. False when the code changed meanwhile."""
    if RESULTS:
        with open(RESULTS, 'a', encoding='utf-8') as f:
            f.write(json.dumps({'kind': kind, 'before': before, 'how': how, 'apk': apk, 'took': took or {}}) + '\n')
        return True
    return went(kind, before, how, apk=apk)


def take(lines, record=RECORD, now=None):
    """Take up results from GitHub, in the order they came. Which of them are of other code than what's here now: they don't count."""
    now, other = now or {k: code(k) for k in RUN}, []
    for x in map(json.loads, lines):
        if not went(x['kind'], x['before'], x['how'], record, now[x['kind']], x['apk']):
            other += x['how']
    return other


def left(kind, r=None, now=None):
    """The tests that haven't passed on the app and the code as they are."""
    r, now = read().get(kind, {}) if r is None else r, now or code(kind)
    had = r.get('passed', {}) if r.get('app') == now['app'] else {}
    return [t for t, h in now['tests'].items() if had.get(t) != h]


def contents():
    """The hash of what's in the app that's here, or None."""
    return builder().contents(APK) if APK.exists() else None


def kept():
    """That app, if it's still the one the code makes: the rest of the tests run on the same one."""
    r = read().get('tablet', {})
    return APK if r.get('apk') and r.get('app') == builder().fingerprint() and contents() == r['apk'] else None


def say(kind, r=None, now=None):
    """Where it stands, in a line or two."""
    r, now = read().get(kind, {}) if r is None else r, now or code(kind)
    rest = left(kind, r, now)
    out = f"For tools/put.py, {len(now['tests']) - len(rest)} of {len(now['tests'])} have passed on {'this app' if kind == 'tablet' else 'the pane as it is'}." + (f" Left: {', '.join(rest)}" if rest else '')
    return out + ('\n' + again(r) if r.get('app') == now['app'] and r.get('again') else '')


def again(r):
    return f"FAILED ONCE, then passed with nothing changed: {', '.join(r['again'])}. Look at why: it can be a fault that shows only now and then."


def deliver(apk, to, want, b):
    """Put the app where the tablet gets it, if what's in it is what was tested, it's newer, and it's signed with the one key. b: build_app.py."""
    if not apk.exists() or b.contents(apk) != want:
        sys.exit("The app isn't the one that was tested. Nothing was delivered.")
    if b.signer(apk) != b.SIGNER:
        sys.exit('The app is signed with another key than the one in use, so no tablet would take it. Nothing was delivered.')
    if to.exists():
        if b.contents(to) == want:
            return False
        if b.version(apk) <= b.version(to):
            sys.exit(f'The app is not newer ({b.version(apk)}) than the one in use ({b.version(to)}), so no tablet would take it. Run tools/github.py check again: that builds it again. Nothing was delivered.')
    to.parent.mkdir(parents=True, exist_ok=True)
    new = to.with_suffix('.new')
    shutil.copyfile(apk, new)
    if sha(new) != sha(apk):
        sys.exit(f'{to} did not arrive whole. Run it again.')
    new.replace(to)
    return True


def report():
    if not DEV:
        sys.exit('The tests are only recorded in a copy for working on the code (source/where.py).')
    for k, run in RUN.items():
        r = read().get(k, {}) if k != 'tablet' or kept() else {}
        print(f"{run}\n    {say(k, r)}")


def test():
    class Signed:  # stands in for build_app.py: an app here is "<key> <version> <what's in it>"
        SIGNER = 'key'
        contents = staticmethod(lambda f: f.read_text().split()[2])
        signer = staticmethod(lambda f: f.read_text().split()[0])
        version = staticmethod(lambda f: int(f.read_text().split()[1]))

    def stops(f, *a):
        try:
            f(*a)
        except SystemExit as e:
            return str(e)
        raise AssertionError('it went on')

    now = {'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}}, 'tablet': {'app': 't', 'tests': {'c': '3', 'd': '4'}}}
    passed = {'app': 't', 'passed': {'c': '3', 'd': '4'}}
    assert left('tablet', passed, now['tablet']) == [] and left('tablet', {**passed, 'app': 'old'}, now['tablet']) == left('tablet', {}, now['tablet']) == ['c', 'd'], 'the app changed since: all of them'
    assert left('tablet', {**passed, 'passed': {'c': '3', 'd': 'old'}}, now['tablet']) == ['d'], 'only that test changed since'
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        r, new, to = t / 'r.json', t / 'new.apk', t / 'use/a.apk'
        n = now['tablet']
        go = lambda how, before=n, after=n, apk='x': went('tablet', before, how, r, after, apk)
        rest = lambda after=n: left('tablet', read(r).get('tablet', {}), after)
        assert not go({'c': True}, after={**n, 'app': 'new'}) and not r.exists(), 'the app changed while they ran'
        assert go({'c': True, 'd': False}) and rest() == ['d'] and read(r)['tablet']['again'] == []
        assert go({'d': True}) and rest() == [] and read(r)['tablet']['again'] == ['d'], 'failed, then passed with nothing changed: told'
        assert 'd' in say('tablet', read(r)['tablet'], n) and '2 of 2' in say('tablet', read(r)['tablet'], n)
        assert go({'c': False}) and rest() == ['c'], 'a failure takes back what passed before'
        fixed = {**n, 'tests': {**n['tests'], 'c': '3b'}}
        assert rest(fixed) == ['c'] and go({'c': True}, fixed, fixed) and rest(fixed) == [] and read(r)['tablet']['again'] == ['d'], 'that test was put right, so it is not told'
        assert go({'c': True}, n, fixed) and rest(fixed) == [], 'a test that changed while it ran is not written down'
        assert go({'c': True}, apk='y') and rest() == ['d'], 'another file of the app: from the start'
        assert went('windows', now['windows'], {'a': True, 'hotkeys': True}, r, now['windows']) and list(read(r)['windows']['passed']) == ['a']
        write('tablet', None, r)
        assert list(read(r)) == ['windows']
        lines = [json.dumps({'kind': 'tablet', 'before': n if x != 'old' else {**n, 'app': 'old'}, 'how': {t_: x is True}, 'apk': 'z'}) for t_, x in (('c', False), ('d', True), ('c', True), ('d', 'old'))]
        assert take(lines, r, now) == ['d'] and rest() == [] and read(r)['tablet']['again'] == ['c'], "GitHub's results, in order, without the ones of other code"
        new.write_text('key 5 x')
        assert deliver(new, to, 'x', Signed) and to.read_text() == 'key 5 x'
        new.write_text('key 6 x')
        assert not deliver(new, to, 'x', Signed) and to.read_text() == 'key 5 x', 'the same one, built again, is left alone'
        for text, why in (('key 5 y', 'not newer'), ('key 4 y', 'not newer'), ('other 9 y', 'another key'), ('key 9 z', "isn't the one")):
            new.write_text(text)
            assert why in stops(deliver, new, to, 'y', Signed) and to.read_text() == 'key 5 x', why
        new.write_text('key 6 y')
        assert deliver(new, to, 'y', Signed) and to.read_text() == 'key 6 y' and not to.with_suffix('.new').exists()
        for n, s in (('page/a.js', 'a\n'), ('android/signing/k', 'k'), ('updates.skipped.json', '{}')):
            f = t / SOURCE / n
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(s.encode())
        was = pane(t)
        (t / SOURCE / 'page/a.js').write_bytes(b'a\r\n')
        (t / SOURCE / 'android/signing/k').write_bytes(b'k2')
        (t / SOURCE / 'updates.skipped.json').write_bytes(b'{"x": 1}')
        assert pane(t) == was, 'line endings, the key, and what failed before are not the code'
        (t / SOURCE / 'page/a.js').write_bytes(b'b\n')
        assert pane(t) != was and pane(t, ('page',)) == pane(t, ('page', 'tests')) != pane(t)
    print('tested.py: all right')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['test']:
        test()
    elif a == ['before', 'windows']:
        print(json.dumps({**(c := code('windows')), 'left': left('windows', None, c)}))
    elif a == ['went', 'windows']:
        x = json.load(sys.stdin)
        if DEV or RESULTS:
            ok = all([tell('windows', x['before'], {k: v}) for k, v in x['went'].items()])
            print('' if RESULTS else say('windows') if ok else 'The code changed while the tests ran, so this run does not count for tools/put.py.')
    elif not a:
        report()
    else:
        sys.exit(__doc__)
