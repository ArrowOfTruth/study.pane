// Keeps the courses' folder on this computer and in OneDrive the same, without
// OneDrive's own program (2026.12.27). The Android app does it by the same
// rules (Sync.kt), for the files it has. For each file it knows what both sides
// had the last time they were the same, so it can tell who changed it: only
// here, it goes up; only there, it comes down; both, you choose, and neither is
// touched until you have. Unlike the app it also takes away in OneDrive what
// was removed here, since this is where files are filed and renamed: into
// OneDrive's own recycle bin, and never many at once without asking.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// files at a time; how often one is tried; seconds to wait when OneDrive says
// so
const AT_ONCE = 4;
const TRIES = 3;
const LONGEST = 60;
// ms: how often every folder in OneDrive is read, changed or not
const ALL = 6 * 3_600_000;
// more files than this gone at once, on either side, wait for your word
const MANY = 25;
const ROOM = 2_000_000_000; // left free on the disk
const KEEP = 30 * 86_400_000; // how long a replaced file stays

/**
 * What to do, from the check values of the file here, in OneDrive, and the last
 * time both were the same (null: not there).
 */
function decide(here, base, there) {
  if (here === there) return here === null ? 'forget' : 'same';
  if (base === null) {
    return here === null ? 'down' : there === null ? 'up' : 'ask';
  }
  if (here === base) return there === null ? 'drop' : 'down';
  if (there === base) return here === null ? 'remove' : 'up';
  // changed on one side and gone from the other: the one that was changed stays
  return here === null ? 'down' : there === null ? 'up' : 'ask';
}

/**
 * What never syncs: half-written files, and what programs leave beside the ones
 * they have open.
 */
const passed = name =>
  /^~\$|\.tmp$|\.part$|^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(name);
/**
 * What this computer can't have as a name, or what would lead out of the
 * folder.
 */
const wrong = name =>
  !name ||
  // oxlint-disable-next-line eslint/no-control-regex -- Windows has no such names
  /[\\/:*?"<>|\u0000-\u001F]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(
    name,
  );

/**
 * OneDrive's own check value of a file (quickXorHash): each byte is mixed in 11
 * bits further round a ring of 160, then the length at the end.
 */
class Quick {
  constructor() {
    this.ring = Buffer.alloc(160);
    this.size = 0;
  }
  add(b) {
    const r = this.ring;
    let k = this.size % 160;
    for (const byte of b) {
      r[k] ^= byte;
      if (++k === 160) k = 0;
    }
    this.size += b.length;
    return this;
  }
  end() {
    const out = Buffer.alloc(20);
    for (let i = 0; i < 160; i++) {
      const bit = (i * 11) % 160;
      const v = this.ring[i] << (bit % 8);
      const at = bit >> 3;
      out[at] ^= v & 255;
      out[(at + 1) % 20] ^= v >> 8;
    }
    let n = BigInt(this.size);
    for (let i = 0; i < 8; i++, n >>= 8n) {
      out[12 + i] ^= Number(n & 255n);
    }
    return out.toString('base64');
  }
}
async function hash(file) {
  const q = new Quick();
  for await (const b of fs.createReadStream(file, {highWaterMark: 1 << 20})) {
    q.add(b);
  }
  return q.end();
}

/**
 * Do them all, a few at once. The first real trouble ends it, once those on
 * their way have ended.
 */
async function each(jobs, n = AT_ONCE) {
  let next = 0;
  let bad = null;
  const out = [];
  await Promise.all(
    Array.from({length: Math.min(n, jobs.length)}, async () => {
      while (!bad && next < jobs.length) {
        const i = next++;
        try {
          out[i] = await jobs[i]();
        } catch (e) {
          bad ||= e;
        }
      }
    }),
  );
  if (bad) throw bad;
  return out;
}

