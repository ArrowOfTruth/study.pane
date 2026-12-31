"""Measure what it costs that no file is empty after the tablet itself crashes, and what one does.

    python tablet_trial.py cost <app> <rounds> <way> ...    how long a first sync takes, in turns
    python tablet_trial.py crash <app> <times> <way> ...    crash the virtual tablet while the
        first sync runs, count what's broken after it, sync once more, and see what came of it
    python tablet_trial.py broken <app> [<case>]    break one file by hand, sync, and see what
        comes of it, from this case on. PANE_GUARD=1: with the guard of tries.patch
    python tablet_trial.py disks <app> <times> <way> ...    crash it while a shell puts files in
        their place as the app does, on both kinds of disk: ext4, which a virtual tablet has, and
        f2fs, which a tablet of Samsung's has. PANE_BUSY=1: while another app saves safely

It starts one virtual tablet of its own and stops it again, so run it through tablet_turn.py.
<app> is a build with tries.patch in it, which reads the way a file waits from files/how:

    now       as it is: no wait
    each      each file waits for the disk before it's moved into its place
    both      the same, and its folder after it
    yours     only what can go up again: wkshts, notes, and this device's own progress
    small     only files under 100 KB
    together  32 come, one wait for all of them, and then they're moved

As many made-up files as sizes.json says (PANE_SIZES: {"always": [bytes, ...]}).
"""

import base64
import collections
import contextlib
import hashlib
import json
import os
import random
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parents[1] / 'helpers')]
import tablet as t  # noqa: E402, I001 - found once the path above is set, and it finds drive
import drive  # noqa: E402 - the same
from device import APP, ROOT, WKSHT, Frozen, adb, sh, tablet, until  # noqa: E402 - the same
from kit import fresh, local, prefs  # noqa: E402 - the same

PORT = int(os.environ.get('PANE_TRIAL_PORT', '5670'))
TOP = 'kite.101'
DATA = f'/data/data/{APP}'


