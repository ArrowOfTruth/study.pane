// The nightly backup: once a night, everything you wrote is copied out of the
// folder that syncs, so a fault in the syncing can't reach every copy of it
// (2027.01.01). That's each course's wkshts and class notes (the kinds marked
// "yours" in kinds.json), and all of the progress.
//   backups/                beside the courses' folder, and never in it
//     2027.01.01/           one for each night, with the same paths inside
//     study.pane.json       that the folder is the pane's, when each night was
//                           made and what it misses, and how much room all take
//     half.night/           one that's being made, or that's being removed
//     replaced.night/       one from a clock that was ahead, until the real night
//                           of that name is there
// A night is made in half.night, and gets its name only once all of it is there
// and on the disk. A file that's the same as in the night before is a hard link
// to that one, so it takes its room once. It's never a link to the file in the
// courses' folder: a program that writes that one where it is would change
// every night with it.
import fs from 'node:fs';
import path from 'node:path';
import {Said, codeOf, readOwn, sure, wordsOf} from '../shared/rules/sure.ts';
import {passed} from './syncing/cloud.ts';
import {KINDS} from './where.ts';
import {clearIn, settled, whole} from './whole.ts';
import type {KindOf} from './courses.ts';

/** How many nights are kept. */
const NIGHTS = 30;
/** From this hour on it's the next night. */
const HOUR = 2;
/** How often a file is tried that changes meanwhile, or that's locked. */
const TRIES = 5;
/** What stays free on the disk, so that what you write still has room. */
const SPARE = 1e9;
const MINUTE = 60_000;
/** How long after one that failed it's tried again. */
const AGAIN = 60 * MINUTE;
const PROGRESS = 'study.pane/cloud.sync/progress';
const HALF = 'half.night';
const REPLACED = 'replaced.night';
const MARK = 'study.pane.json';
const NIGHT = /^\d{4}\.\d\d\.\d\d$/;
/** What a program that has a file open answers with, and what may soon pass. */
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOENT']);

/** What's written down about one night. */
interface Made {
  /** When it was made, in ms. Its folder's time changes with what's put in it. */
  readonly at: number;
  /** What's still to be filled in (Night.missed). */
  readonly missed: readonly string[];
  /**
   * It was seen to be later than tonight, so the clock was ahead when it was
   * made. What's in it is older than its name says, and the real one replaces
   * it.
   */
  readonly ahead?: true;
}
/** What's written down about all of them. */
interface Mark {
  /** The last one that `size` counts. */
  readonly night: string;
  /** How much room all the nights take, in bytes. */
  readonly size: number;
  readonly nights: Record<string, Made>;
}
/** How it stands, for Settings. */
export interface Stands extends Pick<Mark, 'size'> {
  /** When the last night was made, in ms. */
  readonly made: number;
}
/** A night that was made. */
export interface Night {
  readonly night: string;
  readonly files: number;
  /**
   * The files that were locked, kept changing, or couldn't be read, and the
   * folders that couldn't be looked through, as "product/notes/". Each is there
   * as it was the night before, if it was.
   */
  readonly missed: readonly string[];
}
export interface About {
  /** The courses' folder. */
  readonly home: string;
  /** The pane's own folder, for when there's no place beside the courses. */
  readonly own: string;
  readonly now?: () => number;
  /** The folders of OneDrive's own program on this computer. */
  readonly onedrive?: readonly string[];
  /** Where the nights are, for a test of the whole pane. */
  readonly at?: string | undefined;
  /** How long to wait before a file is tried again, in ms. */
  readonly pause?: number;
  readonly read?: (f: string) => Buffer;
  readonly link?: (from: string, to: string) => Promise<void>;
  /** Wait until the disk has all of a file. */
  readonly settle?: (f: string) => Promise<void>;
  /** How much is free on the disk of this folder, in bytes. */
  readonly free?: (at: string) => Promise<number>;
}

const remove = async (at: string) =>
  fs.promises.rm(at, {recursive: true, force: true, maxRetries: TRIES});
const isThere = async (f: string) => {
  try {
    await fs.promises.stat(f);
    return true;
  } catch {
    return false;
  }
};

