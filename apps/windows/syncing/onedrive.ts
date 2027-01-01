// Your OneDrive, for the computer's own syncing (cloud.ts): signing in on
// Microsoft's own page in your browser, reading what's there, putting a file
// up, moving one, and taking one away into its recycle bin. The same
// registration, address, and permission as the Android app (Account.kt), so
// there's one sign-in to know about, and nothing more to set up at Microsoft.
// It's free.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {readOwn, sure} from '../../shared/rules/sure.ts';
import {Changed, Missing, Over, Quiet, Trouble} from './cloud.ts';
import type {Item} from './cloud.ts';
import type {Address} from './live.ts';

// the app's name at Microsoft. Not a secret: every app that signs in shows its
// own
const ID = '4207a0e2-a0a3-4e2b-8bf5-628398b72dfc';
const SCHEME = `msal${ID}`;
const BACK = `${SCHEME}://auth`;
const MAY = 'Files.ReadWrite offline_access';
const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const FILES = 'https://graph.microsoft.com/v1.0';
// 10 MB: OneDrive wants every piece but the last to be a multiple of 320 KB,
// and under 60 MB
const PIECE = 32 * 327_680;
const WHAT =
  '$select=id,name,size,file,folder,eTag,lastModifiedDateTime,fileSystemInfo';
const AGAIN = 'Microsoft needs you to sign in again';

/** A file or a folder, as Microsoft says it. */
interface Raw {
  readonly id: string;
  readonly name?: string;
  readonly size?: number;
  readonly eTag?: string;
  readonly folder?: object;
  readonly file?: {readonly hashes?: {readonly quickXorHash?: string}};
  readonly lastModifiedDateTime?: string;
  readonly fileSystemInfo?: {readonly lastModifiedDateTime?: string};
  readonly parentReference?: {readonly id?: string; readonly path?: string};
}
/** What can be in an answer of Microsoft's: each question gets some of it. */
interface Body extends Partial<Raw> {
  readonly error?: string | {readonly code?: string; readonly message?: string};
  readonly error_description?: string;
  readonly access_token?: string;
  readonly refresh_token?: string;
  readonly expires_in?: number;
  readonly value?: Raw[];
  readonly '@odata.nextLink'?: string;
  readonly '@odata.deltaLink'?: string;
  readonly notificationUrl?: string;
  readonly expirationDateTime?: string;
  readonly uploadUrl?: string;
}
/** An answer. wait: how many seconds it wants. to: where it points. */
interface Answer {
  readonly status: number;
  readonly wait: string | null;
  readonly to: string | null;
  body: Body;
}
type Content = string | Uint8Array<ArrayBuffer>;
/** What goes with a question. only: do it only if it's still this version. */
interface Extra {
  readonly body?: Content | undefined;
  readonly type?: string | undefined;
  readonly only?: string | null | undefined;
}

const own = (p: string) =>
  p
    .split('/')
    .map(x => encodeURIComponent(x))
    .join('/');
const first = (a?: string | null, b?: string | null) =>
  (a || b || '').replace(/([\r\n]| Trace ID:).*/s, '').trim();

const item = (x: Partial<Raw>): Item => ({
  id: x.id ?? '',
  name: x.name || '',
  size: x.size || 0,
  tag: x.eTag || '',
  folder: !!x.folder,
  file: !!x.file,
  hash: x.file?.hashes?.quickXorHash || '',
  time:
    Date.parse(
      x.fileSystemInfo?.lastModifiedDateTime || x.lastModifiedDateTime || '',
    ) || 0,
});

/**
 * fetch: how it asks. kept: { get(), set(text), drop() }, where the sign-in
 * stays, locked by Windows for this user. test: { login, files }, the tests'
 * stand-in, on this computer only.
 */
class Drive {
  readonly fetch: (url: string, o: RequestInit) => Promise<Response>;
  readonly kept: {
    get: () => string | null;
    /** It's over once the disk has it. */
    set: (x: string) => Promise<void> | void;
    /** Done at once. It throws if you're still signed in after it. */
    drop: () => void;
  };
  readonly wait: number;
  readonly login: string;
  readonly files: string;
  readonly near: boolean;
  /** Lets the pane in for about an hour. In memory only. */
  pass: string | null = null;
  until = 0;
  /** Until when OneDrive wants to be left alone. It holds for every question. */
  hold = 0;
  /** The sign-in that's going on. */
  asked: {state: string; proof: string} | null = null;
  getting: Promise<void> | null = null;

