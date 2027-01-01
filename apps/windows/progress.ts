// Your progress, synced by OneDrive. Each device writes only its own files, so
// two of them can never overwrite each other:
//   cloud.sync/progress/devices/<device>/<course>.json
//     what you did on that device. The Android app writes these too
//   cloud.sync/progress/<course>.json
//     everything from before 2026.12.22. It still counts, and is never written
//     again
// All of it was in study.pane/progress/ until 2026.12.22. A computer still
// running the older pane can bring that folder back, so it's read as well
// whenever it's there, and never written.
// A device's file:
//   items: { "<item id>": { done, at, length, watched: [[from, to], ...],
//                           set: { done, at, ... } } }
//     Times in a vid are in seconds. "set" is when each one last changed, in
//     ms, so the newest wins (apps/shared/rules/rules.ts puts them together)
//   log: [ { id, start, seconds } ]
//     each sitting with a vid, and how much of it was played
// devices/<device>/<course>.cards.json and <course>.notes.json are the other
// kinds of what's yours (apps/shared/rules/yours.ts), each in a file of its
// own. devices/<device>/all.colors.json has the calendar's colors, for all the
// courses together.
// A section's or book wksht's id names its book (read:ch.18:hale:18-4). Before
// 2026.12.22 it didn't (read:ch.18:18-4): that entry still counts until the
// item next changes.
import fs from 'node:fs';
import path from 'node:path';
import {KIND as CARDS} from '../shared/rules/cards.ts';
import {KIND as NOTES} from '../shared/rules/notebook.ts';
import {KIND as COLORS} from '../shared/rules/palette.ts';
import * as rules from '../shared/rules/rules.ts';
import type {Entry, Sitting} from '../shared/rules/rules.ts';
import type {DeviceFile} from '../shared/rules/list.ts';
import {
  codeOf,
  hasFields,
  readOwn,
  sure,
  wordsOf,
} from '../shared/rules/sure.ts';
import {YOURS} from '../shared/rules/yours.ts';
import type {Kind} from '../shared/rules/yours.ts';
import {away, wholeLater, whole} from './whole.ts';

/** A computer's name as a folder name: MY-PC -> my.pc */
const folderName = (s: string) =>
  s
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '.')
    .replaceAll(/^\.|\.$/g, '') || 'computer';

/** A file of this kind, as text. */
const said = <D>(kind: Pick<Kind<D, never, never>, 'text'>, d: D) =>
  kind.text ? kind.text(d) : `${JSON.stringify(d, null, 1)}\n`;

/**
 * One device's own file from two versions of it, a and b, as text. at: its place
 * in the courses' folder. Null when it isn't such a file, or when they can't be
 * joined: one makes no sense, or a newer version of the pane wrote it.
 */
function joined(at: string, a: string, b: string) {
  const [, me, name] =
    /^study\.pane\/cloud\.sync\/progress\/devices\/([^/]+)\/([^/]+)\.json$/.exec(
      at,
    ) ?? [];
  if (!me || !name) return null;
  const kinds = Object.values(YOURS);
  const kind =
    kinds.find(k => k.ext && name.endsWith(k.ext)) ??
    sure(kinds.find(k => !k.ext));
  const mine = fs.readFileSync(a, 'utf8');
  const other = fs.readFileSync(b, 'utf8');
  try {
    const d = kind.parse(mine);
    kind.both(d, kind.parse(other), me);
    return said(kind, d);
  } catch {
    return null;
  }
}

/** What the file on this computer has, while a part of it is being written. */
interface Parts<W> {
  readonly parts: Array<Record<string, W>>;
}

/**
 * One kind of what's yours, on this computer: what waits to be written, this
 * device's own files, and what every other device has.
 *   The disk is waited for in the back (whole.ts, wholeLater), so you can do more
 * while something is written. That's a part of its own, and only the parts that
 * were in a file go once the disk has it.
 */