/** The folders in each course that have what you wrote: "product/wkshts". */
const places = () => [
  ...new Set(
    readOwn<{kinds: KindOf[]}>(fs.readFileSync(KINDS, 'utf8'))
      .kinds.filter(k => k.yours)
      .map(k => `${k.level}/${k.folder ?? ''}`),
  ),
];

/** The names in a folder. A folder that isn't there has none. */
async function names(at: string) {
  try {
    return await fs.promises.readdir(at, {withFileTypes: true});
  } catch (e) {
    if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return [];
    throw e;
  }
}

/**
 * Every file in this folder of top, by its path in top. closed: gets each
 * folder that can't be looked through, as "product/notes/".
 */
async function within(
  top: string,
  folder: string,
  closed: string[],
): Promise<string[]> {
  const out: string[] = [];
  let has: fs.Dirent[] = [];
  try {
    has = await names(path.join(top, folder));
  } catch {
    closed.push(`${folder}/`);
  }
  for (const d of has) {
    const p = folder ? `${folder}/${d.name}` : d.name;
    if (d.isDirectory()) {
      out.push(...(await within(top, p, closed)));
    } else if (d.isFile() && !passed(d.name)) {
      out.push(p);
    }
  }
  return out;
}

/** The night that a time belongs to, by its day: up to 2:00, the day before. */
function nightOf(time: number) {
  const d = new Date(time);
  if (d.getHours() < HOUR) d.setDate(d.getDate() - 1);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
}

/** Whether a folder is the pane's own for this, or can become it. */
function isOurs(at: string) {
  try {
    const has = fs.readdirSync(at);
    // also while MARK is being written for the first time
    return !has.length || has.some(name => name.startsWith(MARK));
  } catch (e) {
    return codeOf(e) === 'ENOENT';
  }
}

/**
 * Where the nights are: backups/ beside the courses' folder. With a folder of
 * that name that's someone else's, another name, since old nights are removed
 * from it. The one that has them already stays the one. In the pane's own folder
 * when the courses are at the top of a disk, or in the folder of OneDrive's own
 * program, which would send each night up in full.
 */
function placeOf(home: string, own: string, onedrive: readonly string[]) {
  const isSent = (at: string) =>
    onedrive.some(f => {
      const rest = path.relative(f, at);
      return !/^\.\.(?:[\\/]|$)/.test(rest) && !path.isAbsolute(rest);
    });
  const top = path.dirname(path.resolve(home));
  const at = top === path.resolve(home) || isSent(top) ? own : top;
  if (isSent(at)) {
    throw new Said(
      `${at} is in OneDrive's own folder, where its program would send the nightly copies up too.`,
    );
  }
  const both = ['backups', 'study.pane.backups'].map(n => path.join(at, n));
  const place =
    both.find(f => fs.existsSync(path.join(f, MARK))) ??
    both.find(f => isOurs(f));
  if (!place) {
    throw new Said(`There are other files in ${path.join(at, 'backups')}.`);
  }
  return place;
}

class Backup {
  readonly home: string;
  readonly own: string;
  readonly onedrive: readonly string[];
  readonly now: () => number;
  readonly pause: number;
  readonly read: NonNullable<About['read']>;
  readonly link: NonNullable<About['link']>;
  readonly settle: NonNullable<About['settle']>;
  readonly free: NonNullable<About['free']>;
  /** The night that's being made. */
  going: Promise<Night> | null = null;
  #at: string | undefined;

  constructor({
    home,
    own,
    onedrive = [],
    at,
    now = Date.now,
    pause = 1000,
    read = f => fs.readFileSync(f),
    link = async (from, to) => fs.promises.link(from, to),
    settle = settled,
    free = async place => {
      const room = await fs.promises.statfs(place);
      return room.bavail * room.bsize;
    },
  }: About) {
    this.home = home;
    this.own = own;
    this.onedrive = onedrive;
    this.now = now;
    this.pause = pause;
    this.read = read;
    this.#at = at;
    this.link = link;
    this.settle = settle;
    this.free = free;
  }

  /** The folder they're in. It may not be there yet. */
  get at() {
    this.#at ??= placeOf(this.home, this.own, this.onedrive);
    return this.#at;
  }

