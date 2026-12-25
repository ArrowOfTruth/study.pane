"""Keep what the study pane is made of up to date: Electron, what makes its installer, Google's libraries in the Android app, and the Android build tools.

    python source/updates.py                      what's newer (seconds; changes nothing)
    python source/updates.py apply <scratchpad>
                                                             get it, test it, and keep only what passes every test. Only in a copy for working on the code, with
                                                             tools/put.py after it
    python source/updates.py test                 its own test cases, and that libs.txt can be worked out again as it is

cstm-git-commit-and-sync runs the first every time, and `apply` when something is newer. Each part is tried on its own: Electron with every
pane test (tests/run.js --windows), and the app's parts with every test on the virtual tablet (tests/tablet.py). One that fails is put
back as it was, and the reason is said. That can take a quarter of an hour, so run it in the background.

What counts as newer: the newest finished version. A library that has only test versions so far (Google's PDF library, for now) moves to its
newest one, until it has a finished one. The libraries the app itself uses are in ROOTS; everything else in libs.txt is what those need, in the
versions they ask for, worked out as Google's own build tool does. A skipped version (SKIP) is one that failed: it's tried again only when
there's a newer one, or when you take it off the list.

Everything comes from the maker's own server: dl.google.com, repo1.maven.org, and npm. libs.txt keeps each file's fingerprint.
"""
import concurrent.futures as cf, contextlib, functools, hashlib, io, json, os, re, shutil, subprocess, sys, tempfile, urllib.error, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path

SOURCE = Path(__file__).resolve().parent
sys.path.insert(0, str(SOURCE.parent / 'tools'))
import tested  # noqa: E402
from where import AWAY, DEV  # noqa: E402

LIBS, BUILD, GET = SOURCE / 'android/libs.txt', SOURCE / 'android/build_app.py', SOURCE / 'get_program.py'
PACKAGE, INSTALLER = SOURCE.parent / 'tools/package.py', SOURCE.parent / 'tools/installer'
SKIP = AWAY / 'pane.trial/updates.skipped.json'
TRYING = Path(os.environ.get('ANDROID_HOME', 'C:/Android')) / 'pane.trying'  # the files as they were, while something newer is tried. Not in OneDrive, which can hold on to a folder
SDK = Path(os.environ.get('ANDROID_HOME', 'C:/Android'))
ROOTS = ('androidx.pdf:pdf-ink', 'androidx.pdf:pdf-viewer-fragment', 'androidx.ink:ink-authoring', 'androidx.appcompat:appcompat', 'com.google.android.material:material')
EMPTY = ('org.jetbrains.kotlin:kotlin-stdlib-jdk7', 'org.jetbrains.kotlin:kotlin-stdlib-jdk8', 'org.jetbrains.kotlin:kotlin-stdlib-common')  # nothing in them anymore
GOOGLE, MAVEN = 'https://dl.google.com/android/maven2/', 'https://repo1.maven.org/maven2/'


def get(url):
    for left in (2, 1, 0):  # a connection can drop now and then
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError:
            raise
        except OSError:
            if not left:
                raise
            time.sleep(3)


def host(g):
    return GOOGLE if g.startswith(('androidx', 'com.google.android')) else MAVEN


def place(g, a, v=None):
    return f"{host(g)}{g.replace('.', '/')}/{a}/" + (f'{v}/{a}-{v}' if v else '')


# ---- versions

def order(v):
    """For sorting: 1.10 is after 1.9, and alpha, beta, rc come before the finished one."""
    return [(1, int(t)) if t.isdigit() else (0, {'alpha': -4, 'beta': -3, 'rc': -2}.get(t, -5)) for t in re.findall(r'\d+|[a-z]+', v.lower())] + [(0, 0)]


def finished(v):
    return not re.search(r'[a-z]', v.lower())


def newest(now, all):
    """The newest finished version, or for one that isn't finished itself, the newest of any kind until there is one."""
    ok = [v for v in all if order(v) > order(now)]
    done = [v for v in ok if finished(v)]
    return max(done or ([] if finished(now) else ok) or [now], key=order)


# ---- what a library needs, as Gradle works it out

