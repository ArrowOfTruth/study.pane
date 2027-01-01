// Tells the tablet which vid is open and which page of its wksht goes with it,
// over your own Wi-Fi (apps/android/…/Follow.kt listens). It only ever sends:
// nothing on this computer waits for a connection, so there's no port to open
// and nothing for Windows' firewall to ask about. Each message is one small
// packet to every device on the network, encrypted with a key that only the
// synced folder has, and to the address the tablet left there, since Wi-Fi
// drops packets meant for everyone more often.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {codeOf, readOwn} from '../shared/rules/sure.ts';
import {wholeNew} from './whole.ts';

const PORT = 47_402;
const EVERY = 1000; // ms
// a home or school network's own addresses
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d+(\.\d+)*$/;
// for tests: only to this address, "127.0.0.1:47402"
const TO = process.env['STUDY_PANE_FOLLOW'];

/**
 * This computer's own addresses, each with the one that reaches everyone on its
 * network.
 */
function networks(all = os.networkInterfaces()) {
  const n = (a: string) =>
    a.split('.').reduce((t, x) => t * 256 + Number(x), 0);
  const text = (v: number) =>
    [24, 16, 8, 0].map(s => Math.floor(v / 2 ** s) % 256).join('.');
  return Object.values(all)
    .flatMap(i => i ?? [])
    .filter(i => i.family === 'IPv4' && !i.internal && PRIVATE.test(i.address))
    .map(i => {
      const size = 2 ** 32 - n(i.netmask);
      const from = n(i.address);
      return {from: i.address, all: text(from - (from % size) + size - 1)};
    });
}

/**
 * 12 random bytes, the text encrypted with AES-256-GCM, and its 16-byte seal.
 */
function seal(text: string, key: Buffer) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]);
}

/** What the tablet is told of the vid that's open. */
export interface Open {
  readonly key: string;
  readonly path: string;
  readonly title: string;
  readonly page: number | null;
  readonly done: boolean;
}
interface Way {
  readonly socket: dgram.Socket;
  readonly ready: Promise<void>;
}

class Follow {
  readonly dir: string;
  readonly now: () => Open | null;
  readonly sockets = new Map<string, Way>();
  timer: NodeJS.Timeout | null = null;
  bye = 0;
  was: number | string | null = '';
  secret: Buffer | null = null;
  looked = 0;
  known: string[] = [];

  /**
   * `dir` is cloud.sync/tablet/link/. `now` gives { key, path, title, page,
   * done } for the vid that's open, or null.
   */
  constructor(dir: string, now: () => Open | null) {
    this.dir = dir;
    this.now = now;
  }

  key() {
    if (this.secret) return this.secret;
    const f = path.join(this.dir, 'key.json');
    // half synced: try again next time, and never write over it
    try {
      const k = Buffer.from(
        readOwn<{key: string}>(fs.readFileSync(f, 'utf8')).key,
        'hex',
      );
      if (k.length === 32) {
        this.secret = k;
        return k;
      }
    } catch (e) {
      if (codeOf(e) !== 'ENOENT') return null;
    }
    const k = crypto.randomBytes(32);
    // one came just then: that one counts, the next time
    if (!wholeNew(f, JSON.stringify({key: k.toString('hex')}))) return null;
    this.secret = k;
    return k;
  }

  /** Where the tablets last were, from the files they leave. */
  devices() {
    if (Date.now() - this.looked < 15_000) return this.known;
    this.looked = Date.now();
    this.known = [];
    try {
      for (const f of fs.readdirSync(this.dir)) {
        if (/^at\..+\.json$/.test(f)) {
          try {
            this.known.push(
              ...readOwn<{at: unknown[]}>(
                fs.readFileSync(path.join(this.dir, f), 'utf8'),
              )
                .at.filter(a => typeof a === 'string')
                .filter(a => PRIVATE.test(a)),
            );
          } catch {
            /* half synced */
          }
        }
      }
    } catch {
      /* no folder yet */
    }
    return this.known;
  }

  send(buffer: Buffer, from: string, to: string, port = PORT) {
    const way = this.sockets.get(from) ?? this.open(from);
    // the network went away; the next one tries again
    way.ready
      .then(() => {
        way.socket.send(buffer, port, to, () => {});
      })
      .catch(() => {});
  }
  /** A way out to the network this address is on. */
  open(from: string): Way {
    const s = dgram.createSocket('udp4');
    // that network is gone
    s.on('error', () => {
      this.sockets.delete(from);
      try {
        s.close();
      } catch {
        /* closed already */
      }
    });
    const ready = new Promise<void>(resolve => {
      s.bind(0, from, () => {
        try {
          s.setBroadcast(true);
        } catch {
          /* one address at a time still works */
        }
        resolve();
      });
    });
    s.unref();
    const way = {socket: s, ready};
    this.sockets.set(from, way);
    return way;
  }

  tell() {
    try {
      const v = this.now();
      const text = JSON.stringify({...v, at: Date.now()});
      // said a few times that nothing is open
      if (!v && this.bye++ > 3) {
        this.stop();
        return;
      }
      if (v) this.bye = 0;
      const key = this.key();
      if (!key) return;
      const b = seal(text, key);
      if (TO) {
        const [host = '', port] = TO.split(':');
        this.send(b, '127.0.0.1', host, Number(port));
        return;
      }
      for (const n of networks()) {
        this.send(b, n.from, n.all);
        for (const d of this.devices()) {
          this.send(b, n.from, d);
        }
      }
    } catch {
      /* never in the way of a vid */
    }
  }

  /**
   * A vid opened, moved to another page, or closed: say so now, and keep saying
   * it while one is open.
   */
  start() {
    this.bye = 0;
    if (!this.timer) {
      this.timer = setInterval(() => this.tell(), EVERY);
      this.timer.unref();
    }
    this.tell();
  }
  /**
   * The vid is at this page now. Only a new one is worth telling before the
   * next second.
   */
  moved(to: number | string | null) {
    if (!this.timer || to === this.was) return;
    this.was = to;
    this.tell();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const {socket} of this.sockets.values()) {
      try {
        socket.close();
      } catch {
        /* closed already */
      }
    }
    this.sockets.clear();
  }
}
export {Follow, networks, seal, PORT};