  /** The nights there are, the oldest first. */
  async nights() {
    return (await names(this.at))
      .filter(d => d.isDirectory() && NIGHT.test(d.name))
      .map(d => d.name)
      .toSorted();
  }

  /** Whether this night has no copy yet. */
  async due() {
    const night = nightOf(this.now());
    return !(await this.nights()).includes(night) || this.#isAhead(night);
  }

  /** Write down which nights are later than tonight (Made.ahead). */
  async note() {
    const tonight = nightOf(this.now());
    const nights = {...this.#mark().nights};
    let isNew = false;
    for (const night of await this.nights()) {
      if (night <= tonight || nights[night]?.ahead) continue;
      const {mtimeMs} = await fs.promises.stat(this.#in(night));
      nights[night] = {at: mtimeMs, missed: [], ...nights[night], ahead: true};
      isNew = true;
    }
    if (isNew) this.#write({...this.#mark(), nights});
  }
  #isAhead(night: string) {
    return this.#mark().nights?.[night]?.ahead === true;
  }

  /**
   * The nights up to this one, the newest first, and after them those that were
   * made ahead. Later ones aren't used, and aren't removed either.
   */
  async #upTo(night: string) {
    const its = (await this.nights()).filter(n => n <= night).toReversed();
    const {nights} = this.#mark();
    return [
      ...its.filter(n => !nights?.[n]?.ahead),
      ...its.filter(n => nights?.[n]?.ahead),
    ];
  }