def quick(b: bytes) -> str:
    """OneDrive's check value, quick enough for hundreds of megabytes."""
    n, size = int.from_bytes(b, 'little'), len(b)
    while size > 160:  # fold it in halves, each a whole number of 160 bytes
        half = (size // 2 + 159) // 160 * 160
        n = (n & (1 << 8 * half) - 1) ^ (n >> 8 * half)
        size = max(half, size - half)
    out = 0
    for i, x in enumerate(n.to_bytes(160, 'little')):
        out ^= x << i * 11 % 160
    out = (out & (1 << 160) - 1) ^ (out >> 160) ^ (len(b) << 96)
    return base64.b64encode(out.to_bytes(20, 'little')).decode()


assert all(quick(b) == drive.quick(b) for b in (b'', b'J', os.urandom(159), os.urandom(5000)))
vars(drive)['quick'] = quick  # the stand-in uses this one, which is faster


def files() -> dict[str, bytes]:
    """Return as many files as the real courses have, of their sizes, and nothing of theirs."""
    sizes = sorted(json.loads(Path(os.environ['PANE_SIZES']).read_text())['always'])
    chance = random.Random(1)  # noqa: S311 - which file gets which name
    large = [n for n in sizes if n > 1_000_000]
    chance.shuffle(large)
    mine = large[:56]
    for n in mine:
        sizes.remove(n)
    notes = [n for n in sizes if 3000 < n < 10_000][:106]
    for n in notes:
        sizes.remove(n)
    out = {}
    for i, n in enumerate(mine):
        out[f'{TOP}/product/wkshts/lec/ch.{i // 4:02}/{TOP}.w{i}.wksht.pdf'] = n
    for i, n in enumerate(notes):
        out[f'{TOP}/product/notes/lec/2027.01.{i % 28 + 1:02}/{TOP}.n{i}.notes.pdf'] = n
    for i, n in enumerate(sizes):
        out[f'{TOP}/product/maps/lec/ch.{i // 5:02}/{TOP}.m{i}.html'] = n
    return {p: os.urandom(n) for p, n in out.items()}


def started() -> subprocess.Popen[bytes]:
    """Start the virtual tablet, with the app on it."""
    tablet.out = Path(tempfile.mkdtemp(prefix='after.a.crash.'))
    running = t.boot(PORT)
    t.started(running, PORT)
    t.prepare()
    adb('install', '-r', sure_apk())
    return running


def sure_apk() -> str:
    """Return the app that's tried."""
    return sys.argv[2]


def empty(way: str) -> None:
    """Have the app signed in, with nothing of OneDrive's on it yet."""
    sh(f'am force-stop {APP}; rm -rf {DATA}/files/onedrive* {DATA}/cache/* {DATA}/files/kept')
    prefs('sync', where='My files/courses')
    sh(
        f'echo {way} > {DATA}/files/how; chmod 666 {DATA}/files/how; logcat -c; sync; '
        'echo 3 > /proc/sys/vm/drop_caches; sleep 1'
    )


def signed_in(m: drive.Microsoft) -> None:
    """Sign in once. That stays for every round."""
    drive.drive()
    m.sign_in()
    until(lambda: 'name="refresh' in m.kept() or m.tokens, 'the sign-in')


def first_sync(seconds: int = 300) -> tuple[float, str]:
    """Have the first sync run. How long until the app is ready, and what the trial says."""
    sh(f'am start -W -n {APP}/.DriveActivity')
    begun = time.time()
    until(
        lambda: 'name="moved" value="true"' in sh(f'cat {DATA}/shared_prefs/sync.xml'),
        'the first sync',
        seconds,
    )
    return time.time() - begun, sh('logcat -d -s trial')


def cost() -> None:
    """How long a first sync takes with each way, in turns."""
    rounds, ways = int(sys.argv[3]), sys.argv[4:]
    its = files()
    said = collections.defaultdict(list)
    with drive.Microsoft({**its, drive_list(): b'{}'}) as m:
        signed_in(m)
        for n in range(rounds + 1):
            random.shuffle(ways)
            for way in ways:
                empty(way)
                _, log = first_sync()
                at = re.search(r'fetch (\w+) took (\d+) ms, waited (\d+) ms in (\d+)', log)
                assert at and at[1] == way, log
                one = [int(x) for x in at.groups()[1:]]
                if n:  # the very first round warms everything up
                    said[way].append(one)
                print(json.dumps({'round': n, 'way': way, 'ms': one}), flush=True)
    print(f'{len(its)} files, {sum(map(len, its.values())) / 1e6:.0f} MB', flush=True)
    for way, all_ in sorted(said.items()):
        ms = sorted(x[0] for x in all_)
        waits = sorted(x[1] for x in all_)
        print(
            f'{way:9} middle {ms[len(ms) // 2]} ms, from {ms[0]} to {ms[-1]}; waited '
            f'{waits[len(waits) // 2]} ms in {all_[0][2]} waits',
            flush=True,
        )


def drive_list() -> str:
    """Where the computer's list for the tablet is."""
    return 'study.pane/cloud.sync/tablet/snapshot.json'


def state(there: bytes, size: int, hashed: str) -> str:
    """Say what's wrong with a file that has this size and SHA-256."""
    if hashlib.sha256(there).hexdigest() == hashed:
        return 'whole'
    if not size:
        return 'EMPTY'
    if size < len(there):
        begins = hashlib.sha256(there[:size]).hexdigest() == hashed
        return 'CUT SHORT, right up to there' if begins else 'CUT SHORT, and wrong'
    if hashlib.sha256(bytes(size)).hexdigest() == hashed:
        return 'ALL ZEROS'
    return 'RIGHT SIZE, WRONG'


def seen(its: dict[str, bytes]) -> dict[str, str]:
    """Return the state of every file that's on the tablet."""
    said = sh(f"cd {ROOT} 2>/dev/null && find . -type f -exec stat -c '%s %Y %n' {{}} +")
    sums = sh(f'cd {ROOT} 2>/dev/null && find . -type f -exec sha256sum {{}} +')
    sizes = {x.split(' ', 2)[2][2:]: int(x.split()[0]) for x in said.splitlines()}
    hashes = {x.split(None, 1)[1][2:]: x.split()[0] for x in sums.splitlines()}
    return {p: state(its[p], n, hashes[p]) for p, n in sizes.items() if p in its}


def kind(p: str) -> str:
    """Say what of the app's this is: only what's yours ever goes up."""
    return 'yours' if '/wkshts/' in p or '/notes/' in p else 'only shown'


def crashed(running: subprocess.Popen[bytes]) -> None:
    """Crash its kernel at once, as a fault in Android itself would, and wait until it's back."""
    was = sh('cat /proc/sys/kernel/random/boot_id')
    with contextlib.suppress(subprocess.TimeoutExpired):
        subprocess.run(
            [
                str(t.SDK / f'platform-tools/adb{t.EXE}'), '-s', tablet.device,
                'shell', 'echo 1 > /proc/sys/kernel/sysrq; echo c > /proc/sysrq-trigger',
            ],
            timeout=8, capture_output=True, check=False,
        )  # fmt: skip
    end = time.time() + 300
    while time.time() < end:
        assert running.poll() is None, 'the virtual tablet ended'
        try:
            now = subprocess.run(
                [
                    str(t.SDK / f'platform-tools/adb{t.EXE}'), '-s', tablet.device, 'shell',
                    'getprop sys.boot_completed; cat /proc/sys/kernel/random/boot_id',
                ],
                timeout=8, capture_output=True, text=True, check=False,
            ).stdout.split()  # fmt: skip
        except subprocess.TimeoutExpired:
            now = []
        if len(now) == 2 and now[0] == '1' and now[1] != was.strip():
            break
        time.sleep(2)
    else:
        raise AssertionError("it didn't start again")
    time.sleep(3)
    adb('root', check=False)
    time.sleep(3)
    until(lambda: sh('id -u').strip() == '0', 'being let in', 60)
    sh('wm dismiss-keyguard')


def crash(running: subprocess.Popen[bytes]) -> None:
    """Crash it in the middle of the first sync, and see what the next one makes of it."""
    times, ways = int(sys.argv[3]), sys.argv[4:]
    its = files()
    all_: collections.Counter[tuple[str, str, str]] = collections.Counter()
    for n in range(times):
        for way in ways:
            with drive.Microsoft({**its, drive_list(): b'{}'}) as m:
                sh(f'rm -f {DATA}/shared_prefs/onedrive.xml')
                m.__enter__()
                signed_in(m)
                empty(way)
                sh(f'am start -n {APP}/.DriveActivity')
                time.sleep(4 + n * 3.1 % 7)
                crashed(running)
                now = seen(its)
                known = sh(f'stat -c %s {DATA}/files/onedrive.json 2>/dev/null').strip()
                bad = {p: s for p, s in now.items() if s != 'whole'}
                for p, s in now.items():
                    all_[way, kind(p), s] += 1
                adb('reverse', f'tcp:{m.port}', f'tcp:{m.port}')
                before = m.files()
                sh('logcat -c')
                try:
                    first_sync(120)
                    after = 'ready'
                except AssertionError:
                    after = 'NOT ready'
                here = seen(its)
                left = {p: s for p, s in here.items() if s != 'whole'}
                worse = {p: len(b) for p, b in m.files().items() if b != before.get(p)}
                trouble = re.search(
                    r'name="trouble">([^<]*)', sh(f'cat {DATA}/shared_prefs/sync.xml')
                )
                print(
                    json.dumps(
                        {
                            'time': n,
                            'way': way,
                            'files there': len(now),
                            'broken': collections.Counter(
                                f'{kind(p)}: {s}' for p, s in bad.items()
                            ),
                            'onedrive.json': known,
                            'after one more sync': after,
                            'still broken here': collections.Counter(
                                f'{kind(p)}: {s}' for p, s in left.items()
                            ),
                            'changed in OneDrive': len(worse),
                            'it says': (trouble[1][:160] if trouble else ''),
                        }
                    ),
                    flush=True,
                )
    for k, v in sorted(all_.items()):
        print(*k, v, sep=' | ', flush=True)


def disks(running: subprocess.Popen[bytes]) -> None:
    """Crash it while files are put in their place on ext4 and f2fs, and count the broken ones."""
    times, ways = int(sys.argv[3]), sys.argv[4:]
    at = '/data/local/tmp/pane.crash'
    kinds = {'small': 3000, 'middle': 300_000, 'large': 3_000_000}
    mount = (
        f'L=$(losetup -s -f --direct-io=on {at}/img 2>/dev/null || losetup -s -f {at}/img); '
        f'mount -t f2fs $L {at}/f2fs'
    )
    sh(
        f'rm -rf {at}; mkdir -p {at}/ext4 {at}/f2fs; dd if=/dev/zero of={at}/img bs=1M count=900 '
        f'2>/dev/null; make_f2fs -f {at}/img >/dev/null 2>&1; {mount}'
    )
    for k, n in kinds.items():
        sh(f'head -c {n} /dev/urandom > {at}/{k}')
    sums = {k: sh(f'sha256sum {at}/{k}').split()[0] for k in kinds}
    all_: collections.Counter[tuple[str, str, str, str]] = collections.Counter()
    for n in range(times):
        for way in ways:
            sh(f'rm -rf {at}/ext4/* {at}/f2fs/*; sync; sleep 1')
            put = {
                'now': 'mv $d/part $d/$i.$k',
                'each': 'fsync $d/part && mv $d/part $d/$i.$k',
                'both': 'fsync $d/part && mv $d/part $d/$i.$k && fsync $d',
            }[way]
            # another app that saves safely, which has the disk write down what it knows
            other = 'mkdir $d/x$i; fsync $d/x$i; ' if 'PANE_BUSY' in os.environ else ''
            go = (
                f'cd {at}; for i in $(seq 60); do for d in ext4 f2fs; do for k in small small '
                f'small middle large; do i=$((i+1000)); cat $k > $d/part; {put}; '
                f'done; {other}done; sleep 0.05; done'
            )
            with subprocess.Popen(
                [str(t.SDK / f'platform-tools/adb{t.EXE}'), '-s', tablet.device, 'shell', go]
            ) as its:
                time.sleep(3 + n * 2.3 % 6)
                crashed(running)
                its.kill()
            sh(mount)
            for d in ('ext4', 'f2fs'):
                said = sh(f'cd {at}/{d}; for f in [0-9]*; do stat -c "%s %n" $f; done')
                got = sh(f'cd {at}/{d}; sha256sum [0-9]* 2>/dev/null')
                hashes = {x.split()[1]: x.split()[0] for x in got.splitlines()}
                for x in said.splitlines():
                    size, name = x.split()
                    k = name.split('.')[1]
                    if hashes.get(name) == sums[k]:
                        how = 'whole'
                    elif size == '0':
                        how = 'EMPTY'
                    else:
                        how = 'CUT SHORT' if int(size) < kinds[k] else 'WRONG INSIDE'
                    all_[d, way, k, how] += 1
        print(n, json.dumps({' | '.join(k): v for k, v in sorted(all_.items())}), flush=True)


def known() -> str:
    """Return what the app knows of its files, as it keeps it."""
    return sh(f'cat {DATA}/files/onedrive.json').replace('\\/', '/')


def broken() -> None:
    """Break one file by hand, as a crash does, and see what the app makes of it."""
    device_ = re.sub('[^a-z0-9]+', '.', sh('getprop ro.product.model').strip().lower()).strip('.')
    own = f'study.pane/cloud.sync/progress/devices/{device_}/test.999.json'
    done = {f'vid:{i}': {'done': '2026-12-01', 'set': {'done': 1}} for i in range(200)}
    progress = json.dumps(
        {'version': 1, 'course': 'test.999', 'items': done, 'log': []}, indent=1
    ).encode()
    shown = WKSHT.replace('wkshts', 'wksht.answers').replace('.pdf', '.answers.pdf')
    good = {WKSHT: b'', shown: b'', own: progress}
    cases = [
        *((f'{what}: {how}', p, how, lost) for lost in (False, True) for what, p in (
            ('a wksht', WKSHT), ('a file that is only shown', shown), ('its own progress', own),
        ) for how in ('empty', 'cut short')),
        ('its own progress: empty, and then something is marked done', own, 'empty', None),
        ('its own progress: cut short, and then something is marked done', own, 'cut short', None),
        ('a wksht that is empty in OneDrive', WKSHT, 'there', None),
        ('a file that is only shown, empty in OneDrive', shown, 'there', None),
        ('its own progress, empty in OneDrive', own, 'there', None),
        # what a crash leaves on f2fs: the right size and time, and nothing in it
        *((f'{what}: zeros', p, 'zeros', lost) for lost in (False, True) for what, p in (
            ('a wksht', WKSHT), ('a file that is only shown', shown), ('its own progress', own),
        )),
        ('its own progress: zeros, and then something is marked done', own, 'zeros', None),
    ]  # fmt: skip

    def size(b: bytes | None, whole: bytes) -> str:
        if b is None:
            return 'gone'
        if b == whole:
            return 'good'
        if b and not b.strip(b'\0'):
            return 'ZEROS'
        if b and p == own:
            try:
                n = len(json.loads(b)['items'])
            except ValueError:
                return f'CUT SHORT ({len(b)} of {len(whole)} bytes)'
            else:
                return f'{n} of 200 marks'
        return 'EMPTY' if not b else f'CUT SHORT ({len(b)} of {len(whole)} bytes)'

    first = int(sys.argv[3]) if len(sys.argv) > 3 else 0  # which case it starts with
    for what, p, how, lost in cases[first:]:
        fresh()
        good.update({WKSHT: local(WKSHT), shown: local(shown)})
        with drive.Microsoft(drive.cloud(**{own: progress})) as m:
            signed_in(m)
            until(lambda: f'"{own}"' in known(), 'the first sync')
            until(drive.settled, 'the end of it')
            sh(f'am force-stop {APP}')
            if how == 'there':
                m.put(p, b'')
            else:
                n = {'empty': 0, 'cut short': len(good[p]) // 2, 'zeros': len(good[p])}[how]
                at = f'{ROOT}/{p}'
                first = 0 if how == 'zeros' else n  # made longer again, it's filled with zeros
                sh(
                    f'T=$(stat -c %y {at}); truncate -s {first} {at}; truncate -s {n} {at}; '
                    f'touch -d "$T" {at}'
                )
                assert len(local(p)) == n
            if 'PANE_GUARD' in os.environ:  # see tries.patch
                sh(f'touch {DATA}/files/guard')
            if lost is True:
                sh(f'truncate -s 0 {DATA}/files/onedrive.json')
            if 'marked' in what:
                prefs('marks', **{'test.999|vid:aaaaaaaaaaa': '1 1800000000000'})
                sh(f'am start -W -n {APP}/.MainActivity')
                time.sleep(8)
            sh(f'am start -W -n {APP}/.DriveActivity')
            time.sleep(4)
            until(drive.settled, 'the sync')
            time.sleep(1)
            said = drive.kept('sync')
            print(
                json.dumps(
                    {
                        'case': what,
                        'what it knew of its files': 'lost too' if lost is True else 'kept',
                        'OneDrive': size(m.get(p), good[p]),
                        'here': size(local(p), good[p]),
                        'it says': said.get('trouble', '').replace(p, '<the file>'),
                        'it asks': len(json.loads(said.get('asks', '{}').replace('&quot;', '"'))),
                    }
                ),
                flush=True,
            )


if __name__ == '__main__':
    device = started()
    try:
        what = sys.argv[1]
        if what in ('crash', 'disks'):
            {'crash': crash, 'disks': disks}[what](device)
        else:
            {'cost': cost, 'broken': broken}[what]()
    except Frozen as e:
        sys.exit(f'STOPPED: the virtual tablet froze. {e}.')
    finally:
        t.end(device, PORT)
