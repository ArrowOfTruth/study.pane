"""Put the pane in use: its code, and the Android app that passed every test.

    python tools/put.py                  every file that changed goes to the pane in use, once. All or nothing: if one can't be put, every other one goes back
    python tools/put.py status           what would go
    python tools/put.py back <commit>    if a new Android app turns out bad: build it as it was at that commit, and test it (about ten minutes)
    python tools/put.py --back           and bring that one to the tablet
    python tools/put.py test

Only from a copy for working on the code (source/where.py says how it knows the one in use). It stops when a test hasn't passed on the code as it is (tested.py), when the pane
doesn't get along with your own courses, or when a file in use was changed there. Afterwards it runs the command that study.pane.places.json gives as "after", with the names of
the files that changed: for what's made from them.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import tested
from repo import AWAY, DEV, LIVE, PANE, TRIAL, digest, files, git

UNDO, BASE = AWAY / 'build/pane.undo', TRIAL / 'put.json'  # every file as it was, while a put is under way; and what each one was after the last
APP = LIVE / tested.APP
RULES = 'source/page/rules.js'


class Copies:
    """The two copies of source/: this one, and the one in use."""
    def __init__(self, new, use, base, undo, names):
        self.new, self.use, self.base, self.its, self.names = new, use, base, undo, names

    def look(self):
        """(the files that would go, the ones that were changed in use)."""
        was = json.loads(self.base.read_text(encoding='utf-8')) if self.base.exists() else {}
        h = lambda at, n: digest(at / n) if (at / n).is_file() else None
        go = [n for n in sorted({*self.names(), *was}) if h(self.new, n) != h(self.use, n)]
        return go, [n for n in go if h(self.use, n) != was.get(n)]

    @staticmethod
    def one(a, b):
        """Have b be what a is: the same file, or none. OneDrive can hold a file for a moment."""
        for left in range(10, -1, -1):
            try:
                if not a.is_file():
                    return b.unlink(missing_ok=True)
                b.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(a, b)
                break
            except PermissionError:
                if not left:
                    raise
                time.sleep(0.5)
        if a.read_bytes() != b.read_bytes():
            raise OSError(f'{b.as_posix()} did not arrive whole')

    def undo(self):
        """Put back every file of a put that didn't get to its end, also one that was cut off. Whether there was one."""
        f = self.its / 'files.json'
        if not f.exists():
            return False
        for n, was in json.loads(f.read_text(encoding='utf-8')).items():
            if (digest(self.use / n) if (self.use / n).is_file() else None) in was:
                self.one(self.its / 'was' / n, self.use / n)
            else:
                print(f'Left as it is, since it changed meanwhile: {n}')
        shutil.rmtree(self.its)
        return True

    def put(self, last=lambda: None):
        go, _ = self.look()
        shutil.rmtree(self.its, ignore_errors=True)
        for n in go:
            self.one(self.use / n, self.its / 'was' / n)
        h = lambda at, n: digest(at / n) if (at / n).is_file() else None
        self.its.mkdir(parents=True, exist_ok=True)
        (self.its / 'files.json').write_text(json.dumps({n: [h(self.use, n), h(self.new, n)] for n in go}), encoding='utf-8')
        try:
            for n in go:
                self.one(self.new / n, self.use / n)
            last()
        except BaseException as e:  # the app didn't get there, or Ctrl+C: nothing half done stays
            self.undo()
            print(f"Every file is back as it was, and nothing was put in use{'' if isinstance(e, SystemExit) else f': {e}'}.")
            raise
        shutil.rmtree(self.its, ignore_errors=True)
        self.base.parent.mkdir(parents=True, exist_ok=True)
        self.base.write_text(json.dumps({n: digest(self.new / n) for n in self.names()}, indent=0) + '\n', encoding='utf-8')
        return go


def copies():
    return Copies(PANE, LIVE, BASE, UNDO, lambda: [n for n in files() if n.startswith('source/')])


def ready():
    """Stop unless every test has passed. What brings the Android app along."""
    r, b = tested.read(), tested.builder()
    apk = tested.contents()
    need = {k: v for k in tested.RUN if (v := tested.left(k, r.get(k, {}) if k != 'tablet' or apk and r.get(k, {}).get('apk') == apk else {}))}
    if need:
        sys.exit('Not every test has passed on the code as it is now. Run:\n' + '\n'.join(f"  {tested.RUN[k]}    ({', '.join(v)})" for k, v in need.items()) + '\nNothing was put in use.')
    env = {k: v for k, v in os.environ.items() if k != 'STUDY_PANE_COURSES'}
    if subprocess.run(['node', '--test', str(PANE / tested.YOURS)], env=env, stdout=subprocess.DEVNULL).returncode:  # the tests ran on made-up courses
        sys.exit(f'The pane as it is now does not get along with your own courses: node --test {(PANE / tested.YOURS).as_posix()} says why. Nothing was put in use.')
    for k in tested.RUN:
        if r[k].get('again'):
            print(tested.again(r[k]))
    return lambda: tested.deliver(tested.APK, APP, r['tablet']['apk'], b) and print('The Android app that passed its tests: put in use too.')