/** One line of what went wrong, for you. */
// wait: seconds before trying again, 0 when it isn't known, -1 when that won't
// help
class Trouble extends Error {
  constructor(s, wait = -1) {
    super(s);
    this.wait = wait;
  }
}
class Changed extends Error {
  constructor() {
    super('It changed in OneDrive meanwhile.');
  }
}
class Missing extends Error {
  constructor() {
    super("That isn't in your OneDrive.");
  }
}
class Over extends Error {
  constructor() {
    super("OneDrive's list of what changed is out of date.");
  }
}

/**
 * root: the courses' folder here. keep: a folder of this computer's own, for
 * what's known and the replaced files. drive: OneDrive (drive.js). where: the
 * folder there, from its top.
 *  its(path): whether this computer alone writes that file, so its own always
 *  counts. made(path): whether it's made again anyway, so the newer one counts.
 *  near: another folder on this computer that may already have the files (the
 *  one OneDrive's own program keeps). It's only read, and a file from it counts
 *  only if it's exactly OneDrive's. first: this folder is being filled for the
 *  first time. A file that isn't here then comes down, whatever was known of
 *  it: it never counts as removed. kept(path): whether it's to be on this
 *  computer. One that isn't stays in OneDrive only: it isn't fetched, and its
 *  not being here never takes it away there. held(path): whether it's open and
 *  being written on, so it's left for the next time. tell(what it's doing).
 *  now(): the time.
 */
class Cloud {
  constructor({
    root,
    keep,
    drive,
    where,
    its = () => false,
    made = () => false,
    held = () => false,
    tell = () => {},
    near = null,
    first = false,
    kept = () => true,
    now = Date.now,
    written = async () => true,
  }) {
    Object.assign(this, {
      root,
      keep,
      drive,
      where,
      its,
      made,
      held,
      tell,
      near,
      first,
      kept,
      now,
      written,
    });
    this.stopped = false;
    this.began = now();
    this.at = path.join(keep, 'onedrive.json');
    let s = {};
    try {
      s = JSON.parse(fs.readFileSync(this.at, 'utf8'));
    } catch {
      /*
       * the first time, or lost: that loses nothing, since a file that's the
       * same on both sides is simply known again
       */
    }
    this.state = s.root === root && s.where === where ? s : {root, where};
    for (const k of ['files', 'folders', 'asks']) {
      this.state[k] ||= {};
    }
  }
  /**
   * The same files are in another folder now, these ones: what both sides had is
   * known there too, so what's written there since goes up without asking.
   */
  movedTo(root, paths) {
    const files = {};
    for (const p of paths) {
      const b = this.base(p);
      if (b !== null) files[p] = {b};
    }
    whole(this.at, JSON.stringify({root, where: this.where, files}));
  }
  write() {
    whole(this.at, JSON.stringify(this.state));
    this.dirty = false;
  }
  soon() {
    this.dirty = true;
    if (this.now() - (this.wrote || 0) > 3000) {
      this.wrote = this.now();
      this.write();
    }
  }
  file(p) {
    return path.join(this.root, ...p.split('/'));
  }
  entry(p) {
    return (this.state.files[p] ||= {});
  }
  base(p) {
    return this.state.files[p]?.b ?? null;
  }
  stop() {
    this.stopped = true;
  }

  /**
   * Make both sides the same, as far as it can. Gives { asks, many, waits,
   * failed }.
   */
  async run(all = false) {
    this.stopped = false;
    this.failed = [];
    this.waits = [];
    this.came = 0;
    this.went = 0;
    for (let n = 0; n < 4; n++) {
      if (!(await this.pass(all && !n))) {
        this.tidy();
        this.tell('');
        return {
          asks: this.state.asks,
          many: this.state.many || null,
          waits: this.waits,
          failed: this.failed,
          came: this.came,
          went: this.went,
        };
      }
    }
    throw new Trouble(
      "Your OneDrive kept changing meanwhile. It's tried again soon.",
      0,
    );
  }