@functools.lru_cache(None)
def module(g, a, v):
    """(what it needs, what it insists on for others, the file's kind or None). Both lists: (group, name, version)."""
    base = place(g, a, v)
    try:
        d = json.loads(get(base + '.module'))
    except urllib.error.HTTPError as e:
        if e.code not in (403, 404):
            raise
        return pom(g, a, v)
    ver = lambda x: next((x['version'][k] for k in ('strictly', 'requires', 'prefers') if k in x.get('version', {})), '')
    good = []
    for x in d['variants']:
        t = x.get('attributes', {})
        kind = t.get('org.jetbrains.kotlin.platform.type', 'jvm')
        if t.get('org.gradle.category') == 'platform':
            good.append((0, x))
        elif t.get('org.gradle.category', 'library') == 'library' and t.get('org.gradle.usage') == 'java-runtime' and kind in ('androidJvm', 'jvm'):
            good.append(((kind == 'androidJvm') * 2 + (t.get('org.gradle.jvm.environment') == 'android') + 1, x))
    if not good:
        return pom(g, a, v)
    x = max(good, key=lambda y: y[0])[1]
    far = x.get('available-at')
    if far:
        return [(far['group'], far['module'], far['version'])], [], None
    needs = [(y['group'], y['module'], ver(y)) for y in x.get('dependencies', [])]
    must = [(y['group'], y['module'], ver(y)) for y in x.get('dependencyConstraints', [])]
    files = [f['url'].rsplit('.', 1)[1] for f in x.get('files', [])]
    return needs, must, files[0] if files else None


@functools.lru_cache(None)
def raw(g, a, v):
    """A pom: its names for versions, the versions it gives others, and what it needs."""
    x = ET.fromstring(re.sub(rb'xmlns="[^"]+"', b'', get(place(g, a, v) + '.pom'), count=1))
    props, man = {}, {}
    p = x.find('parent')
    if p is not None:
        q = raw(*(p.findtext(t).strip() for t in ('groupId', 'artifactId', 'version')))
        props.update(q[0])
        man.update(q[1])
    for e in x.find('properties') if x.find('properties') is not None else []:
        props[e.tag] = (e.text or '').strip()
    props.update({'project.version': v, 'project.groupId': g, 'version': v})
    text = lambda s: re.sub(r'\$\{([^}]+)\}', lambda m: props.get(m[1], m[0]), (s or '').strip())
    for d in x.findall('dependencyManagement/dependencies/dependency'):
        k = tuple(text(d.findtext(t)) for t in ('groupId', 'artifactId', 'version'))
        if d.findtext('scope') == 'import':
            man.update(raw(*k)[1])
        else:
            man[k[:2]] = k[2]
    needs = [tuple(text(d.findtext(t)) for t in ('groupId', 'artifactId', 'version')) for d in x.findall('dependencies/dependency')
             if (d.findtext('scope') or 'compile').strip() in ('compile', 'runtime') and (d.findtext('optional') or '').strip() != 'true']
    return props, man, needs, (x.findtext('packaging') or 'jar').strip()


def pom(g, a, v):
    _, man, needs, kind = raw(g, a, v)
    needs = [(x, y, (z or man.get((x, y), '')).strip('[]').split(',')[0]) for x, y, z in needs]
    return needs, [(*k, z) for k, z in man.items()] if kind == 'pom' else [], None if kind == 'pom' else kind if kind == 'aar' else 'jar'  # a pom with no file is a list of versions that go together


def resolve(roots, about=module):
    """Every library the roots need, each in the highest version anything asks for: {(group, name): (version, kind)}."""
    roots = dict(roots)
    want, must = dict(roots), {}
    while True:
        seen, todo = set(), list(roots)
        while todo:
            with cf.ThreadPoolExecutor(16) as x:
                got = list(x.map(lambda k: about(*k, want[k]), todo))
            seen.update(todo)
            more = []
            for needs, limits, _ in got:
                for g, a, v in limits:
                    if v and order(v) > order(must.get((g, a), '0')):
                        must[g, a] = v
                for g, a, v in needs:
                    if v and order(v) > order(want.get((g, a), '0')):
                        want[g, a] = v
                    if (g, a) not in want and (g, a) in must:
                        want[g, a] = must[g, a]
                    if (g, a) not in want:
                        raise ValueError(f'nothing says which version of {g}:{a}')
                    if (g, a) not in seen and (g, a) not in more:
                        more.append((g, a))
            todo = more
        higher = {k: v for k, v in must.items() if k in seen and order(v) > order(want[k])}
        if not higher:
            out = {k: (want[k], about(*k, want[k])[2]) for k in seen}
            if hasattr(resolve, 'was') and resolve.was == out:
                del resolve.was
                return {k: v for k, v in out.items() if v[1] and ':'.join(k) not in EMPTY}
            resolve.was = out  # once more: something may have moved up after it was looked at
        want.update(higher)


