// Keeps the courses' folder on this computer and in OneDrive the same, without
// OneDrive's own program (2026.12.27). The Android app does it by the same
// rules (Sync.kt), for the files it has. For each file it knows what both sides
// had the last time they were the same, so it can tell who changed it: only
// here, it goes up; only there, it comes down; both, you choose, and neither is
// touched until you have. Unlike the app it also takes away in OneDrive what
// was removed here, since this is where files are filed and renamed: into
// OneDrive's own recycle bin. However many went, it's taken as meant, but never
// when the courses' folder, or every course in it, is gone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {codeOf, readOwn, sure, wordsOf} from '../../shared/rules/sure.ts';
import {isLog} from '../device.log.ts';
import {
  OURS,
  clear,
  clearIn,
  into,
  moved,
  named,
  ready,
  settle,
  settled,
  through,
  whole,
} from '../whole.ts';
import type {Drive} from './onedrive.ts';

/** A file or a folder in OneDrive. tag: which version. time: in ms. */
export interface Item {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly tag: string;
  readonly folder: boolean;
  readonly file: boolean;
  readonly hash: string;
  readonly time: number;
  /** Which device it's from, where that's known. */
  readonly by?: string;
}
/**
 * What's known of a file. b: its check value when both sides were last the
 * same. h: the one it had here, when it had this size (s) and time (t).
 */
interface Known {
  b?: string;
  h?: string;
  s?: number;
  t?: number;
}
export type Choice = 'mine' | 'theirs' | 'both';
/** A file that changed on both sides, and what you chose for it. */
export interface Ask {
  readonly here: string;
  readonly there: string;
  readonly mine: number;
  readonly theirs: number;
  readonly by: string;
  pick?: Choice;
}
/** What's kept between two times. mark: OneDrive's own, for what's changed. */
interface State {
  readonly root: string;
  readonly where: string;
  files: Record<string, Known>;
  folders: Record<string, {readonly id: string; readonly in: Item[]}>;
  asks: Record<string, Ask>;
  full?: number;
  mark?: string;
}
/** What's to be done, and for which files. */
type Todo = Record<'up' | 'down' | 'drop' | 'remove', string[]>;
/**
 * Of one of its own files, the one here, or the text to have in it, from that
 * and another version of it. Null when nobody can tell.
 */
type Weigh = (
  p: string,
  here: Uint8Array,
  other: Uint8Array,
) => 'here' | {readonly text: string} | null;
/** What may differ from one use to another. The comment at Cloud says more. */
export interface Rules {
  readonly its: (p: string) => boolean;
  readonly weigh: Weigh | null;
  readonly made: (p: string) => boolean;
  readonly held: (p: string) => boolean;
  readonly kept: (p: string) => boolean;
  readonly written: (file: string) => Promise<boolean> | boolean;
}
/** A replaced file, and when: from OneDrive, or from here. */
export interface Copy {
  readonly at: number;
  readonly from: 'onedrive' | 'here';
  readonly path: string;
  readonly file: string;
}
/** What Cloud asks of OneDrive. */
type Asked = Pick<
  Drive,
  'at' | 'download' | 'item' | 'list' | 'move' | 'remove' | 'since' | 'upload'
>;
interface About extends Partial<Rules> {
  readonly root: string;
  readonly keep: string;
  readonly drive: Asked;
  readonly where: string;
  readonly tell?: (doing: string) => void;
  readonly near?: string | null;
  readonly first?: boolean;
  readonly now?: () => number;
}

// files at a time; how often one is tried; seconds to wait when OneDrive says
// so
const AT_ONCE = 4;
const TRIES = 3;
const SIDE = '.onedrive'; // of a copy of what was there
const LONGEST = 60;
// ms: how often every folder in OneDrive is read, changed or not
const ALL = 6 * 3_600_000;
const ROOM = 2_000_000_000; // left free on the disk
const KEEP = 30 * 86_400_000; // how long a replaced file stays
// ms: a disk can give two writes this close together the same time
const TICK = 3000;
const SMALL = 4_000_000; // bytes: read in one go, so nothing comes in between

/**
 * What to do, from the check values of the file here, in OneDrive, and the last
 * time both were the same (null: not there). own: only this computer writes it,
 * so the one here counts, whatever became of OneDrive's. But one that was never
 * the same as OneDrive's can be a new one with next to nothing in it.
 */
function decide(
  here: string | null,
  base: string | null,
  there: string | null,
  own: boolean,
): 'forget' | 'same' | 'ask' | keyof Todo {
  if (here === there) return here === null ? 'forget' : 'same';
  if (base === null) {
    return here === null ? 'down' : there === null ? 'up' : 'ask';
  }
  if (own && here !== null) return 'up';
  if (here === base) return there === null ? 'drop' : 'down';
  if (there === base) return here === null ? 'remove' : 'up';
  // changed on one side and gone from the other: the one that was changed stays
  return here === null ? 'down' : there === null ? 'up' : 'ask';
}

