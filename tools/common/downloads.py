"""Get something from the internet: with a limit on time, and again when it's held up.

A server can stand still, break off, or say that it's asked too much (429). That's no fault of
what's being built, so it's tried again after a while: later each time, and never before the
server says (Retry-After). What's really wrong fails at once: a file that isn't there, no
permission, a wrong fingerprint. And what came is checked by whoever asked for it, each time.

Maven Central (repo1.maven.org) can turn away a computer's address for longer than anything here
waits. When it refuses after its tries, or doesn't answer, the very same path is asked at Google's
own copy of it (MIRROR), and what came from there passes the same check. That's said, too. A file
that isn't there, or a wrong one, is never looked for elsewhere.

The scripts here use it (ask, get, run, must), and so do the workflows:

    python tools/common/downloads.py [--minutes N] [--anew FOLDER] <program> <word>...
        run a program that downloads something. It has N minutes (2, if nothing is said), and
        twice as many at each further try, since a connection can also only be slow. Then it's
        ended, with all that it started. It ends as the program did
        --anew: take away the folder that a failed try has begun, if it wasn't there before
    python tools/common/downloads.py apt <package>...
        install these of Ubuntu's packages. Only getting them has a limit, never installing them

A program is run again when it says that the connection was at fault, or when its time was up. For
anything else, also what isn't known here, it fails at once.

Each further try is said, and is a line in the run's summary on GitHub. It's no second try of a
test (failures.py), and holds no release up.
"""

import contextlib
import email.utils
import http.client
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterable, Mapping, Sequence
from pathlib import Path
from typing import IO, Any

MAVEN = 'https://repo1.maven.org/maven2/'
MIRROR = 'https://maven-central.storage-download.googleapis.com/maven2/'  # Google's copy of it
STILL = 30  # seconds. Without an answer for so long, or with less than LEAST of it, it's stuck
LEAST = 1_500_000  # bytes, so 50 KB a second
WAITS = (10, 20, 45)  # seconds before each further try
LONGEST = 180  # seconds that a server can ask to wait. A job has no time for more
TRIES = 3  # for a program: most try again by themselves, too
STUCK = 124  # how a program ends whose time was up, as `timeout` has it
KILLED = 137  # and the same, when it didn't end by itself then
MOMENT = {408, 425, 429, 500, 502, 503, 504}  # what a server says that's over in a while
OWN = {  # limits that programs have themselves, and that are far too long or none
    'npm_config_fetch_timeout': '60000',  # milliseconds. It's 5 minutes otherwise
    'GIT_HTTP_LOW_SPEED_LIMIT': '1000',  # bytes a second
    'GIT_HTTP_LOW_SPEED_TIME': '60',  # seconds
}

HELD_UP = re.compile(  # what a program says when the connection was at fault
    r"""(?ix)
      \b E (?:CONN\w+ | TIMEDOUT | NOTFOUND | AI_AGAIN | NETUNREACH | HOSTUNREACH) \b
    | \b E (?:408 | 429 | 5\d\d) \b
    | \b ERR_(?:SOCKET_TIMEOUT | STREAM_PREMATURE_CLOSE) \b
    | \b time(?:d[ -]?)? \s? out\b
    | \b (?:connection | network | socket | stream) \b .{0,40}
      \b (?:reset | refused | closed | broken | aborted | failed | error | unreachable) \b
    | \b socket [ ] hang [ ] up \b
    | \b (?:could [ ] not | failed [ ] to | cannot | can't) [ ] (?:resolve | connect) \b
    | \b temporary [ ] failure | \b no [ ] such [ ] host \b
    | \b (?:unexpected | early) [ ] (?:eof | end [ ] of [ ] file) \b | \b IncompleteRead \b
    | \b (?:UnknownHost | Socket\w*) Exception \b
    | \b too [ ] many [ ] requests \b
    | \b (?:http | code | status) \D{0,12} (?:408 | 429 | 50[0234]) \b
    | \b (?:429 | 50[0234]) \s+ (?:client | server | service | bad | internal | gateway) \b
    """
)
WRONG = re.compile(  # and when it's no use to try again, whatever else it says
    r"""(?ix)
      \b E (?:40[0134] | 410 | INTEGRITY | ACCES | PERM | NOSPC) \b
    | \b (?:http | code | status) \D{0,12} (?:40[0134] | 410) \b
    | \b (?:40[0134] | 410) \s+ (?:client | bad | unauthorized | forbidden | not [ ] found) \b
    | \b (?:hash(?:es)? | checksum | integrity | fingerprint | sha-?\d+) \b .{0,120}
      \b (?:mismatch | not [ ] match | differs?) \b
    | \b do [ ] not [ ] match [ ] the [ ] hashes \b
    | \b certificate \b
    | \b no [ ] space [ ] left \b
    """
)


