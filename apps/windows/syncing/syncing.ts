// When the computer syncs, and into which folder (2026.12.27). How a file is
// synced is in cloud.ts, and how OneDrive is asked in onedrive.ts. It's the
// only way the courses come to a computer:
//   filling  the first time: you sign in, and the pane fills a folder of its
//            own. Nothing works from it yet
//   on       that folder has every file, so the pane, the agent's scripts, and
//            Git work from it
// Moved to another folder: everything is copied there and compared, and only
// then is that one used. The one before goes to Windows' recycle bin. The one
// place that says which folder is used is SETTING, which where.ts, where.py,
// and the workspace's home.py read. What's still written in the one before
// after that, such as what the pane saves as it closes, is brought over first.
import fs from 'node:fs';
import path from 'node:path';
import {
  Cloud,
  Quiet,
  Trouble,
  apart,
  back,
  beside,
  hash,
  hashNow,
  mb,
  passed,
} from './cloud.ts';
import {NONE, isLog, why} from '../device.log.ts';
import {joined} from './own.ts';
import {OWN, courses} from '../where.ts';
import {copied, copy, into, wholeLater, named, ready, whole} from '../whole.ts';
import {readOwn, wordsOf} from '../../shared/rules/sure.ts';
import type {Ask, Choice, Rules} from './cloud.ts';
import type {Live} from './live.ts';
import type {Drive} from './onedrive.ts';
import type {Says} from '../device.log.ts';

/** What only comes here if you say so. */
type Wanted = 'books' | 'vids';
/** What's kept of it. was: the folder before a move. closed: your say. */
interface Settings {
  readonly step: 'on' | 'filling';
  readonly mine: string;
  readonly off: Wanted[];
  readonly was?: string;
  readonly where?: string;
  readonly paused?: boolean;
  readonly closed?: boolean;
}
type Asked = Pick<
  Drive,
  | 'at'
  | 'download'
  | 'finish'
  | 'item'
  | 'list'
  | 'live'
  | 'move'
  | 'named'
  | 'remove'
  | 'signedIn'
  | 'signIn'
  | 'signOut'
  | 'since'
  | 'upload'
>;
type Line = Pick<Live, 'end' | 'on' | 'start'>;
export interface About {
  readonly drive: Asked;
  readonly live: (
    o: Pick<Live, 'address' | 'news'> & {state: () => void},
  ) => Line;
  readonly keep: string;
  readonly using?: string | null;
  readonly mine?: string;
  readonly setting?: string;
  readonly snapshot?: string;
  readonly near?: (where: string) => string | null;
  readonly told?: () => void;
  readonly came?: (files: number) => void;
  readonly rules?: Partial<Omit<Rules, 'kept'>>;
  readonly now?: () => number;
  /** What hears of a sync that failed, and of the next one that works. */
  readonly log?: Says;
}
/** A file as it was copied in a move: its size, time, and check value. */
interface Copied {
  readonly s: number;
  readonly t: number;
  readonly h: string;
}
/** What a move writes down: from which folder to which, and each file. */
interface Moved {
  readonly from: string;
  readonly to: string;
  readonly files: Record<string, Copied>;
}
/** A file as it was copied in a move: its size, time, and check value. */
interface Copied {
  readonly s: number;
  readonly t: number;
  readonly h: string;
}
/** What a move writes down: from which folder to which, and each file. */
interface Moved {
  readonly from: string;
  readonly to: string;
  readonly files: Record<string, Copied>;
}
/** A file as it was copied in a move: its size, time, and check value. */
interface Copied {
  readonly s: number;
  readonly t: number;
  readonly h: string;
}
/** What a move writes down: from which folder to which, and each file. */
interface Moved {
  readonly from: string;
  readonly to: string;
  readonly files: Record<string, Copied>;
}
/** How it stands, for Settings and the menu's button. */
export interface Status {
  readonly step: Settings['step'];
  readonly paused: boolean;
  readonly signedIn: boolean;
  readonly closed: boolean;
  readonly mine: string;
  readonly off: Wanted[];
  readonly late: Cloud['late'];
  readonly share: number | null;
  readonly size: number;
  readonly running: boolean;
  readonly doing: string;
  readonly trouble: string;
  readonly left: string;
  readonly last: number;
  readonly changed: boolean;
  readonly waits: number;
  readonly line: boolean;
  readonly asks: Array<Ask & {readonly path: string}>;
}

