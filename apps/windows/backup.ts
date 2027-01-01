// The nightly backup: once a night, everything you wrote is copied out of the
// folder that syncs, so a fault in the syncing can't reach every copy of it
// (2027.01.01). That's each course's wkshts and class notes (the kinds marked
// "yours" in kinds.json), and all of the progress.
//   backups/                beside the courses' folder, and never in it
//     2027.01.01/           one for each night, with the same paths inside
//     study.pane.json       that the folder is the pane's, and how much room
//                           all the nights took after the last one
//     half.night/           one that's being made, or that's being removed
// A night is made in half.night, and gets its name only once all of it is there
// and on the disk. A file that's the same as in the night before is a hard link
// to that one, so it takes its room once. It's never a link to the file in the
// courses' folder: a program that writes that one where it is would change
// every night with it.
import fs from 'node:fs';
import path from 'node:path';
import {Said, codeOf, readOwn} from '../shared/rules/sure.ts';
import {passed} from './syncing/cloud.ts';
import {KINDS} from './where.ts';
import type {KindOf} from './courses.ts';

/** How many nights are kept. */
const NIGHTS = 30;
/** From this hour on it's the next night. */
const HOUR = 2;
/** How often a file is tried that changes meanwhile, or that's locked. */
const TRIES = 5;
/** What stays free on the disk, so that what you write still has room. */
const SPARE = 1e9;
const CHUNK = 1 << 20;
const PROGRESS = 'study.pane/cloud.sync/progress';
const HALF = 'half.night';
const MARK = 'study.pane.json';
const NIGHT = /^\d{4}\.\d\d\.\d\d$/;
/** What a program that has a file open answers with, and what may soon pass. */
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOENT']);

/** What's written down about the last night. */
interface Mark {
  readonly night: string;
  /** How much room all the nights take, in bytes. */
  readonly size: number;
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
   * The files that were locked, or kept changing. Each is there as it was the
   * night before, if it was.
   */
  readonly missed: readonly string[];
}
export interface About {
  /** The courses' folder. */
  readonly home: string;
  /** The pane's own folder, for when there's no place beside the courses. */
  readonly own: string;
  readonly now?: () => number;
  /** How long to wait before a file is tried again, in ms. */
  readonly pause?: number;
  readonly copy?: (from: string, to: string) => Promise<void>;
  readonly link?: (from: string, to: string) => Promise<void>;
  /** How much is free on the disk of this folder, in bytes. */
  readonly free?: (at: string) => Promise<number>;
}

const stat = async (f: string) => fs.promises.stat(f, {bigint: true});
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
    if (codeOf(e) === 'ENOENT') return [];
    throw e;
  }
}

/** Every file in this folder of top, by its path in top. */
async function within(top: string, folder: string): Promise<string[]> {
  const out: string[] = [];
  for (const d of await names(path.join(top, folder))) {
    const p = folder ? `${folder}/${d.name}` : d.name;
    if (d.isDirectory()) {
      out.push(...(await within(top, p)));
    } else if (d.isFile() && !passed(d.name)) {
      out.push(p);
    }
  }
  return out;
}

/** Whether two files have the very same bytes. */
async function isSame(one: string, other: string) {
  const a = await fs.promises.open(one);
  try {
    const b = await fs.promises.open(other);
    try {
      if ((await a.stat()).size !== (await b.stat()).size) return false;
      const x = Buffer.alloc(CHUNK);
      const y = Buffer.alloc(CHUNK);
      for (let at = 0; ;) {
        const {bytesRead: n} = await a.read(x, 0, CHUNK, at);
        const {bytesRead: m} = await b.read(y, 0, CHUNK, at);
        if (n !== m || !x.subarray(0, n).equals(y.subarray(0, m))) return false;
        if (!n) return true;
        at += n;
      }
    } finally {
      await b.close();
    }
  } finally {
    await a.close();
  }
}