class Kept<D extends object, C, W> {
  readonly home: Progress;
  readonly kind: Kind<D, C, W>;
  /**
   * This device's changes that the disk doesn't have in its file yet, by the
   * course, in the order they were made.
   */
  waits: Record<string, W[]> = {};
  /** A file on this computer that has those too, so none is lost if it stops. */
  safe = '';
  /** Whether it has them all the time, or only once they couldn't be written. */
  isAlways = false;
  /** The courses that couldn't be written the last time. */
  failed = new Set<string>();
  /** The parts that are on their way to a file: nothing more goes in one. */
  going = new Set<W>();
  /** What was done since those, to put it with them if they don't get there. */
  since: Record<string, C[]> = {};
  /** How many changes there were, and how many of them the safe file had. */
  made = 0;
  had = 0;
  saving: Promise<string[]> | null = null;
  after: Promise<string[]> | null = null;

  constructor(home: Progress, kind: Kind<D, C, W>) {
    this.home = home;
    this.kind = kind;
  }
  get busy() {
    return Object.keys(this.waits).length > 0;
  }
  file(course: string) {
    return this.home.file(`${course}${this.kind.ext}`);
  }

  /**
   * Keep what waits in a file in this folder until it's written, and take up
   * what is still in it. A kind that's saved every few seconds anyway goes there
   * only when it couldn't be written: the pane may be closed before it can.
   */
  keepIn(folder: string) {
    this.isAlways = !!this.kind.safe;
    this.safe = path.join(
      folder,
      this.kind.safe ?? `${this.kind.what}.unsaved.json`,
    );
    let text = '';
    let its: unknown = null;
    try {
      text = fs.readFileSync(this.safe, 'utf8');
    } catch {
      return;
    }
    try {
      its = JSON.parse(text);
    } catch {
      /* lines */
    }
    if (hasFields(its) && !its['line']) {
      const all = Array.isArray(its['parts'])
        ? readOwn<Parts<W>>(text).parts
        : [readOwn<Record<string, W>>(text)];
      for (const [course, w] of all.flatMap(x => Object.entries(x))) {
        (this.waits[course] ??= []).push(w);
      }
    } else {
      // the answers' until 2026.12.25: a line for each, and the last one can be
      // cut off
      for (const l of text.split('\n')) {
        try {
          const {course, line} = readOwn<{course: string; line: unknown}>(l);
          if (this.kind.fits(line)) this.add(course, line);
        } catch {
          /* not a whole one */
        }
      }
    }
  }
  /** What the safe file has: one part for each course, or more in their order. */
  private said() {
    const parts: Array<Record<string, W>> = [];
    for (const [course, all] of Object.entries(this.waits)) {
      for (const [n, w] of all.entries()) (parts[n] ??= {})[course] = w;
    }
    return JSON.stringify(parts.length > 1 ? {parts} : (parts[0] ?? {}));
  }
  /** Put a change with what waits, but never in a part that's on its way. */
  private add(course: string, change: C) {
    const all = this.waits[course] ?? [];
    this.waits[course] = all;
    const last = all.at(-1);
    if (last !== undefined && !this.going.has(last)) {
      all[all.length - 1] = this.kind.add(last, change);
    } else {
      all.push(this.kind.add(undefined, change));
    }
    this.since[course]?.push(change);
  }
  /**
   * This device's own file of a course, with what waits, or with these parts of
   * it. It throws when that can't be read.
   */
  own(course: string, parts = this.waits[course] ?? []): D {
    const d =
      this.home.load(this.file(course), this.kind) ?? this.kind.blank(course);
    // what's in the file already isn't put in it twice (yours.ts, join)
    for (const w of parts) this.kind.join(d, w, this.home.device);
    return {...d, course};
  }
  /**
   * Keep a change. It counts at once. Gives what went wrong, or nothing, once
   * the disk has it.
   */
  async keep(course: string, change: unknown) {
    if (!this.kind.fits(change)) return "this can't be kept";
    const isFirst = !this.busy;
    this.add(course, change);
    this.made++;
    if (isFirst) this.home.told();
    try {
      if (this.isAlways) await this.keptSafe();
      return '';
    } catch (e) {
      return wordsOf(e);
    }
  }
  /** Have the safe file as it should be by then: with what waits, or gone. */
  private async keptSafe() {
    let made = 0;
    await wholeLater(this.safe, () => {
      ({made} = this);
      if (this.busy && (this.isAlways || this.failed.size)) return this.said();
      fs.rmSync(this.safe, {force: true});
      return null;
    });
    this.had = Math.max(this.had, made);
  }