  /** One time through. Whether it should go again right away. */
  async pass(all) {
    this.again = false;
    this.failed = [];
    this.waits = [];
    this.tell('Looking through your OneDrive.');
    if (!fs.existsSync(this.root)) {
      throw new Trouble(
        `The courses' folder isn't there: ${this.root}. Nothing was changed.`,
      );
    }
    const every = all || Math.abs(this.now() - (this.state.full || 0)) > ALL;
    const there = await this.look(every);
    if (!there.size) {
      throw new Trouble(
        `There was nothing in ${this.where} in your OneDrive, so nothing was changed.`,
      );
    }
    const here = this.list();
    if (this.first) {
      for (const [p, f] of Object.entries(this.state.files)) {
        if (!here.has(p)) delete f.b;
      }
    }
    if (!here.size && Object.values(this.state.files).some(f => f.b)) {
      throw new Trouble(
        `There's nothing in ${this.root} anymore, so nothing was changed in OneDrive.`,
      );
    }
    if (every) this.state.full = this.now();
    const paths = [
      ...new Set([
        ...there.keys(),
        ...here.keys(),
        ...Object.keys(this.state.files),
      ]),
    ].toSorted();
    const todo = {up: [], down: [], drop: [], remove: []};
    const asks = {};
    const was = {};
    const off = [];
    this.off = {};
    let size = 0;
    for (const p of paths) {
      if (this.stopped) throw stopped();
      const t = there.get(p);
      if (t && !t.hash) {
        this.failed.push(`${p} (OneDrive gave no check value)`);
        continue;
      }
      let h;
      // a program has it for itself just now
      try {
        h = here.has(p) ? await this.hash(p, here.get(p)) : null;
      } catch {
        this.waits.push(p);
        continue;
      }
      was[p] = h;
      const b = this.base(p);
      const th = t ? t.hash : null;
      if (t && !this.kept(p)) {
        this.off[p] = {id: t.id, size: t.size, hash: th};
        if (h === null) {
          delete this.state.files[p];
          continue;
        }
        // both have the very same: this one can go. One that was changed here
        // goes up first, or asks
        if (h === th) {
          this.entry(p).b = h;
          off.push(p);
          continue;
        }
      }
      let a = decide(h, b, th);
      if (h !== null && a !== 'same' && this.held(p)) {
        this.waits.push(p);
        continue;
      }
      if (a === 'ask' && this.its(p)) {
        a = 'up';
      } else if (a === 'ask' && this.made(p)) {
        a = here.get(p).mtimeMs >= t.time ? 'up' : 'down';
      } else if (a === 'ask') {
        const q = this.state.asks[p];
        const same = q && q.here === h && q.there === th;
        const pick = same ? q.pick : '';
        // nothing is touched
        if (!pick) {
          asks[p] = {
            here: h,
            there: th,
            mine: here.get(p).mtimeMs,
            theirs: t.time,
            by: t.by || '',
          };
          continue;
        }
        asks[p] = q;
        if (pick === 'mine') {
          a = 'up';
        } else if (pick === 'theirs') {
          a = 'down';
        } else {
          if (!this.aside(p, h)) {
            this.again = true;
            continue;
          }
          was[p] = null;
          a = 'down';
          this.again = true;
        }
      }
      if (a === 'same') {
        if (b !== h) this.entry(p).b = h;
      } else if (a === 'forget') {
        delete this.state.files[p];
      } else {
        todo[a].push(p);
        if (a === 'down') size += t.size;
      }
    }
    this.state.asks = asks;
    this.renamed(todo, was, there);
    // a folder that was emptied by mistake, here or there, never empties the
    // other side by itself
    for (const k of ['remove', 'drop']) {
      const its = todo[k].filter(p => !this.gone?.has(p));
      const same =
        this.state.many &&
        this.state.many.which === k &&
        this.state.many.files.length === its.length &&
        this.state.many.files.every((p, i) => p === its[i]);
      if (its.length <= MANY || (same && this.state.many.pick === 'yes')) {
        continue;
      }
      if (same && this.state.many.pick === 'no') {
        // bring them back
        for (const p of its) {
          const e = this.entry(p);
          delete e.b;
        }
        this.again = true;
      }
      this.state.many =
        same && this.state.many.pick === 'no'
          ? null
          : same
            ? this.state.many
            : {which: k, files: its};
      todo[k] = [];
    }
    if (
      this.state.many &&
      !todo[this.state.many.which].length &&
      this.state.many.files.every(
        p =>
          decide(was[p] ?? null, this.base(p), there.get(p)?.hash ?? null) !==
          this.state.many.which,
      )
    ) {
      this.state.many = null;
    }
    this.write();

    for (let i = 0; i < todo.up.length; i++) {
      this.tell(`Uploading: ${i + 1} of ${todo.up.length}.`);
      await this.send(todo.up[i], there.get(todo.up[i]));
      this.soon();
    }
    for (const p of todo.remove) {
      await this.remove(p, there.get(p));
      this.soon();
    }
    for (const p of todo.drop) {
      this.drop(p, was[p]);
      this.soon();
    }
    if (size) {
      const free = this.free();
      if (free < size + ROOM) {
        throw new Trouble(
          `There isn't enough free space for ${mb(size)} from OneDrive.`,
        );
      }
      let got = 0;
      this.share = 0;
      try {
        await each(
          todo.down.map(p => async () => {
            if (this.stopped) throw stopped();
            await this.fetch(p, there.get(p), was[p]);
            this.share = (got += there.get(p).size) / size;
            this.tell(
              `${mb(got)} of ${mb(size)}. ${this.first ? 'The pane opens by itself once every file is here' : "Every file is compared with OneDrive's own. You can go on using the pane"}`,
            );
            this.soon();
          }),
        );
      } finally {
        this.share = null;
      }
    } else {
      for (const p of todo.down) {
        await this.fetch(p, there.get(p), was[p]);
      }
    }
    for (const p of off) {
      if (!this.held(p) && (await this.still(p, was[p]))) {
        fs.rmSync(this.file(p));
        delete this.state.files[p];
      }
    }
    if (this.state.many?.pick === 'yes') this.state.many = null;
    this.write();
    if (this.failed.length) {
      throw new Trouble(
        `${this.failed.length} ${this.failed.length === 1 ? 'file' : 'files'} couldn't be synced: ${this.failed.slice(0, 5).join(', ')}${this.failed.length > 5 ? ', and more' : ''}`,
        0,
      );
    }
    return this.again;
  }
  free() {
    const s = fs.statfsSync(this.root);
    return s.bavail * s.bsize;
  }