sleep = time.sleep  # by a name of its own, so a test needn't wait
refusing = threading.Event()  # set once Maven Central has refused, in this program


class HeldUpError(OSError):
    """The answer began, and then stood still or broke off."""


def shown(text: str) -> str:
    """Return what can be shown to everyone, on one line. What follows a ? can be a key."""
    return re.sub(r'\?[^\s"\'`]+', '', ' '.join(text.split())).replace('`', "'")[:300]


def note(what: str, why: str, number: int, wait: float) -> None:
    """Say that something is tried again, and put it in the run's summary on GitHub.

    Never on stdout, which can be what somebody reads a number from.
    """
    line = f'Download tried again, try {number}, after {wait:.0f} seconds: `{shown(what)}`'
    say(f'{line} ({shown(why)})')


def say(line: str) -> None:
    """Say it, and put it in the run's summary on GitHub."""
    print(line, file=sys.stderr, flush=True)
    summary = os.environ.get('GITHUB_STEP_SUMMARY', '')
    if summary:
        with Path(summary).open('a', encoding='utf-8', newline='\n') as f:
            f.write(f'- {line}\n')


# ---- from an address


def body(r: Any) -> bytes:  # noqa: ANN401 - what urllib gives, or a test's stand-in
    """Return all of an answer. It's an error when too little of it comes, or it breaks off."""
    parts: list[bytes] = []
    began, came = time.monotonic(), 0
    while part := r.read1(1 << 20):
        parts.append(part)
        came += len(part)
        now = time.monotonic()
        if now - began > STILL:
            if came < LEAST:
                raise HeldUpError(f'only {came} bytes came in {now - began:.0f} seconds')
            began, came = now, 0
    if left := getattr(r, 'length', None):  # it said how long it is
        raise HeldUpError(f'it broke off, with {left} bytes still to come')
    return b''.join(parts)


def asked(said: Mapping[str, str]) -> float | None:
    """Return how many seconds a server asks to wait, or None if it doesn't.

    It says so in seconds, or as a time. That's compared with its own clock, if it says that.
    """
    text = (said.get('Retry-After') or '').strip()
    if text.isdigit():
        return float(text)
    try:
        until = email.utils.parsedate_to_datetime(text).timestamp()
    except ValueError:
        return None
    its = said.get('Date', '')
    now = email.utils.parsedate_to_datetime(its).timestamp() if its else time.time()
    return max(0.0, until - now)


def pause(wrong: Exception, wait: float) -> float | None:
    """Return how long to wait after this error, or None when it's no use to try again.

    It's an error of its own when the server asks for more time than there is.
    wait: how long it would be if the server doesn't say.
    """
    if isinstance(wrong, urllib.error.HTTPError):
        its = asked(dict(wrong.headers))
        if wrong.code not in MOMENT and (wrong.code != 403 or its is None):
            return None  # GitHub says 403 and how long, when it's asked too much
        if its is not None and its > LONGEST:
            raise HeldUpError(
                f'{shown(wrong.url)} says {wrong.code}, and asks to wait {its:.0f} seconds. '
                f'Nothing here waits longer than {LONGEST}, so this ends now'
            ) from wrong
        return max(wait, its or 0)
    if isinstance(wrong, urllib.error.URLError):
        reason = wrong.reason
        known = isinstance(reason, OSError) and not isinstance(
            reason, ssl.SSLCertVerificationError
        )
        return wait if known else None
    return wait


