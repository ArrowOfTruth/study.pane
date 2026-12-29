// A line kept open to OneDrive, which says on it that something changed, as
// soon as it did. It doesn't say what, so the same look as always follows. It's
// only a quicker sign: nothing depends on it, and one that breaks is opened
// again. Microsoft's own offer for this (/me/drive/root/subscriptions/socketIo)
// speaks Socket.IO 4 over a WebSocket, of which this is the little that's
// needed. The Android app has the same (Live.kt).
// ms before it's tried again: at first, at most, and after OneDrive said no
const FIRST = 5000;
const MOST = 120_000;
const LATER = 600_000;
// ms: how long an address is used when OneDrive doesn't say, and how long
// before its end there's a new one
const ANEW = 3_600_000;
const EARLY = 120_000;

class Live {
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
  }) {
    Object.assign(this, {address, news, state, Socket, first});
    this.on = false;
    this.over = false;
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
        no = e.wait === -1;
      }
      this.set(false);
      if (Date.now() - began > MOST) wait = this.first; // it worked for a while
      if (!this.over) {
        await new Promise(resolve => {
          this.wake = resolve;
          setTimeout(resolve, no ? LATER : wait).unref?.();
        });
      }
      wait = Math.min(MOST, 2 * wait);
    }
  }
  set(on) {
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
        (Date.parse(its.expirationDateTime) || Infinity) - Date.now() - EARLY,
      ),
    );
    if (this.over) return;
    await new Promise((resolve, reject) => {
      const w = new this.Socket(
        `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/socket.io/?${u.search.slice(1)}${u.search ? '&' : ''}EIO=4&transport=websocket`,
      );
      let quiet;
      let patience = 20_000;
      const end = e => {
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
        if (s[0] === '0') {
          try {
            const o = JSON.parse(s.slice(1));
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
        } else if (s[0] === '2') {
          w.send(`3${s.slice(1)}`);
        } // still here
        else if (
          s[0] === '1' ||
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
