// A stand-in for Microsoft on this computer, for the tests of the computer's
// own syncing: signing in, and a OneDrive in memory (Fake, fuzz.ts) that
// answers as the real one does.
import crypto from 'node:crypto';
import http from 'node:http';
import type {Duplex} from 'node:stream';
import {readOwn, sure} from '../../../../apps/shared/rules/sure.ts';
import type {Stored} from '../../../helpers/unit.kit.ts';
import {Fake, quick} from './fuzz.ts';

/** An answer in place of the usual one: its number, body, and headers. */
type Instead = [number, object?, Record<string, string>?];
/** A file on its way up: where to, and what of it is here. */
interface Upload {
  readonly p: string;
  /** The version it replaces, or null for a new file. */
  readonly was: string | null;
  time: number;
  data: Buffer;
}
/** A live line that's open: what was heard on it, and how to say something. */
type Line = Duplex & {heard: string[]; send1: (t: string) => void};
/** What the stand-in knows while it runs. */
interface Told {
  readonly fake: Fake;
  /** Every question it got: "GET /me/…". */
  readonly asked: string[];
  /** The passes that still let someone in. */
  readonly passes: Set<string>;
  /** The one sign-in that's still good. */
  refresh: string;
  /** Lets every sign-in in, when a test says so. */
  any?: boolean;
  /** Each code from signing in, and the proof it wants. */
  readonly codes: Map<string | null, string | null>;
  readonly sockets: Set<Line>;
  /** What it answers instead, when a test says so. */
  say: ((q: http.IncomingMessage, where: string) => Instead | null) | null;
  /** Files it takes the question for, by their place, and then says nothing. */
  readonly hush: Map<string, 'halfway' | 'no answer'>;
  readonly up: Map<string, Upload>;
}
/** What server() gives. */
interface Stand extends Told {
  /** Its address, on this computer. */
  readonly at: string;
  /** What Drive is given, so it asks here and not Microsoft. */
  readonly test: {login: string; files: string};
  /** Say on every live line that something changed. */
  readonly tell: () => void;
  readonly close: () => void;
  /** Where the browser goes back to, once you've said yes at this address. */
  readonly yes: (address: string) => string;
  /** And when you say no, or it fails there: with an error. */
  readonly no: (address: string, error: string, more?: string) => string;
}