  /**
   * Write what waits to this device's files. Returns the problems, one line
   * each, once the disk has the rest; a course that failed keeps its changes for
   * next time. One at a time: what's asked for meanwhile is done once after it.
   */
  async save(): Promise<string[]> {
    if (!this.saving) {
      this.saving = this.saves().finally(() => {
        this.saving = null;
      });
      return this.saving;
    }
    this.after ??= this.saving.then(async () => {
      this.after = null;
      return this.save();
    });
    return this.after;
  }
  private async saves() {
    const all = Object.entries(this.waits).map(
      ([course, parts]) => [course, [...parts]] as const,
    );
    for (const [course, parts] of all) {
      for (const w of parts) this.going.add(w);
      this.since[course] = [];
    }
    // The safe file never has less than the files get: after a crash it would
    // put an older version of a note over the newer one
    if (this.isAlways && this.had < this.made) {
      await this.keptSafe().catch(() => {});
    }
    const problems = (
      await Promise.all(
        all.map(async ([course, parts]) => this.writes(course, parts)),
      )
    ).flat();
    for (const w of all.flatMap(([, parts]) => parts)) this.going.delete(w);
    this.since = {};
    if (this.safe && !(this.isAlways && this.busy)) {
      try {
        await this.keptSafe();
      } catch (e) {
        problems.push(`${path.basename(this.safe)}: ${wordsOf(e)}`);
      }
    }
    return problems;
  }
  /** Write these parts to a course's file. */
  private async writes(course: string, parts: readonly W[]) {
    const file = this.file(course);
    let text = '';
    try {
      await wholeLater(file, () => {
        // all of it can have been written meanwhile, as the pane closed
        const its = parts.filter(w => this.waits[course]?.includes(w));
        if (!its.length) return null;
        text = said(this.kind, this.own(course, its));
        return text;
      });
      this.drop(course, parts);
      return [];
    } catch (e) {
      this.failed.add(course);
      this.again(course, parts, file, text);
      return [this.problem(course, e)];
    }
  }
  private problem(course: string, e: unknown) {
    return `${course}${this.kind.ext}.json: ${wordsOf(e)}`;
  }
  /** These are in the file, and the disk has it. */
  private drop(course: string, parts: readonly W[]) {
    this.failed.delete(course);
    this.home.wrote();
    const left = this.waits[course]?.filter(w => !parts.includes(w)) ?? [];
    if (left.length) this.waits[course] = left;
    else delete this.waits[course];
  }
  /**
   * They didn't get there, so what was done meanwhile goes with them: one part
   * again, however often it's tried. Unless the file has them, and only its name
   * couldn't be waited for: then they stay apart, or a note would be in it twice.
   */
  private again(
    course: string,
    parts: readonly W[],
    file: string,
    text: string,
  ) {
    const all = this.waits[course];
    const more = this.since[course];
    const last = parts.at(-1);
    if (!all || last === undefined || !more?.length || !all.includes(last)) {
      return;
    }
    try {
      if (text && fs.readFileSync(file, 'utf8') === text) return;
    } catch {
      /* it isn't there, or can't be read: then it doesn't have them */
    }
    let one: W = last;
    for (const change of more) one = this.kind.add(one, change);
    this.waits[course] = [...all.slice(0, all.indexOf(last)), one];
  }
  /**
   * The same before the next line runs, also for what's on its way: the pane
   * closes, or Windows does.
   */
  saveNow() {
    const problems: string[] = [];
    if (!this.busy) return problems;
    try {
      // as in saves()
      if (this.isAlways && this.had < this.made) {
        whole(this.safe, this.said());
        this.had = this.made;
      }
    } catch {
      /* then it's all the more needed in the files */
    }
    for (const [course, parts] of Object.entries(this.waits)) {
      try {
        whole(this.file(course), said(this.kind, this.own(course)));
        this.drop(course, parts);
      } catch (e) {
        this.failed.add(course);
        problems.push(this.problem(course, e));
      }
    }
    if (!this.safe) return problems;
    try {
      if (!this.busy) away(this.safe);
      else if (!this.isAlways) whole(this.safe, this.said());
    } catch (e) {
      problems.push(`${path.basename(this.safe)}: ${wordsOf(e)}`);
    }
    return problems;
  }
  /**
   * A course's, from every device: { files: [{ device, text }], stamp }. One
   * that can't be read has no text. What's in them is for the kind's own file
   * to say.
   */
  all(course: string) {
    const files: DeviceFile[] = [];
    const stamp: string[] = [];
    const me = path.join(this.home.devices, this.home.device);
    for (const [name, dir, device] of this.home.folders()) {
      const file = path.join(dir, `${course}${this.kind.ext}.json`);
      const its = {device: name.replace(/\/$/, ''), text: ''};
      const waits = this.waits[course];
      if (!device) continue;
      try {
        if (dir === me) {
          const d = this.own(course);
          its.text = JSON.stringify(d);
          stamp.push(JSON.stringify(this.kind.mark(d)));
        } else {
          const {mtimeMs, size} = fs.statSync(file);
          its.text = fs.readFileSync(file, 'utf8');
          stamp.push(`${name}${mtimeMs},${size}`);
        }
      } catch (e) {
        if (codeOf(e) === 'ENOENT') continue;
        stamp.push(`${name}${wordsOf(e)}`);
        // what you just did still counts
        if (dir === me && waits) {
          const d = this.kind.blank(course);
          for (const w of waits) this.kind.join(d, w, this.home.device);
          files.push({...its, text: JSON.stringify(d)});
          stamp.push(JSON.stringify(this.kind.mark(d)));
        }
      }
      files.push(its);
    }
    return {files, stamp: stamp.join(',')};
  }
}