def listed():
    """libs.txt: {(group, name): (version, kind, fingerprint)}."""
    out = {}
    for x in LIBS.read_text(encoding='utf-8').splitlines():
        if x and not x.startswith('#'):
            c, kind, sha = x.split()
            g, a, v = c.split(':')
            out[g, a] = v, kind, sha
    return out


def in_use(have):
    """{root: its version}. Some have nothing in them but a pointer to their Android part, and then only that one is in the list."""
    return {(g, a): next(have[g, a + x][0] for x in ('', '-android') if (g, a + x) in have) for g, a in (r.split(':') for r in ROOTS)}


def write_libs(roots):
    found = resolve(roots)
    def line(k):
        v, kind = found[k]
        return f"{k[0]}:{k[1]}:{v} {kind} {hashlib.sha256(get(place(*k, v) + '.' + kind)).hexdigest()}"
    with cf.ThreadPoolExecutor(8) as x:
        lines = list(x.map(line, sorted(found)))
    head = [x for x in LIBS.read_text(encoding='utf-8').splitlines() if x.startswith('#')]
    LIBS.write_text('\n'.join([*head, *lines]) + '\n', encoding='utf-8', newline='\n')


# ---- what's newer

LIST = 'https://dl.google.com/android/repository/repository2-3.xml'  # Google's list of build tools and platforms


def packages():
    """The finished build tools and platforms in Google's list."""
    x = get(LIST).decode()
    return (re.findall(r'remotePackage path="build-tools;(\d+\.\d+\.\d+)"', x), re.findall(r'remotePackage path="platforms;android-(\d+(?:\.\d+)?)"', x))


def agreed(names):
    """What's wrong when one of these packages has a license nobody has agreed to on this computer. Agreeing is yours to do, never the script's.
    Google keeps an agreed license as the fingerprint of its text, with the spaces tidied like this."""
    x = ET.fromstring(get(LIST))
    text = {l.get('id'): re.sub(r' +', ' ', re.sub(r'(?<!\n)\n(?!\n)', ' ', re.sub(r'(?<=\s)[ \t]*', '', l.text.replace('\r', '')))).strip() for l in x.iter('license')}
    yes = set(' '.join(f.read_text() for f in (SDK / 'licenses').glob('*')).split())
    for p in x.iter('remotePackage'):
        if p.get('path') in names:
            for u in p.iter('uses-license'):
                if hashlib.sha1(text[u.get('ref')].encode()).hexdigest() not in yes:
                    return f"{p.get('path')} has a license to agree to first: run {SDK / 'cmdline-tools/latest/bin/sdkmanager.bat'} --licenses"


def versions():
    """[(part, its name, now, newest)] for everything, and a list of what couldn't be looked up."""
    skip = json.loads(SKIP.read_text(encoding='utf-8')) if SKIP.exists() else {}
    have, build = in_use(listed()), BUILD.read_text(encoding='utf-8')
    def root(r):
        g, a = r.split(':')
        return 'libraries', r, have[g, a], re.findall(r'<version>([^<]+)', get(place(g, a) + 'maven-metadata.xml').decode())
    def electron():
        return 'electron', 'Electron', re.search(r"^VERSION = '([^']+)'", GET.read_text(encoding='utf-8'), re.M)[1], [json.loads(get('https://registry.npmjs.org/-/package/electron/dist-tags'))['latest']]
    def installer():
        return 'installer', 'electron-builder', json.loads((INSTALLER / 'package.json').read_text(encoding='utf-8'))['devDependencies']['electron-builder'], [json.loads(get('https://registry.npmjs.org/-/package/electron-builder/dist-tags'))['latest']]
    def tools():
        return 'tools', 'Android build tools', re.search(r'build-tools/([\d.]+)', build.split('TOOLS, PLATFORM', 1)[1])[1], packages()[0]
    def platform():
        return 'tools', 'Android platform', re.search(r'platforms/android-([\d.]+)', build.split('TOOLS, PLATFORM', 1)[1])[1], packages()[1]
    out, wrong = [], []
    with cf.ThreadPoolExecutor(8) as x:
        for f in [x.submit(electron), x.submit(installer), *(x.submit(root, r) for r in ROOTS), x.submit(tools), x.submit(platform)]:
            try:
                part, name, now, all = f.result()
                out.append((part, name, now, newest(now, [v for v in all if v not in skip.get(name, {})])))
            except (OSError, KeyError, ValueError) as e:
                wrong.append(f'{type(e).__name__}: {e}')
    return out, wrong


