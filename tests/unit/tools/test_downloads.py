"""Tests of tools/common/downloads.py: what's held up is tried again, and what's wrong isn't.

The server is one of the test's own, on this computer: it stands still, breaks off, or says that
it's asked too much. And the programs are real ones, that hang or fail. Nothing is waited for:
each wait is only written down.
"""

import contextlib
import hashlib
import http.server
import io
import itertools
import os
import re
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from collections.abc import Callable
from email.message import Message
from pathlib import Path
from typing import override
from unittest import mock

import downloads
from repo import PANE
from standins import Case, Programs, Site

ONCE = downloads.once  # the real one
type Answer = Callable[[http.server.BaseHTTPRequestHandler], None]


def gives(content: bytes, code: int = 200, **headers: str) -> Answer:
    """Return an answer with this in it."""

    def answer(its: http.server.BaseHTTPRequestHandler) -> None:
        its.send_response(code)
        for name, text in headers.items():
            its.send_header(name.replace('_', '-'), text)
        its.send_header('Content-Length', str(len(content)))
        its.end_headers()
        its.wfile.write(content)

    return answer


class Server:
    """A server on this computer that gives these answers, one after the other."""

    def __init__(self, *answers: str | Answer) -> None:
        """Start it. The last answer is given to whoever asks after that, too."""
        self.over = threading.Event()  # what stands still does it until then
        self.gone = threading.Event()  # whoever it said nothing to
        self.asked: list[str] = []
        ours = self
        does: list[Answer] = [getattr(self, x) if isinstance(x, str) else x for x in answers]

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def do_GET(self) -> None:
                n = len(ours.asked)
                ours.asked.append(self.path)
                self.close_connection = True
                with contextlib.suppress(OSError):  # whoever asked has gone
                    does[min(n, len(does) - 1)](self)

            @override
            def log_message(self, format: str, *args: object) -> None:
                pass

        self.its = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.its.daemon_threads = True
        self.at = f'http://127.0.0.1:{self.its.server_address[1]}'
        self.runs = threading.Thread(target=self.its.serve_forever, args=(0.05,))
        self.runs.start()

    def stop(self) -> None:
        """End it, with all that stands still."""
        self.over.set()
        self.its.shutdown()
        self.runs.join()
        self.its.server_close()

    def stands_still(self, its: http.server.BaseHTTPRequestHandler) -> None:
        """Say nothing at all, until whoever asked has gone."""
        with contextlib.suppress(OSError):
            its.connection.recv(1)
        self.gone.set()

    def stands_still_halfway(self, its: http.server.BaseHTTPRequestHandler) -> None:
        """Send the beginning, and then nothing more."""
        its.send_response(200)
        its.send_header('Content-Length', '1000')
        its.end_headers()
        its.wfile.write(b'the beginning')
        its.wfile.flush()
        self.over.wait(600)

    def trickles(self, its: http.server.BaseHTTPRequestHandler) -> None:
        """Send one byte after the other, so slowly that it would never end."""
        its.send_response(200)
        its.send_header('Content-Length', '1000000')
        its.end_headers()
        while not self.over.wait(0.02):
            its.wfile.write(b'.')
            its.wfile.flush()


def breaks_off(its: http.server.BaseHTTPRequestHandler) -> None:
    """Send less than it said, and hang up."""
    its.send_response(200)
    its.send_header('Content-Length', '1000')
    its.end_headers()
    its.wfile.write(b'the beginning')


def breaks_off_in_a_piece(its: http.server.BaseHTTPRequestHandler) -> None:
    """Do the same with an answer that comes in pieces, which never says how long it is."""
    its.send_response(200)
    its.send_header('Transfer-Encoding', 'chunked')
    its.end_headers()
    its.wfile.write(b'5\r\nthe b\r\n9\r\negin')


class Downloading(Case):
    """What both kinds need: no real wait, and what was said of each further try."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.waits: list[float] = []
        self.said = self.enterContext(contextlib.redirect_stderr(io.StringIO()))
        self.summary = self.put('summary.md')
        os.environ['GITHUB_STEP_SUMMARY'] = str(self.summary)
        self.instead(downloads, sleep=self.waits.append)

    def server(self, *answers: str | Answer) -> Server:
        """Start a server that's gone after the test. A name is one of its own ways to be stuck."""
        its = Server(*answers)
        self.addCleanup(its.stop)
        return its