def back(commit):
    """Build the Android app as it was at an older commit, with a new version number so tablets take it, and run that commit's own tests on it."""
    c = git('rev-parse', '-q', '--verify', f'{commit}^{{commit}}', check=False)
    if not c:
        sys.exit(f'There is no commit {commit}.')
    shape = lambda text: int(text.split('SNAPSHOT = ')[1].split(';')[0])
    if shape(git('show', f'{c}:{RULES}')) < shape((LIVE / RULES).read_text(encoding='utf-8')):
        sys.exit(f"The app of {c[:7]} can't show the list the pane makes now (SNAPSHOT in rules.js).")
    at, made = AWAY / 'build/back', AWAY / 'build/back.app'
    said = at.with_name('back.places.json')
    drop = lambda: (git('worktree', 'remove', '--force', str(at), check=False), shutil.rmtree(at, ignore_errors=True), git('worktree', 'prune'), said.unlink(missing_ok=True))
    drop()
    tested.write('back', None)
    git('worktree', 'add', '--detach', str(at), c)
    try:
        shutil.copyfile(PANE.with_name(f'{PANE.name}.places.json'), said)
        run = lambda f, *a: subprocess.run([sys.executable, '-X', 'utf8', str(at / 'source' / f), *map(str, a)]).returncode
        apk = made / 'study.pane.apk'
        apk.unlink(missing_ok=True)
        if run('android/build_app.py', '--out', made):
            sys.exit('It could not be built. Nothing was changed.')
        want = tested.builder().contents(apk)
        if run('tests/tablet.py', '--apk', apk) or tested.builder().contents(apk) != want:
            sys.exit('It did not pass its tests. Nothing was changed.')
    finally:
        drop()
    tested.write('back', {'code': c, 'apk': want})
    print(f'The app of {c[:7]} passed its tests. To bring it to the tablet: tools/put.py --back')


def put_back():
    r = tested.read().get('back')
    if not r:
        sys.exit('No older app is ready: tools/put.py back <commit> builds and tests it.')
    new = tested.deliver(AWAY / 'build/back.app/study.pane.apk', APP, r['apk'], tested.builder())
    tested.write('back', None)
    print(f"The Android app of {r['code'][:7]}: {'put in use' if new else 'there already'}. The code is as it was: put it right here, and the next put brings the newer app.")


def test():
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        a, b = t / 'new', t / 'use'
        w = lambda at, n, s: ((at / n).parent.mkdir(parents=True, exist_ok=True), (at / n).write_text(s))
        names = lambda: sorted(f.relative_to(a).as_posix() for f in a.rglob('*') if f.is_file())
        c = Copies(a, b, t / 'put.json', t / 'undo', names)
        w(a, 'source/x.js', '1'), w(a, 'source/d/y.js', '1'), w(b, 'source/android/signing/key', 'k')
        assert c.put() == ['source/d/y.js', 'source/x.js'] and c.look() == ([], []), 'the first time'
        w(a, 'source/x.js', '2'), (a / 'source/d/y.js').unlink(), w(a, 'source/z.js', '1')

        def fails():
            raise SystemExit('no app')
        try:
            c.put(fails)
            raise AssertionError('it went on')
        except SystemExit:
            pass
        assert (b / 'source/x.js').read_text() == '1' and (b / 'source/d/y.js').exists() and not (b / 'source/z.js').exists(), 'nothing half done'
        assert c.put() == ['source/d/y.js', 'source/x.js', 'source/z.js'] and not (b / 'source/d/y.js').exists() and (b / 'source/android/signing/key').exists(), 'one that is gone goes there too, and what was never ours stays'
        w(b, 'source/x.js', 'theirs'), w(a, 'source/x.js', '3')
        assert c.look() == (['source/x.js'], ['source/x.js']), 'changed in use'
    print('put.py: all right')


def main(a):
    if a == ['test']:
        return test()
    if not DEV:
        sys.exit('This is the pane in use, or the only copy: there is nowhere to put it.')
    c = copies()
    if c.undo():
        print('The last put was cut off. What it had done is undone.')
    if a == ['--back']:
        return put_back()
    if a[:1] == ['back'] and len(a) == 2:
        return back(a[1])
    if a not in ([], ['status']):
        sys.exit(__doc__)
    go, theirs = c.look()
    if theirs:
        sys.exit('Changed in use, and not here:\n  ' + '\n  '.join(theirs) + '\nPut the two together here first. Nothing was put in use.')
    if not go or a:
        print('\n'.join(['Would go:', *(f'  {n}' for n in go)]) if go else 'The pane in use is the same.')
        return 0
    done = c.put(ready())
    print('Put in use:\n  ' + '\n  '.join(done))
    said = json.loads(PANE.with_name(f'{PANE.name}.places.json').read_text(encoding='utf-8')).get('after')
    return subprocess.run([*said, *done]).returncode if said else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