// ms: how often it looks by itself; after the last change here; for several
// messages at once
const LOOK = 60_000;
const REST = 3000;
const GATHER = 1000;
const SETTING = path.join(OWN, 'courses.folder.json');

/**
 * Which of the files that are only wanted if you say so this one is: 'books'
 * (the source files), 'vids' (the saved ones), or '' for all the rest, which is
 * always here. As in the Android app (Sync.kind), but this computer has all the
 * rest too.
 */
const kind = (p: string): Wanted | '' =>
  /^[^/]+\/source\//.test(p) &&
  !/\.(md|url)$/.test(p) &&
  !p.startsWith('study.pane/')
    ? 'books'
    : /^[^/]+\/_untracked\/source\/vids\//.test(p)
      ? 'vids'
      : '';

const read = <T extends object>(f: string): Partial<T> => {
  try {
    return readOwn(fs.readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
};
const stat = (f: string) => fs.statSync(f, {throwIfNoEntry: false});
const text = (o: object) => `${JSON.stringify(o, null, 1)}\n`;
const write = (f: string, o: object) => {
  whole(f, text(o));
};

/**
 * drive: onedrive.ts. live: makes the line that says when something changed
 * (live.ts). keep: this computer's own folder for it. using: the courses'
 * folder the pane works from, or null the first time.
 *  mine: the folder to fill then. near(where): where OneDrive's own program may
 *  have the files on this computer already. They're only read, and only while
 *  the folder is filled. told(): something to show changed. came(paths): files
 *  came down. rules: its, made, held, written (cloud.ts).
 */
/** The files in a folder, by their place in it. Not Git's own. */
function list(at: string) {
  const all = new Map<string, string>();
  const go = (rel: readonly string[]) => {
    for (const d of fs.readdirSync(path.join(at, ...rel), {
      withFileTypes: true,
    })) {
      if (passed(d.name) || d.name === '.git') continue;
      const p = [...rel, d.name];
      if (d.isDirectory()) {
        go(p);
      } else {
        all.set(p.join('/'), path.join(at, ...p));
      }
    }
  };
  go([]);
  return all;
}

class Syncing {
  readonly drive: Asked;
  readonly keep: string;
  readonly setting: string;
  readonly snapshot: string;
  readonly near: NonNullable<About['near']>;
  readonly told: () => void;
  readonly came: (files: number) => void;
  readonly rules: NonNullable<About['rules']>;
  readonly now: () => number;
  readonly log: Says;
  readonly file: string;
  /** What was copied in a move, to know what was written after it. */
  readonly copied: string;
  /** What couldn't be brought over after a move. */
  left: string[] = [];
  readonly line: Line;
  s: Settings;
  doing = '';
  trouble = '';
  /**
   * How many changes were seen here, and how many of them a sync that went well
   * began after. Until those are the same, something isn't in OneDrive yet.
   */
  seen = 0;
  synced = 0;
  /** How many files wait for a program, and when it last was all done. */
  waits = 0;
  last = 0;
  running = false;
  cloud: Cloud | null = null;
  timer: NodeJS.Timeout | null = null;
  next: NodeJS.Timeout | null = null;
  /** When the next look is. */
  at = 0;
  watch: fs.FSWatcher | null = null;
  going: Promise<void> | null = null;
  /** Whether there's to be another right after, and of everything. */
  more = false;
  every = false;

  constructor({
    drive,
    live,
    keep,
    using,
    mine = path.join(OWN, 'courses'),
    setting = SETTING,
    snapshot = 'study.pane/cloud.sync/tablet/snapshot.json',
    near = () => null,
    told = () => {},
    came = () => {},
    rules = {},
    now = Date.now,
    log = NONE,
  }: About) {
    this.log = log;
    this.drive = drive;
    this.keep = keep;
    this.setting = setting;
    this.snapshot = snapshot;
    this.near = near;
    this.told = told;
    this.came = came;
    this.rules = rules;
    this.now = now;
    this.file = path.join(keep, 'syncing.json');
    this.copied = path.join(keep, 'moved.json');
    // off: what isn't to be on this computer: 'books', 'vids'
    const {off = [], mine: had, step: _, ...rest} = read<Settings>(this.file);
    this.s = {
      step: using ? 'on' : 'filling',
      mine: using || had || mine,
      off,
      ...rest,
    };
    this.line = live({
      address: async () => drive.live(),
      news: () => {
        this.soon(GATHER);
      },
      state: () => {
        told();
      },
    });
  }
  save() {
    write(this.file, this.s);
    this.told();
  }

  /** The same for what you choose in Settings: the windows go on meanwhile. */
  async saves() {
    this.told();
    await wholeLater(this.file, () => text(this.s));
  }

  // ---- what you do

  async pause(on: boolean) {
    this.s = {...this.s, paused: on};
    if (on) {
      this.cloud?.stop();
    } else {
      this.soon(0);
    }
    await this.saves();
  }
  /**
   * Whether it goes on while the pane is closed (main.ts). It does, until you
   * say otherwise.
   */
  async whileClosed(on: boolean) {
    this.s = {...this.s, closed: on};
    await this.saves();
  }
  get goesOn() {
    return (
      this.s.step === 'on' && this.drive.signedIn && this.s.closed !== false
    );
  }
  /** Every file is here: the pane works from this folder from now on. */
  use() {
    write(this.setting, {courses: this.s.mine});
    this.s = {...this.s, step: 'on'};
    this.cloud = null; // the next one no longer fills
    this.save();
  }
  /**
   * Have the books, or the saved vids, on this computer, or only in OneDrive.
   */
  async want(which: string, on: boolean) {
    if (which !== 'books' && which !== 'vids') return;
    const rest = this.s.off.filter(x => x !== which);
    this.s = {...this.s, off: on ? rest : [...rest, which]};
    this.soon(0);
    await this.saves();
  }
  /** What's only in OneDrive: each file's full path here, as if it were. */
  away() {
    return new Set(
      Object.keys(this.cloud?.off ?? {}).map(p =>
        path.join(this.s.mine, ...p.split('/')),
      ),
    );
  }
  /** One of those, fetched to open it now. */
  async lend(file: string) {
    if (!this.cloud) {
      throw new Trouble(
        "The pane hasn't looked in your OneDrive yet. Try again in a moment.",
      );
    }
    return this.cloud.lend(
      path.relative(this.s.mine, file).split(path.sep).join('/'),
      path.join(this.keep, 'lent'),
    );
  }

  /**
   * Move the courses to another folder, an empty one. Gives what's wrong, or
   * nothing once it's done: then the pane starts again with it.
   */
  async move(to: string) {
    const from = this.s.mine;
    const inside = (a: string, b: string) =>
      !path.relative(a, b).startsWith('..') &&
      !path.isAbsolute(path.relative(a, b));
    if (inside(from, to) || inside(to, from)) {
      return "Pick a folder that isn't in the one they are in now, or around it.";
    }
    if (fs.existsSync(to) && fs.readdirSync(to).length) {
      return 'Pick an empty folder.';
    }
    if (this.left.length) return this.leftOver();
    await this.run();
    if (this.trouble) return this.trouble;
    this.stop();
    try {
      let size = 0;
      let done = 0;
      const all: Array<[p: string[], s: fs.Stats]> = [];
      const go = (rel: string[]) => {
        for (const d of fs.readdirSync(path.join(from, ...rel), {
          withFileTypes: true,
        })) {
          const p = [...rel, d.name];
          if (d.isDirectory()) {
            go(p);
          } else if (d.isFile() && !passed(d.name)) {
            const s = fs.statSync(path.join(from, ...p));
            all.push([p, s]);
            size += s.size;
          }
        }
      };
      go([]);
      fs.mkdirSync(to, {recursive: true});
      const room = fs.statfsSync(to);
      if (room.bavail * room.bsize < size + 2e9) {
        return `There isn't enough free space there for ${mb(size)}.`;
      }
      for (const [p, s] of all) {
        const f = path.join(to, ...p);
        fs.rmSync(f, {force: true}); // from a move that didn't get to its end
        await copied(path.join(from, ...p), f);
        done += s.size;
        this.doing = `Moving: ${mb(done)} of ${mb(size)}.`;
        this.told();
      }
      const same: Record<string, Copied> = {};
      const no = await this.differs(from, to, same);
      if (no.length) {
        return `Not everything arrived the same, so the pane stays where it is: ${no.slice(0, 3).join(', ')}.`;
      }
      // The setting comes last: up to then the pane stays where it is, and from
      // then on it knows which files are still to come
      write(this.copied, {from, to, files: same});
      this.cloud?.movedTo(to, Object.keys(same));
      this.s = {...this.s, mine: to, was: from};
      this.save();
      write(this.setting, {courses: to});
      return '';
    } catch (e) {
      if (this.s.mine !== from) {
        const {was: _, ...rest} = this.s;
        this.s = {...rest, mine: from};
        this.save();
      }
      return `It couldn't be moved, so the pane stays where it is: ${wordsOf(e)}`;
    } finally {
      this.doing = '';
      if (this.s.mine === from) this.start();
      this.told();
    }
  }
  /**
   * After a move, before the pane works from the new folder: what was written in
   * the one before since it was copied comes too. Never over something newer:
   * then both are there, and your progress is joined. What can't come is tried
   * again at the next start.
   */
  async bring() {
    const {was, mine} = this.s;
    this.left = [];
    if (!was || was === mine || !courses(mine) || !fs.existsSync(was)) return;
    const had = read<Moved>(this.copied);
    const files = had.from === was && had.to === mine ? had.files : null;
    // Moved by a version that noted nothing: what's from after the move
    const since = files ? 0 : (stat(this.setting)?.mtimeMs ?? Infinity);
    try {
      for (const [p, f] of list(was)) {
        try {
          const s = fs.statSync(f);
          const its = files?.[p];
          const isOld = its
            ? its.s === s.size && its.t === s.mtimeMs
            : s.mtimeMs < since;
          if (isOld) continue;
          const h = await hash(f);
          if (h !== its?.h) await this.brings(f, p, its?.h, h);
          if (files) {
            files[p] = {s: s.size, t: s.mtimeMs, h};
            write(this.copied, had);
          }
        } catch {
          this.left.push(p);
        }
      }
    } catch (e) {
      this.left.push(wordsOf(e));
    }
    this.told();
  }
  /** One of those. first: what was copied. h: what's in it now. */
  async brings(f: string, p: string, first: string | undefined, h: string) {
    const to = path.join(this.s.mine, ...p.split('/'));
    const seen = stat(to);
    const there = seen ? await hash(to) : null;
    if (there === h) return;
    if (there !== null && there !== first) {
      // Read and written in one step, so nothing is saved in between
      const both = joined(p, to, f);
      if (both !== null) {
        if (both !== fs.readFileSync(to, 'utf8')) whole(to, both);
        return;
      }
    }
    const isOver = there !== null && there === first;
    const at = there === null || isOver ? to : beside(to);
    fs.mkdirSync(path.dirname(at), {recursive: true});
    const part = ready(at);
    try {
      await copy(f, part);
      if ((await hash(part)) !== h) throw new Error('it was written meanwhile');
      // the one that's there gives way only as it was seen (cloud.ts)
      const had = isOver && seen ? apart(to, seen) : null;
      let isIn = false;
      try {
        isIn = (!isOver || !!had) && into(part, at);
      } finally {
        if (had && !fs.existsSync(to)) back(had, to);
      }
      if (had && (await hashNow(had)) === there) fs.rmSync(had);
      if (!isIn) throw new Error('the one there was written meanwhile');
      // the folder it came from goes once all of it is here
      if (!named(at)) throw new Error("the disk doesn't have it yet");
    } finally {
      fs.rmSync(part, {force: true});
    }
  }
  leftOver() {
    const n = this.left.length;
    return `${n === 1 ? 'A file' : `${n} files`} couldn't be brought over from the folder your courses were in before, so that one stays: ${this.left.slice(0, 3).join(', ')}. It's in ${this.s.was}, and is tried again when the pane starts.`;
  }
  /**
   * Once all of that is in the new folder, the one before goes to the recycle
   * bin. trash(folder).
   */
  async clear(trash: (folder: string) => Promise<unknown>) {
    const {was, mine} = this.s;
    // Not while the new one isn't there, such as on a disk that's not plugged in
    if (!was || was === mine || !courses(mine)) return;
    await this.bring(); // right before it goes
    if (this.left.length) return;
    if (fs.existsSync(was)) await trash(was);
    const {was: _, ...rest} = this.s;
    this.s = rest;
    fs.rmSync(this.copied, {force: true});
    this.save();
  }

  signOut() {
    this.stop();
    this.drive.signOut();
    this.trouble = '';
    this.told();
  }

  /**
   * The files that aren't the same in two folders. same: gets the size, the
   * time, and the check value of each one that is.
   */
  async differs(from: string, to: string, same: Record<string, Copied>) {
    const a = list(from);
    const b = list(to);
    const out: string[] = [];
    for (const p of new Set([...a.keys(), ...b.keys()])) {
      const f = a.get(p);
      const g = b.get(p);
      // Looked at first: what's written while it's read is newer than this
      const s = f ? fs.statSync(f) : null;
      if (s && f && g && s.size === fs.statSync(g).size) {
        const h = await hash(g);
        if (h === (await hash(f))) same[p] = {s: s.size, t: s.mtimeMs, h};
      }
      if (!same[p]) out.push(p);
      if (out.length >= 50) break;
    }
    return out;
  }

  kept(p: string) {
    const its = kind(p);
    return !its || !this.s.off.includes(its);
  }

  // ---- when

  start() {
    if (!this.drive.signedIn || this.timer) return;
    fs.mkdirSync(this.s.mine, {recursive: true});
    this.timer = setInterval(() => this.soon(0), LOOK);
    this.timer.unref();
    try {
      this.watch = fs.watch(this.s.mine, {recursive: true}, (_, f) => {
        if (f && passed(path.basename(f))) return;
        // it's nothing of yours that waits, and goes up with the next look. A
        // failed sync writes in it, so it'd bring the next one, and on
        if (f && isLog(f.replaceAll(path.sep, '/'))) return;
        this.saw();
        this.soon(REST);
      });
      this.watch.on('error', () => {});
    } catch {
      /* the look each minute finds it */
    }
    this.line.start();
    this.soon(0);
  }
  /**
   * Before the pane closes: what was written goes up first, for at most this
   * long.
   */
  async end(ms = 20_000) {
    if (this.timer && this.s.step === 'on') {
      await Promise.race([
        this.run(),
        new Promise<void>(resolve => {
          setTimeout(resolve, ms);
        }),
      ]);
    }
    this.stop();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.next) clearTimeout(this.next);
    this.timer = null;
    this.next = null;
    this.watch?.close();
    this.watch = null;
    this.line.end();
    this.cloud?.stop();
  }
  /**
   * Something was written here. It's known to wait from now on, and that's all:
   * Windows tells of it too, and that's when it syncs.
   */
  saw() {
    const isFirst = !this.changed;
    this.seen++;
    if (isFirst) this.told();
  }
  get changed() {
    return this.seen > this.synced;
  }
  soon(ms: number) {
    const at = this.now() + ms;
    if (this.next && this.at <= at && ms) return;
    if (this.next) clearTimeout(this.next);
    this.at = at;
    this.next = setTimeout(() => {
      this.next = null;
      void this.run();
    }, ms);
  }

  /** One at a time. One that's asked for meanwhile comes after it. */
  async run(all = false) {
    if (this.going) {
      this.more = true;
      this.every ||= all;
    } else {
      this.going = this.rounds(all).finally(() => {
        this.going = null;
      });
    }
    await this.going;
  }
  async rounds(all: boolean) {
    this.every ||= all;
    do {
      this.more = false;
      const {every} = this;
      this.every = false;
      await this.once(every);
    } while (this.more && !this.trouble && !this.s.paused);
  }
  async once(all: boolean) {
    if (this.s.paused || !this.drive.signedIn) return;
    this.running = true;
    this.told();
    const {seen} = this; // what's written from here on is for the next one
    try {
      const where = this.s.where || (await this.place());
      if (!this.s.where) this.s = {...this.s, where};
      if (this.cloud?.root !== this.s.mine) {
        this.cloud = new Cloud({
          root: this.s.mine,
          keep: this.keep,
          drive: this.drive,
          where,
          ...(this.s.step === 'filling' && {
            near: this.near(where),
            first: true,
          }),
          tell: t => {
            this.doing = t;
            this.told();
          },
          now: this.now,
          kept: p => this.kept(p),
          ...this.rules,
        });
      }
      const r = await this.cloud.run(all);
      this.trouble = '';
      this.log.worked('sync');
      this.synced = seen;
      this.waits = r.waits.filter(p => !isLog(p)).length; // nothing of yours
      this.last = this.now();
      if (r.came) this.came(r.came);
      if (this.s.step === 'filling' && !this.waits) {
        if (courses(this.s.mine)) {
          this.use();
        } else {
          throw new Trouble(
            `There's no course in ${this.s.where} in your OneDrive.`,
          );
        }
      }
    } catch (e) {
      // the others came all the same
      if (e instanceof Quiet && this.cloud?.came) this.came(this.cloud.came);
      if (!this.cloud?.stopped) {
        this.trouble =
          e instanceof Trouble ? e.message : `Syncing stopped: ${wordsOf(e)}`;
        this.log.failed('sync', why(e, e instanceof Trouble));
      }
    }
    this.running = false;
    this.doing = '';
    this.told();
  }
  /**
   * Where the courses are in OneDrive: the folder with the pane's own list for
   * the tablet in it. With no list yet, on the very first computer, the one
   * around the courses.
   */
  async place() {
    const find = async (end: string) =>
      (await this.drive.named(path.posix.basename(end)))
        .filter(p => p.endsWith(end))
        .map(p => p.slice(0, -end.length));
    let all = await find(`/${this.snapshot}`);
    if (!all.length) {
      all = [
        ...new Set(
          (await find('/agent/course/course.json')).map(p =>
            path.posix.dirname(p),
          ),
        ),
      ];
    }
    const [one] = all;
    if (!one) {
      throw new Trouble(
        "Your courses weren't found in your OneDrive. A course is a folder with agent/course/course.json in it.",
      );
    }
    if (all.length > 1) {
      throw new Trouble(
        `There's more than one folder with courses in your OneDrive: ${all.join(', ')}.`,
      );
    }
    return one;
  }

  /** For Settings, and the menu's button. */
  status(): Status {
    const {step, paused, mine, off} = this.s;
    const c = this.cloud;
    return {
      step,
      paused: !!paused,
      signedIn: this.drive.signedIn,
      closed: this.s.closed !== false,
      mine,
      off,
      late: c?.late ?? null,
      share: c?.share ?? null,
      size: Object.values(c?.state.files ?? {}).reduce(
        (n, f) => n + (f.s ?? 0),
        0,
      ),
      running: this.running,
      doing: this.doing,
      trouble: this.trouble,
      // Apart from that: it's never why a sign-in didn't work
      left: this.left.length ? this.leftOver() : '',
      last: this.last,
      changed: this.changed,
      waits: this.waits,
      line: this.line.on,
      asks: Object.entries(c?.state.asks ?? {})
        .filter(([, q]) => !q.pick)
        .map(([p, q]) => ({path: p, ...q})),
    };
  }
  choose(p: string, pick: Choice, here: string, there: string) {
    const ok = !!this.cloud?.choose(p, pick, here, there);
    if (ok) this.soon(0);
    return ok;
  }
}
export {Syncing, kind};
