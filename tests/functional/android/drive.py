"""Test the app with OneDrive.

Signing in, syncing, what to do when both sides changed, copies that are kept, updates, and
downloads. Microsoft stands in for the real one. Part of tablet.py, which runs it.
"""

import base64
import contextlib
import hashlib
import html
import http.server
import json
import os
import random
import re
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
from pathlib import Path, PurePosixPath
from typing import Any, Self, cast, override

import pymupdf
from device import (
    APP,
    BOOK,
    FILM,
    KEPT,
    KEY,
    ROOT,
    VID2,
    WKSHT,
    adb,
    push,
    sh,
    shot,
    small,
    tablet,
    until,
)
from kit import (
    AT,
    LINE,
    PAINT,
    chapter,
    dump,
    favorite,
    here,
    ink,
    kept,
    leave,
    local,
    look,
    md5,
    movie,
    near,
    opened,
    page,
    paper,
    pen,
    pick,
    pixel,
    pixels,
    prefs,
    press,
    purple,
    quick,
    rainbow,
    reach,
    red,
    reply,
    saved,
    says,
    screen,
    scroll,
    settle,
    stamps,
    stamps_on,
    tap,
    tap_at,
    tap_first,
    tap_last,
    tap_like,
    top,
)
from PIL import Image
from where import sure

PANE = Path(__file__).resolve().parents[3]

# from rclone's own tests of it
for a, b in {
    '': 'AAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    'Sg==': 'SgAAAAAAAAAAAAAAAQAAAAAAAAA=',
    '2fuxhBJXtpWFe8dOfdGeHw==': 'O9tHLAghgSvYohKFyMMxnNCHaHg=',
    'YnF4smoy9hox2jBlJ3VUa4qyCRhOZbWcmFGIiszTT4zAdYHsqJazyg==': 'arkIn+ELddmE8N34J9ydyFKW+9w=',
}.items():
    assert quick(base64.b64decode(a)) == b, a