  /** When the last night was made, and the room all take. null: there's none. */
  async stands(): Promise<Stands | null> {
    const [night] = await this.#upTo(nightOf(this.now()));
    if (!night || this.#isAhead(night)) return null;
    const mark = this.#mark();
    const made =
      mark.nights?.[night]?.at ??
      (await fs.promises.stat(this.#in(night))).mtimeMs;
    const isLast = mark.night === night && mark.size !== undefined;
    return {made, size: isLast ? mark.size : await this.#size()};
  }

  /** What tonight's still misses. None while there's no night yet. */
  async missed(): Promise<readonly string[]> {
    if (await this.due()) return [];
    return this.#mark().nights?.[nightOf(this.now())]?.missed ?? [];
  }

  /** Make this night's copy. Asked twice at once, it's made once. */
  async run() {
    this.going ??= this.#make().finally(() => {
      this.going = null;
    });
    return this.going;
  }

  /** Fill in what tonight's misses. It stays the same night, made when it was. */
  async fill() {
    this.going ??= this.#fill().finally(() => {
      this.going = null;
    });
    return this.going;
  }
  async #fill(): Promise<Night> {
    const night = nightOf(this.now());
    const before = (await this.#upTo(night)).filter(n => n !== night);
    const half = this.#in(HALF);
    await remove(half);
    const missed: string[] = [];
    let count = 0;
    try {
      for (const was of await this.missed()) {
        this.#stillHas(sure(was.split('/')[0], 'its course'));
        const isFolder = was.endsWith('/');
        const files = isFolder
          ? await within(this.home, was.slice(0, -1), missed)
          : [was];
        for (const p of files) {
          const part = path.join(half, p);
          const how = await this.#one(p, part, before);
          if (how === 'missed') missed.push(p);
          if (how !== 'new' && how !== 'same') continue;
          const to = path.join(this.#in(night), p);
          await fs.promises.mkdir(path.dirname(to), {recursive: true});
          try {
            // over the one that's there, which the nights before have too
            await this.#rename(part, to);
            count++;
          } catch (e) {
            if (!BUSY.has(codeOf(e))) throw e;
            missed.push(p); // a program has that one open: the next time
          }
        }
      }
    } finally {
      await remove(half).catch(() => {}); // or at the next start
    }
    const mark = this.#mark();
    const at = mark.nights?.[night]?.at ?? this.now();
    const nights = {...mark.nights, [night]: {at, missed}};
    this.#write({night, size: await this.#size(), nights});
    return {night, files: count, missed};
  }

  async #make(): Promise<Night> {
    const made = this.now();
    const night = nightOf(made);
    await this.note();
    const before = await this.#upTo(night);
    const tops = await this.#tops();
    const closed: string[] = [];
    const files = await this.#yours(tops, closed);
    if (!files.length && !closed.length) {
      throw new Said(`There's nothing of yours in ${this.home} to copy.`);
    }
    await fs.promises.mkdir(this.at, {recursive: true});
    // from here on the folder is the pane's
    if (!fs.existsSync(this.#in(MARK))) this.#write({});
    clearIn(this.at, made); // what a crash left of that
    const half = this.#in(HALF);
    await remove(half); // one that was cut off
    const missed = [...closed];
    let count = 0;
    try {
      for (const p of files) {
        const how = await this.#one(p, path.join(half, p), before);
        if (how === 'missed') missed.push(p);
        if (how !== 'gone') count++;
      }
      for (const folder of closed) {
        count += await this.#kept(folder, half, before);
      }
      for (const top of tops) this.#stillHas(top);
      const its = () => {
        const mark = this.#mark();
        const nights = {...mark.nights, [night]: {at: made, missed}};
        this.#write({...mark, nights});
      };
      if (fs.existsSync(this.#in(night))) {
        // Written down after: cut off in between, the one that's there counts as
        // made ahead still, and the night is made once more
        await this.#replace(night, half);
        its();
      } else {
        // Before it gets its name, so that none is ever there without its time
        its();
        await this.#rename(half, this.#in(night));
      }
      await remove(this.#in(REPLACED)).catch(() => {}); // or with the next night
    } catch (e) {
      await remove(half).catch(() => {}); // or at the next start
      throw e;
    }
    await this.#clear(night);
    const there = new Set(await this.nights());
    const nights = Object.fromEntries(
      Object.entries(this.#mark().nights ?? {}).filter(([n]) => there.has(n)),
    );
    this.#write({night, size: await this.#size(), nights});
    return {night, files: count, missed};
  }

  /**
   * Put a night that's whole in the place of one that was made ahead, which goes
   * only once the other is there.
   */
  async #replace(night: string, half: string) {
    const [at, old] = [this.#in(night), this.#in(REPLACED)];
    await remove(old); // one whose night has come since
    await this.#rename(at, old);
    try {
      await this.#rename(half, at);
    } catch (e) {
      await this.#rename(old, at);
      throw e;
    }
  }

  /** Each course's folder, and the pane's own. */
  async #tops() {
    const all = await names(this.home);
    return all.filter(d => d.isDirectory()).map(d => d.name);
  }
  /**
   * The courses' folder can go away meanwhile, such as on a disk that's
   * unplugged, and one course's too. Then what's left is no night.
   */
  #stillHas(top: string) {
    const at = [this.home, path.join(this.home, top)].find(
      f => !fs.existsSync(f),
    );
    if (at) throw new Said(`${at} is gone, so there's no copy of it.`);
  }

  /** Every file you wrote, by its path in the courses' folder. */
  async #yours(tops: readonly string[], closed: string[]) {
    const out = await within(this.home, PROGRESS, closed);
    const kinds = places();
    for (const top of tops) {
      for (const p of kinds) {
        out.push(...(await within(this.home, `${top}/${p}`, closed)));
      }
    }
    return out;
  }

  /** What the newest earlier night has of a folder. How many files that is. */
  async #kept(folder: string, half: string, before: readonly string[]) {
    for (const night of before) {
      const its = await within(this.#in(night), folder.slice(0, -1), []);
      for (const p of its) {
        const to = path.join(half, p);
        await fs.promises.mkdir(path.dirname(to), {recursive: true});
        await this.#again(path.join(this.#in(night), p), p, to);
      }
      if (its.length) return its.length;
    }
    return 0;
  }

  /**
   * Put one file in the night: as a link to the newest earlier copy, if that's
   * the same, and else as a copy. One that changes meanwhile is copied again.
   * One that can't be read is missed. What goes wrong in the night ends it.
   */
  async #one(p: string, to: string, before: readonly string[]) {
    const from = path.join(this.home, p);
    let had: string | null = null;
    for (const night of before) {
      const f = path.join(this.#in(night), p);
      if (await isThere(f)) {
        had = f;
        break;
      }
    }
    await fs.promises.mkdir(path.dirname(to), {recursive: true});
    let isGone = false;
    for (let n = 0; n < TRIES; n++) {
      if (n) await this.#wait(n);
      let data: Buffer;
      let time: number;
      try {
        isGone = false;
        // In one turn. Windows refuses to replace a file that's open, so the
        // pane couldn't save it if this let go in between: its save waits
        // without giving up its turn, and then this would never close it
        const was = fs.statSync(from, {bigint: true});
        data = this.read(from);
        const now = fs.statSync(from, {bigint: true});
        const isWhole =
          was.size === now.size &&
          was.mtimeNs === now.mtimeNs &&
          was.ino === now.ino &&
          BigInt(data.length) === now.size;
        if (!isWhole) continue;
        time = Number(now.mtimeMs);
      } catch (e) {
        isGone = codeOf(e) === 'ENOENT';
        if (isGone) this.#stillHas(sure(p.split('/')[0], 'its course'));
        if (!BUSY.has(codeOf(e))) break;
        continue;
      }
      const its = had && (await fs.promises.readFile(had).catch(() => null));
      if (had && its && data.equals(its)) {
        await this.#again(had, p, to);
        return 'same';
      }
      await this.#put(to, data, time);
      return 'new';
    }
    if (isGone && !fs.existsSync(from)) return 'gone';
    if (had) await this.#again(had, p, to);
    return 'missed';
  }

  /**
   * Whether every name this copy has is in a night. Explorer moves what's
   * dragged out of one, so that file is then one with the nights it was in, and
   * a program that saves it where it is changes them too. Nothing can undo that
   * for those nights, until the file is replaced, as the pane does each time it
   * saves. But no later night links to it.
   */
  async #isOnlyOurs(had: string, p: string) {
    const its = await fs.promises.stat(had, {bigint: true});
    let count = 0n;
    for (const night of await this.nights()) {
      const s = await fs.promises
        .stat(path.join(this.#in(night), p), {bigint: true})
        .catch(() => null);
      if (s?.ino === its.ino) count++;
    }
    return count === its.nlink;
  }

  /**
   * An earlier copy once more: a link, or a copy on a disk that has none, and
   * of one that's also somewhere else.
   */
  async #again(had: string, p: string, to: string) {
    await fs.promises.rm(to, {force: true});
    try {
      if (!(await this.#isOnlyOurs(had, p))) throw new Error('shared');
      await this.link(had, to);
    } catch {
      const {mtimeMs} = await fs.promises.stat(had);
      await this.#put(to, await fs.promises.readFile(had), mtimeMs);
    }
  }

  /** A file of its own in the night, on the disk, with the time it had. */
  async #put(to: string, data: Buffer, time: number) {
    if ((await this.free(this.at)) - data.length < SPARE) {
      throw new Said("There isn't enough free space for the nightly copy.");
    }
    await this.#patient(async () => {
      await fs.promises.writeFile(to, data);
      await fs.promises.utimes(to, time / 1000, time / 1000);
      await this.settle(to);
    });
  }

  /** Keep the newest nights, and never remove the one that was just made. */
  async #clear(made: string) {
    const rest = (await this.nights()).filter(night => night < made);
    for (const night of rest.slice(0, Math.max(0, rest.length - NIGHTS + 1))) {
      // by another name first: one that's half removed doesn't count either
      const half = this.#in(HALF);
      try {
        await remove(half);
        await this.#rename(this.#in(night), half);
        await remove(half);
      } catch (e) {
        if (!BUSY.has(codeOf(e))) throw e;
        return; // a program has it open: the next night removes it
      }
    }
  }