async function server({page = 200, port = 0} = {}): Promise<Stand> {
  const fake = new Fake(() => 0.9);
  const s: Told = {
    fake,
    asked: [],
    passes: new Set(),
    refresh: 'first',
    codes: new Map(),
    sockets: new Set(),
    say: null,
    hush: new Map(),
    up: new Map(),
  };
  const give = (x: Stored) => {
    const i = fake.give(x);
    const parentReference: {id: string | null; path?: string} = {id: x.up};
    return {
      id: i.id,
      name: i.name,
      size: i.size,
      eTag: i.tag,
      lastModifiedDateTime: new Date(i.time).toISOString(),
      fileSystemInfo: {lastModifiedDateTime: new Date(i.time).toISOString()},
      ...(i.folder ? {folder: {}} : {file: {hashes: {quickXorHash: i.hash}}}),
      parentReference,
    };
  };
  const where = () => {
    const a = sure(web.address(), 'its address');
    if (typeof a === 'string') throw new TypeError('it listens on a pipe');
    return `http://127.0.0.1:${a.port}`;
  };
  const place = (x: Stored) => {
    const out: string[] = [];
    for (; x.up; x = sure(fake.items.get(x.up))) {
      out.unshift(x.name);
    }
    return out.join('/');
  };
  const answer = async (q: http.IncomingMessage, r: http.ServerResponse) => {
    const body = await new Promise<Buffer>(resolve => {
      const b: Buffer[] = [];
      q.on('data', (x: Buffer) => {
        b.push(x);
      }).on('end', () => resolve(Buffer.concat(b)));
    });
    const u = new URL(sure(q.url), 'http://x');
    const p = decodeURIComponent(u.pathname);
    const at = where();
    const say = (n: number, o?: object, h: Record<string, string> = {}) => {
      r.writeHead(n, {'content-type': 'application/json', ...h});
      return r.end(
        o === undefined ? '' : Buffer.isBuffer(o) ? o : JSON.stringify(o),
      );
    };
    s.asked.push(`${q.method} ${p}`);
    if (s.say) {
      const no = s.say(q, p);
      if (no) return say(no[0], no[1] ?? {}, no[2]);
    }
    if (p === '/token') {
      const b = new URLSearchParams(body.toString());
      if (b.get('grant_type') === 'authorization_code') {
        if (
          s.codes.get(b.get('code')) !==
          crypto
            .createHash('sha256')
            .update(sure(b.get('code_verifier')))
            .digest('base64url')
        ) {
          return say(400, {
            error: 'invalid_grant',
            error_description: 'wrong proof',
          });
        }
      } else if (!s.any && b.get('refresh_token') !== s.refresh) {
        return say(400, {
          error: 'invalid_grant',
          error_description: 'It is over.\r\nTrace ID: 1',
        });
      }
      const pass = crypto.randomUUID();
      s.passes.add(pass);
      return say(200, {
        access_token: pass,
        refresh_token: (s.refresh = crypto.randomUUID()),
        expires_in: 3600,
      });
    }
    if (p.startsWith('/data/')) {
      if (q.headers.authorization) {
        return say(400, {error: {message: 'the pass came along'}});
      }
      const x = fake.items.get(p.slice(6));
      const hush = x && s.hush.get(place(x));
      if (hush) {
        const b = sure(x.data);
        return hush === 'halfway' && r.write(b.subarray(0, b.length / 2));
      }
      return x ? say(200, x.data, {'content-type': 'x'}) : say(404);
    }
    if (p.startsWith('/put/')) {
      if (q.headers.authorization) {
        return say(400, {error: {message: 'the pass came along'}});
      }
      const id = p.slice(5);
      const known = s.up.get(id);
      if (q.method === 'DELETE') {
        s.up.delete(id);
        return say(204);
      }
      const w = sure(known, 'that upload');
      const range = sure(
        /bytes (\d+)-(\d+)\/(\d+)/.exec(q.headers['content-range'] ?? ''),
        'the range',
      );
      const [a, b, all] = [
        Number(range[1]),
        Number(range[2]),
        Number(range[3]),
      ];
      if (
        a !== w.data.length ||
        b - a + 1 !== body.length ||
        (b + 1 < all && body.length % 327_680)
      ) {
        return say(416, {error: {message: 'a wrong piece'}});
      }
      w.data = Buffer.concat([w.data, body]);
      if (w.data.length < all) return say(202, {});
      s.up.delete(id);
      const x = fake.look(w.p);
      if (w.was ? !x || fake.give(x).tag !== w.was : x) return say(409);
      return say(201, give(fake.put(w.p, w.data, w.time)));
    }
    if (!s.passes.has((q.headers.authorization || '').slice(7))) {
      return say(401, {error: {code: 'InvalidAuthenticationToken'}});
    }
    const m = /^\/me\/drive\/items\/([^/:]+)(?::\/([^:]+):)?(?:\/(.*))?$/.exec(
      p,
    );
    const only = q.headers['if-match'];
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- each question sends its own shape
    const json = <T>() => readOwn<T>(body.toString() || '{}');
    if (p.startsWith('/me/drive/root:/')) {
      const x = fake.look(p.slice(16));
      return x ? say(200, give(x)) : say(404);
    }
    if (p === '/me/drive/root/delta') {
      const from = u.searchParams.get('from');
      const end = fake.log.length;
      if (from === 'old') return say(410);
      return say(200, {
        value:
          from === null
            ? []
            : [...new Set(fake.log.slice(Number(from)))].map(id => ({
                id,
                parentReference: {id: fake.items.get(id)?.up},
              })),
        '@odata.deltaLink': `${at}/me/drive/root/delta?from=${end}`,
      });
    }
    if (p === '/me/drive/root/subscriptions/socketIo') {
      return say(200, {
        notificationUrl: `${at}/note?token=a`,
        expirationDateTime: new Date(Date.now() + 3600e3).toISOString(),
      });
    }
    if (p.startsWith('/me/drive/root/search')) {
      const n = sure(/q='(.*)'/.exec(p)?.[1]);
      return say(200, {
        value: [...fake.items.values()]
          .filter(x => x.name.includes(n))
          .map(x => give(x)),
      });
    }
    if (!m) return say(400, {error: {message: `what? ${p}`}});
    const [, , name, what] = m;
    const id = sure(m[1]);
    const x = fake.items.get(id);
    if (!x) return say(404);
    if (only && fake.give(x).tag !== only) return say(412);
    if (what === 'children' && q.method === 'GET') {
      const all = fake.listed(id).map(kid => give(kid));
      const skip = Number(u.searchParams.get('skip') || 0);
      return say(200, {
        value: all.slice(skip, skip + page),
        ...(all.length > skip + page
          ? {
              '@odata.nextLink': `${at}/me/drive/items/${id}/children?skip=${skip + page}`,
            }
          : {}),
      });
    }
    if (what === 'children') {
      const b = json<{name: string}>();
      if (fake.kids(id).some(k => k.name === b.name)) return say(409);
      fake.dir(`${place(x)}/${b.name}`);
      return say(201, {});
    }
    if (
      what === 'createUploadSession' ||
      (what?.startsWith('content') && q.method === 'PUT')
    ) {
      const w: Upload = {
        p: name ? `${place(x)}/${name}` : place(x),
        was: name ? null : fake.give(x).tag,
        time: 0,
        data: Buffer.alloc(0),
      };
      if (name && fake.look(w.p)) return say(409);
      if (what.startsWith('content')) {
        return say(201, give(fake.put(w.p, body, 1)));
      }
      const {item} = json<{
        item: {fileSystemInfo?: {lastModifiedDateTime?: string}};
      }>();
      w.time = Date.parse(item.fileSystemInfo?.lastModifiedDateTime ?? '') || 0;
      const k = crypto.randomUUID();
      s.up.set(k, w);
      return say(200, {uploadUrl: `${at}/put/${k}`});
    }
    if (what === 'content') {
      return say(302, undefined, {location: `${at}/data/${id}`});
    }
    if (q.method === 'DELETE') {
      if (!only) return say(400);
      fake.gone(x);
      return say(204);
    }
    if (q.method === 'PATCH') {
      const b = json<{name: string; parentReference: {id: string}}>();
      if (fake.kids(b.parentReference.id).some(k => k.name === b.name)) {
        return say(409);
      }
      fake.log.push(sure(x.up));
      x.up = b.parentReference.id;
      x.name = b.name;
      x.v = ++fake.n;
      fake.log.push(x.id);
      return say(200, give(x));
    }
    const o = give(x);
    const up = fake.items.get(x.up ?? '') ?? x;
    o.parentReference.path = `/drive/root:/${place(up)}`;
    return say(200, o);
  };
  const web = http.createServer((q, r) => {
    void answer(q, r);
  });
  // the line that says something changed: only what's needed of a WebSocket
  web.on('upgrade', (q, sock) => {
    sock.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto
        .createHash('sha1')
        .update(
          `${String(q.headers['sec-websocket-key'])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`,
        )
        .digest('base64')}\r\n\r\n`,
    );
    const send = (t: string) => {
      const b = Buffer.from(t);
      sock.write(Buffer.concat([Buffer.from([0x81, b.length]), b]));
    };
    const heard: string[] = [];
    const line = Object.assign(sock, {heard, send1: send});
    sock.on('data', (b: Buffer) => {
      while (b.length > 5) {
        const n = (b[1] ?? 0) & 127;
        const k = b.subarray(2, 6);
        const t = Buffer.from(b.subarray(6, 6 + n));
        for (let i = 0; i < n; i++) {
          t[i] = (t[i] ?? 0) ^ (k[i & 3] ?? 0);
        }
        if (((b[0] ?? 0) & 15) === 1) {
          line.heard.push(t.toString());
          if (t.toString() === '40/note,') send('40/note,{}');
        }
        b = b.subarray(6 + n);
      }
    });
    sock
      .on('error', () => {})
      .on('close', () => {
        s.sockets.delete(line);
      });
    s.sockets.add(line);
    send('0{"pingInterval":25000,"pingTimeout":60000}');
  });
  await new Promise<void>(resolve => {
    web.listen(port, '127.0.0.1', resolve);
  });
  const at = where();
  const tell = () => {
    for (const k of s.sockets) {
      k.send1('42/note,["notification",{}]');
    }
  };
  const close = () => {
    for (const k of s.sockets) {
      k.destroy();
    }
    web.closeAllConnections();
    web.close();
  };
  /**
   * What Microsoft's page does once you've said yes: the address the browser
   * goes back to.
   */
  const yes = (address: string) => {
    const q = new URL(address).searchParams;
    const code = crypto.randomUUID();
    s.codes.set(code, q.get('code_challenge'));
    return `${String(q.get('redirect_uri'))}?code=${code}&state=${String(q.get('state'))}`;
  };
  /** And when you say no, or it fails there: back with an error. */
  const no = (address: string, error: string, more?: string) => {
    const q = new URL(address).searchParams;
    return `${String(q.get('redirect_uri'))}?${new URLSearchParams({
      error,
      ...(more && {error_description: more}),
      state: String(q.get('state')),
    }).toString()}`;
  };
  return Object.assign(s, {
    at,
    test: {login: at, files: at},
    tell,
    close,
    yes,
    no,
  });
}
export {Changed, Missing} from '../../../../apps/windows/syncing/cloud.ts';
export {server, quick};
export type {Stand};