  /**
   * A file renamed or moved here is moved in OneDrive too, instead of going up
   * again: it's the same file there, with its older versions.
   */
  renamed(todo, was, there) {
    this.moves = new Map();
    const gone = new Map();
    for (const p of todo.remove) {
      const h = there.get(p).hash;
      gone.set(h, [...(gone.get(h) || []), p]);
    }
    for (const p of todo.up) {
      const from = !there.has(p) && gone.get(was[p])?.shift();
      if (from) {
        this.moves.set(p, from);
      }
    }
    const taken = new Set(this.moves.values());
    this.gone = taken;
    todo.remove = todo.remove.filter(p => !taken.has(p));
  }

  /**
   * Every file here, by its place: { "kite.101/product/...": its size and time
   * }.
   */
  list() {
    const all = new Map();
    const look = at => {
      for (const d of fs.readdirSync(path.join(this.root, ...at), {
        withFileTypes: true,
      })) {
        if (passed(d.name)) continue;
        const p = [...at, d.name];
        if (d.isDirectory()) {
          if (d.name !== '.git') look(p);
        } else if (d.isFile()) {
          try {
            all.set(p.join('/'), fs.statSync(path.join(this.root, ...p)));
          } catch (e) {
            if (e.code !== 'ENOENT') throw e;
          }
        }
      }
    };
    look([]);
    return all;
  }