def refused(wrong: OSError) -> bool:
    """Return whether a server turned us away or didn't answer. Not: something is wrong."""
    if isinstance(wrong, urllib.error.HTTPError):
        return wrong.code in {403, 408, 429} or wrong.code >= 500
    reason = wrong.reason if isinstance(wrong, urllib.error.URLError) else wrong
    return isinstance(reason, OSError) and not isinstance(reason, ssl.SSLCertVerificationError)


def ask[T](
    what: str | urllib.request.Request, take: Callable[[Any], T], *, mirrored: bool = True
) -> T:
    """Return what `take` makes of an answer, such as body. The caller names only known sites.

    mirrored: Google's copy of Maven Central may be asked. Not for what nothing can be checked
    against afterwards, such as a new fingerprint.
    """
    address = what if isinstance(what, str) else what.full_url
    if not (mirrored and address.startswith(MAVEN)):
        return tried(what, take, WAITS)
    try:
        # once it has refused, a job has no time to wait for it again with each of many files
        return tried(what, take, () if refusing.is_set() else WAITS)
    except OSError as wrong:
        if not refused(wrong):
            raise
        why = str(wrong)
    refusing.set()
    there = MIRROR + address.removeprefix(MAVEN)
    if isinstance(what, str):
        its = tried(there, take, WAITS)
    else:
        asking = urllib.request.Request(  # noqa: S310 - MIRROR, which is https
            there, headers=what.headers, method=what.get_method()
        )
        its = tried(asking, take, WAITS)
    say(f"Got from Google's copy of Maven Central: `{shown(address)}` ({shown(why)})")
    return its


def tried[T](
    what: str | urllib.request.Request, take: Callable[[Any], T], before: Iterable[float]
) -> T:
    """Ask one address, and again when it's held up. before: the wait before each further try."""
    address = what if isinstance(what, str) else what.full_url
    waits = iter(before)
    number = 1
    while True:
        try:
            with urllib.request.urlopen(what, timeout=STILL) as r:  # noqa: S310 - the caller's
                return take(r)
        except (OSError, http.client.IncompleteRead, http.client.BadStatusLine) as wrong:
            usual = next(waits, None)
            wait = None if usual is None else pause(wrong, usual)
            if wait is None:
                if isinstance(wrong, OSError):
                    raise
                raise HeldUpError(f'it broke off: {wrong!r}') from wrong
            why = str(wrong) or repr(wrong)
        number += 1
        note(address, why, number, wait)
        sleep(wait)


def get(what: str | urllib.request.Request) -> bytes:
    """Return what's at an address."""
    return ask(what, body)


# ---- by a program


def end(p: subprocess.Popen[bytes]) -> None:
    """End a program, with all that it started: a part of it would go on, and be in the way."""
    group = getattr(os, 'killpg', None)
    if group is None:  # Windows
        subprocess.run(
            ['taskkill', '/T', '/F', '/PID', str(p.pid)], capture_output=True, check=False
        )
    else:
        with contextlib.suppress(ProcessLookupError):  # it just ended
            group(p.pid, 9)
    p.wait()


def once(
    words: Sequence[str | Path],
    limit: float,
    *,
    together: bool = False,
    cwd: Path | None = None,
    env: Mapping[str, str] | None = None,
) -> subprocess.CompletedProcess[bytes]:
    """Run a program for so many seconds at most.

    What it says goes in a file: what it started could keep a pipe open after it.
    """
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        errors: int | IO[bytes] = subprocess.STDOUT if together else err
        p = subprocess.Popen(
            [str(x) for x in words],
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=errors,
            cwd=cwd,
            env=env,
            start_new_session=True,  # so it can be ended with all of its own
        )
        try:
            code = p.wait(limit)
        except subprocess.TimeoutExpired:
            code = STUCK
        finally:
            if p.returncode is None:
                end(p)
        out.seek(0)
        err.seek(0)
        return subprocess.CompletedProcess(p.args, code, out.read(), err.read())