def report():
    if TRYING.exists():
        print('An earlier update was stopped before its tests were done: `apply` puts it back')
    out, wrong = versions()
    new = [x for x in out if x[2] != x[3]]
    for _, name, now, then in new:
        print(f'NEWER {name}: {now} -> {then}')
    for w in wrong:
        print(f'COULD NOT LOOK: {w}')
    if SKIP.exists():
        for name, v in json.loads(SKIP.read_text(encoding='utf-8')).items():
            for n, why in v.items():
                print(f'skipped {name} {n}: {why}')
    if not new and not wrong:
        print(f'The study pane is up to date: {len(out)} parts looked at')
    return new


# ---- getting it, testing it, keeping it or not

def run(*a, log=None, **k):
    """Run something, and keep what it says. Its last lines, or None when it went well."""
    p = subprocess.run([str(x) for x in a], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, encoding='utf-8', errors='replace', **k)
    if log:
        log.write_text(p.stdout, encoding='utf-8')
    if not p.returncode:
        return None
    bad = [x for x in p.stdout.splitlines() if re.search(r'FAIL|failed|error', x, re.I)] or p.stdout.splitlines()[-5:]
    return ' | '.join(bad)[:500]


def tablet_ok(work, name):
    """Build the app beside the real one, and run every tablet test on it."""
    d = work / name.replace(' ', '.').replace(':', '.')
    d.mkdir(parents=True, exist_ok=True)
    return run(sys.executable, '-X', 'utf8', BUILD, '--out', d, log=d / 'build.txt') or run(sys.executable, '-X', 'utf8', SOURCE / 'tests/tablet.py', '--apk', d / 'study.pane.apk', log=d / 'tests.txt')


def keep(new, change, files, test, old=None):
    """Make one change, test it, and put the files back if it fails. Whether it was kept. A version is skipped from then on only when it failed
    tests that the old one passes: not for a download that failed, a license, or tests that can't run today."""
    was = {f: f.read_bytes() for f in files}
    TRYING.mkdir(exist_ok=True)
    for f in files:
        shutil.copy2(f, TRYING / f.name)
    names = ', '.join(f'{n} {now} -> {then}' for _, n, now, then in new)
    print(f'Trying {names}', flush=True)
    tested = False
    try:
        wrong = change()
        if not wrong:
            tested = True
            wrong = test()
    except Exception as e:
        wrong = f'{type(e).__name__}: {e}'
    if not wrong:
        print(f'KEPT {names}', flush=True)
        shutil.rmtree(TRYING)
        return True
    for f, b in was.items():
        f.write_bytes(b)
    shutil.rmtree(TRYING)
    print(f'PUT BACK {names}: {wrong}', flush=True)
    if tested and old is not False:
        today = (old or test)()
        if today:
            print(f'  Not its fault: the old one fails too. {today}', flush=True)
            return None
        skip = json.loads(SKIP.read_text(encoding='utf-8')) if SKIP.exists() else {}
        for _, n, _, then in new:
            skip.setdefault(n, {})[then] = wrong[:200]
        SKIP.write_text(json.dumps(skip, indent=1) + '\n', encoding='utf-8', newline='\n')
    return False