  /**
   * A file's check value, worked out again only when its size or time changed.
   */
  async hash(p, s) {
    const f = this.state.files[p];
    if (f && f.h && f.s === s.size && f.t === s.mtimeMs) return f.h;
    const h = await hash(this.file(p));
    const now = fs.statSync(this.file(p));
    if (now.size !== s.size || now.mtimeMs !== s.mtimeMs) {
      throw new Error('it was written meanwhile');
    }
    Object.assign(this.entry(p), {h, s: s.size, t: s.mtimeMs});
    return h;
  }
  known(p, h) {
    const s = fs.statSync(this.file(p));
    this.state.files[p] = {b: h, h, s: s.size, t: s.mtimeMs};
  }

  /** Whether a file here is still what it was when this began. */
  async still(p, was) {
    const f = this.file(p);
    if (this.held(p)) return false;
    if (was === null) return !fs.existsSync(f);
    try {
      return (await hash(f)) === was;
    } catch {
      return false;
    }
  }
  part() {
    const d = path.join(this.keep, 'parts');
    fs.mkdirSync(d, {recursive: true});
    return path.join(d, `${crypto.randomUUID()}.part`);
  }

  /**
   * Download one file beside, check it, and only then put it in place, as long
   * as nothing was written here since.
   */
  async fetch(p, t, was) {
    const part = this.part();
    const up = this.file(p);
    let why = '';
    try {
      for (let n = 0; n < TRIES; n++) {
        const now = n ? await this.patient(() => this.drive.item(t.id)) : t;
        try {
          if (n || !(await this.beside(p, now, part))) {
            await this.patient(() =>
              this.drive.download(now.id, part, () => this.stopped),
            );
          }
        } catch (e) {
          if (e instanceof Trouble || this.stopped) throw e;
          if (e instanceof Missing) {
            this.again = true;
            return;
          }
          why = e.message;
          continue;
        }
        if (
          fs.statSync(part).size !== now.size ||
          (await hash(part)) !== now.hash
        ) {
          why = 'came through damaged';
          continue;
        }
        if (!(await this.still(p, was))) {
          this.again = !this.held(p);
          if (this.held(p)) this.waits.push(p);
          return;
        }
        await this.older(p, up);
        fs.mkdirSync(path.dirname(up), {recursive: true});
        fs.utimesSync(part, new Date(), new Date(now.time || this.now()));
        put(part, up);
        this.known(p, now.hash);
        delete this.state.asks[p];
        this.came++;
        // how long it was on its way
        if (was !== null || t.time > this.began) {
          this.late = {
            path: p,
            ms: Math.max(0, this.now() - t.time),
            at: this.now(),
          };
        }
        return;
      }
      this.failed.push(`${p} (${why})`);
    } catch (e) {
      if (e instanceof Missing) {
        this.again = true;
        return;
      }
      if (!busy(e)) throw e;
      this.waits.push(p); // a program has it open: the next time
    } finally {
      fs.rmSync(part, {force: true});
    }
  }

  /**
   * Copy a file from the folder nearby, if it's there and has the right size.
   * Its check value is looked at after that, as for one that came down. One
   * that's only in the cloud isn't fetched for it.
   */
  async beside(p, t, part) {
    if (!this.near) return false;
    try {
      const f = path.join(this.near, ...p.split('/'));
      const s = fs.statSync(f);
      if (!s.isFile() || s.size !== t.size || (s.size > 4096 && !s.blocks)) {
        return false;
      }
      await fs.promises.copyFile(f, part);
      return (await hash(part)) === t.hash;
    } catch {
      return false;
    }
  }