class Microsoft:
    """Stands in for Microsoft's sign-in and OneDrive, on this computer.

    It has folders and files with ids and versions, says what changed, and takes uploads in pieces,
    by the same rules as the real one. It keeps what the app asked, and lists anything the app must
    never do.
    """

    TOP = 'My files/courses'
    ID = sure(
        re.search(
            r'ID = "([0-9a-f-]{36})"',
            (PANE / 'apps/android/kotlin/study/pane/app/Account.kt').read_text(encoding='utf-8'),
        )
    )[1]

    def __init__(self, files: dict[str, bytes] | None = None) -> None:
        """Start with these files in OneDrive."""
        self.asked: list[tuple[str, str]] = []
        self.wrong: list[str] = []
        self.tokens = 0
        self.opened = 0  # how much it had asked when the line for news was last opened
        self.good: str | None = None
        self.code: str | None = None
        self.hash: str | None = None
        self.over = self.away = self.no = self.lost = (
            # the sign-in ended; a list goes on somewhere else; you said no; the log of changes is
            # gone
            False
        )
        self.wait, self.damaged, self.garble, self.slow = (
            [],
            set(),
            0,
            0,
            # answers to give first (429, 503); files that come through wrong; uploads that arrive
            # wrong; seconds a file takes
        )
        self.cut = False  # no connection
        self.github = {}  # what GitHub has: { its name: what's in it }
        self.meanwhile = None  # done right after an upload has begun
        # the request that Android ends the app at, as (how, where it starts, whether it's done)
        self.ends: tuple[str, str, bool] | None = None
        self.live, self.lines, self.heard = (
            False,
            [],
            [],
        )  # it says when something changed; to whom; and what they said
        self.items: dict[str, dict[str, Any]] = {'R': {'name': 'root', 'up': ''}}
        self.log: list[str] = []
        self.ups: dict[str, dict[str, Any]] = {}
        self.n, self.lock = 0, threading.RLock()
        for p, b in (files or {}).items():
            self.put(p, b)
        me = self

        class Page(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            @override
            def log_message(self, format: str, *args: object) -> None:
                pass

            def answer(self, status: int, body: bytes | dict[str, Any], **head: str) -> None:
                b = body if isinstance(body, bytes) else json.dumps(body).encode()
                self.send_response(status)
                for k, v in {
                    'Content-Type': 'application/json',
                    'Content-Length': str(len(b)),
                    **head,
                }.items():
                    self.send_header(k.replace('_', '-'), v)
                self.end_headers()
                try:
                    self.wfile.write(b)
                except OSError:
                    self.close_connection = True  # a player that has enough hangs up

            def do(self) -> None:
                u = urllib.parse.urlsplit(self.path)
                q, path = dict(urllib.parse.parse_qsl(u.query)), urllib.parse.unquote(u.path)
                body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
                if me.cut:
                    self.close_connection = True  # a connection that was open already ends too
                    return None
                me.asked.append((self.command, path))
                if me.ends and self.command == me.ends[0] and path.startswith(me.ends[1]):
                    is_done, me.ends = me.ends[2], None
                    sh(f'am force-stop {APP}')
                    self.close_connection = True
                    if not is_done:
                        return None  # it never arrived
                    # from here on OneDrive does it, and nobody is there to hear the answer
                if path in ('/version.json', '/study.pane.apk'):
                    return (
                        self.answer(200, me.github[path[1:]])
                        if path[1:] in me.github
                        else self.answer(404, {})
                    )
                if path == '/socket.io/':
                    return self.talk(q)
                if path.startswith('/file/'):
                    return self.file(me.items.get(path[6:]))
                if path.startswith('/up/'):
                    return self.piece(path[4:], body)
                if self.command not in ('GET', 'POST'):
                    me.wrong.append(
                        f'{self.command} {path}'
                    )  # nothing may be deleted, moved, or renamed
                    return self.answer(405, {})
                if path == '/authorize':
                    return self.authorize(q)
                if path == '/token':
                    return self.token(dict(urllib.parse.parse_qsl(body.decode())))
                if path == '/favicon.ico':
                    return self.answer(404, {})
                if self.headers.get('Authorization') != f'Bearer pass.{me.tokens}':
                    return self.answer(
                        401,
                        {'error': {'code': 'InvalidAuthenticationToken', 'message': 'expired'}},
                    )
                if me.wait:
                    status, seconds = me.wait.pop(0)
                    return self.answer(
                        status,
                        {'error': {'code': 'activityLimitReached'}},
                        **({'Retry_After': str(seconds)} if seconds else {}),
                    )
                with me.lock:
                    self.graph(path, q, json.loads(body) if body else {})
                return None

            do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do  # noqa: N815 - http.server's own names

            def authorize(self, q: dict[str, str]) -> None:
                want = {
                    'client_id': me.ID,
                    'response_type': 'code',
                    'redirect_uri': f'msal{me.ID}://auth',
                    'scope': 'Files.ReadWrite offline_access',
                    'code_challenge_method': 'S256',
                }
                me.wrong += [f'{k}={q.get(k)}' for k, v in want.items() if q.get(k) != v]
                me.code, me.hash = f'code.{len(me.asked)}', q['code_challenge']
                back = (
                    {'error': 'access_denied', 'error_description': 'The user has denied access'}
                    if me.no
                    else {'code': me.code}
                )
                to = f'msal{me.ID}://auth?{urllib.parse.urlencode({**back, "state": q["state"]})}'
                self.answer(
                    200,
                    (
                        f'<body style="margin:0"><a href="{html.escape(to)}" '
                        'style="display:block;height:100vh;font-size:60px">Allow the '
                        'test</a>'
                    ).encode(),
                    Content_Type='text/html',
                )

            def token(self, q: dict[str, str]) -> None:
                if q.get('grant_type') == 'authorization_code':
                    hashed = (
                        base64.urlsafe_b64encode(
                            hashlib.sha256(q['code_verifier'].encode()).digest()
                        )
                        .rstrip(b'=')
                        .decode()
                    )
                    ok = (
                        q['code'] in (me.code, 'good')
                        and hashed == me.hash
                        and q['redirect_uri'] == f'msal{me.ID}://auth'
                    )
                    me.code = None  # good once
                else:
                    ok = q.get('refresh_token') == me.good and not me.over
                if not ok or q.get('client_id') != me.ID or 'client_secret' in q:
                    return self.answer(
                        400,
                        {
                            'error': 'invalid_grant',
                            'error_description': (
                                'AADSTS70000: The grant is not good. Trace ID: 1234 '
                                'Correlation ID: 5678'
                            ),
                        },
                    )
                me.tokens += 1
                me.good = f'refresh.{me.tokens}'
                self.answer(
                    200,
                    {
                        'token_type': 'Bearer',
                        'expires_in': 3600,
                        'access_token': f'pass.{me.tokens}',
                        'refresh_token': me.good,
                    },
                )
                return None

            def graph(self, path: str, q: dict[str, str], body: dict[str, Any]) -> None:
                at = f'http://127.0.0.1:{me.port}'

                def gone() -> None:
                    return self.answer(
                        404, {'error': {'code': 'itemNotFound', 'message': 'not found'}}
                    )

                if path == '/me/drive/root/subscriptions/socketIo' and me.live:
                    return self.answer(
                        200,
                        {'id': 'one', 'notificationUrl': f'{at}/notifications?token=applink.1'},
                    )
                if path == '/me/drive/root/delta':
                    since = len(me.log) if q['token'] == 'latest' else int(q['token'])  # noqa: S105 - Microsoft's word for where a list of changes stopped
                    if me.lost and q['token'] != 'latest':  # noqa: S105 - the same
                        me.lost = False
                        return self.answer(410, {'error': {'code': 'resyncRequired'}})
                    ids = list(dict.fromkeys(me.log[since:]))
                    return self.answer(
                        200,
                        {
                            'value': [
                                me.show(i) if i in me.items else {'id': i, 'deleted': {}}
                                for i in ids
                            ],
                            '@odata.deltaLink': f'{at}/me/drive/root/delta?token={len(me.log)}',
                        },
                    )
                if s := re.fullmatch(
                    r"/me/drive/root/search\(q='([^']+)'\)", path
                ):  # it finds the word in other names too, and doesn't say where
                    return self.answer(
                        200,
                        {
                            'value': [
                                {k: v for k, v in me.show(i).items() if k != 'parentReference'}
                                for i, x in me.items.items()
                                if s[1].split('.')[0] in x['name']
                            ]
                        },
                    )
                m = re.fullmatch(
                    r'/me/drive/(?:root:/(?P<path>[^:]+)|items/(?P<id>[^/:]+)(?::/(?P<new>'
                    r'[^:]+):)?)(?P<what>/\w+)?',
                    path,
                )
                i = m and (me.find(m['path']) if m['path'] else m['id'])
                if not m or i not in me.items:
                    return gone()
                x, what = me.items[i], m['what']
                if self.command == 'GET' and not what:
                    return self.answer(200, me.show(i))
                if self.command == 'GET' and what == '/children':
                    its, n = (
                        sorted(k for k, v in me.items.items() if v['up'] == i),
                        int(q.get('skip', 0)),
                    )
                    more = (
                        {
                            '@odata.nextLink': 'http://127.0.0.1:9/elsewhere'
                            if me.away
                            else f'{at}{urllib.parse.quote(path)}?skip={n + 5}'
                        }
                        if len(its) > n + 5
                        else {}
                    )
                    return self.answer(
                        200, {'value': [me.show(k) for k in its[n : n + 5]], **more}
                    )
                if self.command == 'GET' and what == '/content' and 'data' in x:
                    return self.answer(302, {}, Location=f'{at}/file/{i}')
                if self.command == 'POST' and what == '/children' and 'data' not in x:
                    if me.find(body['name'], i) is not None:
                        return self.answer(409, {'error': {'code': 'nameAlreadyExists'}})
                    return self.answer(201, me.show(me.add(i, body['name'])))
                if self.command == 'POST' and what == '/createUploadSession':
                    how, only = (
                        body['item']['@microsoft.graph.conflictBehavior'],
                        self.headers.get('If-Match'),
                    )
                    if m['new']:
                        if how != 'fail':
                            me.wrong.append(f'a new file that would {how} another')
                        if me.find(m['new'], i) is not None:
                            return self.answer(409, {'error': {'code': 'nameAlreadyExists'}})
                    else:
                        if only is None:
                            me.wrong.append('an upload over a file, whatever its version')
                        if only != me.show(i)['eTag']:
                            return self.answer(412, {'error': {'code': 'preconditionFailed'}})
                    k = str(len(me.ups))
                    me.ups[k] = {'to': i, 'new': m['new'], 'tag': only, 'data': b''}
                    if me.meanwhile:
                        me.meanwhile, f = None, me.meanwhile
                        f()
                    return self.answer(200, {'uploadUrl': f'{at}/up/{k}'})
                me.wrong.append(f'{self.command} {path}')
                gone()
                return None

            def talk(self, q: dict[str, str]) -> None:
                """Keep a line open, and say on it when something changed.

                Socket.IO 4 over a WebSocket, as the real one.
                """
                if 'Authorization' in self.headers or q != {
                    'token': 'applink.1',
                    'EIO': '4',
                    'transport': 'websocket',
                }:
                    me.wrong.append(f'the line for news was opened with {q}, or the pass')
                self.close_connection = True
                self.send_response(101)
                key = hashlib.sha1(
                    (
                        self.headers['Sec-WebSocket-Key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
                    ).encode(),
                    usedforsecurity=False,
                ).digest()
                for k, v in {
                    'Upgrade': 'websocket',
                    'Connection': 'Upgrade',
                    'Sec-WebSocket-Accept': base64.b64encode(key).decode(),
                }.items():
                    self.send_header(k, v)
                self.end_headers()
                me.say(self, '0{"sid":"a","upgrades":[],"pingInterval":25000,"pingTimeout":60000}')
                with contextlib.suppress(OSError, struct.error):
                    while True:
                        _a, n = struct.unpack('BB', self.rfile.read(2))
                        if not n & 128:
                            me.wrong.append('words that are not masked')
                        n = (
                            n & 127
                            if n & 127 != 126
                            else struct.unpack('>H', self.rfile.read(2))[0]
                        )
                        mask, b = self.rfile.read(4), self.rfile.read(n)
                        s = bytes(x ^ mask[i & 3] for i, x in enumerate(b)).decode()
                        me.heard.append(s)
                        if s == '40/notifications,':
                            me.opened = len(me.asked)  # before the answer, which starts a look
                        if s.startswith('40'):
                            me.say(self, s.rstrip(',') + (',' if '/' in s else '') + '{"sid":"b"}')
                        if s == '40/notifications,':
                            me.say(self, '2')
                            me.lines.append(self)
                if self in me.lines:
                    me.lines.remove(self)

            def piece(self, k: str, body: bytes) -> None:
                if 'Authorization' in self.headers:
                    me.wrong.append('the pass was sent along with an upload')
                s = me.ups.get(k)
                if self.command == 'DELETE' or s is None:
                    me.ups.pop(k, None)
                    return self.answer(404 if s is None else 204, b'')
                time.sleep(me.slow)
                a, b, whole = map(
                    int,
                    sure(
                        re.fullmatch(r'bytes (\d+)-(\d+)/(\d+)', self.headers['Content-Range'])
                    ).groups(),
                )
                if (
                    a != len(s['data'])
                    or b - a + 1 != len(body)
                    or (b + 1 < whole and len(body) % 327_680)
                    or len(body) >= 60 << 20
                ):
                    me.wrong.append(f'a piece that is not right: {a}-{b}/{whole}, {len(body)}')
                    return self.answer(416, {})
                s['data'] += body
                if b + 1 < whole:
                    return self.answer(202, {'nextExpectedRanges': [f'{b + 1}-']})
                with me.lock:
                    del me.ups[k]
                    if s['new'] and me.find(s['new'], s['to']) is not None:
                        return self.answer(409, {'error': {'code': 'nameAlreadyExists'}})
                    if not s['new'] and (
                        s['to'] not in me.items or me.show(s['to'])['eTag'] != s['tag']
                    ):
                        return self.answer(412, {'error': {'code': 'preconditionFailed'}})
                    data = s['data']
                    if me.garble:
                        me.garble -= 1
                        data = data[:-1] + b'?'
                    i = me.add(s['to'], s['new']) if s['new'] else s['to']
                    me.change(i, data)
                    self.answer(201 if s['new'] else 200, me.show(i))
                return None

            def file(self, x: dict[str, Any] | None) -> None:
                if 'Authorization' in self.headers:
                    me.wrong.append('the pass was sent along with a download')
                if x is None:
                    return self.answer(404, b'')
                time.sleep(me.slow)
                b = b'?' * len(x['data']) if x['name'] in me.damaged else x['data']
                r = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range') or '')
                if not r:
                    return self.answer(
                        200, b, Content_Type='application/octet-stream', Accept_Ranges='bytes'
                    )
                a, z = int(r[1]), min(int(r[2] or len(b) - 1), len(b) - 1)
                self.answer(
                    206,
                    b[a : z + 1],
                    Content_Type='application/octet-stream',
                    Content_Range=f'bytes {a}-{z}/{len(b)}',
                    Accept_Ranges='bytes',
                )
                return None

        while True:
            # below the numbers that the tablet and this computer hand out by themselves: the
            # tablet could be using one of those already
            with contextlib.suppress(OSError):
                self.web = http.server.ThreadingHTTPServer(
                    ('127.0.0.1', random.randrange(20_000, 30_000)),  # noqa: S311 - only a port that's free
                    Page,
                )
                break
        self.web.daemon_threads = True
        self.port = self.web.server_address[1]
        threading.Thread(target=self.web.serve_forever, daemon=True).start()

    @staticmethod
    def say(page: http.server.BaseHTTPRequestHandler, s: str) -> None:
        """Send a text over a WebSocket."""
        b = s.encode()
        page.wfile.write(
            bytes([129, len(b)]) + b
            if len(b) < 126
            else bytes([129, 126]) + struct.pack('>H', len(b)) + b
        )

    def tell(self) -> None:
        """Something changed."""
        for line in list(self.lines):
            self.say(line, '42/notifications,["notification",{"subscriptionId":"one"}]')

    # what's in it

    def show(self, i: str) -> dict[str, Any]:
        """Return a file or folder the way OneDrive describes it."""
        x = self.items[i]
        o = {
            'id': i,
            'name': x['name'],
            'eTag': f'"{{{i}}},{x.get("v", 1)}"',
            'lastModifiedDateTime': '2026-12-23T12:00:00Z',
            'parentReference': {
                'id': x['up'],
                'path': '/drive/root:' + urllib.parse.quote(self.path(x['up'])),
            },
        }
        return (
            {**o, 'size': len(x['data']), 'file': {'hashes': {'quickXorHash': x['hash']}}}
            if 'data' in x
            else {**o, 'folder': {}, 'size': 1}
        )

    def path(self, i: str) -> str:
        """Return the path of a file or folder."""
        return '' if i == 'R' else f'{self.path(self.items[i]["up"])}/{self.items[i]["name"]}'

    def find(self, path: str, at: str = 'R') -> str | None:
        """Return the id of what's at this path, or None."""
        for n in path.split('/'):
            its = [
                k
                for k, v in self.items.items()
                if v['up'] == at and v['name'].lower() == n.lower()
            ]
            if not its:
                return None
            at = its[0]
        return at

    def add(self, up: str, name: str) -> str:
        """Add an empty one, and return its id."""
        self.n += 1
        i = f'T!{self.n}'
        self.items[i] = {'name': name, 'up': up}
        self.log += [i]
        return i

    def change(self, i: str, data: bytes) -> None:
        """Give a file other contents."""
        x = self.items[i]
        x.update(data=data, hash=quick(data), v=x.get('v', 0) + 1)
        self.log += [i]

    def put(self, path: str, data: bytes) -> None:
        """Write a file in the courses' folder, as another device would."""
        with self.lock:
            at = 'R'
            for n in f'{self.TOP}/{path}'.split('/'):
                at = self.find(n, at) or self.add(at, n)
            self.change(at, data)

    def remove(self, path: str) -> None:
        """Delete a file in the courses' folder."""
        with self.lock:
            i = sure(self.find(f'{self.TOP}/{path}'))
            self.log += [self.items[i]['up'], i]
            del self.items[i]

    def get(self, path: str) -> bytes | None:
        """Return what a file in the courses' folder holds."""
        with self.lock:
            i = self.find(f'{self.TOP}/{path}')
            return None if i is None else cast('bytes | None', self.items[i].get('data'))

    def files(self) -> dict[str, bytes]:
        """Return { path: contents } of the courses' folder."""

        def place(i: str) -> str:
            x = self.items[i]
            return f'{place(x["up"])}/{x["name"]}' if x['up'] else str(x['name'])

        with self.lock:
            return {
                place(i)[len(f'root/{self.TOP}/') :]: x['data']
                for i, x in self.items.items()
                if 'data' in x
            }

    def onedrive(self) -> int:
        """How often it asked OneDrive for anything.

        The app looks for its updates on GitHub, which this stands in for too, and what OneDrive
        says about waiting isn't about that.
        """
        return sum(1 for _, p in self.asked if p not in ('/version.json', '/study.pane.apk'))

    def count(self, how: str, start: str) -> int:
        """Count how often the app asked for this."""
        return sum(1 for h, p in self.asked if h == how and p.startswith(start))

    def __enter__(self) -> Self:
        """Have the app sign in here instead of at Microsoft."""
        adb('reverse', f'tcp:{self.port}', f'tcp:{self.port}')
        sh(f'am force-stop {APP}')
        prefs('onedrive', **{'test.server': f'http://127.0.0.1:{self.port}'})
        return self

    def __exit__(self, wrong: type[BaseException] | None, *a: object) -> None:
        """Close the app, with a picture of it if the test failed."""
        if wrong:
            shot('before.the.app.was.closed.failed')
        sh(f'am force-stop {APP}')
        adb('reverse', '--remove', f'tcp:{self.port}', check=False)
        self.web.shutdown()

    def kept(self) -> str:
        """Return what the app keeps about the sign-in."""
        return sh(f'cat /data/data/{APP}/shared_prefs/onedrive.xml')

    def line(self, on: bool) -> None:
        """Have the connection come or go."""
        self.cut = not on
        adb(
            'reverse',
            *(
                [f'tcp:{self.port}', f'tcp:{self.port}']
                if on
                else ['--remove', f'tcp:{self.port}']
            ),
        )

    def sign_in(self) -> None:
        """From the OneDrive screen, without the browser."""
        ask()
        proof = sure(re.search(r'name="proof">([^<]+)', self.kept()))[1]
        self.hash = (
            base64.urlsafe_b64encode(hashlib.sha256(proof.encode()).digest()).rstrip(b'=').decode()
        )
        until(lambda: top() != 'DriveActivity', 'the browser coming to the front')
        answer(code='good')


def drive() -> None:
    """Open the screen for OneDrive."""
    sh(f'am force-stop {APP}; am start -W -n {APP}/.DriveActivity')


def question() -> str | None:
    """Return what the app has asked Microsoft and has no answer to yet: its state, or None."""
    m = re.search(r'name="state">([^<]+)', sh(f'cat /data/data/{APP}/shared_prefs/onedrive.xml'))
    return str(m[1]) if m else None


def ask() -> str | None:
    """Sign in to OneDrive, up to the question to Microsoft.

    Right after the browser closed, the screen is still coming back, and a tap then lands nowhere:
    so it's tapped again.
    """
    for last in (False, False, True):
        tap('Sign in to OneDrive')
        try:
            return until(question, 'the question to Microsoft', 8)
        except AssertionError:
            if last:
                raise
    return None


def answer(**q: str) -> None:
    """Return what the browser brings back, without the browser.

    To the app's own question, unless it says otherwise.
    """
    if 'state' not in q:
        try:
            q['state'] = until(question, 'the question to Microsoft')
        except (
            AssertionError
        ) as e:  # it was there when it was asked: say what is there now, without what it says
            raise AssertionError(
                f'{e}. What the app has kept: {sorted(kept("onedrive"))}, '
                f'{sh(f"ls -la /data/data/{APP}/shared_prefs")}'
            ) from e
    u = f'msal{Microsoft.ID}://auth?{urllib.parse.urlencode(q)}'
    sh(f"am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '{u}'")


def sync(what: str = 'just now', seconds: int = 60, button: str = 'Sync now') -> str:
    """Sync now, from the OneDrive screen, and what it says once it's done."""
    if top() != 'DriveActivity':
        sh(f'am start -W -n {APP}/.DriveActivity')
        until(settled, 'the sync before this one', seconds)
    until(
        lambda: settled() and screen() == screen(), 'Settings at rest', seconds
    )  # a shorter line above moves the buttons up, and the tap would land on Choose
    was = kept('sync').get('last', '0'), kept('sync').get('trouble', '')
    tap(button)
    if what == 'just now':  # it worked, and not only ended

        def good() -> bool:
            if not settled():
                return False
            if kept('sync').get('trouble', ''):
                tap(button)  # e.g. the connection wasn't back yet
                time.sleep(1)
                return False
            return kept('sync').get('last', '0') != was[0]

        until(good, 'a sync that works', seconds)
        return says(what)
    until(
        lambda: (
            (settled() and (kept('sync').get('last', '0'), kept('sync').get('trouble', '')) != was)
            or (what != 'just now' and what in screen())
        ),
        'a sync',
        seconds,
    )
    return says(what)


def settled() -> bool:
    """Say whether that screen has finished looking."""
    return 'Looking' not in (s := screen()) and 'loading: ' not in s and 'Signing in.' not in s


def cloud(**more: bytes) -> dict[str, bytes]:
    """Return what fresh() put on the tablet, as it is in OneDrive."""
    return {**{p: local(p) for p in here()}, **more}


def scribble(y: int = 500, path: str = WKSHT, key: str = KEY) -> pymupdf.Document:
    """Write a line on a wksht, and close it."""
    opened(path, key)
    pen(('p=0.5', (300, y), (700, y)))
    return leave(path)


def allow(m: Microsoft, name: str) -> None:
    """On Microsoft's page: let the app in, once the browser has drawn it.

    The first time, it can show an empty page for a while.
    """
    until(lambda: ('GET', '/authorize') in m.asked, "the browser opening Microsoft's page", 60)
    until(
        lambda: any(
            p[2] > 180 and p[0] < 60 and p[1] < 60
            for p in pixels(shot(name).crop((0, tablet.h // 20, tablet.w, tablet.h // 2)))
        ),
        "Microsoft's page, drawn",
        60,
    )
    settle(1)
    tap_at(tablet.w // 2, tablet.h // 2)


def onedrive() -> None:
    """Check the first time, from signing in on Microsoft's page.

    Everything comes from OneDrive, with this tablet's own progress from before, the sign-in is
    locked away, and it's still known after a restart.
    """
    sh(
        'echo "_ --disable-fre --no-default-browser-check --no-first-run" > '
        '/data/local/tmp/chrome-command-line; am set-debug-app --persistent '
        'com.android.chrome'
    )
    odd = 'test.999/product/maps/lec/ch.01/b & c #1 50%é.html'
    device = re.sub('[^a-z0-9]+', '.', sh('getprop ro.product.model').strip().lower()).strip('.')
    progress, was = (
        f'study.pane/cloud.sync/progress/devices/{device}/test.999.json',
        b'{"version": 1, "course": "test.999", "items": {}}',
    )
    files = cloud(
        **{
            odd: b'<p>map',
            progress: was,
            'test.999/agent/x.md': b'x',
            'AGENTS.md': b'x',
            'test.999/product/maps/empty.html': b'',
        },
        **{
            f'test.999/product/study.guides/lec/ch.{n:02}/g.docx': os.urandom(1000 + n)
            for n in range(1, 21)
        },
    )
    wanted = {p: b for p, b in files.items() if not re.search('agent|AGENTS', p)}
    sh(f'rm -rf {ROOT}')
    prefs('sync')  # nothing has come yet
    assert 'MANAGE_EXTERNAL_STORAGE' not in sh(f'dumpsys package {APP}'), (
        'it asks for all your files'
    )
    with Microsoft(files) as m:
        sh(f'am start -W -n {APP}/.MainActivity')
        says('Sign in to begin')
        tap('Sign in')
        s = says('Sign in to OneDrive')
        assert (
            'no way to delete' in s and 'Sync now' not in s and 'Keep on this device' not in s
        ), s
        tap('Sign in to OneDrive')
        allow(m, 'onedrive.browser')
        until(lambda: kept('sync').get('moved') == 'true', 'the first sync', 60)
        until(settled, 'the end of it', 60)
        s = says('just now')
        shot('onedrive')
        assert 'Your courses are in My files/courses.' in s, 'it looks for the folder by itself'
        assert (
            'Keep on this device too' in s and 'Choose: ' not in s and 'Replaced wkshts' not in s
        ), s
        now = here()
        assert {p: h for p, h in now.items() if '/link/' not in p} == {
            p: md5(b) for p, b in wanted.items()
        }, 'not what is in OneDrive'
        assert m.get(progress) == was, 'progress from before was written over'
        assert (
            sure(m.good) not in m.kept()
            and 'name="token"' in m.kept()
            and 'name="state"' not in m.kept()
        ), 'the sign-in is not locked away'
        had = m.tokens
        drive()  # the app starts anew
        says('just now')
        m.tokens += 1  # the pass stops counting before its hour is over
        sync()
        assert m.tokens >= had + 2, 'it should get a new pass with the kept sign-in'
        tap('Sign out')
        says('Sign out of OneDrive?', 20)
        tap_last('Sign out')
        says('Sign in to OneDrive')
        assert 'name="token"' not in m.kept() and here()[WKSHT] == md5(files[WKSHT]), (
            'signing out only signs out'
        )
        assert not m.wrong, m.wrong


def folder() -> None:
    """Return the courses' folder was moved in OneDrive.

    Nothing changes here until you say where it is, and with the place left empty it's looked for.
    """
    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('Your courses are in My files/courses.')
        until(settled, 'the first sync', 60)
        was, i = here(), sure(m.find('My files/courses'))
        m.items[i]['name'] = 'studies'
        m.log += [i]  # OneDrive says so
        m.TOP = 'My files/studies'
        sync()  # what changed is found without looking for the folder again
        assert here() == was, 'something changed here'
        sync('no folder My files/courses', button='Read everything again')
        assert here() == was, 'something changed here'
        tap('Change folder')
        says('Leave it empty')
        shot('folder')

        def field() -> re.Match[str] | None:
            return re.search(
                r'<node[^>]*text="([^"]*)"[^>]*class="android.widget.EditText"[^>'
                r']*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )

        a = sure(field())
        assert a[1] == 'My files/courses', a[1]
        sh(
            f'input tap {int(a[4]) - 20} {(int(a[3]) + int(a[5])) // 2}; input keyevent '
            f'123; input keyevent {" ".join(["67"] * len(a[1]))}'
        )  # to its end, and back
        until(lambda: 'courses' not in sure(field())[1], 'the place left empty')
        tap('Save')
        says('Your courses are in My files/studies.', 60)
        says('just now')
        assert here() == was, 'something changed here'


def troubles() -> None:
    """Check that what can go wrong with OneDrive is said in plain words.

    It changes nothing here, and an answer nobody asked for does nothing.
    """
    with Microsoft(cloud()) as m:
        drive()
        answer(code='made.up', state='made.up')
        settle(2)
        assert 'Signing in opens' in screen() and not m.count('POST', '/'), (
            'it took an answer it never asked for'
        )
        ask()
        settle(2)
        answer(error='access_denied', error_description='The user has denied access')
        assert 'Sign in to OneDrive' in says("You didn't let the app in")
        ask()
        settle(2)
        answer(code='not.the.code')
        s = says('Microsoft needs you to sign in again')
        assert 'AADSTS70000' in s and 'Trace' not in s, s
        m.sign_in()
        says('just now')
        until(settled, 'the first sync', 60)
        was = here()
        for p in list(m.files()):
            if '/link/' not in p:
                m.put(p, b'changed ' + p.encode())  # so there's always something it could do wrong
        for n in range(8):
            m.put(f'test.999/product/maps/lec/ch.01/{n}.html', b'x')
        m.away = m.lost = True
        assert 'pointed somewhere else' in sync('pointed somewhere else')
        m.away, m.wait = False, [(429, 100)]
        sync('wait 100 seconds')
        n = m.onedrive()
        sync('asked the app to wait')
        assert m.onedrive() == n, 'it asked again before the time was up'
        m.line(False)
        drive()  # a new start forgets the wait
        sync("can't be reached")
        sh(f'am start -W -n {APP}/.MainActivity')
        until(
            lambda: 'Menu, not synced' in dump(),
            "the menu's button saying so while the menu is closed",
        )
        shot('troubles.menu')
        now = here()  # while there's no connection yet: the app syncs by itself once it can
        changed = sorted(
            p for p in now.keys() | was.keys() if '/link/' not in p and now.get(p) != was.get(p)
        )
        assert not changed, f'a sync that failed changed something: {changed}'
        m.wait = [(429, 1), (503, 0), (500, 0)]  # these only take patience
        m.line(True)
        drive()
        sync()
        assert here()[WKSHT] == md5(sure(m.get(WKSHT))) and here()[
            'test.999/product/maps/lec/ch.01/7.html'
        ] == md5(b'x')
        m.over = True
        drive()
        says('Microsoft needs you to sign in again')  # and it stays there, with the button
        assert (
            'Microsoft needs you to sign in again' in says('Sign in to OneDrive')
            and 'name="token"' not in m.kept()
        )
        assert here()[WKSHT] == md5(sure(m.get(WKSHT))), 'the files stay'
        assert not m.wrong, m.wrong


def keep(whose: str) -> None:
    """Choose one of the two versions. On a phone, only one of them shows, with its button."""
    if small():
        tap(whose)
    tap(f'Keep this one: {whose[0].lower() + whose[1:] if whose[0] == "T" else whose}')


def compare() -> None:
    """From the question about two versions, to both of them side by side."""
    says('Nothing happens to either one until you choose')
    reply('Compare')
    until(
        lambda: re.search(r'\(\d+ of \d+\)|No page looks different', screen()), 'what differs', 40
    )


def replaced() -> list[tuple[str, str]]:
    """Return the wkshts that were replaced and are kept a while: whose each was, and its MD5.

    Newest first.
    """
    return [
        (n.split('.')[1], h)
        for h, n in sorted(
            (x.split('  ', 1) for x in sh(f'cd {KEPT} 2>/dev/null && md5sum *').splitlines()),
            key=lambda x: x[1],
            reverse=True,
        )
    ]


def replaces() -> None:
    """Return a wksht with writing on it is never replaced for good, whichever way it goes.

    A copy stays 30 days, and Settings puts it back, here and in OneDrive. Comparing finds the one
    page that differs.
    """
    six = pymupdf.open(stream=local())
    six[3].draw_line((200, 300), (500, 300), width=1)
    theirs = six.tobytes()
    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')

        # your writing goes up, and then the computer builds that wksht again: only OneDrive's
        # changed, so it comes down
        scribble()
        until(lambda: m.get(WKSHT) == local(), 'your writing in OneDrive', 40)
        mine = local()
        m.put(WKSHT, theirs)
        sync()
        until(lambda: local() == theirs, 'the new one', 40)
        assert replaced() == [('t', md5(mine))], replaced()
        name = (
            next(
                t
                for t in re.findall(r'text="([^"]*)"', html.unescape(dump()))
                if t.startswith(PurePosixPath(WKSHT).name)
            )
            if 'Replaced wkshts' in screen()
            else ''
        )
        assert name, 'Settings does not show it'
        tap(name)
        says('Put this wksht back?')
        tap_last('Compare')
        s = (
            says('Page 4 differs')
            if 'Page 1 differs'
            not in until(
                lambda: x if ' of 2)' in (x := screen()) else '', 'both pages that differ', 40
            )
            else screen()
        )
        assert 'Page 1 differs (1 of 2)' in s, s
        tap('Next')
        s = says('Page 4 differs (2 of 2)')
        settle(1)
        shot('replaces')
        if small():  # one at a time: the other one takes its place, at the same page

            def line() -> int:
                return (
                    sum(
                        1
                        for x in range(190, 430, 7)
                        if any(
                            max(pixel(i, (x, y))) < 200
                            for y in range(tablet.h // 2 + 100, tablet.h // 2 + 200)
                        )
                    )
                    if (i := shot('replaces.one'))
                    else 0
                )

            assert 'On this device now' in s and 'Put it back' not in s and line() > 10, (
                s,
                line(),
            )
            tap('Replaced')
            s = says('Put it back')
            settle(1)
            assert (
                'On this device now' not in s and 'Page 4 differs (2 of 2)' in s and line() == 0
            ), (s, line())
            tap("This device's")
            assert 'On this device now' in screen() and line() > 10
        if small():
            tap('Replaced')
        tap('Put it back')
        until(
            lambda: m.get(WKSHT) == mine and local() == mine,
            'your writing back in both places',
            40,
        )
        assert replaced() == [], 'one without writing is not kept'

        until(
            settled, 'the end of it'
        )  # you choose this tablet's: OneDrive's stays a while, since it has writing too
        m.line(False)
        scribble(700)
        mine, ink_ = local(), pymupdf.open(stream=theirs)
        ink_[2].add_highlight_annot((100, 200, 300, 230))
        ink_ = ink_.tobytes()
        m.put(WKSHT, ink_)
        m.line(True)
        sync('Choose: ')
        tap('Choose: ' + PurePosixPath(WKSHT).name)
        compare()
        keep("This device's")
        until(lambda: m.get(WKSHT) == mine, "this tablet's in OneDrive", 40)
        assert local() == mine and replaced() == [('o', md5(ink_))], replaced()

        until(settled, 'the end of it')
        m.remove(WKSHT)  # it's removed on the computer: gone here too, but not for good
        sync()
        assert WKSHT not in here() and replaced()[0] == ('t', md5(mine)), replaced()
        old = sh(f'ls {KEPT}').split()
        for n in old:  # 31 days later
            sh(
                f"mv '{KEPT}/{n}' "
                f"'{KEPT}/{int(n.split('.')[0]) - 31 * 86_400_000}.{n.split('.', 1)[1]}'"
            )
        sync()
        assert replaced() == [], 'they stay for ever'
        assert not m.wrong, m.wrong


def newer_app() -> tuple[int, Path]:
    """Build the app once more, as the next version. Return the present one's number, and it."""
    code = int(sure(re.search(r'versionCode=(\d+)', sh(f'dumpsys package {APP}')))[1])
    folder = tablet.out / f'newer.{threading.get_ident()}.{code}'
    # one that's made for measuring only takes another of its kind in its place
    kind = ['--measured'] if 'measured' in sure(tablet.apk).name else []
    builder = str(PANE / 'tools/build/build_app.py')
    p = subprocess.run(
        [
            *(sys.executable, '-X', 'utf8', builder, *kind),
            *('--out', str(folder), '--version', str(code + 1)),
        ],
        capture_output=True,
        text=True,
        encoding='utf-8',
        check=False,
    )
    assert not p.returncode, p.stderr[-1000:]
    return code, next(folder.glob('*.apk'))


def updates() -> None:
    """Check that a newer version of the app comes from GitHub.

    Without a sign-in, and only when it's whole. A sync brings it too, also with the app closed,
    and it's offered. One in OneDrive counts for nothing.
    """
    code, app = newer_app()
    newer, at, apk = (
        app.read_bytes(),
        f'/data/data/{APP}/files/update/study.pane.apk',
        'study.pane/cloud.sync/tablet/study.pane.apk',
    )

    def about(n: int) -> bytes:
        return json.dumps(
            {'version': n, 'size': len(newer), 'sha256': hashlib.sha256(newer).hexdigest()}
        ).encode()

    def has() -> str:
        return sh(f'ls {at} 2>/dev/null').strip()

    def line(s: str) -> str:
        return s[s.index('This app') :]

    with Microsoft(cloud()) as m:
        drive()
        reach('Check for update')  # it's at the end of the screen
        says('GitHub has no newer version to give now')
        m.github = {'version.json': about(code), 'study.pane.apk': newer}
        tap('Check for update')
        s = says('None was newer on')
        assert (
            'Install update' not in s and ('GET', '/study.pane.apk') not in m.asked and not has()
        ), line(s)
        m.github = {'version.json': about(code + 1), 'study.pane.apk': newer[:-1] + b'x'}
        tap('Check for update')
        says('came through damaged')
        assert not has(), 'a damaged one was kept'
        m.line(False)
        tap('Check for update')
        says("That check didn't work")
        m.line(True)
        settle(3)

        m.github['study.pane.apk'] = newer
        tap('Check for update')
        says('Update Study Pane?')
        tap_last('Later')
        s = says('is ready to install')
        assert 'Install update' in s, line(s)
        shot('updates')
        tap('Install update')
        says('Update Study Pane?')
        tap_last('Install')
        until(
            lambda: re.search(
                r'topResumedActivity.*packageinstaller', sh('dumpsys activity activities')
            ),
            "Android's own installer",
        )
        press('back')

        sh(f'rm {at}')
        m.github = {}
        m.put(apk, newer)
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        assert apk not in here() and not has(), 'it took the one in OneDrive'
        m.github = {
            'version.json': about(code + 1),
            'study.pane.apk': newer,
        }  # and by itself: the hourly job, with the app closed
        sh('input keyevent HOME')
        settle(1)
        was = sh(f'pidof {APP}').split()
        sh(
            f"kill -9 {' '.join(was)}; sed -i '/name=.github./d' "
            f'/data/data/{APP}/shared_prefs/sync.xml'
            # as Android does when it needs the room (force-stop would take its jobs away too), and
            # the last look at GitHub is long ago
        )
        until(lambda: not set(was) & set(sh(f'pidof {APP}').split()), 'the app closing')
        sh(f'cmd jobscheduler run -f {APP} 2')
        until(has, 'the newer one, with the app closed', 60)
        sh(f'am start -W -n {APP}/.MainActivity')
        says('Update Study Pane?')
        tap_last('Later')
        says('A newer version of this app is here')
        tap('Update')
        until(
            lambda: re.search(
                r'topResumedActivity.*packageinstaller', sh('dumpsys activity activities')
            ),
            "Android's own installer, from the main screen",
        )
        press('back')
        assert not m.wrong, m.wrong


def returns() -> None:
    """After an update, the app opens where you were: a flashcard with its answer showing.

    Closed by you, it opens on the calendar as always.
    """
    _, app = newer_app()
    f, at = (
        f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json',
        f'{ROOT}/study.pane/cloud.sync/tablet/cards',
    )
    s = json.loads(sh(f'cat {f}'))
    s['courses'][0]['groups'][0]['units'][0]['items'][0]['done'] = '2026-12-20T00:00:00.000Z'
    push(json.dumps(s), f)
    push(
        json.dumps(
            {
                'format': 1,
                'courses': {
                    'test.999': {
                        'test.999/lec/ch.01': {
                            'topics': [['01 Beginnings', '1-1']],
                            'cards': [
                                {
                                    'id': f'A-{n}',
                                    't': 0,
                                    'q': f'Question {n}?',
                                    'a': f'**Reply {n}**',
                                    's': 'Test 1e, p. 3',
                                }
                                for n in (1, 2, 3)
                            ],
                        }
                    }
                },
            }
        ),
        f'{at}/cards.json',
    )
    sh(f'am start -W -n {APP}/.MainActivity')
    says('Flashcards: 3 ready') if small() else says('3 ready')
    tap_like('Flashcards: 3 ready') if small() else pick('Flashcards 3')
    says('Study 3 flashcards')
    tap('Study 3 flashcards')
    says('Question 1?')
    tap('Show the answer')
    says('Reply 1')
    tap_first('Good')
    says('Question 2?')
    tap('Show the answer')
    says('Reply 2')
    shot('returns.before')
    sh('input keyevent HOME')
    settle(1)
    adb('install', '-r', str(app))
    try:
        sh(f'am start -W -n {APP}/.MainActivity')
        see = says('Reply 2')
        assert 'Question 2?' in see, see
        settle(1)
        shot('returns')
        tap_first('Good')
        says('Question 3?')
        sh(f'am force-stop {APP}')
        sh(f'am start -W -n {APP}/.MainActivity')
        says('Ch 01') if small() else says('Every course')
        settle(1.5)
        assert 'Question 3?' not in screen(), 'closed for good, it starts over'
    finally:
        adb('install', '-r', '-d', sure(tablet.apk))


def untouched() -> None:
    """Check that a wksht you only looked at isn't saved.

    One you wrote on and erased again is what it was, to the letter, also after a save, and what
    you write after that is there.
    """
    was = local()
    opened()
    page(2)
    leave()
    assert local() == was, 'it was saved without any writing'
    opened()
    pen(('p=0.5', *LINE))
    until(lambda: local() != was, 'a save by itself', 30)
    settle(2)
    tap('Eraser')
    pen(('p=0.5', (500, 440), (500, 560)))
    until(lambda: local() == was, 'the wksht as it was', 30)
    favorite(1)
    pen(('p=0.5', (300, 700), (700, 700)))
    d = leave()
    assert (
        stamps_on(d[1]) == 1
        and ink(look(d[1]), (290, 680, 710, 720)) > 200
        and ink(look(d[1]), AT) == 0
    ), (
        stamps_on(d[1])
        # on page 2, where it was left. An erased one can stay in the file, with no page pointing
        # to it
    )


def syncs() -> None:
    """Return what you write is never lost: changed only here, it goes up.

    Changed only in OneDrive, it comes down, but never under a wksht that's open. Changed in both,
    even while it's on its way up, nothing is touched until you choose.
    """

    def new(t: str) -> bytes:
        return paper(title=t)

    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        n = m.count('PUT', '/up/')

        scribble()  # only here: it goes up by itself
        until(lambda: m.get(WKSHT) == local(), 'your writing in OneDrive', 40)
        assert stamps(pymupdf.open(stream=m.get(WKSHT))) == 1 and m.get(VID2) == local(VID2)
        assert m.count('PUT', '/up/') - n <= 2, 'something else went up'

        m.put(VID2, new('NEWER'))  # only there: it comes down
        sync()
        assert local(VID2) == m.get(VID2)

        tap(
            'Done'
            # Settings is opened over the wksht below. If it were there already, Android would
            # close the wksht to get back to it
        )
        until(lambda: top() != 'DriveActivity', 'Settings closing')
        sh(f'am start -W -n {APP}/.MainActivity')
        opened()  # only there, while it's open and nothing is written: it comes once it's closed
        m.put(WKSHT, new('WHILE OPEN'))
        before = local()
        sh(f'am start -W -n {APP}/.DriveActivity')
        assert sh('dumpsys activity activities').count('.WkshtActivity') > 0, (
            'the wksht has to be open for this'
        )
        sync()
        assert 'WkshtActivity' in sh('dumpsys activity activities') and local() == before, (
            'the open wksht was replaced'
        )
        press('back')
        until(lambda: top() == 'WkshtActivity', 'the wksht again')
        press('back')
        until(lambda: local() == m.get(WKSHT), 'the newer one, once it was closed', 40)

        m.line(False)  # both, while offline
        scribble()
        mine, theirs = local(), new('THEIRS')
        m.put(WKSHT, theirs)
        s = sync("can't be reached")
        assert '1 file waits' in s, s
        m.line(True)
        s = sync('Choose: ')
        assert local() == mine and m.get(WKSHT) == theirs, 'it chose for you'
        sync('Choose: ')
        assert local() == mine and m.get(WKSHT) == theirs, 'it chose for you the second time'
        tap('Choose: ' + PurePosixPath(WKSHT).name)
        s = says('changed in two places')
        reply('Keep both')
        until(lambda: local() == theirs, "OneDrive's in its place", 40)
        other = until(
            lambda: next((p for p, b in m.files().items() if b == mine), None),
            "this tablet's beside it",
            40,
        )
        assert (
            re.fullmatch(
                re.escape(WKSHT[: -len('.wksht.pdf')])
                + r'\.[a-z0-9.]+\.\d{4}(\.\d\d){4}\.wksht\.pdf',
                other,
            )
            and local(other) == mine
        ), other
        until(settled, 'the end of it')

        scribble(600)  # it changes there just as it goes up
        until(lambda: m.get(WKSHT) == local(), 'your writing in OneDrive', 40)
        theirs = new('AT THE SAME MOMENT')
        m.meanwhile = lambda: m.put(WKSHT, theirs)
        scribble(700)
        until(lambda: m.meanwhile is None, 'the upload', 40)
        sh(f'am start -W -n {APP}/.DriveActivity')
        says('Choose: ', 40)
        assert m.get(WKSHT) == theirs and stamps(saved()) == 2, 'one was written over'
        tap('Choose: ' + PurePosixPath(WKSHT).name)
        mine = local()
        compare()
        shot('compare')
        assert 'Page 1 differs (1 of ' in screen(), screen()
        if '(1 of 1)' not in screen():
            tap('Next')
            tap('Previous')
        if small():
            tap("OneDrive's")
            tap("This device's")
        assert 'Page 1 differs (1 of ' in screen(), screen()
        keep("OneDrive's")
        until(lambda: local() == theirs, "OneDrive's", 40)
        assert replaced()[0] == ('t', md5(mine)) and len(replaced()) == 2, (
            'your writing is gone for good'
        )  # the other is from when the newer one came, above

        until(settled, 'the end of it')
        m.garble = 1  # it arrives there damaged: what's here is still what counts
        scribble()
        mine = local()
        until(lambda: not m.garble, 'the upload', 40)
        sync() if 'damaged' not in screen() else None
        if m.get(WKSHT) != mine:
            sync('Choose: ')
            tap('Choose: ' + PurePosixPath(WKSHT).name)
            compare()
            keep("This device's")
        until(
            lambda: m.get(WKSHT) == mine and local() == mine, 'your writing whole in OneDrive', 40
        )

        until(
            settled, 'the end of it'
        )  # and one that comes here damaged never takes a good one's place
        good, m.damaged = local(VID2), {PurePosixPath(VID2).name}
        m.put(VID2, new('DAMAGED'))
        sync('came through damaged')
        assert local(VID2) == good
        m.damaged = set()
        sync()
        assert local(VID2) == m.get(VID2)

        m.remove(
            VID2
        )  # gone there, and nothing new here: it goes here too. With new writing, you choose
        sync()
        assert VID2 not in here()
        m.line(False)
        scribble(650)
        mine = local()
        m.remove(WKSHT)
        m.line(True)
        sync('Choose: ')
        assert local() == mine
        tap('Choose: ' + PurePosixPath(WKSHT).name)
        says('is gone from OneDrive')
        reply('Keep it')
        until(lambda: m.get(WKSHT) == mine, 'it back in OneDrive', 40)
        assert not sh(
            f'find {ROOT} /data/data/{APP}/cache -name "*.part" -o -name "*.tmp"'
        ).strip(), 'a half file was left'
        assert not m.wrong, m.wrong


def ends_at_requests() -> None:
    """Check that nothing is lost when Android ends the app while it asks OneDrive for something.

    Each request of a file that goes up or comes down, ended before it arrives and once it's done.
    That's a sample on a real Android: every step is tried without one (EveryStep.kt).
    """
    up, piece, down = ('POST', '/me/drive/items/'), ('PUT', '/up/'), ('GET', '/file/')
    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        before = m.files()
        for n, (how, where) in enumerate((up, piece, down)):
            for is_done in (False, True):
                what = f'{how} {where}, {"done" if is_done else "never arrived"}'
                theirs = None
                if how == 'GET':
                    theirs = paper(title=f'NEWER {is_done}')
                    m.ends = (how, where, is_done)
                    m.put(VID2, theirs)
                    drive()
                else:
                    opened()
                    y = 450 + 90 * n + 45 * is_done
                    pen(('p=0.5', (300, y), (700, y)))
                    m.ends = (how, where, is_done)
                    leave()
                until(lambda: m.ends is None, f'the request: {what}', 60)
                mine = local()
                drive()
                until(
                    lambda mine=mine, theirs=theirs: (
                        settled()
                        and local() == m.get(WKSHT) == mine
                        and local(VID2) == m.get(VID2)
                        and theirs in (None, local(VID2))
                    ),
                    f'both sides the same after: {what}',
                    60,
                )
                assert 'Choose: ' not in screen(), f'{what}: it asks, though one side changed'
                assert m.files().keys() == before.keys(), f'{what}: {sorted(m.files())}'
                assert sorted(here()) == sorted(before), f'{what}: {sorted(here())}'
        assert stamps(saved()) == 4, 'a line of the four is missing'
        assert not m.wrong, m.wrong


def unsaved() -> None:
    """Return what you wrote once its save failed, you went Home, and Android ended the app.

    It waits meanwhile. It's in the wksht again once you open it, and goes to OneDrive from there.
    """
    at = PurePosixPath(f'{ROOT}/{WKSHT}').parent
    kept = f'/data/data/{APP}/files/unsaved'
    keeps = f'ls {kept}'

    def dark() -> int:
        return ink(look(saved()[0]), (280, 470, 720, 530), 200)

    with Microsoft(cloud()) as m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        was, before = local(), dark()

        opened()
        pen(('p=0.5', (300, 500), (700, 500)))
        m.line(False)  # so no sync puts it there first
        # nothing can get into its folder: something else is where that was
        sh(f"mv '{at}' '{at}.aside'; touch '{at}'")
        sh('input keyevent HOME')
        # while it's still being written it has another name, with its number of pages at the end
        until(lambda: '.pdf\n' in sh(keeps), 'what could not be saved, kept')
        # As Android does when it needs the room: only once the app's screen is put away. Ended
        # before that, Android forgets that screen, and there's none to come back to. No job may be
        # left that Android starts the app for again: it would put what's kept in its place itself,
        # before this has looked. The app asks for them again once it's open
        jobs = f'cmd jobscheduler cancel {APP} >/dev/null 2>&1'
        ends = f'{jobs}; am kill {APP}; {jobs}; pidof {APP}'
        until(lambda: not sh(ends).split(), 'the app closing')
        sh(f"rm '{at}'; mv '{at}.aside' '{at}'")
        assert local() == was, 'it was saved after all, so this shows nothing'
        # The app tries it again in the back, and can have been in the middle of that
        sh(f'cd {kept}; rm -f *.tmp *.pdf.*')
        # And as if it had ended a moment sooner: that save is whole, but wasn't looked at yet, and
        # another one was cut off (Unsaved.kt)
        with pymupdf.open(stream=was) as d:
            pages = d.page_count
        name = f'"$f.{pages}"'
        sh(f'cd {kept}; for f in *; do mv "$f" {name}; head -c 999 {name} > x.tmp; done')
        assert len(sh(keeps).split()) == 2

        # you come back to the wksht's own screen, which Android still knows: not to a second one
        sh(f'am start -W -n {APP}/.WkshtActivity --activity-single-top')
        until(purple, 'the wksht on the screen again')
        settle(1)
        assert not sh(keeps).strip(), 'it is still kept'
        assert dark() > before + 20, 'what was written is not in the wksht'
        shot('unsaved')
        assert m.get(WKSHT) == was
        m.line(True)
        leave()
        until(lambda: m.get(WKSHT) == local(), 'your writing in OneDrive', 60)
        assert not m.wrong, m.wrong


def lives() -> None:
    """While the app is in front, OneDrive says at once when something changed.

    A newer copy of the wksht that's open takes its place by itself, at the same spot, once you've
    stopped writing and all of yours is in OneDrive. What you write goes up 10 seconds after the
    pen rests, without closing it. When it comes while you write, nothing of yours is touched, and
    you choose.
    """

    def line(b: bytes | None, y: int) -> bytes:
        """Return the same wksht, with a line on its third page."""
        d = pymupdf.open(stream=b)
        d[2].draw_line((250, y), (950, y), width=6, color=(1, 0, 0))
        return bytes(d.tobytes())

    def reds(i: Image.Image) -> int:
        return sum(
            1
            for y in range(tablet.top + 60, tablet.h - 60, 2)
            if red(pixel(i, (tablet.w // 2, y)))
        )

    m = Microsoft(cloud())
    m.live = True
    with m:
        drive()
        m.sign_in()
        says('just now')
        until(settled, 'the first sync')
        until(lambda: m.lines and '3' in m.heard, 'the line to OneDrive', 40)
        says('OneDrive tells this device when something changes')
        # it asks for what changed once the line is open: after that, only being told brings more
        until(
            lambda: ('GET', '/me/drive/root/delta') in m.asked[m.opened :],
            'the look once it is open',
        )
        until(settled, 'the end of that look')
        m.put(VID2, paper(title='NEWER'))
        m.tell()
        until(lambda: local(VID2) == m.get(VID2), 'what changed, as soon as OneDrive said so', 25)
        assert 'told' in kept('sync')

        tap('Done')
        until(lambda: top() != 'DriveActivity', 'Settings closing')
        opened()  # nobody writes on it: the newer one comes, and you're still where you were
        scroll(lambda: 'P.3/6' in screen())  # a slow tablet scrolls less far with the same swipe
        sh(
            f'input swipe {tablet.w // 3} {tablet.h * 3 // 4} {tablet.w // 3} {tablet.h // 2} 800'
        )  # and not at the top of a page, where it would stop by itself
        settle(2)
        until(lambda: m.lines, 'the line, with a wksht open', 40)
        before = shot('lives.before')
        m.put(WKSHT, new := line(local(), 330))
        assert not reds(before)
        m.tell()
        until(lambda: local() == new, 'the newer one while it is open', 40)
        until(lambda: reds(shot()), 'the newer one on the screen', 40)
        settle(2)
        after = shot('lives.after')
        assert top() == 'WkshtActivity'

        def same(i: Image.Image) -> list[list[bool]]:
            return [
                [max(p) > 128 for p in pixels(i.crop((x, tablet.top + 60, x + 1, tablet.h - 60)))]
                for x in (tablet.w // 5, tablet.w * 4 // 5)
            ]

        differ = sum(
            a != b
            for x, y in zip(same(before), same(after), strict=False)
            for a, b in zip(x, y, strict=False)
        )
        assert differ < 40, f'it is at another spot now: {differ}'

        n = m.count('PUT', '/up/')  # what you write now goes up by itself, once the pen has rested
        pen(('p=0.5', (tablet.w * 0.3, tablet.h * 0.4), (tablet.w * 0.6, tablet.h * 0.4)))
        t = time.time()
        until(lambda: stamps(pymupdf.open(stream=local())) == 1, 'the save', 40)
        until(lambda: m.get(WKSHT) == local(), 'your writing in OneDrive', 60)
        assert (
            time.time() - t > 7 and m.count('PUT', '/up/') - n >= 1 and top() == 'WkshtActivity'
        ), f'after {time.time() - t:.0f} s'

        until(lambda: m.lines, 'the line')  # it comes while you write
        pen(('p=0.5', (tablet.w * 0.3, tablet.h * 0.5), (tablet.w * 0.6, tablet.h * 0.5)))
        theirs = line(m.get(WKSHT), 400)
        m.put(WKSHT, theirs)
        m.tell()
        pen(('p=0.5', (tablet.w * 0.3, tablet.h * 0.55), (tablet.w * 0.6, tablet.h * 0.55)))
        until(lambda: stamps(pymupdf.open(stream=local())) == 3, 'all three strokes', 40)
        mine = local()
        # a set time, as nothing can be waited for when nothing may happen: longer than the pen
        # has to rest, so that it would have chosen by now
        time.sleep(16)
        assert local() == mine and m.get(WKSHT) == theirs, 'it chose for you'
        sh(f'am start -W -n {APP}/.DriveActivity')
        says('Choose: ', 60)
        assert local() == mine and m.get(WKSHT) == theirs, 'it chose for you'
        assert not m.wrong, m.wrong


def charge(on: bool) -> None:
    """Have the Wi-Fi be one that may cost something, or a free one again.

    As a phone's data may.
    """
    wifi = until(
        lambda: re.search(r'SSID: "([^"]+)"', sh('dumpsys wifi | grep "mWifiInfo"')),
        'the Wi-Fi',
        60,
    )[1]  # right after it's turned on, it has none yet
    sh(
        f'cmd netpolicy set metered-network {wifi} {str(on).lower()}; svc data '
        f'{"disable" if on else "enable"}'
    )

    def free() -> re.Match[str] | None:
        return re.search(r'WIFI CONNECTED.*VALIDATED.*', sh('dumpsys connectivity'))

    until(
        lambda: (w := free()) and bool(re.search(r'\bNOT_METERED', w[0])) != on,
        f'the Wi-Fi back, as one that {"can cost money" if on else "is free"}',
        90,
    )  # Android drops it for a moment first
    settle(1)


def costs() -> None:
    """Set to Wi-Fi only, nothing goes over a connection that can cost money.

    No sync begins on one, and one that has begun stops when the Wi-Fi turns into one. A vid that
    comes from OneDrive does so either way.
    """
    more = {f'test.999/product/maps/lec/ch.01/{n}.html': b'x' for n in range(40)}
    with Microsoft(cloud(**{FILM: movie(), BOOK: rainbow()})) as m:
        try:
            drive()
            m.sign_in()
            says('just now')
            until(settled, 'the first sync', 60)
            sh(f'am start -W -n {APP}/.MainActivity')
            until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
            sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")
            until(
                lambda: red(pixel(shot(), (tablet.w // 2, tablet.h // 2))),
                'the vid from OneDrive',
                40,
            )
            tap('Play')
            charge(True)
            says('so the vid stopped')
            # play's triangle covers the button's middle: pause's two bars leave it bare
            x0, y0, x1, y1 = (
                int(n)
                for n in until(
                    lambda: re.search(
                        r'(?:content-desc|text)="Play"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                        dump(),
                    ),
                    'the button named Play',
                ).groups()
            )
            until(
                lambda: min(pixel(shot(), ((x0 + x1) // 2, (y0 + y1) // 2))) > 150,
                "play's picture on the button",
            )
            tap('Play')
            says('It plays on Wi-Fi')
            press('back')
            sh(f'am start -W -n {APP}/.DriveActivity')
            tap('Wi-Fi only')
            says('Nothing goes over mobile data')
            until(settled, 'the sync before it', 60)
            n = len(m.asked)
            sync('may charge for data')
            chapter()
            tap('Start at p. 3')
            settle(3)  # it says why in a line that goes by itself, which can't be read here
            assert top() == 'MainActivity', "the book's chapter came"
            assert len(m.asked) == n, 'it used a connection that can cost money'
            charge(False)
            for p, b in more.items():
                m.put(p, b)
            m.slow = 3
            sh(f'am start -W -n {APP}/.DriveActivity')
            until(settled, 'Settings at rest')
            tap('Sync now')
            until(lambda: any(p in here() for p in more), 'the first of the new files', 60)
            charge(True)
            until(settled, 'the sync ending', 60)
            n = len(m.asked)
            assert sum(p in here() for p in more) < len(more), (
                'it went on over a connection that can cost money'
            )
            sync('may charge for data')
            assert len(m.asked) == n, 'it used a connection that can cost money'
        finally:
            m.slow = 0
            charge(False)
        sync()
        assert all(p in here() for p in more), 'the rest never came'


def mobile() -> None:
    """Check syncing over mobile data too, as it's set at first.

    A new device's first sync, what changes, a book's chapter you open, and a large file you share,
    and it's counted. Only the books you chose to keep here wait for Wi-Fi, and everything while
    roaming.
    """
    small, first = (
        'test.999/product/maps/lec/ch.01/small.html',
        'test.999/product/maps/lec/ch.01/first.html',
    )
    with Microsoft(cloud(**{BOOK: rainbow(), first: b'x' * 20_000})) as m:
        try:
            charge(True)
            sh(
                f'am force-stop {APP}; rm -rf {ROOT} /data/data/{APP}/shared_prefs/sync.xml'
            )  # nothing here yet, as on a new device
            drive()
            m.sign_in()
            until(lambda: kept('sync').get('last'), 'the first sync, over mobile data', 90)
            until(settled, 'the end of it', 60)
            assert first in here(), 'a new device fills over it too'
            assert 'Used this month: none' not in says('Mobile data counts against your plan'), (
                'it counts'
            )
            me = re.sub(r'[^a-z0-9]+', '.', sh('getprop ro.product.model').strip().lower()).strip(
                '.'
            )
            shared = f'study.pane/cloud.sync/added/files/{me}.20270101.000000/large.pdf'
            push(os.urandom(21_000_000), f'{ROOT}/{shared}')
            sync()
            assert len(m.get(shared) or b'') == 21_000_000, (
                'a large file you shared goes up over it'
            )
            chapter()
            tap('Start at p. 3')
            until(lambda: top() == 'ReadActivity', "a book's chapter that isn't here, over it", 30)
            press('back')
            sh(f'am start -W -n {APP}/.DriveActivity')
            until(settled, 'Settings at rest', 60)
            m.put(small, b'x' * 40_000)
            was = int(kept('sync').get('used', 0))
            sync()
            assert small in here() and 40_000 < int(kept('sync')['used']) - was < 400_000, (
                was,
                kept('sync').get('used'),
            )
            shot('mobile')
            scroll(lambda: 'Books and other source files' in screen())
            tap_like('Books and other source files')
            tap_last('Download')
            until(lambda: kept('sync').get('left') not in (None, '0'), 'the books waiting', 40)
            until(settled, 'the sync', 60)
            assert not [p for p in here() if '/source/' in p], 'books came over it'
            charge(False)
            until(lambda: BOOK in here(), 'the books, on Wi-Fi', 90)

            sh('svc wifi disable')  # and now what a phone really has
            until(
                lambda: (
                    'MOBILE'
                    in sh(
                        'dumpsys connectivity | grep "Active default network" -A3; dumpsys '
                        'connectivity | grep "CONNECTED" | head -5'
                    )
                ),
                'mobile data',
                60,
            )
            settle(2)
            sync()
            says('Over mobile data, just now')
            shot('mobile.data')
            sh(
                'settings put global data_roaming 1; settings put global data_roaming1 1'
            )  # or Android has no data at all there
            sh(
                'cmd phone cc set-value roaming_operator_string_array 310260'
            )  # its operator's name is the home one's, so Android would call it no roaming
            adb('emu', 'gsm', 'data', 'roaming')
            adb('emu', 'gsm', 'voice', 'roaming')

            def abroad() -> bool:
                w = [
                    x
                    for x in sh('dumpsys connectivity').splitlines()
                    if 'MOBILE' in x and 'Capabilities' in x and 'INTERNET' in x
                ]
                return bool(w) and all('NOT_ROAMING' not in x for x in w)

            until(abroad, 'roaming', 40)
            n = len(m.asked)
            sync('roaming, so syncing waits')
            assert len(m.asked) == n, 'it used it while roaming'
        finally:
            adb('emu', 'gsm', 'data', 'home')
            adb('emu', 'gsm', 'voice', 'home')
            sh('svc wifi enable')
            charge(False)


def shares() -> None:
    """Check that what another app shares with this one goes to OneDrive.

    It waits there for the computer, and leaves here once that has given it its place. What another
    device was given isn't fetched.
    """
    added, other = (
        'study.pane/cloud.sync/added/files/',
        'study.pane/cloud.sync/added/files/other.20270101.000000/x.pdf',
    )
    media, name = 'content://media/external/downloads', 'KITE 101 Ch 18 slides.pdf'
    try:
        with Microsoft(cloud(**{other: b'x' * 900})) as m:
            drive()
            m.sign_in()
            until(settled, 'the first sync')
            assert other not in here(), 'another device was given that one'
            sh(
                f"content insert --uri {media} --bind _display_name:s:'{name}' --bind "
                'mime_type:s:application/pdf'
            )
            its = until(
                lambda: re.search(
                    r'_id=(\d+)',
                    sh(
                        f'content query --uri {media} --projection _id --where '
                        f'"_display_name=\'{name}\'"'
                    ),
                ),
                'the file of another app',
            )[1]
            sh(f'content write --uri {media}/{its} < {ROOT}/{WKSHT}')
            share = (
                'su shell am start -W -a android.intent.action.SEND -n '
                f'{APP}/.ShareActivity --grant-read-uri-permission'
            )

            def mine(end: str) -> str | None:
                return next(
                    (
                        p
                        for p in m.files()
                        if p.startswith(added) and p.endswith(end) and p != other
                    ),
                    None,
                )

            sh(
                f'{share} -d {media}/{its} -t application/pdf --eu '
                f'android.intent.extra.STREAM {media}/{its}'
                # as its data too, and not as root: another app's own share passes on the right to
                # read it, and am does it only this way
            )
            at = until(lambda: mine(f'/{name}'), 'the file in OneDrive', 40)
            assert m.get(at) == local(), 'every byte of it'
            assert top() != 'ShareActivity', 'it ends by itself'
            sh(
                f"{share} -t text/plain --es android.intent.extra.SUBJECT 'Lark: kites 3' "
                "--es android.intent.extra.TEXT 'Watch https://youtu.be/madeup01801'"
            )
            link = until(lambda: mine('.url'), 'the link in OneDrive', 40)
            assert link.endswith(
                '/Lark kites 3.url'
            ) and b'URL=https://youtu.be/madeup01801' in sure(m.get(link)), link
            n = len([p for p in here() if p.startswith(added)])
            sh(
                f'{share} -t application/pdf --eu android.intent.extra.STREAM '
                f'content://{APP}.files/x.pdf'
            )
            sh(
                f'{share} -t application/pdf --eu android.intent.extra.STREAM '
                f'file:///data/data/{APP}/shared_prefs/onedrive.xml'
            )
            settle(2)
            assert len([p for p in here() if p.startswith(added)]) == n, (
                'it took a file of its own'
            )
            m.remove(at)  # the computer gave it its place
            sync()
            assert at not in here() and link in here()
            assert not m.wrong, m.wrong
    finally:
        sh(f'content delete --uri {media} --where "_display_name=\'{name}\'"')


def downloads() -> None:
    """Check that books and vids come only if you want them.

    It says how much room they take, and they're gone again when you don't. Without them, a book is
    fetched when you open it, and a vid plays from OneDrive.
    """
    book, vid = os.urandom(3_000_000), movie()
    more = {
        BOOK: rainbow(),
        'test.999/source/reading/test/original.pdf': book,
        'test.999/source/slides/lec/ch.01/professor/p.pptx': book,
        FILM: vid,
        'test.999/_untracked/source/reading/x.pdf': book,
    }
    with Microsoft(cloud(**more)) as m:
        drive()
        m.sign_in()
        until(settled, 'the first sync')

        def lists() -> None:
            return scroll(
                lambda: (
                    'Books and other source files' in screen()
                    and 'Free on this device: ' in screen()
                )
            )  # under everything about syncing

        lists()
        s = says('Books and other source files: 3.0 MB, 2 files')
        assert f'Vids: {len(vid) // 1000} KB, 1 file' in s and 'Free on this device: ' in s, s
        assert not [p for p in here() if '/source/' in p], 'they came without being asked for'

        chapter()  # opened without being here
        tap('Start at p. 3')
        until(lambda: top() == 'ReadActivity', 'the book', 30)
        until(
            lambda: any(
                near(pixel(shot(), (tablet.w // 2, y)), PAINT[2])
                for y in (100, 200, tablet.h // 2)
            ),
            'page 3, where its section starts',
        )
        assert not [p for p in here() if '/source/' in p]
        press('back')
        until(lambda: top() == 'MainActivity', 'the main screen')
        tap('Watch')
        until(
            lambda: red(pixel(shot(), (tablet.w // 2, tablet.h // 2))),
            'the vid from OneDrive',
            40,
        )
        assert top() == 'VidActivity'
        tap('Play')
        press('back')

        sh(f'am start -W -n {APP}/.DriveActivity')
        until(settled, 'syncing')
        lists()
        tap(
            until(
                lambda: next(
                    (
                        t
                        for t in re.findall(r'text="([^"]*)"', dump())
                        if t.startswith('Books and other')
                    ),
                    None,
                ),
                'the choice to keep the books',
            )
        )
        s = says('Download the books')
        assert re.search(
            r'They take 3\.0 MB\. This device has [\d.]+ GB free now, and would have [\d.]+ '
            r'GB left',
            s,
        ), s
        tap_last('Cancel')
        assert not [p for p in here() if '/source/' in p]
        tap('Books and other source files: 3.0 MB, 2 files')
        tap_last('Download')
        says('3.0 MB, 2 files, all here', 60)
        got = {p for p in here() if '/source/' in p}
        assert got == {BOOK, 'test.999/source/slides/lec/ch.01/professor/p.pptx'} and here()[
            BOOK
        ] == md5(more[BOOK]), got
        scroll(lambda: 'Sync over' in screen(), up=False)  # the same way down each time
        lists()
        shot('downloads')
        tap(f'Vids: {len(vid) // 1000} KB, 1 file')
        tap_last('Download')
        until(lambda: here().get(FILM) == md5(vid), 'the vid', 60)
        until(settled, 'the end of it')
        tap('Books and other source files: 3.0 MB, 2 files, all here')
        says('They stay in OneDrive')
        tap_last('Take them off')
        until(lambda: BOOK not in here(), 'the books gone', 40)
        assert FILM in here() and m.get(BOOK) == more[BOOK]
        assert not m.wrong, m.wrong
