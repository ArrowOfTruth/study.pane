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
import {whole} from './whole.ts';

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

/**
 * One kind of what's yours, on this computer: what waits to be written, this
 * device's own files, and what every other device has.
 */
class Kept<D extends object, C, W> {
  readonly home: Progress;
  readonly kind: Kind<D, C, W>;
  /** This device's changes that aren't in its file yet, by the course. */
  waits: Record<string, W> = {};
  /** A file on this computer that has those too, so none is lost if it stops. */
  safe = '';
  /** Whether it has them all the time, or only once they couldn't be written. */
  isAlways = false;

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
      this.waits = readOwn(text);
    } else {
      // the answers' until 2026.12.25: a line for each, and the last one can be
      // cut off
      for (const l of text.split('\n')) {
        try {
          const {course, line} = readOwn<{course: string; line: unknown}>(l);
          if (this.kind.fits(line)) {
            this.waits[course] = this.kind.add(this.waits[course], line);
          }
        } catch {
          /* not a whole one */
        }
      }
    }
  }
  /**
   * This device's own file of a course, with what waits. It throws when that
   * can't be read.
   */
  own(course: string): D {
    const d =
      this.home.load(this.file(course), this.kind) ?? this.kind.blank(course);
    const waits = this.waits[course];
    if (waits) this.kind.join(d, waits, this.home.device);
    return {...d, course};
  }
  /** Keep a change. Gives what went wrong, or nothing. */
  keep(course: string, change: unknown) {
    if (!this.kind.fits(change)) return "this can't be kept";
    const isFirst = !this.busy;
    this.waits[course] = this.kind.add(
      this.waits[course],
      change,
      this.home.device,
    );
    if (isFirst) this.home.told();
    try {
      if (this.isAlways) whole(this.safe, JSON.stringify(this.waits));
      return '';
    } catch (e) {
      return wordsOf(e);
    }
  }
  /**
   * Write what waits to this device's files. Returns the problems, one line
   * each; a course that failed keeps its changes for next time.
   */
  save() {
    const problems: string[] = [];
    for (const course of Object.keys(this.waits)) {
      try {
        const d = this.own(course);
        whole(this.file(course), said(this.kind, d));
        delete this.waits[course];
      } catch (e) {
        problems.push(`${course}${this.kind.ext}.json: ${wordsOf(e)}`);
      }
    }
    if (!this.safe) return problems;
    if (!problems.length) {
      fs.rmSync(this.safe, {force: true});
    } else if (!this.isAlways) {
      try {
        whole(this.safe, JSON.stringify(this.waits));
      } catch (e) {
        problems.push(`${path.basename(this.safe)}: ${wordsOf(e)}`);
      }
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
          this.kind.join(d, waits, this.home.device);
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
    const waits = this.kept.progress.waits[course];
    if (waits) all.push(waits);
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
    this.kept.progress.keep(course, {id, patch, now: Date.now(), newest});
  }

  /** A sitting with a vid. */
  record(course: string, sitting: Sitting) {
    this.kept.progress.keep(course, {sitting});
  }

  /** Write everything that waits. Returns the problems, one line each. */
  save() {
    return Object.values(this.kept).flatMap(k => (k.busy ? k.save() : []));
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