  constructor({
    fetch,
    kept,
    test = null,
    wait = 30_000,
  }: Pick<Drive, 'fetch' | 'kept'> & {
    test?: {login: string; files: string} | null;
    wait?: number;
  }) {
    if (
      test &&
      ![test.login, test.files].every(a =>
        /^http:\/\/127\.0\.0\.1:\d+$/.test(a),
      )
    ) {
      throw new Error('only on this computer');
    }
    this.fetch = fetch;
    this.kept = kept;
    this.wait = wait;
    this.login = test ? test.login : LOGIN;
    this.files = test ? test.files : FILES;
    this.near = !!test;
  }
  get signedIn() {
    return !!this.kept.get();
  }

  // ---- signing in

  /** Microsoft's page to sign in on, for the browser. */
  signIn() {
    const r = () => crypto.randomBytes(32).toString('base64url');
    const asked = {state: r(), proof: r()};
    this.asked = asked;
    return `${this.login}/authorize?${new URLSearchParams({
      client_id: ID,
      response_type: 'code',
      redirect_uri: BACK,
      response_mode: 'query',
      scope: MAY,
      state: asked.state,
      code_challenge: crypto
        .createHash('sha256')
        .update(asked.proof)
        .digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })}`;
  }
  /**
   * Finish it with the address the browser came back with. Any program can send
   * one, so one that wasn't asked for is ignored: false.
   */
  async finish(address: string) {
    let u: URL;
    try {
      u = new URL(address);
    } catch {
      return false;
    }
    const q = u.searchParams;
    const a = this.asked;
    if (u.protocol !== `${SCHEME}:` || !a || q.get('state') !== a.state) {
      return false;
    }
    this.asked = null; // it's good once
    const code = q.get('code');
    if (!code) {
      throw new Trouble(
        q.get('error') === 'access_denied'
          ? "You didn't let the pane in, so nothing changed."
          : `Microsoft didn't sign you in: ${first(q.get('error_description'), q.get('error'))}`,
      );
    }
    await this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: BACK,
      code_verifier: a.proof,
    });
    return true;
  }
  /** Forget the sign-in on this computer. */
  signOut() {
    this.pass = null;
    this.kept.drop(); // in this step, and it throws if it can't
  }

  async token(b: Record<string, string>) {
    const a = await this.call('POST', `${this.login}/token`, {
      body: new URLSearchParams({client_id: ID, scope: MAY, ...b}).toString(),
      type: 'application/x-www-form-urlencoded',
    });
    if (a.status !== 200) {
      const {error} = a.body;
      const e = typeof error === 'string' ? error : '';
      if (a.status === 429 || a.status >= 500) {
        throw new Trouble(
          "Microsoft's sign-in is busy. Try again in a few minutes.",
          0,
        );
      }
      const over = [
        'invalid_grant',
        'interaction_required',
        'consent_required',
      ].includes(e);
      if (over) this.signOut();
      throw new Trouble(
        `${over ? AGAIN : "Microsoft didn't sign you in"}: ${first(a.body.error_description, e)}`,
      );
    }
    if (!a.body.access_token) {
      throw new Trouble("Microsoft's answer had no sign-in in it.");
    }
    // first, so that signing out while the disk takes it ends both
    this.pass = a.body.access_token;
    this.until = Date.now() + ((a.body.expires_in ?? 3600) - 300) * 1000;
    if (!a.body.refresh_token) return;
    try {
      await this.kept.set(a.body.refresh_token);
    } catch (e) {
      this.pass = null;
      throw e;
    }
  }
  /**
   * The pass to send. Give the one that was refused, to get another. Only one
   * asks at a time.
   */
  async let(refused?: string | null) {
    if (this.pass && this.pass !== refused && Date.now() < this.until) {
      return this.pass;
    }
    this.getting ??= (async () => {
      const t = this.kept.get();
      if (!t) throw new Trouble('Sign in first.');
      await this.token({grant_type: 'refresh_token', refresh_token: t});
    })().finally(() => {
      this.getting = null;
    });
    await this.getting;
    return this.pass;
  }

  // ---- reading

  async item(id: string) {
    return item(
      await this.get(
        `${this.files}/me/drive/items/${encodeURIComponent(id)}?${WHAT}`,
      ),
    );
  }
  async at(p: string) {
    return item(
      await this.get(`${this.files}/me/drive/root:/${own(p)}?${WHAT}`),
    );
  }
  async list(id: string) {
    const all: Item[] = [];
    for (
      let next: string | undefined =
        `${this.files}/me/drive/items/${encodeURIComponent(id)}/children?${WHAT}&$top=200`;
      next;
    ) {
      const o: Body = await this.get(this.its(next));
      // or it would look like an empty folder
      if (!Array.isArray(o.value)) {
        throw new TypeError(
          "OneDrive's answer had no list in it, so nothing was changed.",
        );
      }
      all.push(...o.value.map(x => item(x)));
      next = o['@odata.nextLink'];
    }
    return all;
  }
  /**
   * What changed anywhere in OneDrive since the mark it gave last time, as the
   * ids of those items and the folders they're in. Gives the mark for the next
   * time.
   */
  async since(mark: string, changed: Set<string>) {
    let next: string | undefined =
      mark || `${this.files}/me/drive/root/delta?token=latest`;
    for (let n = 0; n < 20; n++) {
      const o: Body = await this.get(this.its(next));
      for (const x of o.value ?? []) {
        changed.add(x.id);
        if (x.parentReference?.id) changed.add(x.parentReference.id);
      }
      if (o['@odata.deltaLink']) return o['@odata.deltaLink'];
      next = o['@odata.nextLink'];
    }
    throw new Over(); // so much changed that looking at everything is quicker
  }
  /**
   * The places, from the top of OneDrive, of every file with exactly this name.
   */
  async named(name: string) {
    const all: string[] = [];
    for (
      let next: string | undefined =
        `${this.files}/me/drive/root/search(q='${encodeURIComponent(name)}')?$select=id,name,file&$top=200`;
      next;
    ) {
      const o: Body = await this.get(this.its(next));
      for (const x of o.value ?? []) {
        if (x.name !== name) continue; // it finds words in files too
        let up: string;
        try {
          up = decodeURIComponent(
            (
              await this.get(
                `${this.files}/me/drive/items/${encodeURIComponent(x.id)}?$select=id,name,parentReference`,
              )
            ).parentReference?.path ?? '',
          );
        } catch (e) {
          if (e instanceof Missing) continue;
          throw e;
        }
        const top = up.indexOf('root:/');
        if (top !== -1) all.push(`${up.slice(top + 6)}/${name}`);
      }
      next = o['@odata.nextLink'];
    }
    return all;
  }
  /**
   * Where OneDrive says that something changed, as soon as it did: {
   * notificationUrl, expirationDateTime }.
   */
  async live(): Promise<Address> {
    const {notificationUrl, expirationDateTime} = await this.get(
      `${this.files}/me/drive/root/subscriptions/socketIo`,
    );
    return {
      notificationUrl: this.there(notificationUrl),
      ...(expirationDateTime && {expirationDateTime}),
    };
  }

  async download(id: string, to: string, stop = () => false) {
    const a = await this.ask(
      'GET',
      `${this.files}/me/drive/items/${encodeURIComponent(id)}/content`,
    );
    const out = await fs.promises.open(to, 'w');
    // it may take as long as it needs, but not without a word: no answer, or
    // nothing more of the file, for as long as any other question waits
    const line = new AbortController();
    let quiet: NodeJS.Timeout | undefined;
    let ends: (e: Error) => void = () => {};
    const over = new Promise<never>((_resolve, reject) => {
      ends = reject;
    });
    const again = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        ends(new Quiet(OFFLINE));
        line.abort();
      }, this.wait);
    };
    over.catch(() => {});
    try {
      const from = this.there(a.to);
      again();
      // this address is good for a few minutes, and gets no pass
      const r = await Promise.race([
        this.go(from, {signal: line.signal}),
        over,
      ]);
      if (r.status !== 200) {
        throw this.no({
          status: r.status,
          wait: r.headers.get('retry-after'),
          to: null,
          body: {},
        });
      }
      const read = sure(r.body).getReader();
      again();
      try {
        for (;;) {
          const {done, value} = await Promise.race([read.read(), over]);
          if (done) break;
          if (stop()) {
            throw new Trouble(
              'Syncing was stopped, and carries on the next time.',
            );
          }
          clearTimeout(quiet); // the disk may be slow too
          await out.write(value);
          again();
        }
      } finally {
        read.cancel().catch(() => {});
      }
    } finally {
      clearTimeout(quiet);
      await out.close();
    }
  }

  // ---- changing

  /**
   * Put a file in its place. was: the one that's there now, which is replaced
   * only if it's still that very version, or null for a new one, which never
   * replaces anything. Gives it as it is there now.
   */
  async upload(
    p: string,
    was: Item | null,
    from: string,
    size: number,
    time: number,
    stop = () => false,
  ): Promise<Item> {
    if (was && !was.tag) {
      throw new Error(
        "OneDrive didn't say which version is there, so nothing was put up.",
      );
    }
    const cut = p.lastIndexOf('/');
    const at = `${this.files}/me/drive/items/${was ? encodeURIComponent(was.id) : `${encodeURIComponent(await this.folder(p.slice(0, cut)))}:/${encodeURIComponent(p.slice(cut + 1))}:`}`;
    const how = was ? 'replace' : 'fail';
    const only = was ? was.tag : null;
    // in pieces, there'd be none
    if (!size) {
      return item(
        (
          await this.ask(
            'PUT',
            `${at}/content?@microsoft.graph.conflictBehavior=${how}`,
            {body: Buffer.alloc(0), type: 'application/octet-stream', only},
          )
        ).body,
      );
    }
    const a = await this.ask('POST', `${at}/createUploadSession`, {
      json: {
        item: {
          '@microsoft.graph.conflictBehavior': how,
          fileSystemInfo: {lastModifiedDateTime: new Date(time).toISOString()},
        },
      },
      only,
    });
    const to = this.there(a.body.uploadUrl);
    const f = await fs.promises.open(from);
    try {
      for (let done = 0; ;) {
        const b = Buffer.alloc(Math.min(PIECE, size - done));
        await f.read(b, 0, b.length, done);
        if (stop()) {
          this.call('DELETE', to, {}).catch(() => {});
          throw new Trouble(
            'Syncing was stopped, and carries on the next time.',
          );
        }
        const x = await this.call('PUT', to, {
          body: b,
          range: `bytes ${done}-${done + b.length - 1}/${size}`,
        });
        done += b.length;
        if (done < size && x.status === 202) continue;
        if (done === size && (x.status === 200 || x.status === 201)) {
          const i = item(x.body);
          return i.hash && i.tag ? i : await this.item(i.id);
        }
        if (x.status === 409 || x.status === 412) throw new Changed();
        this.call('DELETE', to, {}).catch(() => {});
        throw this.no(x);
      }
    } finally {
      await f.close();
    }
  }
  /** Give a file another name or folder, if it's still that version. */
  async move(old: Item, p: string) {
    const cut = p.lastIndexOf('/');
    return item(
      (
        await this.ask(
          'PATCH',
          `${this.files}/me/drive/items/${encodeURIComponent(old.id)}`,
          {
            json: {
              name: p.slice(cut + 1),
              parentReference: {id: await this.folder(p.slice(0, cut))},
            },
            only: old.tag,
          },
        )
      ).body,
    );
  }
  /**
   * Take a file away, into OneDrive's recycle bin, if it's still that version.
   * Never a folder, and never without knowing the version.
   */
  async remove(t: Item | null | undefined) {
    if (!t || t.folder || !t.tag) {
      throw new Error(
        "OneDrive didn't say which version is there, so nothing was removed.",
      );
    }
    await this.ask(
      'DELETE',
      `${this.files}/me/drive/items/${encodeURIComponent(t.id)}`,
      {only: t.tag},
    );
  }

  /** The id of a folder, made if it isn't there. */
  async folder(p: string): Promise<string> {
    try {
      return (await this.at(p)).id;
    } catch (e) {
      if (!(e instanceof Missing)) throw e;
    }
    const cut = p.lastIndexOf('/');
    if (cut === -1) throw new Missing(); // never at the top of your OneDrive
    const up = await this.folder(p.slice(0, cut));
    // another device made it just now
    try {
      await this.ask(
        'POST',
        `${this.files}/me/drive/items/${encodeURIComponent(up)}/children`,
        {
          json: {
            name: p.slice(cut + 1),
            folder: {},
            '@microsoft.graph.conflictBehavior': 'fail',
          },
        },
      );
    } catch (e) {
      if (!(e instanceof Changed)) throw e;
    }
    return (await this.at(p)).id;
  }

  // ---- asking

  // the pass goes to Microsoft only
  its(a?: string) {
    if (!a?.startsWith(`${this.files}/`)) {
      throw new Error(
        "OneDrive's answer pointed somewhere else, so the pane stopped.",
      );
    }
    return a;
  }
  there(a?: string | null) {
    if (
      !a ||
      !(
        a.startsWith('https://') ||
        (this.near && a.startsWith(`${this.files}/`))
      )
    ) {
      throw new Error("OneDrive didn't say where the file goes.");
    }
    return a;
  }
  async get(url: string) {
    return (await this.ask('GET', url)).body;
  }

  async ask(
    how: string,
    url: string,
    {json, body, type, only}: Extra & {json?: object} = {},
  ) {
    const left = this.hold - Date.now();
    if (left > 0) throw busy(Math.ceil(left / 1000));
    const p = await this.let();
    const what = {
      body: json ? JSON.stringify(json) : body,
      type: json ? 'application/json' : type,
      only,
    };
    let a = await this.call(how, url, {...what, pass: p});
    if (a.status === 401) {
      a = await this.call(how, url, {...what, pass: await this.let(p)});
    }
    if ([200, 201, 204, 302].includes(a.status)) return a;
    if (a.status === 409 || a.status === 412) throw new Changed();
    if (a.status === 410) throw new Over();
    throw this.no(a);
  }
  no(a: Answer) {
    if (a.status === 404) return new Missing();
    if (a.status === 429 || a.status === 503) {
      const s = /^\d{1,6}$/.test(a.wait ?? '') ? Number(a.wait) : 0;
      this.hold = Math.max(this.hold, Date.now() + 1000 * s);
      return busy(s);
    }
    if (a.status === 507) {
      return new Trouble('Your OneDrive is full, so nothing more can go up.');
    }
    if (a.status >= 500) {
      return new Trouble(
        `OneDrive has a problem of its own just now (${a.status}). It's tried again later.`,
        0,
      );
    }
    const {error: e} = a.body;
    return new Trouble(
      `OneDrive said no (${a.status}${typeof e === 'object' ? `, ${first(e.message, e.code)}` : ''}).`,
    );
  }
  async go(url: string, o: RequestInit) {
    try {
      return await this.fetch(url, {
        redirect: 'manual',
        cache: 'no-store',
        ...o,
      });
    } catch {
      throw offline();
    }
  }
  async call(
    how: string,
    url: string,
    {
      pass,
      body,
      type,
      only,
      range,
    }: Extra & {pass?: string | null; range?: string},
  ) {
    const h: Record<string, string> = {Accept: 'application/json'};
    if (pass) h['Authorization'] = `Bearer ${pass}`;
    if (only) h['If-Match'] = only;
    if (range) h['Content-Range'] = range;
    if (type) h['Content-Type'] = type;
    const r = await this.go(url, {
      method: how,
      headers: h,
      body: body ?? null,
      signal: AbortSignal.timeout(this.wait * (range ? 4 : 1)),
    });
    let text = '';
    try {
      text = await r.text();
    } catch {
      throw offline();
    }
    const a: Answer = {
      status: r.status,
      wait: r.headers.get('retry-after'),
      to: r.headers.get('location'),
      body: {},
    };
    if (text) {
      try {
        a.body = readOwn(text);
      } catch {
        if (a.status === 200) {
          throw new Trouble(
            'This Wi-Fi may need you to sign in to it first: something else answered for Microsoft.',
          );
        }
      }
    }
    return a;
  }
}
const busy = (s: number) =>
  new Trouble(
    `OneDrive asked the pane to wait${s ? ` ${s} seconds` : ''}. It's tried again after that.`,
    s,
  );
const OFFLINE =
  "Microsoft can't be reached. Check that this computer is online.";
const offline = () => new Trouble(OFFLINE);

export {Drive, SCHEME, BACK, AGAIN};