class Addresses(Downloading):
    """What's at an address."""

    def soon(self, tries: int) -> None:
        """Have so many tries be stuck soon. The next one has time, however busy it is here."""

        def sleep(wait: float) -> None:
            self.waits.append(wait)
            if len(self.waits) == tries:
                self.instead(downloads, STILL=600)

        self.instead(downloads, STILL=1, sleep=sleep)

    def again(self, *answers: str | Answer) -> str:
        """Check that it comes after these, and return what the summary says of that."""
        server = self.server(*answers, gives(b'all of it'))
        self.assertEqual(downloads.get(f'{server.at}/a.zip?key=mine'), b'all of it')
        self.assertEqual(len(server.asked), len(answers) + 1)
        said = self.summary.read_text(encoding='utf-8')
        self.assertEqual(said.count('- Download tried again'), len(answers))
        self.assertIn(f'`{server.at}/a.zip`', said)
        self.assertNotIn('mine', said + self.said.getvalue(), 'it can be a key')
        return said

    def test_nothing_is_said_of_what_comes_at_once(self) -> None:
        """What comes at once is asked for once, and nothing is said."""
        server = self.server(gives(b'x' * 3_000_000))
        self.assertEqual(len(downloads.get(server.at)), 3_000_000)
        self.assertEqual((len(server.asked), self.waits, self.summary.read_text()), (1, [], ''))

    def test_one_that_stands_still(self) -> None:
        """One that stands still is tried again, before its first word and in the middle."""
        self.soon(2)
        self.again('stands_still', 'stands_still_halfway')
        self.assertEqual(self.waits, [10, 20])

    def test_one_that_trickles(self) -> None:
        """One that never quite stands still, but would never end, is tried again too."""
        self.soon(1)
        self.again('trickles')

    def test_one_that_is_slow_but_comes(self) -> None:
        """A slow connection is no fault: only one with too little in all that time is."""
        clock = itertools.count(0, 20)  # so many seconds from each look at it to the next
        self.instead(downloads.time, monotonic=lambda: next(clock))
        for each, comes in ((900_000, True), (400_000, False)):
            answer = mock.Mock(length=0, read1=mock.Mock(side_effect=[bytes(each)] * 5 + [b'']))
            if comes:
                self.assertEqual(len(downloads.body(answer)), 5 * each)
            else:
                with self.assertRaisesRegex(OSError, 'only 800000 bytes came in 40 seconds'):
                    downloads.body(answer)

    def test_one_that_breaks_off(self) -> None:
        """One that breaks off is never taken for all of it."""
        self.assertIn('987 bytes still to come', self.again(breaks_off, breaks_off_in_a_piece))

    def test_one_that_never_comes(self) -> None:
        """It ends after the last try, with why."""
        for what, says in ((breaks_off, 'still to come'), (breaks_off_in_a_piece, 'broke off')):
            self.waits.clear()
            server = self.server(what)
            with self.assertRaisesRegex(OSError, says):
                downloads.get(server.at)
            self.assertEqual((len(server.asked), self.waits), (4, [10, 20, 45]))

    def test_one_that_is_asked_too_much(self) -> None:
        """It's asked again when it says, in seconds or as a time, but never sooner than usual."""
        now = 'Thu, 31 Dec 2026 05:00:00 GMT'
        said = self.again(
            gives(b'', 429),
            gives(b'', 429, Retry_After='70'),
            gives(b'', 503, Retry_After='Thu, 31 Dec 2026 05:01:40 GMT', Date_=now),
        )
        self.assertEqual(self.waits[:2], [10, 70])
        self.assertIn('429', said)

    def test_the_time_that_a_server_names(self) -> None:
        """A time is compared with the server's own clock, or with this computer's without one."""
        then = 'Thu, 31 Dec 2026 05:01:40 GMT'
        its = {'Retry-After': then, 'Date': 'Thu, 31 Dec 2026 05:00:00 GMT'}
        self.assertEqual(downloads.asked(its), 100)
        self.instead(downloads.time, time=lambda: 1_798_693_290.0)
        self.assertEqual(downloads.asked({'Retry-After': then}), 10)
        self.assertEqual(downloads.asked({**its, 'Retry-After': its['Date']}), 0)
        for text in ('', 'soon'):
            self.assertIsNone(downloads.asked({'Retry-After': text}))

    def test_one_that_asks_for_more_time_than_there_is(self) -> None:
        """It ends at once, and says so, rather than wait in vain."""
        server = self.server(gives(b'', 429, Retry_After='3600'))
        with self.assertRaisesRegex(OSError, 'asks to wait 3600 seconds'):
            downloads.get(server.at)
        self.assertEqual((len(server.asked), self.waits), (1, []))

    def test_what_is_wrong_fails_at_once(self) -> None:
        """What isn't there, or isn't allowed, isn't asked for again."""
        for code in (400, 401, 403, 404, 410):
            server = self.server(gives(b'', code))
            with self.assertRaises(urllib.error.HTTPError) as why:
                downloads.get(server.at)
            self.assertEqual((why.exception.code, len(server.asked)), (code, 1))
        with self.assertRaises(urllib.error.URLError):
            downloads.get('nothing://x')
        self.assertEqual(self.waits, [])

    def test_a_refusal_that_says_until_when(self) -> None:
        """GitHub says 403 when it's asked too much, and then how long to wait."""
        self.again(gives(b'', 403, Retry_After='30'))
        self.assertEqual(self.waits, [30])

    def test_a_connection_that_cannot_be_made(self) -> None:
        """A server that's gone is tried again. One that isn't who it says it is never is."""
        for reason, waits in (
            (ConnectionRefusedError('refused'), [10, 20, 45]),
            (ssl.SSLCertVerificationError('another one'), []),
        ):
            self.waits.clear()
            fails = mock.Mock(side_effect=urllib.error.URLError(reason))
            with mock.patch.object(urllib.request, 'urlopen', fails):
                self.assertRaises(urllib.error.URLError, downloads.get, 'https://x/')
            self.assertEqual(self.waits, waits)