/** A folder with files in it: its name for a message, and its path. */
type Folder = [name: string, dir: string, isDevice: boolean];

class Progress {
  readonly dir: string;
  readonly roots: string[];
  readonly devices: string;
  readonly device: string;
  readonly kept;
  /** Something waits to be written, and before that nothing of its kind did. */
  told: () => void = () => {};
  /** Some of it just went in a file, and doesn't wait anymore. */
  wrote: () => void = () => {};

  /** What couldn't be saved the last time: the files, by their place in top. */
  late(top: string) {
    return Object.values(this.kept)
      .flatMap(k => [...k.failed].map(c => path.relative(top, k.file(c))))
      .filter(f => !f.startsWith('..') && !path.isAbsolute(f))
      .map(f => f.replaceAll('\\', '/'));
  }

  /** readOnly: only to look, so not even this device's folder is made. */
  constructor(dir: string, device: string, old = '', readOnly = false) {
    this.dir = dir;
    this.roots = old ? [dir, old] : [dir];
    this.devices = path.join(dir, 'devices');
    this.device = folderName(device);
    this.kept = {
      progress: new Kept(this, rules.KIND),
      cards: new Kept(this, CARDS),
      notes: new Kept(this, NOTES),
      colors: new Kept(this, COLORS),
    };
    if (!readOnly) {
      fs.mkdirSync(path.join(this.devices, this.device), {recursive: true});
    }
  }

  /** Whether anything waits to be written. */
  get busy() {
    return Object.values(this.kept).some(k => k.busy);
  }
  file(course: string, device = this.device) {
    return path.join(this.devices, device, `${course}.json`);
  }