  /**
   * Take one file up. OneDrive refuses it if its own changed since it was
   * looked at, and then the next time through sorts it out.
   */
  async send(p, t) {
    const part = this.part();
    const f = this.file(p);
    try {
      fs.copyFileSync(f, part); // it may be written on meanwhile
      const h = await hash(part);
      const size = fs.statSync(part).size;
      if (t && this.state.asks[p]) await this.theirs(p, t);
      const from = this.moves.get(p);
      const old = from && this.seen.get(from);
      let now;
      if (old && old.hash === h) {
        now = await this.patient(() =>
          this.drive.move(old, `${this.where}/${p}`),
        );
        delete this.state.files[from];
        this.reread(from);
      } else {
        now = await this.patient(() =>
          this.drive.upload(
            `${this.where}/${p}`,
            t || null,
            part,
            size,
            fs.statSync(f).mtimeMs,
            () => this.stopped,
          ),
        );
      }
      if (now.hash !== h) {
        this.failed.push(`${p} (came through damaged)`);
        return;
      }
      this.entry(p).b = h;
      delete this.state.asks[p];
      this.reread(p); // what was seen there is the version before this one
      this.went++;
    } catch (e) {
      if (e instanceof Changed || e instanceof Missing || e.code === 'ENOENT') {
        this.again = true;
        this.reread(p);
      } else if (busy(e)) {
        this.waits.push(p);
      } else {
        throw e;
      }
    } finally {
      fs.rmSync(part, {force: true});
    }
  }

  /**
   * Take one away in OneDrive, into its recycle bin, if it's still that
   * version.
   */
  async remove(p, t) {
    if (fs.existsSync(this.file(p))) {
      this.again = true;
      return;
    }
    try {
      await this.patient(() => this.drive.remove(t));
      delete this.state.files[p];
      this.reread(p);
      this.went++;
    } catch (e) {
      if (!(e instanceof Changed || e instanceof Missing)) throw e;
      this.again = true;
      this.reread(p);
    }
  }
  /** Take one away here. A copy of it stays for a while. */
  drop(p, was) {
    const f = this.file(p);
    if (this.held(p)) {
      this.waits.push(p);
      return;
    }
    try {
      const s = fs.statSync(f);
      const k = this.state.files[p];
      if (!k || k.h !== was || k.s !== s.size || k.t !== s.mtimeMs) {
        this.again = true;
        return;
      }
      const to = this.olderPlace(p);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      put(f, to);
      delete this.state.files[p];
      this.came++;
      // a folder with something in it stays
      for (
        let d = path.dirname(f);
        d !== this.root && d.startsWith(this.root);
        d = path.dirname(d)
      ) {
        try {
          fs.rmdirSync(d);
        } catch {
          break;
        }
      }
    } catch (e) {
      if (e.code === 'ENOENT') {
        this.again = true;
      } else if (busy(e)) {
        this.waits.push(p);
      } else {
        throw e;
      }
    }
  }

  /**
   * Fetch one that's only in OneDrive, to open it now. to: a folder of this
   * computer's own. The same one isn't fetched twice.
   */
  async lend(p, to) {
    const t = this.off?.[p] || this.seen?.get(p);
    if (!t) throw new Trouble("That file isn't in your OneDrive.");
    const f = path.join(
      to,
      t.hash.replaceAll(/[^A-Za-z0-9]/g, '_'),
      path.basename(p),
    );
    if (fs.existsSync(f)) return f;
    const part = this.part();
    try {
      await this.patient(() =>
        this.drive.download(t.id, part, () => this.stopped),
      );
      if (fs.statSync(part).size !== t.size || (await hash(part)) !== t.hash) {
        throw new Trouble(
          'That file changed in OneDrive, or came through damaged. Try again in a moment.',
        );
      }
      fs.mkdirSync(path.dirname(f), {recursive: true});
      put(part, f);
      return f;
    } finally {
      fs.rmSync(part, {force: true});
    }
  }

  // ---- the older copies