CENTRAL = f'{downloads.MAVEN}g/a/1/a-1.jar'
COPY = f'{downloads.MIRROR}g/a/1/a-1.jar'


def says(code: int, address: str = CENTRAL, **headers: str) -> urllib.error.HTTPError:
    """Return an error that a site answers with."""
    said = Message()
    for name, text in headers.items():
        said[name.replace('_', '-')] = text
    return urllib.error.HTTPError(address, code, 'no', said, None)


class Mirror(Downloading):
    """When Maven Central refuses, the very same path is asked at Google's copy of it."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(downloads, refusing=threading.Event())

    def sites(self, central: OSError, copy: bytes | None = None) -> Site:
        """Make up the internet: what Maven Central says, and what's in the copy."""
        site = Site({CENTRAL: central, **({} if copy is None else {COPY: copy})})
        self.instead(urllib.request, urlopen=site.urlopen)
        return site

    def test_whatever_way_it_refuses(self) -> None:
        """It gets its tries first, and then the copy is asked. What came from there is said."""
        for central, waits in (
            (says(429), [10, 20, 45]),
            (says(503), [10, 20, 45]),
            (says(403), []),
            (says(501), []),
            (says(429, Retry_After='3600'), []),
            (urllib.error.URLError(ConnectionRefusedError('refused')), [10, 20, 45]),
            (TimeoutError('timed out'), [10, 20, 45]),
        ):
            with self.subTest(str(central)):
                self.waits.clear()
                self.summary.write_text('')
                downloads.refusing.clear()
                site = self.sites(central, b'its file')
                self.assertEqual(downloads.get(CENTRAL), b'its file')
                self.assertEqual(self.waits, waits)
                self.assertEqual(site.asked[-1].full_url, COPY)
                self.assertEqual({x.full_url for x in site.asked[:-1]}, {CENTRAL})
                line = self.summary.read_text().splitlines()[-1]
                self.assertIn(f"Got from Google's copy of Maven Central: `{CENTRAL}`", line)

    def test_once_it_has_refused_it_is_not_waited_for_again(self) -> None:
        """A job has no time to wait for each of many files. Maven is still asked first, once."""
        site = self.sites(says(429), b'its file')
        downloads.get(CENTRAL)
        self.waits.clear()
        site.asked.clear()
        self.assertEqual(downloads.get(CENTRAL), b'its file')
        self.assertEqual(([x.full_url for x in site.asked], self.waits), ([CENTRAL, COPY], []))

    def test_what_is_asked_goes_with_it(self) -> None:
        """The same way of asking, and with the same words about who asks."""
        site = self.sites(says(403), b'')
        asking = urllib.request.Request(CENTRAL, headers={'User-Agent': 'me'}, method='HEAD')  # noqa: S310 - CENTRAL, which is https
        downloads.ask(asking, downloads.body)
        its = site.asked[-1]
        self.assertEqual((its.full_url, its.get_method()), (COPY, 'HEAD'))
        self.assertEqual(its.get_header('User-agent'), 'me')

    def test_a_file_that_is_missing_in_both(self) -> None:
        """It fails at once, with what the copy says."""
        site = self.sites(says(429))
        with self.assertRaises(urllib.error.HTTPError) as why:
            downloads.get(CENTRAL)
        self.assertEqual((why.exception.code, why.exception.url), (404, COPY))
        self.assertEqual(len(site.asked), 5)  # Maven's four tries, and the copy once
        self.assertNotIn('Got from', self.summary.read_text())

    def test_what_is_wrong_is_never_asked_elsewhere(self) -> None:
        """A file that isn't there, or a server that isn't who it says it is."""
        for central in (
            says(404),
            says(401),
            says(410),
            urllib.error.URLError(ssl.SSLCertVerificationError('another one')),
            ssl.SSLCertVerificationError('another one'),
        ):
            with self.subTest(str(central)):
                site = self.sites(central, b'its file')
                with self.assertRaises(OSError):
                    downloads.get(CENTRAL)
                self.assertNotIn(COPY, [x.full_url for x in site.asked])

    def test_only_maven_central_has_a_copy(self) -> None:
        """Another site's refusal stays one, as does Maven's when the copy may not be used."""
        site = Site({'https://x/a': says(403, 'https://x/a'), CENTRAL: says(403)})
        self.instead(urllib.request, urlopen=site.urlopen)
        self.assertRaises(urllib.error.HTTPError, downloads.get, 'https://x/a')
        with self.assertRaises(urllib.error.HTTPError):
            downloads.ask(CENTRAL, downloads.body, mirrored=False)
        self.assertEqual([x.full_url for x in site.asked], ['https://x/a', CENTRAL])