def held_up(its: subprocess.CompletedProcess[bytes], limit: float) -> str:
    """Return why a program that failed was only held up, or '' when it wasn't."""
    if its.returncode in (STUCK, KILLED):
        return f"it wasn't done after {limit:.0f} seconds, and was ended"
    said = (its.stdout + b'\n' + its.stderr).decode('utf-8', 'replace')
    if WRONG.search(said):
        return ''
    return next((x for x in reversed(said.splitlines()) if HELD_UP.search(x)), '')


def run(
    words: Sequence[str | Path],
    minutes: float = 2,
    *,
    together: bool = False,
    cwd: Path | None = None,
    env: Mapping[str, str] | None = None,
    anew: Path | None = None,
    root: bool = False,
) -> subprocess.CompletedProcess[bytes]:
    """Run a program that downloads something, and again when it was held up.

    Only one that can be run twice. minutes: for the first try. together: what it says as an error
    comes with the rest. anew: a folder that a failed try is taken out of. root: with sudo.
    """
    theirs = anew is not None and anew.exists()
    number, limit = 1, minutes * 60
    while True:
        # sudo's own can only be ended by one that has its rights, too
        first = ['sudo', 'timeout', '-k', '10', f'{limit:.0f}'] if root else []
        its = once(
            [*first, *words],
            limit + 30 * root,
            together=together,
            cwd=cwd,
            env={**OWN, **(os.environ if env is None else env)},
        )
        if not its.returncode:
            return its
        if anew is not None and not theirs:
            shutil.rmtree(anew, ignore_errors=True)
        why = held_up(its, limit)
        if not why or number == TRIES:
            return its
        wait = WAITS[number - 1]
        number, limit = number + 1, limit * 2
        note(' '.join([Path(words[0]).name, *map(str, words[1:])]), why, number, wait)
        sleep(wait)


def tell(its: subprocess.CompletedProcess[bytes]) -> int:
    """Say what a program said, and return how it ended."""
    for said, to in ((its.stdout, sys.stdout), (its.stderr, sys.stderr)):
        text = said.decode('utf-8', 'replace').replace('\r\n', '\n')
        if text:
            print(text, end='' if text.endswith('\n') else '\n', file=to, flush=True)
    return its.returncode


def must(words: Sequence[str | Path], minutes: float = 2, *, cwd: Path | None = None) -> None:
    """Do as run, say what the program said, and stop with an error if it failed."""
    if code := tell(run(words, minutes, together=True, cwd=cwd)):
        sys.exit(f'{Path(words[0]).name} {words[1]} failed ({code})')


def apt(names: Sequence[str]) -> int:
    """Install Ubuntu's packages. Installing is never cut off: that would leave a broken half."""
    get_ = ['apt-get', '-q', '-o', 'Acquire::Retries=3', '-o', 'Acquire::http::Timeout=30']
    install = ['apt-get', '-q', '-o', 'DPkg::Lock::Timeout=120', 'install', '-y']
    its = run([*get_, 'update'], root=True, together=True)
    if its.returncode:
        tell(its)  # what they are can be known here from before
    its = run([*get_, 'install', '-y', '--download-only', *names], root=True, together=True)
    if its.returncode:
        return tell(its)
    return subprocess.run(['sudo', *install, '--no-download', *names], check=False).returncode


def main(a: list[str]) -> int:
    """Do what the command says, and return how it ended."""
    if a[:1] == ['apt'] and a[1:]:
        return apt(a[1:])
    minutes, anew = 2.0, None
    while a[:1] in (['--minutes'], ['--anew']) and len(a) > 1:
        if a[0] == '--minutes':
            minutes = float(a[1])
        else:
            anew = Path(a[1])
        a = a[2:]
    if not a or a[0].startswith('-'):
        sys.exit(__doc__)
    return tell(run([shutil.which(a[0]) or a[0], *a[1:]], minutes, anew=anew))


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
