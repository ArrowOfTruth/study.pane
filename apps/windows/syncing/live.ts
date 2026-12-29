// A line kept open to OneDrive, which says on it that something changed, as
// soon as it did. It doesn't say what, so the same look as always follows. It's
// only a quicker sign: nothing depends on it, and one that breaks is opened
// again. Microsoft's own offer for this (/me/drive/root/subscriptions/socketIo)
// speaks Socket.IO 4 over a WebSocket, of which this is the little that's
// needed. The Android app has the same (Live.kt).
import {readOwn} from '../../shared/rules/sure.ts';

// ms before it's tried again: at first, at most, and after OneDrive said no
const FIRST = 5000;
const MOST = 120_000;
const LATER = 600_000;
// ms: how long an address is used when OneDrive doesn't say, and how long
// before its end there's a new one
const ANEW = 3_600_000;
const EARLY = 120_000;

/** Where OneDrive says to listen, and until when. */
export interface Address {
  readonly notificationUrl: string;
  readonly expirationDateTime?: string;
}
/** As much of a WebSocket as this needs. */
export type Line = Pick<WebSocket, 'close' | 'send'> & {
  onerror: ((e: never) => void) | null;
  onclose: ((e: never) => void) | null;
  onmessage: ((e: MessageEvent) => void) | null;
};

class Live {
  on = false;
  over = false;
  going: Promise<void> | null = null;
  close: (() => void) | null = null;
  wake: (() => void) | null = null;
  readonly address: () => Promise<Address>;
  readonly news: () => void;
  readonly state: (isOpen: boolean) => void;
  readonly Socket: new (url: string) => Line;
  readonly first: number;

  /**
   * address(): OneDrive's answer (drive.live). news(): something changed.
   * state(whether it's open).
   */
  constructor({
    address,
    news,
    state = () => {},
    Socket = WebSocket,
    first = FIRST,
  }: {
    address: () => Promise<Address>;
    news: () => void;
    state?: (isOpen: boolean) => void;
    Socket?: new (url: string) => Line;
    first?: number;
  }) {
    this.address = address;
    this.news = news;
    this.state = state;
    this.Socket = Socket;
    this.first = first;
  }
  start() {
    if (this.going) return;
    this.over = false;
    this.going = this.run().finally(() => {
      this.going = null;
    });
  }
  end() {
    this.over = true;
    this.close?.();
    this.wake?.();
  }
  async run() {
    let wait = this.first;
    while (!this.over) {
      const began = Date.now();
      let no = false;
      try {
        await this.listen();
      } catch (e) {
        no = e instanceof Error && 'wait' in e && e.wait === -1;
      }
      this.set(false);
      if (Date.now() - began > MOST) wait = this.first; // it worked for a while
      if (!this.over) {
        await new Promise<void>(resolve => {
          this.wake = resolve;
          setTimeout(resolve, no ? LATER : wait).unref();
        });
      }
      wait = Math.min(MOST, 2 * wait);
    }
  }
  set(on: boolean) {
    if (this.on !== on) {
      this.on = on;
      this.state(on);
    }
  }
  async listen() {
    const its = await this.address();
    const u = new URL(its.notificationUrl);
    const space = u.pathname === '/' ? '' : u.pathname;
    const left = Math.max(
      EARLY,
      Math.min(
        ANEW,
        (Date.parse(its.expirationDateTime ?? '') || Infinity) -
          Date.now() -
          EARLY,
      ),
    );
    if (this.over) return;
    await new Promise<void>((resolve, reject) => {
      const w = new this.Socket(
        `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/socket.io/?${u.search.slice(1)}${u.search ? '&' : ''}EIO=4&transport=websocket`,
      );
      let quiet: NodeJS.Timeout | undefined;
      let patience = 20_000;
      const end = (e?: Error) => {
        clearTimeout(quiet);
        clearTimeout(over);
        this.close = null;
        try {
          w.close();
        } catch {
          /* it's gone */
        }
        if (e) {
          reject(e);
        } else {
          resolve();
        }
      };
      const hear = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => end(new Error('it went quiet')), patience);
      };
      const over = setTimeout(() => end(), left);
      this.close = () => end();
      hear();
      w.onerror = () => end(new Error('it broke'));
      w.onclose = () => end(new Error('it was closed'));
      w.onmessage = ({data}) => {
        const s = String(data);
        hear();
        // open: how often it asks whether we're there. After that long without
        // a word, it's gone
        if (s.startsWith('0')) {
          try {
            const o = readOwn<{pingInterval?: number; pingTimeout?: number}>(
              s.slice(1),
            );
            patience = Math.max(
              10_000,
              Math.min(
                300_000,
                (o.pingInterval || 25_000) + (o.pingTimeout || 60_000),
              ),
            );
          } catch {
            /* as it was */
          }
          w.send('40');
          if (space) w.send(`40${space},`);
        } else if (s.startsWith('2')) {
          w.send(`3${s.slice(1)}`);
        } // still here
        else if (
          s.startsWith('1') ||
          s.startsWith('41') ||
          s.startsWith(`44${space}`)
        ) {
          end(new Error('OneDrive closed it'));
        }
        // what came meanwhile is looked for now
        else if (s.startsWith(`40${space}`)) {
          this.set(true);
          this.news();
        } else if (s.startsWith('42')) {
          this.news();
        }
      };
    });
  }
}
export {Live};