  /** How much room all the nights take. A file with several names counts once. */
  async #size() {
    const seen = new Set<bigint>();
    let size = 0;
    for (const night of await this.nights()) {
      for (const p of await within(this.#in(night), '', [])) {
        const f = path.join(this.#in(night), p);
        const s = await fs.promises.stat(f, {bigint: true});
        if (s.nlink > 1n && seen.has(s.ino)) continue;
        seen.add(s.ino);
        size += Number(s.size);
      }
    }
    return size;
  }

  #in(name: string) {
    return path.join(this.at, name);
  }
  #mark(): Partial<Mark> {
    try {
      return readOwn(fs.readFileSync(this.#in(MARK), 'utf8'));
    } catch {
      return {};
    }
  }
  #write(mark: Partial<Mark>) {
    whole(this.#in(MARK), `${JSON.stringify(mark)}\n`);
  }
  async #rename(from: string, to: string) {
    await this.#patient(async () => fs.promises.rename(from, to));
  }
  /**
   * Do something in the nights. A program that looks for viruses can have a file
   * open for a moment, so it's tried a few times.
   */
  async #patient(act: () => Promise<void>) {
    for (let n = 1; ; n++) {
      try {
        await act();
        return;
      } catch (e) {
        if (n === TRIES || !BUSY.has(codeOf(e))) throw e;
        await this.#wait(n);
      }
    }
  }
  async #wait(n: number) {
    await new Promise(resolve => {
      setTimeout(resolve, this.pause * n);
    });
  }
}