/**
 * What never syncs: half-written files, and what programs leave beside the ones
 * they have open.
 */
const passed = (name: string) =>
  /^~\$|\.tmp$|\.part$|^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(name);
/**
 * What this computer can't have as a name, or what would lead out of the
 * folder.
 */
const wrong = (name: string) =>
  !name ||
  // oxlint-disable-next-line eslint/no-control-regex -- Windows has no such names
  /[\\/:*?"<>|\u0000-\u001F]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(
    name,
  );

/** Whether this is what makes a folder a course. */
const isCourse = (p: string) => /^[^/]+\/agent\/course\/course\.json$/.test(p);

/**
 * OneDrive's own check value of a file (quickXorHash): each byte is mixed in 11
 * bits further round a ring of 160, then the length at the end.
 */
class Quick {
  readonly ring = Buffer.alloc(160);
  size = 0;

  add(b: Uint8Array) {
    const r = this.ring;
    let k = this.size % 160;
    for (const byte of b) {
      r[k] = (r[k] ?? 0) ^ byte;
      if (++k === 160) k = 0;
    }
    this.size += b.length;
    return this;
  }
  end() {
    const out = Buffer.alloc(20);
    const mix = (at: number, v: number) => {
      out.writeUInt8(out.readUInt8(at) ^ v, at);
    };
    for (let i = 0; i < 160; i++) {
      const bit = (i * 11) % 160;
      const v = this.ring.readUInt8(i) << (bit % 8);
      const at = bit >> 3;
      mix(at, v & 255);
      mix((at + 1) % 20, v >> 8);
    }
    let n = BigInt(this.size);
    for (let i = 0; i < 8; i++, n >>= 8n) {
      mix(12 + i, Number(n & 255n));
    }
    return out.toString('base64');
  }
}
async function hash(file: string) {
  const q = new Quick();
  const read: AsyncIterable<Buffer> = fs.createReadStream(file, {
    highWaterMark: 1 << 20,
  });
  for await (const b of read) q.add(b);
  return q.end();
}
/**
 * The same, of one that's out of its place. A small one is read in one go, so
 * nothing else of the pane's runs meanwhile, and finds a second copy there.
 */
const hashNow = async (file: string) =>
  fs.statSync(file).size > SMALL
    ? hash(file)
    : new Quick().add(fs.readFileSync(file)).end();

/**
 * Do them all, a few at once. The first real trouble ends it, once those on
 * their way have ended.
 */
async function each<T>(jobs: ReadonlyArray<() => Promise<T>>, n = AT_ONCE) {
  let next = 0;
  const bad: unknown[] = [];
  const out: T[] = [];
  await Promise.all(
    Array.from({length: Math.min(n, jobs.length)}, async () => {
      while (!bad.length && next < jobs.length) {
        const i = next++;
        try {
          out[i] = await sure(jobs[i])();
        } catch (e) {
          bad.push(e);
        }
      }
    }),
  );
  if (bad.length) throw bad[0];
  return out;
}

/** One line of what went wrong, for you. */
// wait: seconds before trying again, 0 when it isn't known, -1 when that won't
// help
class Trouble extends Error {
  readonly wait: number;
  constructor(s: string, wait = -1) {
    super(s);
    this.wait = wait;
  }
}
/** One file that OneDrive says nothing more of. The others can still come. */
class Quiet extends Trouble {}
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
/** A file was written while it was read. was: the check value of what was read. */
class Written extends Error {
  readonly was: string;
  constructor(was: string) {
    super('it was written meanwhile');
    this.was = was;
  }
}
class Over extends Error {
  constructor() {
    super("OneDrive's list of what changed is out of date.");
  }
}