/** Wait until the disk has all of a file that was just written. */
async function settle(f: string) {
  const its = await fs.promises.open(f, 'r+');
  try {
    await its.sync();
  } finally {
    await its.close();
  }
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
 * from it. With the courses at the top of a disk, in the pane's own folder.
 */
function placeOf(home: string, own: string) {
  const top = path.dirname(path.resolve(home));
  const at = top === path.resolve(home) ? own : top;
  const place = ['backups', 'study.pane.backups']
    .map(name => path.join(at, name))
    .find(f => isOurs(f));
  if (!place) {
    throw new Said(`There are other files in ${path.join(at, 'backups')}.`);
  }
  return place;
}

class Backup {
  readonly home: string;
  readonly own: string;
  readonly now: () => number;
  readonly pause: number;
  readonly copy: NonNullable<About['copy']>;
  readonly link: NonNullable<About['link']>;
  readonly free: NonNullable<About['free']>;
  /** The night that's being made. */
  going: Promise<Night> | null = null;

  constructor({
    home,
    own,
    now = Date.now,
    pause = 1000,
    copy = async (from, to) => fs.promises.copyFile(from, to),
    link = async (from, to) => fs.promises.link(from, to),
    free = async at => {
      const room = await fs.promises.statfs(at);
      return room.bavail * room.bsize;
    },
  }: About) {
    this.home = home;
    this.own = own;
    this.now = now;
    this.pause = pause;
    this.copy = copy;
    this.link = link;
    this.free = free;
  }

  /** The folder they're in. It may not be there yet. */
  get at() {
    return placeOf(this.home, this.own);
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
    return !(await this.nights()).includes(nightOf(this.now()));
  }

  /** When the last night was made, and the room all take. null: there's none. */
  async stands(): Promise<Stands | null> {
    let night = '';
    let made = 0;
    for (const name of await this.nights()) {
      const {mtimeMs} = await fs.promises.stat(this.#in(name));
      if (mtimeMs > made) [night, made] = [name, mtimeMs];
    }
    if (!night) return null;
    const mark = this.#mark();
    const isLast = mark.night === night && mark.size !== undefined;
    return {made, size: isLast ? mark.size : await this.#size()};
  }

  /** Make this night's copy. Asked twice at once, it's made once. */
  async run() {
    this.going ??= this.#make().finally(() => {
      this.going = null;
    });
    return this.going;
  }

  async #make(): Promise<Night> {
    const made = this.now();
    const night = nightOf(made);
    const before = (await this.nights()).toReversed();
    const files = await this.#yours();
    if (!files.length) {
      throw new Said(`There's nothing of yours in ${this.home} to copy.`);
    }
    await fs.promises.mkdir(this.at, {recursive: true});
    // from here on the folder is the pane's
    if (!fs.existsSync(this.#in(MARK))) await this.#write({});
    const half = this.#in(HALF);
    await remove(half); // one that was cut off
    const missed: string[] = [];
    let count = 0;
    try {
      for (const p of files) {
        const how = await this.#one(p, path.join(half, p), before);
        if (how === 'missed') missed.push(p);
        if (how !== 'gone') count++;
      }
      await fs.promises.utimes(half, made / 1000, made / 1000); // for stands()
      await this.#rename(half, this.#in(night));
    } catch (e) {
      await remove(half).catch(() => {}); // or at the next start
      throw e;
    }
    await this.#clear(night);
    await this.#write({night, size: await this.#size()});
    return {night, files: count, missed};
  }

  /** Every file you wrote, by its path in the courses' folder. */
  async #yours() {
    const out = await within(this.home, PROGRESS);
    for (const d of await names(this.home)) {
      if (!d.isDirectory()) continue;
      for (const p of places()) {
        out.push(...(await within(this.home, `${d.name}/${p}`)));
      }
    }
    return out;
  }

  /**
   * Put one file in the night: as a link to the newest earlier copy, if that's
   * the same, and else as a copy. One that changes meanwhile is copied again.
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
      try {
        isGone = false;
        if (had && (await isSame(from, had))) {
          await this.#again(had, to);
          return 'same';
        }
        const was = await stat(from);
        if ((await this.free(this.at)) - Number(was.size) < SPARE) {
          throw new Said("There isn't enough free space for the nightly copy.");
        }
        await this.copy(from, to);
        const now = await stat(from);
        if (
          was.size === now.size &&
          was.mtimeNs === now.mtimeNs &&
          was.ino === now.ino &&
          (await stat(to)).size === now.size
        ) {
          const time = Number(now.mtimeMs) / 1000;
          await fs.promises.utimes(to, time, time);
          await settle(to);
          return 'new';
        }
      } catch (e) {
        if (!BUSY.has(codeOf(e))) throw e;
        isGone = codeOf(e) === 'ENOENT';
      }
    }
    await fs.promises.rm(to, {force: true});
    if (isGone && !(await isThere(from))) return 'gone';
    if (had) await this.#again(had, to);
    return 'missed';
  }

  /** An earlier copy once more: a link, or a copy on a disk that has none. */
  async #again(had: string, to: string) {
    await fs.promises.rm(to, {force: true});
    try {
      await this.link(had, to);
    } catch {
      const {size, mtimeMs} = await fs.promises.stat(had);
      if ((await this.free(this.at)) - size < SPARE) {
        throw new Said("There isn't enough free space for the nightly copy.");
      }
      await fs.promises.copyFile(had, to);
      await fs.promises.utimes(to, mtimeMs / 1000, mtimeMs / 1000);
      await settle(to);
    }
  }

  /** Keep the newest nights, and never remove the one that was just made. */
  async #clear(made: string) {
    const rest = (await this.nights()).filter(night => night !== made);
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
      for (const p of await within(this.#in(night), '')) {
        const s = await stat(path.join(this.#in(night), p));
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
  async #write(mark: Partial<Mark>) {
    const part = this.#in(`${MARK}.tmp`);
    await fs.promises.writeFile(part, `${JSON.stringify(mark)}\n`);
    await settle(part);
    await this.#rename(part, this.#in(MARK));
  }
  /** Move it. A program that looks for viruses can have it open for a moment. */
  async #rename(from: string, to: string) {
    for (let n = 1; ; n++) {
      try {
        await fs.promises.rename(from, to);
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

export {Backup, NIGHTS, nightOf};