/**
 * When the nights are made, for as long as the pane runs, with a window or
 * without: at the start when this night has none yet, and else at the first
 * look after 2:00. After one that failed, not before an hour later. What one
 * missed is filled in then, too.
 */
class Nightly {
  readonly backup: Backup;
  readonly keep: string;
  readonly told: () => void;
  /** How it stands. undefined: nobody looked yet. null: there's none. */
  stands: Stands | null | undefined;
  /** What went wrong the last time, in words, or ''. */
  trouble = '';
  /** What tonight's misses (Night.missed). No screen says it yet. */
  missed: readonly string[] = [];
  /** When one failed or missed something last, or null. */
  #last: number | null = null;
  #timer: NodeJS.Timeout | null = null;
  #isLooking = false;

  /**
   * keep: a file for when one failed last, since closing the window starts the
   * pane again. told(): something to show changed.
   */
  constructor(backup: Backup, keep: string, told: () => void) {
    this.backup = backup;
    this.keep = keep;
    this.told = told;
  }

  start() {
    if (this.#timer) return;
    // a timer until 2:00 would stand still while the computer sleeps
    const look = () => {
      this.look().catch(() => {}); // it never throws
    };
    this.#timer = setInterval(look, MINUTE);
    this.#timer.unref();
    look();
  }

  /** Make this night's copy if it's due. It never throws. */
  async look() {
    if (this.#isLooking) return;
    this.#isLooking = true;
    try {
      await this.#see();
      // also right when the clock was set back meanwhile
      const since = Math.abs(this.backup.now() - this.#failed());
      if (since < AGAIN) return;
      const isDue = await this.backup.due();
      if (!isDue && !this.missed.length) return;
      await (isDue ? this.backup.run() : this.backup.fill());
      await this.#see();
      const n = this.missed.length;
      if (n) {
        this.trouble = `${n} ${n === 1 ? "file or folder wasn't" : "files or folders weren't"} copied. It's tried again in an hour.`;
        this.#fails();
        return;
      }
      this.#last = null;
      fs.rmSync(this.keep, {force: true});
      this.trouble = '';
    } catch (e) {
      this.trouble = wordsOf(e);
      this.#fails();
      this.stands ??= null;
      this.told();
    } finally {
      this.#isLooking = false;
    }
  }
  /** When one failed last, or long ago if none did. */
  #failed() {
    if (this.#last !== null) return this.#last;
    try {
      return readOwn<{at: number}>(fs.readFileSync(this.keep, 'utf8')).at;
    } catch {
      return -Infinity;
    }
  }
  #fails() {
    this.#last = this.backup.now();
    try {
      whole(this.keep, JSON.stringify({at: this.#last}));
    } catch {
      /* no room for that either: then only this pane knows it */
    }
  }
  async #see() {
    const was = JSON.stringify(this.stands);
    await this.backup.note();
    this.stands = await this.backup.stands();
    this.missed = await this.backup.missed();
    if (JSON.stringify(this.stands) !== was) this.told();
  }
}

export {AGAIN, Backup, NIGHTS, Nightly, nightOf};