/**
 * root: the courses' folder here. keep: a folder of this computer's own, for
 * what's known and the replaced files. drive: OneDrive (onedrive.ts). where: the
 * folder there, from its top.
 *  its(path): whether this computer alone writes that file, so the one here
 *  counts (decide). weigh: for when OneDrive has another one of those than the
 *  last that both had (meets). made(path): whether it's made again anyway, so the newer one counts.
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
  readonly root: string;
  readonly keep: string;
  readonly drive: Asked;
  readonly where: string;
  readonly its: Rules['its'];
  readonly weigh: Rules['weigh'];
  readonly made: Rules['made'];
  readonly held: Rules['held'];
  readonly kept: Rules['kept'];
  readonly written: Rules['written'];
  readonly tell: (doing: string) => void;
  readonly near: string | null;
  readonly first: boolean;
  readonly now: () => number;
  readonly began: number;
  /** The file for what's known, and what that is. */
  readonly at: string;
  readonly state: State;
  stopped = false;
  dirty = false;
  wrote = 0;
  /** The last one put in its place whose name the disk may not have yet, or ''. */
  placed = '';
  /** Whether what went up, or away, may have names here that the disk hasn't. */
  isNamed = true;
  /** Of its own, what was compared with OneDrive's: only that goes over it. */
  met = new Map<string, string>();
  /** The last copy that was kept of OneDrive's version of each. */
  readonly kepts = new Map<string, string>();
  /** Whether to go again right away. */
  again = false;
  failed: string[] = [];
  waits: string[] = [];
  /** How many files came, and went. */
  came = 0;
  went = 0;
  /** How much of what's coming is here, 0 to 1, or null. */
  share: number | null = null;
  /** The file that came last, and how long it was on its way. */
  late: {path: string; ms: number; at: number} | null = null;
  /** What's only in OneDrive, since it isn't wanted here. */
  off: Record<string, Pick<Item, 'hash' | 'id' | 'size'>> = {};
  /** Everything that was seen there. */
  seen: ReadonlyMap<string, Item> = new Map();
  /** What was renamed here: the new place, and the one before. */
  moves = new Map<string, string>();
  /** The files that OneDrive went quiet on. The next time they come last. */
  readonly last = new Set<string>();
  /** What was said for each in this time through, and how many in a row. */
  quiet: Quiet[] = [];
  row = 0;
  /** For tests: don't wait. */
  quick = false;

  constructor({
    root,
    keep,
    drive,
    where,
    its = () => false,
    weigh = null,
    made = () => false,
    held = () => false,
    tell = () => {},
    near = null,
    first = false,
    kept = () => true,
    now = Date.now,
    written = () => true,
  }: About) {
    this.root = root;
    this.keep = keep;
    this.drive = drive;
    this.where = where;
    this.its = its;
    this.weigh = weigh;
    this.made = made;
    this.held = held;
    this.tell = tell;
    this.near = near;
    this.first = first;
    this.kept = kept;
    this.now = now;
    this.written = written;
    this.began = now();
    this.at = path.join(keep, 'onedrive.json');
    clearIn(keep, this.began);
    let s: Partial<State> = {};
    try {
      s = readOwn(fs.readFileSync(this.at, 'utf8'));
    } catch {
      /*
       * the first time, or lost: that loses nothing, since a file that's the
       * same on both sides is simply known again
       */
    }
    if (s.root !== root || s.where !== where) s = {};
    // only these: a version before this one kept more
    this.state = {
      root,
      where,
      files: s.files ?? {},
      folders: s.folders ?? {},
      asks: s.asks ?? {},
      ...(s.full && {full: s.full}),
      ...(s.mark && {mark: s.mark}),
    };
  }
  /**
   * The same files are in another folder now, these ones: what both sides had is
   * known there too, so what's written there since goes up without asking.
   */
  movedTo(root: string, paths: readonly string[]) {
    const files: Record<string, {b: string}> = {};
    for (const p of paths) {
      const b = this.base(p);
      if (b !== null) files[p] = {b};
    }
    whole(this.at, JSON.stringify({root, where: this.where, files}));
  }
  /**
   * Write down what's known. What came, or went up, counts as here only once the
   * disk has its name too: without the file it would seem removed here, and
   * would go in OneDrive as well. The courses can be on another disk than this
   * list, and then it isn't in the same order by itself. If that can't be waited
   * for just now, the list stays as it was, which loses nothing.
   */
  write() {
    if (
      this.placed
        ? !named(this.placed, this.root)
        : !this.isNamed && !through(this.root)
    ) {
      this.dirty = true;
      return;
    }
    this.placed = '';
    this.isNamed = true;
    whole(this.at, JSON.stringify(this.state));
    this.dirty = false;
  }
  soon() {
    this.dirty = true;
    if (this.now() - this.wrote > 3000) {
      this.wrote = this.now();
      this.write();
    }
  }
  file(p: string) {
    return path.join(this.root, ...p.split('/'));
  }
  entry(p: string) {
    const its = this.state.files[p] ?? {};
    this.state.files[p] = its;
    return its;
  }
  base(p: string) {
    return this.state.files[p]?.b ?? null;
  }
  stop() {
    this.stopped = true;
  }

  /**
   * Make both sides the same, as far as it can. Gives { asks, waits, failed }.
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
  async pass(all: boolean) {
    this.again = false;
    this.failed = [];
    this.waits = [];
    this.quiet = [];
    this.row = 0;
    this.met = new Map();
    this.tell('Looking through your OneDrive.');
    if (!fs.existsSync(this.root)) {
      throw missing(this.root);
    }
    const every = all || Math.abs(this.now() - (this.state.full ?? 0)) > ALL;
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
    // made again after it went, such as by the pane as it saved your progress
    if (
      ![...here.keys()].some(p => isCourse(p)) &&
      Object.entries(this.state.files).some(([p, f]) => f.b && isCourse(p))
    ) {
      throw new Trouble(
        `There's no course in ${this.root} anymore, so nothing was changed in OneDrive.`,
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
    const todo: Todo = {up: [], down: [], drop: [], remove: []};
    const asks: Record<string, Ask> = {};
    // each file's check value here
    const was = new Map<string, string | null>();
    const wasOf = (p: string) => was.get(p) ?? null;
    const off: string[] = [];
    // the list of the last time counts until this one is whole, so a file on it
    // can be opened meanwhile
    const away: Cloud['off'] = {};
    let size = 0;
    for (const p of paths) {
      if (this.stopped) throw stopped();
      const t = there.get(p);
      const s = here.get(p);
      if (t && !t.hash) {
        this.failed.push(`${p} (OneDrive gave no check value)`);
        continue;
      }
      let h: string | null;
      // a program has it for itself just now, or writes it
      try {
        h = s ? await this.hash(p, s) : null;
      } catch (e) {
        // what was there before was the very same as OneDrive's, so only this
        // side changed, also the first time both are compared: nothing to ask
        if (e instanceof Written && e.was === t?.hash) this.entry(p).b = e.was;
        this.waits.push(p);
        continue;
      }
      was.set(p, h);
      const b = this.base(p);
      const th = t ? t.hash : null;
      if (t && !this.kept(p)) {
        away[p] = {id: t.id, size: t.size, hash: t.hash};
        this.off[p] = away[p];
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
      // while the folder is filled, its own from before still comes
      const own = !this.first && this.its(p);
      let a: ReturnType<typeof decide> = decide(h, b, th, own);
      if (h !== null && a !== 'same' && this.held(p)) {
        this.waits.push(p);
        continue;
      }
      if (own && t && h !== null && a !== 'same' && th !== b && this.weigh) {
        const now = await this.meets(p, t, this.weigh);
        if (!now) continue;
        a = now;
      }
      if (a === 'ask' && s && t && this.made(p)) {
        a = s.mtimeMs >= t.time ? 'up' : 'down';
      } else if (a === 'ask' && s && t && h !== null) {
        const q = this.state.asks[p];
        const pick = q?.here === h && q.there === th ? q.pick : '';
        // nothing is touched
        if (!q || !pick) {
          asks[p] = {
            here: h,
            there: t.hash,
            mine: s.mtimeMs,
            theirs: t.time,
            by: t.by ?? '',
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
          was.set(p, null);
          a = 'down';
          this.again = true;
        }
      }
      if (a === 'same') {
        if (h !== null && b !== h) this.entry(p).b = h;
      } else if (a === 'forget') {
        delete this.state.files[p];
      } else if (a !== 'ask') {
        todo[a].push(p);
        if (t && a === 'down') size += t.size;
      }
    }
    this.off = away;
    this.state.asks = asks;
    this.renamed(todo, was, there);
    this.write();
    for (const its of [todo.up, todo.down]) {
      its.sort((a, b) => Number(this.last.has(a)) - Number(this.last.has(b)));
    }
    // all that's yours goes before a log
    todo.up.sort((a, b) => Number(isLog(a)) - Number(isLog(b)));

    for (const [i, p] of todo.up.entries()) {
      this.tell(`Uploading: ${i + 1} of ${todo.up.length}.`);
      await this.heard(p, async () => this.send(p, there.get(p)));
      this.soon();
    }
    for (const p of todo.remove) {
      await this.remove(p, there.get(p));
      this.soon();
    }
    for (const p of todo.drop) {
      await this.drop(p, wasOf(p));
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
            const t = sure(there.get(p));
            const isHere = await this.heard(p, async () =>
              this.fetch(p, t, wasOf(p)),
            );
            if (!isHere) return;
            got += t.size;
            this.share = got / size;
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
        await this.heard(p, async () =>
          this.fetch(p, sure(there.get(p)), wasOf(p)),
        );
      }
    }
    for (const p of off) {
      if (!this.held(p)) await this.takes(p, wasOf(p), had => fs.rmSync(had));
    }
    this.write();
    if (this.failed.length) {
      throw new Trouble(
        `${this.failed.length} ${this.failed.length === 1 ? 'file' : 'files'} couldn't be synced: ${this.failed.slice(0, 5).join(', ')}${this.failed.length > 5 ? ', and more' : ''}`,
        0,
      );
    }
    // the rest is done, and this one is asked for again the next time
    const [quiet] = this.quiet;
    if (quiet) throw quiet;
    return this.again;
  }
  /**
   * Do this with one file: whether OneDrive was heard to its end. When it goes
   * quiet, the others go on. When it does so on as many in a row as are fetched
   * at once, it isn't about one file, and syncing stops until the next time.
   */
  async heard(p: string, its: () => Promise<void>) {
    try {
      await its();
      this.last.delete(p);
      this.row = 0;
      return true;
    } catch (e) {
      if (!(e instanceof Quiet)) throw e;
      this.last.add(p);
      this.quiet.push(e);
      this.row++;
      if (this.row >= AT_ONCE) throw e;
      return false;
    }
  }
  free() {
    const s = fs.statfsSync(this.root);
    return s.bavail * s.bsize;
  }

  /**
   * A file renamed or moved here is moved in OneDrive too, instead of going up
   * again: it's the same file there, with its older versions.
   */
  renamed(
    todo: Todo,
    was: ReadonlyMap<string, string | null>,
    there: ReadonlyMap<string, Item>,
  ) {
    this.moves = new Map();
    const gone = new Map<string | null, string[]>();
    for (const p of todo.remove) {
      const h = sure(there.get(p)).hash;
      gone.set(h, [...(gone.get(h) ?? []), p]);
    }
    for (const p of todo.up) {
      const from = !there.has(p) && gone.get(was.get(p) ?? null)?.shift();
      if (from) {
        this.moves.set(p, from);
      }
    }
    const taken = new Set(this.moves.values());
    todo.remove = todo.remove.filter(p => !taken.has(p));
  }

  /**
   * Every file here, by its place: { "kite.101/product/...": its size and time
   * }. When the courses' folder, or one right in it, goes away meanwhile, what
   * wasn't looked at yet would seem removed: then there's no list.
   */
  list() {
    const all = new Map<string, fs.Stats>();
    const tops = new Set([this.root]);
    const left: string[] = []; // what a crash left half written
    const look = (at: string[]) => {
      for (const d of fs.readdirSync(path.join(this.root, ...at), {
        withFileTypes: true,
      })) {
        if (passed(d.name)) {
          if (OURS.test(d.name)) {
            left.push(this.file([...at, d.name].join('/')));
          }
          continue;
        }
        const p = [...at, d.name];
        if (d.isDirectory()) {
          if (d.name === '.git') continue;
          if (!at.length) tops.add(this.file(d.name));
          look(p);
        } else if (d.isFile()) {
          try {
            all.set(p.join('/'), fs.statSync(path.join(this.root, ...p)));
          } catch (e) {
            if (codeOf(e) !== 'ENOENT') throw e;
          }
        }
      }
    };
    const stands = () => {
      const gone = [...tops].find(d => !fs.existsSync(d));
      if (gone) throw missing(gone);
    };
    try {
      look([]);
    } finally {
      stands();
    }
    clear(left, this.now());
    return all;
  }

  /**
   * A file's check value, worked out again only when its size or time changed.
   * One that was written only just now is always read again the next time: it can
   * be written once more with the same size and time.
   */
  async hash(p: string, s: fs.Stats) {
    const f = this.state.files[p];
    if (f?.h && f.s === s.size && f.t === s.mtimeMs) return f.h;
    const h = await hash(this.file(p));
    const now = fs.statSync(this.file(p));
    if (now.size !== s.size || now.mtimeMs !== s.mtimeMs) {
      throw new Written(h);
    }
    const its = this.entry(p);
    Object.assign(its, {h, s: s.size, t: s.mtimeMs});
    if (Math.abs(Date.now() - s.mtimeMs) < TICK) delete its.t;
    return h;
  }
  /**
   * One that came. s: its size and time from before it was put in place, so what
   * is written here right after that is never taken for OneDrive's.
   */
  known(p: string, h: string, s: Seen) {
    this.state.files[p] = {b: h, h, s: s.size, t: s.mtimeMs};
  }

  /**
   * Whether a file here is still what it was when this began: false, or its size
   * and time from before it was read, for apart(). null: there's no file.
   */
  async still(p: string, was: string | null): Promise<Seen | false | null> {
    const f = this.file(p);
    if (this.held(p)) return false;
    if (was === null) return fs.existsSync(f) ? false : null;
    try {
      const s = fs.statSync(f);
      return (await hash(f)) === was && s;
    } catch {
      return false;
    }
  }
  /**
   * Take a file here out of its place, if it's still what it was when this
   * began, and do this with it: whether it did. One that was written since goes
   * back, for the next time through.
   */
  async takes(p: string, was: string | null, then: (had: string) => void) {
    const f = this.file(p);
    let had: string | null = null;
    try {
      const s = this.same(p, was);
      // a big one is read first: that takes a while, and its place isn't empty
      const isRead = !!s && s.size > SMALL && (await hash(f)) === was;
      had = s && (isRead || s.size <= SMALL) ? apart(f, s) : null;
      if (had && (isRead || (await hashNow(had)) === was)) {
        then(had);
        this.isNamed = false;
        // another one can be in its place by now, made from this one
        if (fs.existsSync(f)) this.again = true;
        else delete this.state.files[p];
        return true;
      }
      this.again = true;
    } catch (e) {
      if (!busy(e)) throw e;
      this.waits.push(p); // a program has it open: the next time
    } finally {
      if (had && fs.existsSync(had)) back(had, f);
    }
    return false;
  }
  /** A file's size and time, if they're what was seen with this check value. */
  same(p: string, was: string | null) {
    const s = fs.statSync(this.file(p), {throwIfNoEntry: false});
    const k = this.state.files[p];
    const isSame =
      k?.h === was && k?.s === s?.size && (k?.t ?? s?.mtimeMs) === s?.mtimeMs;
    return s && isSame ? s : null;
  }
  part() {
    const d = path.join(this.keep, 'parts');
    fs.mkdirSync(d, {recursive: true});
    return path.join(d, `${crypto.randomUUID()}.part`);
  }

  /**
   * Download one file beside, and check it: what it is there now. Null when it
   * didn't come, which is said then.
   */
  async gets(p: string, t: Item, part: string): Promise<Item | null> {
    let why = '';
    for (let n = 0; n < TRIES; n++) {
      const now = n ? await this.patient(async () => this.drive.item(t.id)) : t;
      try {
        if (n || !(await this.beside(p, now, part))) {
          await this.patient(async () =>
            this.drive.download(now.id, part, () => this.stopped),
          );
        }
      } catch (e) {
        if (e instanceof Trouble || e instanceof Missing || this.stopped) {
          throw e;
        }
        why = wordsOf(e);
        continue;
      }
      if (
        fs.statSync(part).size === now.size &&
        (await hash(part)) === now.hash
      ) {
        // the list was late, or it changed meanwhile: else it counts for hours
        if (now.hash !== t.hash) this.reread(p);
        return now;
      }
      why = 'came through damaged';
    }
    this.failed.push(`${p} (${why})`);
    return null;
  }

  /**
   * Download one file beside, check it, and only then put it in place, as long
   * as nothing was written here since.
   */
  async fetch(p: string, t: Item, was: string | null) {
    const part = this.part();
    const up = this.file(p);
    try {
      const now = await this.gets(p, t, part);
      if (!now) return;
      // on the disk before it's in its place, with the time it has there
      fs.utimesSync(part, new Date(), new Date(now.time || this.now()));
      await settled(part);
      const seen = await this.still(p, was);
      if (seen === false) {
        this.again = !this.held(p);
        if (this.held(p)) this.waits.push(p);
        return;
      }
      fs.mkdirSync(path.dirname(up), {recursive: true});
      const its = fs.statSync(part);
      const next = atHand(part, up);
      const had = seen && apart(up, seen);
      let isIn = false;
      try {
        isIn = (!seen || !!had) && into(next, up);
        if (isIn) this.placed = up;
      } finally {
        if (had && !fs.existsSync(up)) back(had, up);
        fs.rmSync(next, {force: true});
      }
      if (had && fs.existsSync(had)) await this.older(p, had, was);
      // it was written, or there's another one in its place just then
      if (!isIn) {
        this.again = true;
        return;
      }
      this.known(p, now.hash, its);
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
  async beside(p: string, t: Item, part: string) {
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
   * Its own, and OneDrive has another one than the last that both had. An older
   * one that's back: this one goes up. What another computer with the same name
   * did, or this one before it was put back to an image: both are put together
   * here first, and the next time through that goes up. A copy stays of every
   * version that goes, also of OneDrive's: nobody can tell for sure that it's an
   * older one of its own. Null: nothing more for now. A save that's on its way
   * to the same place is done once more (whole.ts), with what's there by then.
   */
  async meets(p: string, t: Item, weigh: Weigh): Promise<'up' | 'ask' | null> {
    const part = this.part();
    const f = this.file(p);
    try {
      let came = null as Item | null;
      const isHeard = await this.heard(p, async () => {
        came = await this.gets(p, t, part);
      });
      if (!isHeard || !came) return null;
      const other = fs.readFileSync(part);
      if (new Quick().add(other).end() !== t.hash) {
        this.again = true; // it changed there meanwhile
        return null;
      }
      // from here on in one step, so nothing is saved in between
      const now = fs.readFileSync(f);
      const its = weigh(p, now, other);
      if (!its) return 'ask';
      if (its === 'here') {
        this.keepsTheirs(p, other);
        this.met.set(p, new Quick().add(now).end());
        return 'up';
      }
      whole(this.olderPlace(p), now);
      whole(f, its.text);
      this.came++;
      this.again = true;
    } catch (e) {
      if (e instanceof Missing || codeOf(e) === 'ENOENT') this.again = true;
      else if (busy(e)) this.waits.push(p);
      else throw e;
    } finally {
      fs.rmSync(part, {force: true});
    }
    return null;
  }

  /**
   * Take one file up. OneDrive refuses it if its own changed since it was
   * looked at, and then the next time through sorts it out.
   */
  async send(p: string, t?: Item) {
    const part = this.part();
    const f = this.file(p);
    try {
      fs.copyFileSync(f, part); // it may be written on meanwhile
      const h = await hash(part);
      const size = fs.statSync(part).size;
      if ((this.met.get(p) ?? h) !== h) {
        this.again = true; // saved meanwhile
        return;
      }
      if (t && this.state.asks[p]) await this.theirs(p, t);
      const from = this.moves.get(p);
      const old = this.seen.get(from ?? '');
      let now: Item;
      if (from && old?.hash === h) {
        now = await this.patient(async () =>
          this.drive.move(old, `${this.where}/${p}`),
        );
        delete this.state.files[from];
        this.reread(from);
      } else {
        now = await this.patient(async () =>
          this.drive.upload(
            `${this.where}/${p}`,
            t ?? null,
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
      this.isNamed = false;
      delete this.state.asks[p];
      this.reread(p); // what was seen there is the version before this one
      this.went++;
    } catch (e) {
      if (
        e instanceof Changed ||
        e instanceof Missing ||
        codeOf(e) === 'ENOENT'
      ) {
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
  async remove(p: string, t?: Item) {
    if (fs.existsSync(this.file(p))) {
      this.again = true;
      return;
    }
    try {
      await this.patient(async () => this.drive.remove(t));
      this.isNamed = false;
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
  async drop(p: string, was: string | null) {
    if (this.held(p)) {
      this.waits.push(p);
      return;
    }
    if (!(await this.takes(p, was, had => this.keeps(p, had)))) return;
    this.came++;
    noneLeft(path.dirname(this.file(p)), this.root);
  }

  /**
   * Fetch one that's only in OneDrive, to open it now. to: a folder of this
   * computer's own. The same one isn't fetched twice.
   */
  async lend(p: string, to: string) {
    const t = this.off[p] ?? this.seen.get(p);
    if (!t) throw new Trouble("That file isn't in your OneDrive.");
    const f = path.join(
      to,
      t.hash.replaceAll(/[^A-Za-z0-9]/g, '_'),
      path.basename(p),
    );
    if (fs.existsSync(f)) return f;
    const part = this.part();
    try {
      await this.patient(async () =>
        this.drive.download(t.id, part, () => this.stopped),
      );
      if (fs.statSync(part).size !== t.size || (await hash(part)) !== t.hash) {
        throw new Trouble(
          'That file changed in OneDrive, or came through damaged. Try again in a moment.',
        );
      }
      fs.mkdirSync(path.dirname(f), {recursive: true});
      await settled(part);
      put(part, f);
      return f;
    } finally {
      fs.rmSync(part, {force: true});
    }
  }

  // ---- the older copies

  olderPlace(p: string, side = '') {
    return path.join(
      this.keep,
      'older',
      `${day(this.now())}${side}`,
      ...p.split('/'),
    );
  }
  /** Put one that was here with the older copies. */
  keeps(p: string, had: string) {
    const to = this.olderPlace(p);
    fs.mkdirSync(path.dirname(to), {recursive: true});
    put(had, to);
  }
  /**
   * OneDrive's version is about to be replaced. Tried again and again, such as
   * while OneDrive is full, there's still one copy of it, and its 30 days begin
   * with the last try.
   */
  keepsTheirs(p: string, its: Buffer) {
    const to = this.olderPlace(p, SIDE);
    const had = this.kepts.get(p);
    whole(to, its);
    this.kepts.set(p, to);
    if (!had || had === to) return;
    try {
      if (!fs.readFileSync(had).equals(its)) return;
      fs.rmSync(had);
      noneLeft(path.dirname(had), path.join(this.keep, 'older'));
    } catch {
      /* it's gone already, or open just now: then there's one more */
    }
  }
  /**
   * A file here was replaced: it goes with the older copies. Not what's made
   * again anyway, and not an empty wksht. had: where it is now. Written on up to
   * the last moment, it stays there, beside the new one, and goes up like any
   * other.
   */
  async older(p: string, had: string, was: string | null) {
    if (this.made(p)) {
      fs.rmSync(had);
    } else if ((await hashNow(had)) !== was) {
      this.again = true;
    } else if (!(await this.written(had))) {
      fs.rmSync(had);
    } else {
      this.keeps(p, had);
    }
  }
  /**
   * The same for OneDrive's, when you chose this computer's. Yours goes up over
   * it next, so the disk has all of it before, and its name.
   */
  async theirs(p: string, t: Item) {
    const part = this.part();
    try {
      await this.patient(async () =>
        this.drive.download(t.id, part, () => this.stopped),
      );
      if ((await hash(part)) !== t.hash) throw new Changed();
      await settled(part);
      const to = this.olderPlace(p, SIDE);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      put(part, to);
      if (!named(to)) throw new Changed(); // the next time through
    } finally {
      fs.rmSync(part, {force: true});
    }
  }
  /** [{ at, path, file, from }] the newest first. */
  copies() {
    const out: Copy[] = [];
    const top = path.join(this.keep, 'older');
    const look = (
      d: string,
      at: number,
      from: Copy['from'],
      rel: readonly string[],
    ) => {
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
          d.endsWith(SIDE) ? 'onedrive' : 'here',
          [],
        );
      }
    } catch (e) {
      if (codeOf(e) !== 'ENOENT') throw e;
    }
    return out.toSorted((a, b) => b.at - a.at || (a.path < b.path ? -1 : 1));
  }
  tidy() {
    const top = path.join(this.keep, 'older');
    let all: string[] = [];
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
  choose(p: string, pick: Choice, here: string, there: string) {
    const q = this.state.asks[p];
    if (q?.here !== here || q.there !== there) return false;
    q.pick = pick;
    this.write();
    return true;
  }
  /** Keep both: the one from here gets a name of its own beside it. */
  aside(p: string, was: string) {
    const f = this.file(p);
    if (!this.same(p, was)) return false;
    fs.renameSync(f, beside(f));
    this.isNamed = false;
    delete this.state.asks[p];
    return true;
  }

  // ---- what's in OneDrive

  reread(p: string) {
    delete this.state.folders[
      p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
    ];
  }

  /**
   * Every file there, by its place. OneDrive says which folders something
   * changed in since the last time, and only those are read again.
   */
  async look(every: boolean) {
    const all = new Map<string, Item>();
    this.seen = all;
    const s = this.state;
    const changed = new Set<string>();
    let next = '';
    const {mark} = s;
    if (!every && mark && s.folders['']) {
      try {
        next = await this.patient(async () => this.drive.since(mark, changed));
      } catch (e) {
        if (!(e instanceof Over)) throw e;
      }
    }
    const old = next ? s.folders : {};
    const seen: State['folders'] = {};
    // before looking, so what changes meanwhile is seen the next time
    if (!next) {
      next = await this.patient(async () => this.drive.since('', new Set()));
    }
    let look: Array<[at: string, id: string]> = [
      ['', old['']?.id || (await this.top())],
    ];
    while (look.length) {
      const found = await each(
        look.map(([at, id]) => async () => {
          if (this.stopped) throw stopped();
          const had = old[at];
          if (
            had?.id === id &&
            !changed.has(id) &&
            !had.in.some(x => changed.has(x.id))
          ) {
            return had.in;
          }
          try {
            return await this.patient(async () => this.drive.list(id));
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
      const deeper: typeof look = [];
      for (const [i, [at, id]] of look.entries()) {
        const its = found[i] ?? [];
        seen[at] = {id, in: its};
        const names = new Set<string>();
        for (const x of its) {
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
      return (await this.patient(async () => this.drive.at(this.where))).id;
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
  async patient<T>(ask: () => Promise<T>): Promise<T> {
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
const missing = (at: string) =>
  new Trouble(`The courses' folder isn't there: ${at}. Nothing was changed.`);
const stopped = () =>
  new Trouble('Syncing was stopped, and carries on the next time.', -1);
/** Take away this folder and the ones above it, up to top, that have nothing in them. */
function noneLeft(d: string, top: string) {
  for (; d !== top && d.startsWith(top); d = path.dirname(d)) {
    try {
      fs.rmdirSync(d);
    } catch {
      break; // one with something in it stays
    }
  }
}
const busy = (e: unknown) => ['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(e));
const mb = (n: number) =>
  n < 1e6
    ? `${Math.max(1, Math.round(n / 1000))} KB`
    : n < 1e9
      ? `${Math.round(n / 1e6)} MB`
      : `${(n / 1e9).toFixed(1)} GB`;
function beside(f: string) {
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
const two = (n: number, w = 2) => String(n).padStart(w, '0');
const day = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
};
const dayOf = (s: string) => {
  const m = /^(\d{4})\.(\d\d)\.(\d\d) (\d\d)\.(\d\d)\.(\d\d)\.(\d{3})/.exec(s);
  if (!m) return Infinity;
  const [y = 0, month = 0, ...rest] = m.slice(1).map(Number);
  return Number(new Date(y, month - 1, ...rest));
};
/** The size and time of a file, from before it was read. */
type Seen = Pick<fs.Stats, 'mtimeMs' | 'size'>;
/**
 * Move a file out of its place, beside it, as long as it still has this size and
 * time. It's one step, so whatever a program writes goes either into the one
 * that was moved, or into a new one in its place, and neither is ever written
 * over. Its name is that of a second copy: if the pane is ended right then, it's
 * there to be found, and syncs. Gives where it is now. null: it was written, or
 * is gone.
 */
function apart(f: string, seen: Seen) {
  const to = beside(f);
  try {
    fs.renameSync(f, to);
  } catch (e) {
    if (codeOf(e) === 'ENOENT') return null;
    throw e;
  }
  const s = fs.statSync(to);
  if (s.size === seen.size && s.mtimeMs === seen.mtimeMs) return to;
  back(to, f);
  return null;
}
/** Back into its place. It stays beside it if there's another one by now. */
function back(from: string, to: string) {
  try {
    into(from, to);
  } catch {
    /* it stays beside it */
  }
}
/**
 * Have a file ready beside the place it's meant for. From another disk it's
 * copied, which can take a while, so that's done before the place is emptied.
 */
function atHand(from: string, place: string) {
  const to = ready(place);
  try {
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
    settle(to);
  }
  return to;
}
/** Move a file into place, from another disk too. */
function put(from: string, to: string) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (codeOf(e) !== 'EXDEV') throw e;
    const t = atHand(from, to);
    moved(t, to);
    named(to);
    fs.rmSync(from);
  }
}

export {
  Cloud,
  apart,
  back,
  beside,
  day,
  dayOf,
  decide,
  hash,
  hashNow,
  Quick,
  passed,
  wrong,
  Trouble,
  Quiet,
  Changed,
  Missing,
  Over,
  mb,
};