  /**
   * A progress file. Null if there is none; an unreadable one throws, so it is
   * never written over.
   */
  load<D>(file: string, kind: Pick<Kind<D, never, never>, 'parse'>) {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (codeOf(e) === 'ENOENT') return null;
      throw e;
    }
    return kind.parse(text);
  }

  /**
   * Every folder with progress files in it: [its name for a message, its path,
   * whether it's a device's].
   */
  folders(): Folder[] {
    const list = (d: string) => {
      try {
        return fs.readdirSync(d, {withFileTypes: true});
      } catch (e) {
        if (codeOf(e) === 'ENOENT') return [];
        throw e;
      }
    };
    return this.roots.flatMap((root, n): Folder[] => {
      const name = n ? 'old progress folder: ' : '';
      const devices = path.join(root, 'devices');
      return [
        [name, root, false],
        ...list(devices)
          .filter(d => d.isDirectory())
          .map((d): Folder => [
            `${name}${d.name}/`,
            path.join(devices, d.name),
            true,
          ]),
      ];
    });
  }

  /**
   * A course's progress from every device, the changes not written yet
   * included.
   *  of(id, was): what's known about an item; `was` is the id it had before.
   *  problems: the files that can't be read.
   */
  get(course: string) {
    const problems: string[] = [];
    interface One {
      readonly items: Record<string, Entry>;
      readonly time?: number;
    }
    const first: Array<Required<One>> = [];
    const all: One[] = [];
    for (const [name, dir, device] of this.folders()) {
      const file = path.join(dir, `${course}.json`);
      try {
        const d = this.load(file, rules.KIND);
        if (d) {
          (device ? all : first).push({
            items: d.items,
            time: fs.statSync(file).mtimeMs,
          });
        }
      } catch (e) {
        problems.push(`${name}${course}.json (${wordsOf(e)})`);
      }
    }
    // these don't say when a place in a vid was saved, so the newer file's
    // counts
    first.sort((a, b) => b.time - a.time);
    all.push(...(this.kept.progress.waits[course] ?? []));
    const of = (id: string, was?: string | null) =>
      rules.merge([
        ...first.map(f => f.items[id] ?? (was && f.items[was])),
        ...all.map(f => f.items[id]),
      ]);
    return {of, problems};
  }

  change(course: string, id: string, patch: Entry, was?: string | null) {
    // a place doesn't need to be: it's saved every second
    const one = (['done', 'planned'] as const).find(k => k in patch);
    const newest = one ? this.get(course).of(id, was).set[one] : 0;
    void this.kept.progress.keep(course, {
      id,
      patch,
      now: Date.now(),
      newest,
    });
  }

  /** A sitting with a vid. */
  record(course: string, sitting: Sitting) {
    void this.kept.progress.keep(course, {sitting});
  }

  /**
   * Write everything that waits. Returns the problems, one line each, once the
   * disk has the rest.
   */
  async save() {
    const all = Object.values(this.kept).filter(k => k.busy);
    return (await Promise.all(all.map(async k => k.save()))).flat();
  }
  /** The same before the next line runs: the pane closes, or Windows does. */
  saveNow() {
    return Object.values(this.kept).flatMap(k => k.saveNow());
  }

  /**
   * The second copies, which the pane doesn't read: OneDrive's
   * (kite.101-MY-PC.json), and the pane's own (kite.101.copy.2.json), of one
   * that couldn't be joined.
   */
  conflicts(courses: readonly string[]) {
    const ends = Object.values(YOURS)
      .filter(k => !k.whole)
      .map(k => k.ext);
    const shared = Object.values(YOURS).flatMap(k =>
      k.whole ? [k.whole + k.ext] : [],
    );
    const ok = new Set(
      [...shared, ...courses.flatMap(c => ends.map(e => `${c}${e}`))].map(
        f => `${f}.json`,
      ),
    );
    return this.folders()
      .filter(([, dir]) => fs.existsSync(dir))
      .flatMap(([name, dir]) =>
        fs
          .readdirSync(dir)
          .filter(
            f =>
              f.endsWith('.json') &&
              !ok.has(f) &&
              (shared.some(w => f.startsWith(w)) ||
                courses.some(
                  c =>
                    f.startsWith(`${c}-`) ||
                    f.startsWith(`${c} `) ||
                    f.startsWith(`${c}.copy.`) ||
                    ends.some(e => e && f.startsWith(`${c}${e}`)),
                )),
          )
          .map(f => name + f),
      );
  }
}

export {Progress, joined};