def undo():
    """An earlier run was stopped in the middle: put back what it hadn't finished testing."""
    if TRYING.exists():
        for f in (LIBS, BUILD, INSTALLER / 'package.json', INSTALLER / 'package-lock.json'):
            if (TRYING / f.name).exists():
                shutil.copy2(TRYING / f.name, f)
        shutil.rmtree(TRYING)
        print('An earlier update was stopped before its tests were done. It was put back, and is tried again.')


def together(new, by, change, files, test):
    """All of them at once, which is usually fine. If not, one group at a time, to find the one to leave out."""
    groups = {}
    for x in new:
        groups.setdefault(by(x), []).append(x)
    if len(groups) == 1:
        return keep(new, lambda: change(new), files, lambda: test(by(new[0])))
    if keep(new, lambda: change(new), files, lambda: test('all'), old=False):
        return
    for g, some in groups.items():
        if keep(some, lambda: change(some), files, lambda: test(g)) is None:
            return


def electron(new, work):
    then = new[0][3]
    trial = AWAY / 'electron/program.new'  # outside OneDrive: over 300 MB for each version tried
    def test(**env):
        return run('node', SOURCE / 'tests/run.js', '--windows', log=work / 'electron.tests.txt', env={**os.environ, **env})
    if keep(new, lambda: run(sys.executable, GET, work, then, '--try'), [], lambda: test(STUDY_PANE_EXE=str(trial / 'study.pane.exe')), test):
        if run(sys.executable, GET, work, then, '--swap'):
            print(f'Electron {then} passed, but the study pane is open. Close it, then run: python {GET.as_posix()} {work} {then} --swap')
    else:
        shutil.rmtree(trial, ignore_errors=True)


def installer(new, work):
    if keep(new, lambda: run(sys.executable, PACKAGE, 'lock', new[0][3], log=work / 'installer.txt'), [INSTALLER / 'package.json', INSTALLER / 'package-lock.json'], lambda: run(sys.executable, PACKAGE, 'test', log=work / 'installer.txt')):
        print('It makes an installer, and tries it, on GitHub: tools/github.py check.')


def libraries(new, work):
    def change(some):
        roots = in_use(listed())
        roots.update({tuple(n.split(':')): v for _, n, _, v in some})
        write_libs(roots)
    together(new, lambda x: x[1].split(':')[0], change, [LIBS], lambda name: tablet_ok(work, name))  # parts of one library only go together


def tools(new, work):
    def change(some):
        want = [f"build-tools;{v}" if 'build' in n else f'platforms;android-{v}' for _, n, _, v in some]
        wrong = agreed(want)
        if wrong:
            return wrong
        run(SDK / 'cmdline-tools/latest/bin/android.exe', f'--sdk={SDK}', 'sdk', 'install', *(w.replace(';', '/') for w in want), log=work / 'sdk.txt')
        text = BUILD.read_text(encoding='utf-8')
        for _, n, now, v in some:
            folder = ('build-tools/', 'platforms/android-')['platform' in n]
            if not (SDK / (folder + v)).exists():
                return f'{folder}{v} was not installed; see {work / "sdk.txt"}'
            text = text.replace(folder + now, folder + v)
        BUILD.write_text(text, encoding='utf-8', newline='\n')
    together(new, lambda x: x[1], change, [BUILD], lambda name: tablet_ok(work, name))


def apply(work):
    if not DEV:
        sys.exit('Updates are tried in a copy for working on the code, never in the one in use (source/where.py).')
    work = Path(work).resolve() / 'updates'
    work.mkdir(parents=True, exist_ok=True)
    undo()
    was, new = tested.pane(), report()
    for part, f in (('electron', electron), ('installer', installer), ('libraries', libraries), ('tools', tools)):
        some = [x for x in new if x[0] == part]
        if some:
            f(some, work)
    if tested.pane() == was:
        return
    if tested.left('windows'):  # what was kept for the app is new to the pane's own tests
        wrong = run('node', SOURCE / 'tests/run.js', '--windows', log=work / 'pane.tests.txt')
        if wrong:
            sys.exit(f"The pane's own tests fail with what was kept: {wrong}")
    print('tools/put.py puts what was kept in use. A new app is the very one that was tested, and the tablet asks to install it.')


# ---- its own tests