  olderPlace(p, side = '') {
    return path.join(
      this.keep,
      'older',
      `${day(this.now())}${side}`,
      ...p.split('/'),
    );
  }
  /**
   * A file here is about to be replaced: a copy stays. Not of what's made again
   * anyway, and not of an empty wksht.
   */
  async older(p, f) {
    if (
      !fs.existsSync(f) ||
      this.made(p) ||
      this.its(p) ||
      !(await this.written(f))
    ) {
      return;
    }
    const to = this.olderPlace(p);
    fs.mkdirSync(path.dirname(to), {recursive: true});
    fs.copyFileSync(f, to);
  }
  /** The same for OneDrive's, when you chose this computer's. */
  async theirs(p, t) {
    const to = this.olderPlace(p, '.onedrive');
    fs.mkdirSync(path.dirname(to), {recursive: true});
    await this.patient(() => this.drive.download(t.id, to, () => this.stopped));
    if ((await hash(to)) !== t.hash) {
      fs.rmSync(to);
      throw new Changed();
    }
  }
  /** [{ at, path, file, from }] the newest first. */
  copies() {
    const out = [];
    const top = path.join(this.keep, 'older');
    const look = (d, at, from, rel) => {
      for (const x of fs.readdirSync(d, {withFileTypes: true})) {
        const p = [...rel, x.name];
        if (x.isDirectory()) {
          look(path.join(d, x.name), at, from, p);
        } else {
          out.push({at, from, path: p.join('/'), file: path.join(d, x.name)});
        }
      }
    };
    try {
      for (const d of fs.readdirSync(top)) {
        look(
          path.join(top, d),
          dayOf(d),
          d.endsWith('.onedrive') ? 'onedrive' : 'here',
          [],
        );
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    return out.toSorted((a, b) => b.at - a.at || (a.path < b.path ? -1 : 1));
  }
  tidy() {
    const top = path.join(this.keep, 'older');
    let all = [];
    try {
      all = fs.readdirSync(top);
    } catch {
      return;
    }
    for (const d of all) {
      if (dayOf(d) < this.now() - KEEP) {
        fs.rmSync(path.join(top, d), {recursive: true, force: true});
      }
    }
  }

  // ---- your choices

  /**
   * mine, theirs, or both. It counts only for the two versions you were asked
   * about: false when one has changed since.
   */
  choose(p, pick, here, there) {
    const q = this.state.asks[p];
    if (!q || q.here !== here || q.there !== there) return false;
    q.pick = pick;
    this.write();
    return true;
  }
  /**
   * Many files gone at once: 'yes', take them away on the other side too, or
   * 'no', bring them back.
   */
  chooseMany(pick) {
    if (!this.state.many) return false;
    this.state.many.pick = pick;
    this.write();
    return true;
  }
  /** Keep both: the one from here gets a name of its own beside it. */
  aside(p, was) {
    const f = this.file(p);
    const k = this.state.files[p];
    const s = fs.statSync(f);
    if (k.h !== was || k.s !== s.size || k.t !== s.mtimeMs) return false;
    fs.renameSync(f, beside(f));
    delete this.state.asks[p];
    return true;
  }

  // ---- what's in OneDrive

  reread(p) {
    delete this.state.folders[
      p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
    ];
  }

  /**
   * Every file there, by its place. OneDrive says which folders something
   * changed in since the last time, and only those are read again.
   */
  async look(every) {
    const all = new Map();
    this.seen = all;
    const s = this.state;
    const changed = new Set();
    let next = null;
    if (!every && s.mark && s.folders['']) {
      try {
        next = await this.patient(() => this.drive.since(s.mark, changed));
      } catch (e) {
        if (!(e instanceof Over)) throw e;
      }
    }
    const old = next === null ? {} : s.folders;
    const seen = {};
    // before looking, so what changes meanwhile is seen the next time
    if (next === null) {
      next = await this.patient(() => this.drive.since('', new Set()));
    }
    let look = [['', old['']?.id || (await this.top())]];
    while (look.length) {
      const found = await each(
        look.map(([at, id]) => async () => {
          if (this.stopped) throw stopped();
          const had = old[at];
          if (
            had &&
            had.id === id &&
            !changed.has(id) &&
            !had.in.some(x => changed.has(x.id))
          ) {
            return had.in;
          }
          try {
            return await this.patient(() => this.drive.list(id));
          } catch (e) {
            if (e instanceof Missing) {
              throw new Trouble(
                `A folder in your OneDrive went away meanwhile, so nothing was changed: ${at}`,
                0,
              );
            }
            throw e;
          }
        }),
      );
      const deeper = [];
      for (const [i, [at, id]] of look.entries()) {
        seen[at] = {id, in: found[i]};
        const names = new Set();
        for (const x of found[i]) {
          if (passed(x.name)) continue;
          if (wrong(x.name) || names.has(x.name.toLowerCase())) {
            throw new Trouble(
              `OneDrive has a file with a name this computer can't use, so nothing was changed: ${at}/${x.name}`,
            );
          }
          names.add(x.name.toLowerCase());
          const p = at ? `${at}/${x.name}` : x.name;
          if (x.folder) {
            if (x.name !== '.git') deeper.push([p, x.id]); // as in list()
          } else if (x.file) {
            all.set(p, x);
          }
        }
      }
      look = deeper;
    }
    s.folders = seen;
    s.mark = next;
    return all;
  }
  async top() {
    try {
      return (await this.patient(() => this.drive.at(this.where))).id;
    } catch (e) {
      if (e instanceof Missing) {
        throw new Trouble(
          `There's no folder ${this.where} in your OneDrive, so nothing was changed.`,
        );
      }
      throw e;
    }
  }

  /**
   * Ask OneDrive, and wait when it says to: as long as it says, or longer each
   * time.
   */
  async patient(ask) {
    for (let n = 1; ; n++) {
      if (this.stopped) throw stopped();
      try {
        return await ask();
      } catch (e) {
        if (
          !(e instanceof Trouble) ||
          e.wait < 0 ||
          e.wait > LONGEST ||
          n === TRIES
        ) {
          throw e;
        }
        for (
          let i = 0;
          i < (e.wait > 0 ? e.wait : 2 << n) * 4 && !this.stopped;
          i++
        ) {
          await new Promise(resolve => {
            setTimeout(resolve, this.quick ? 0 : 250);
          });
        }
      }
    }
  }
}
const stopped = () =>
  new Trouble('Syncing was stopped, and carries on the next time.', -1);
const busy = e => ['EBUSY', 'EPERM', 'EACCES'].includes(e.code);
const mb = n =>
  n < 1e6
    ? `${Math.max(1, Math.round(n / 1000))} KB`
    : n < 1e9
      ? `${Math.round(n / 1e6)} MB`
      : `${(n / 1e9).toFixed(1)} GB`;
function beside(f) {
  const e = path.extname(f);
  const two = f.endsWith('.wksht.pdf')
    ? '.wksht.pdf'
    : f.endsWith('.notes.pdf')
      ? '.notes.pdf'
      : e;
  for (let n = 2; ; n++) {
    const to = `${f.slice(0, -two.length)}.copy.${n}${two}`;
    if (!fs.existsSync(to)) return to;
  }
}
/**
 * When something was replaced, as the name of its folder, and back: "2027.01.28
 * 14.32.05.123", in this computer's own time. One that isn't such a name is
 * never old enough to go.
 */
const two = (n, w = 2) => String(n).padStart(w, '0');
const day = t => {
  const d = new Date(t);
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
};
const dayOf = s => {
  const m = /^(\d{4})\.(\d\d)\.(\d\d) (\d\d)\.(\d\d)\.(\d\d)\.(\d{3})/.exec(s);
  return m
    ? Number(
        new Date(
          Number(m[1]),
          m[2] - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6]),
          Number(m[7]),
        ),
      )
    : Infinity;
};
/** Move a file into place, from another disk too. */
function put(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    const t = `${to}.tmp`;
    fs.copyFileSync(from, t);
    fs.renameSync(t, to);
    fs.rmSync(from);
  }
}
function whole(f, text) {
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(`${f}.tmp`, text);
  fs.renameSync(`${f}.tmp`, f);
}

export {
  Cloud,
  beside,
  day,
  dayOf,
  decide,
  hash,
  Quick,
  passed,
  wrong,
  Trouble,
  Changed,
  Missing,
  Over,
  mb,
  MANY,
};