class RealPrograms(Downloading):
    """Real programs, which are held up by a server of the test's own."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(downloads, once=ONCE)

    def stuck_once(self, server: Server) -> None:
        """Have the time of the first try be up when it has asked. Every other one has no limit."""
        first = iter([True])

        class Program(subprocess.Popen[bytes]):
            @override
            def wait(self, timeout: float | None = None) -> int:
                if timeout is not None and next(first, False):
                    while not server.asked and self.poll() is None:
                        time.sleep(0.05)
                    raise subprocess.TimeoutExpired(self.args, timeout)
                return super().wait()

        self.instead(downloads.subprocess, Popen=Program)

    def test_its_time_is_up(self) -> None:
        """One that would go on for minutes is ended when its time is up."""
        began = time.monotonic()
        its = downloads.once([sys.executable, '-c', 'import time; time.sleep(600)'], 0.5)
        self.assertEqual(its.returncode, downloads.STUCK)
        self.assertLess(time.monotonic() - began, 500)

    def test_one_that_stands_still_is_ended_with_all_it_started(self) -> None:
        """Its time is up, and nothing of it goes on. The next try finds the way free."""
        server = self.server('stands_still', gives(b'all of it'))
        begun = self.folder / 'got'
        inner = (
            'import sys, urllib.request, pathlib\n'
            f'at = pathlib.Path({str(begun)!r})\n'
            'at.mkdir()\n'  # as gh does: it fails when it's there already
            f'(at / "a").write_bytes(urllib.request.urlopen({server.at!r}).read())\n'
        )
        # by another one, as npm on Windows is started by a script of its own
        outer = (
            f'import subprocess, sys; sys.exit(subprocess.call([sys.executable, "-c", {inner!r}]))'
        )
        self.stuck_once(server)
        its = downloads.run([sys.executable, '-c', outer], anew=begun)
        self.assertEqual((its.returncode, its.stderr), (0, b''))
        self.assertEqual((begun / 'a').read_bytes(), b'all of it')
        self.assertTrue(server.gone.wait(300), 'what the first one started still goes on')
        self.assertEqual((len(server.asked), self.waits), (2, [10]))
        self.assertIn('was ended', self.summary.read_text(encoding='utf-8'))

    def test_pip_that_is_held_up(self) -> None:
        """Pip itself: a list that stands still is asked for again, and what it has comes."""
        wheel = self.wheel()
        name, its_print = 'made_up-1.0-py3-none-any.whl', hashlib.sha256(wheel).hexdigest()
        page = f'<a href="{name}#sha256={its_print}">{name}</a>'
        both = {'/made-up/': gives(page.encode(), Content_Type='text/html')}
        server = self.server('stands_still', lambda its: both.get(its.path, gives(wheel))(its))
        words = ['-m', 'pip', 'download', '-q', '--no-deps', '--no-cache-dir', '--isolated']
        words += ['--disable-pip-version-check', '--timeout', '600', '--index-url', server.at]
        words += ['-d', str(self.folder / 'to'), 'made-up==1.0']
        self.stuck_once(server)
        its = downloads.run([sys.executable, *words], together=True)
        self.assertEqual(its.returncode, 0, its.stdout.decode())
        self.assertEqual([f.read_bytes() for f in (self.folder / 'to').iterdir()], [wheel])
        self.assertEqual(self.waits, [10])

    def wheel(self) -> bytes:
        """Return a package for Python with nothing in it."""
        its = io.BytesIO()
        with zipfile.ZipFile(its, 'w') as z:
            at = 'made_up-1.0.dist-info'
            z.writestr(f'{at}/METADATA', 'Metadata-Version: 2.1\nName: made-up\nVersion: 1.0\n')
            z.writestr(
                f'{at}/WHEEL', 'Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n'
            )
            z.writestr(f'{at}/RECORD', '')
        return its.getvalue()

    def test_as_the_workflows_start_it(self) -> None:
        """By its own command: what the program says and how it ends come through."""
        tool = [sys.executable, str(PANE / 'tools/common/downloads.py')]
        code = 'import sys; print("one"); print("two", file=sys.stderr); sys.exit(3)'
        p = subprocess.run(
            [*tool, '--minutes', '1', sys.executable, '-c', code],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual((p.returncode, p.stdout, p.stderr), (3, 'one\n', 'two\n'))


class MadeUpPrograms(Downloading):
    """What's made of how a program ends, and of what it says."""

    def does(self, *each: int | str, makes: Path | None = None) -> Programs:
        """Have programs end like this, one after the other: with what it says, or a number."""
        left = list(each)
        its = Programs(lambda _: '')

        def once(
            words: list[str], limit: float, **how: object
        ) -> subprocess.CompletedProcess[bytes]:
            its.run(words)
            self.limits.append(limit)
            self.env = how['env']
            if makes:
                makes.mkdir(exist_ok=True)
            now = left.pop(0)
            code = now if isinstance(now, int) else 1
            said = now.encode() if isinstance(now, str) else b''
            return subprocess.CompletedProcess(words, code, said, b'')

        self.limits: list[float] = []
        self.env: object = None
        self.instead(downloads, once=once)
        return its

    def test_each_try_has_twice_the_time(self) -> None:
        """A connection can also only be slow. After the third try it's over."""
        its = self.does(downloads.STUCK, downloads.KILLED, downloads.STUCK)
        self.assertEqual(downloads.run(['npm', 'ci'], 2).returncode, downloads.STUCK)
        self.assertEqual((self.limits, self.waits), ([120, 240, 480], [10, 20]))
        self.assertEqual(len(its.ran), 3)

    def test_what_the_connection_is_to_blame_for(self) -> None:
        """What each program says when it's held up."""
        for said in (
            'npm error code ECONNRESET',
            'npm error network request to https://x failed, reason: socket hang up',
            'npm error code E429\nnpm error 429 Too Many Requests - GET https://x',
            "ERROR: Could not install packages: HTTPSConnectionPool(host='x'): Read timed out.",
            'WARNING: Retrying after connection broken\nERROR: No matching distribution found',
            'ERROR: HTTP error 503 while getting https://x',
            'E: Failed to fetch http://x/ffmpeg.deb  Connection failed [IP: 1.2.3.4 80]',
            'E: Failed to fetch http://x  503  Service Unavailable [IP: 1.2.3.4 80]',
            'Err:1 http://x noble InRelease\n  Temporary failure resolving x',
            'Warning: java.net.SocketTimeoutException: Read timed out',
            'Warning: IO exception while downloading manifest: java.net.UnknownHostException: x',
            'error connecting to api.github.com: dial tcp: i/o timeout',
            'HTTP 502: Bad Gateway (https://api.github.com/x)',
            'unexpected EOF',
            'RequestError: connect ETIMEDOUT 1.2.3.4:443',
            'cannot resolve https://x: status code 504',
            'fatal: fetch-pack: invalid index-pack output\nfatal: early EOF',
        ):
            self.waits.clear()
            self.does(said, 0)
            self.assertEqual((downloads.run(['x', 'y']).returncode, self.waits), (0, [10]), said)

    def test_what_is_wrong_is_not_tried_again(self) -> None:
        """Nor is what isn't known here: the reason comes at once."""
        for said in (
            'npm error code E404\nnpm error 404 Not Found - GET https://x',
            'npm error code EINTEGRITY\nnpm error sha512-a checksum failed: connection closed',
            'ERROR: THESE PACKAGES DO NOT MATCH THE HASHES FROM THE REQUIREMENTS FILE. timed out',
            'ERROR: HTTP error 403 while getting https://x',
            'E: Failed to fetch http://x  404  Not Found [IP: 1.2.3.4 80]\nConnection failed',
            'E: Failed to fetch http://x  Hash Sum mismatch\nConnection failed',
            'gh: Not Found (HTTP 404)',
            'Generated checksum for "electron.zip" did not match expected checksum. timed out',
            'Max retries exceeded: certificate verify failed: connection error',
            'write: no space left on device: connection closed',
            'Warning: Failed to find package build-tools;99',
            'SyntaxError: line 512',
        ):
            self.does(said)
            self.assertEqual((downloads.run(['x', 'y']).returncode, self.waits), (1, []), said)
        self.assertEqual(self.summary.read_text(encoding='utf-8'), '')

    def test_only_what_the_try_made_is_taken_away(self) -> None:
        """A folder that was there before stays, whatever happens."""
        for there in (True, False):
            at, tries = self.folder / f'{there}', list[bool]()
            if there:
                at.mkdir()
            self.does('unexpected EOF', 0, makes=at)
            self.instead(downloads, sleep=lambda _, at=at, to=tries: to.append(at.exists()))
            downloads.run(['gh', 'x'], anew=at)
            self.assertEqual((tries, at.exists()), ([there], True))

    def test_limits_of_their_own(self) -> None:
        """Npm and Git are told not to wait for long, unless somebody told them something else."""
        self.does(0)
        downloads.run(['npm', 'ci'], env={'GIT_HTTP_LOW_SPEED_TIME': '5'})
        self.assertEqual(self.env, {**downloads.OWN, 'GIT_HTTP_LOW_SPEED_TIME': '5'})

    def test_one_that_has_to_work(self) -> None:
        """What it said is told, and it stops when the program failed."""
        self.does('all went well\n')
        self.stops('npm ci failed (1)', downloads.must, ['npm', 'ci'])
        self.assertEqual(self.printed.getvalue(), 'all went well\n')
        self.does(0)
        downloads.must(['npm', 'ci'])

    def test_ending_one_on_each_system(self) -> None:
        """All that a program started is ended with it, also when it ended by itself just then."""
        programs = Programs(lambda _: None)
        self.instead(downloads.subprocess, run=programs.run)
        p = mock.Mock(pid=77)
        with mock.patch.object(os, 'killpg', None, create=True):
            downloads.end(p)
        self.assertEqual(programs.ran, [['taskkill', '/T', '/F', '/PID', '77']])
        gone = mock.Mock(side_effect=ProcessLookupError)
        with mock.patch.object(os, 'killpg', gone, create=True):
            downloads.end(p)
        gone.assert_called_once_with(77, 9)
        self.assertEqual(p.wait.call_count, 2)

    def test_packages_of_ubuntu(self) -> None:
        """Getting them is held to a time, as root. Installing never is: it'd be cut in half."""
        installs = Programs(lambda _: None)
        self.instead(downloads.subprocess, run=installs.run)
        got = self.does('no such list', downloads.STUCK, 0)
        self.assertEqual(downloads.main(['apt', 'ffmpeg']), 0)
        self.assertEqual(
            [x[:5] for x in got.ran[:2]], [['sudo', 'timeout', '-k', '10', '120']] * 2
        )
        self.assertEqual(got.ran[2][4], '240')
        self.assertEqual([x[-1] for x in got.ran], ['update', 'ffmpeg', 'ffmpeg'])
        (its,) = installs.ran
        self.assertNotIn('timeout', its)
        self.assertIn('--no-download', its)
        self.does(0, 'E: Unable to locate package ffmpeg')
        self.assertEqual(downloads.main(['apt', 'ffmpeg']), 1)
        self.assertEqual(len(installs.ran), 1)
        self.assertIn('Unable to locate', self.printed.getvalue())

    def test_commands(self) -> None:
        """Commands."""
        its = self.does('HTTP 502', 0)
        at = str(self.folder / 'got')
        self.assertEqual(downloads.main(['--minutes', '3', '--anew', at, 'no-such', '--x']), 0)
        self.assertEqual((self.limits, its.ran[0]), ([180, 360], ['no-such', '--x']))
        for a in ([], ['--minutes'], ['--other', 'x']):
            self.stops('python tools/common/downloads.py', downloads.main, a)

    def test_it_is_no_second_try_of_a_test(self) -> None:
        """What holds a release up is what failures.py has written. This writes nothing there."""
        os.environ['PANE_FAILED'] = str(self.folder / 'failed')
        self.does('HTTP 502', 0)
        downloads.run(['x', 'y'])
        self.assertFalse((self.folder / 'failed').exists())
        self.assertTrue(
            re.match(
                r'- Download tried again, try 2, after 10 seconds: `x y` \(HTTP 502\)\n$',
                self.summary.read_text(encoding='utf-8'),
            )
        )

    def test_without_a_summary(self) -> None:
        """On this computer it's only said."""
        del os.environ['GITHUB_STEP_SUMMARY']
        self.does('HTTP 502', 0)
        downloads.run(['x', 'y'])
        self.assertIn('try 2', self.said.getvalue())
        self.assertEqual(self.summary.read_text(encoding='utf-8'), '')


class EveryDownload(Case):
    """Nothing here gets something from the internet in a way of its own."""

    def test_the_workflows_and_the_container(self) -> None:
        """Each goes through this, with the folder it fills taken away before another try."""
        gets = re.compile(r'\b(pip install|gh run download|npm (ci|install)|curl -)|sdkmanager" ')
        files = [*(PANE / '.github').rglob('*.yml'), PANE / 'tools/environments/linux/Dockerfile']
        lines = [x for f in files for x in f.read_text(encoding='utf-8').splitlines()]
        its = [x for x in lines if gets.search(x) and not x.strip().startswith('#')]
        self.assertGreater(len(its), 8)
        for line in its:
            self.assertIn('downloads.py ', line)
            if to := re.search(r'gh run download .* -D (\S+)', line):
                self.assertIn(f'--anew {to[1]} ', line, 'gh refuses what is there already')

    def test_the_scripts(self) -> None:
        """Only this one asks an address."""
        ours = [*(PANE / 'tools').rglob('*.py'), *(PANE / 'tests/helpers').rglob('*.py')]
        asks = [f.name for f in ours if 'urlopen(' in f.read_text(encoding='utf-8')]
        self.assertEqual(asks, ['downloads.py'])