def trials():
    """Made-up updates through `together`, on a file of their own: (what happened, what should have)."""
    global SKIP, TRYING, LIBS
    was, d = (SKIP, TRYING, LIBS), Path(tempfile.mkdtemp())
    SKIP, TRYING, f, out = d / 'skip.json', d / 'trying', d / 'parts.txt', []
    LIBS = f
    try:
        for bad, broken, offline in ((set(), False, False), ({'b2'}, False, False), ({'b2'}, True, False), (set(), False, True)):
            f.write_text('a1 b1')
            SKIP.unlink(missing_ok=True)
            def change(some):
                for _, n, now, then in some:
                    f.write_text(f.read_text().replace(n + now, n + then))
                return 'no network' if offline else None
            def test(_):
                return 'a test failed' if broken or bad & set(f.read_text().split()) else None
            with contextlib.redirect_stdout(io.StringIO()):
                together([('x', 'a', '1', '2'), ('x', 'b', '1', '2')], lambda x: x[1], change, [f], test)
            out.append((f.read_text(), json.loads(SKIP.read_text()) if SKIP.exists() else {}))
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                keep([('x', 'a', '1', '2')], lambda: f.write_text('half') and None, [f], lambda: sys.exit('stopped'))
            except SystemExit:
                undo()
        out.append((f.read_text(), TRYING.exists()))
    finally:
        SKIP, TRYING, LIBS = was
        shutil.rmtree(d, ignore_errors=True)
    return out, [('a2 b2', {}), ('a2 b1', {'b': {'2': 'a test failed'}}), ('a1 b1', {}), ('a1 b1', {}), ('a1 b1', False)]


def test():
    bad = []
    def same(a, b, what):
        if a != b:
            bad.append(f'{what}: {a!r}, not {b!r}')
    same(newest('1.7.0', ['1.7.0', '1.7.1', '1.8.0-rc01', '1.10.0']), '1.10.0', 'the newest finished one')
    same(newest('1.0.0', ['1.0.0', '1.1.0-alpha14']), '1.0.0', 'a finished one never moves to a test version')
    same(newest('1.0.0-beta01', ['1.0.0-alpha19', '1.0.0-beta01', '1.0.0-beta02', '1.1.0-alpha01']), '1.1.0-alpha01', 'a test version moves to the newest one')
    same(newest('1.0.0-beta01', ['1.0.0', '1.1.0-alpha01']), '1.0.0', 'and to a finished one as soon as there is one')
    same(newest('36', ['36', '37.0', '37.2']), '37.2', 'platforms')
    books = {'app 1': ([('g', 'a', '1.0'), ('g', 'b', '1.0')], [], 'aar'), 'a 1.0': ([('g', 'c', '1.0')], [], 'jar'), 'b 1.0': ([('g', 'c', '1.2')], [('g', 'a', '1.1'), ('g', 'unused', '9')], 'jar'),
             'a 1.1': ([('g', 'c', '1.0'), ('g', 'd-all', '2')], [], 'jar'), 'c 1.0': ([('g', 'old', '1')], [], 'jar'), 'c 1.2': ([], [], 'jar'), 'd-all 2': ([('g', 'd-android', '2')], [], None), 'd-android 2': ([], [], 'aar'), 'old 1': ([], [], 'jar')}
    same(resolve({('g', 'app'): '1'}, lambda g, a, v: books[f'{a} {v}']), {('g', 'app'): ('1', 'aar'), ('g', 'a'): ('1.1', 'jar'), ('g', 'b'): ('1.0', 'jar'), ('g', 'c'): ('1.2', 'jar'), ('g', 'd-android'): ('2', 'aar')},
         'the highest version asked for, what that one needs, and nothing left over from the lower one')
    same(*trials(), 'what is kept, put back, and skipped')
    have = listed()
    now = {k: v[:2] for k, v in have.items()}
    found = resolve(in_use(have))
    for k in sorted(set(found) | set(now)):
        if found.get(k) != now.get(k):
            bad.append(f"{':'.join(k)}: libs.txt has {now.get(k)}, worked out {found.get(k)}")
    print('\n'.join(bad) or 'updates.py: all passed')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if sys.argv[1:] == ['test']:
        test()
    elif len(sys.argv) == 3 and sys.argv[1] == 'apply':
        apply(sys.argv[2])
    elif len(sys.argv) == 1:
        report()
    else:
        sys.exit(__doc__)
