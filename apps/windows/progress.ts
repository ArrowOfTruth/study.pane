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
import '../shared/rules/cards.ts';
import '../shared/rules/notebook.ts';
import '../shared/rules/palette.ts';
import * as rules from '../shared/rules/rules.ts';
import {YOURS} from '../shared/rules/yours.ts';
// these three put their own kind on that list

/** A computer's name as a folder name: MY-PC -> my.pc */
const folderName = s =>
  s
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '.')
    .replaceAll(/^\.|\.$/g, '') || 'computer';

/**
 * Put a file in place whole, so there's never half of one. OneDrive can hold it
 * for a moment: then it's written over.
 */
function write(to, text) {
  const tmp = `${to}.tmp`;
  fs.mkdirSync(path.dirname(to), {recursive: true});
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, to);
  } catch {
    fs.writeFileSync(to, text);
    fs.rmSync(tmp, {force: true});
  }
}

/** A file of this kind, as text. */
const said = (kind, d) =>
  kind.text ? kind.text(d) : `${JSON.stringify(d, null, 1)}\n`;

/**
 * One device's own file from two versions of it, a and b, as text. at: its place
 * in the courses' folder. Null when it isn't such a file, or when they can't be
 * joined: one makes no sense, or a newer version of the pane wrote it.
 */
function joined(at, a, b) {
  const [, me, name] =
    /^study\.pane\/cloud\.sync\/progress\/devices\/([^/]+)\/([^/]+)\.json$/.exec(
      at,
    ) || [];
  if (!name) return null;
  const kinds = Object.values(YOURS);
  const kind =
    kinds.find(k => k.ext && name.endsWith(k.ext)) || kinds.find(k => !k.ext);
  const [mine, other] = [a, b].map(f => fs.readFileSync(f, 'utf8'));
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
class Kept {
  constructor(home, kind) {
    this.home = home;
    this.kind = kind;
    // course -> this device's changes that aren't in its file yet, as the kind
    // keeps them
    this.waits = {};
    // a file on this computer that has those too, so none is lost if it stops:
    // `keepIn(folder)`
    this.safe = '';
  }
  get busy() {
    return Object.keys(this.waits).length > 0;
  }
  file(course) {
    return this.home.file(`${course}${this.kind.ext}`);
  }

  /**
   * Keep what waits in a file in this folder until it's written, and take up
   * what is still in it. Not for a kind that's saved every few seconds anyway.
   */
  keepIn(folder) {
    if (!this.kind.safe) return;
    this.safe = path.join(folder, this.kind.safe);
    let text = '';
    let whole = null;
    try {
      text = fs.readFileSync(this.safe, 'utf8');
    } catch {
      return;
    }
    try {
      whole = JSON.parse(text);
    } catch {
      /* lines */
    }
    if (whole && !whole.line) {
      this.waits = whole;
    } else {
      // the answers' until 2026.12.25: a line for each, and the last one can be
      // cut off
      for (const l of text.split('\n')) {
        try {
          const {course, line} = JSON.parse(l);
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
  own(course) {
    const d =
      this.home.load(this.file(course), this.kind) || this.kind.blank(course);
    if (this.waits[course]) {
      this.kind.join(d, this.waits[course], this.home.device);
    }
    return {...d, course};
  }
  /** Keep a change. Gives what went wrong, or nothing. */
  keep(course, change) {
    if (!this.kind.fits(change)) return "this can't be kept";
    this.waits[course] = this.kind.add(this.waits[course], change);
    try {
      if (this.safe) write(this.safe, JSON.stringify(this.waits));
      return '';
    } catch (e) {
      return e.message;
    }
  }
  /**
   * Write what waits to this device's files. Returns the problems, one line
   * each; a course that failed keeps its changes for next time.
   */
  save() {
    const problems = [];
    for (const course of Object.keys(this.waits)) {
      try {
        const d = this.own(course);
        write(this.file(course), said(this.kind, d));
        delete this.waits[course];
      } catch (e) {
        problems.push(`${course}${this.kind.ext}.json: ${e.message}`);
      }
    }
    if (!problems.length && this.safe) fs.rmSync(this.safe, {force: true});
    return problems;
  }
  /**
   * A course's, from every device: { files: [{ device, text }], stamp }. One
   * that can't be read has no text. What's in them is for the kind's own file
   * to say.
   */
  all(course) {
    const files = [];
    const stamp = [];
    const me = path.join(this.home.devices, this.home.device);
    for (const [name, dir, device] of this.home.folders()) {
      const file = path.join(dir, `${course}${this.kind.ext}.json`);
      const its = {device: name.replace(/\/$/, ''), text: ''};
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
        if (e.code === 'ENOENT') continue;
        stamp.push(`${name}${e.message}`);
        // what you just did still counts
        if (dir === me && this.waits[course]) {
          const d = this.kind.blank(course);
          this.kind.join(d, this.waits[course], this.home.device);
          files.push({...its, text: JSON.stringify(d)});
          stamp.push(JSON.stringify(this.kind.mark(d)));
        }
      }
      files.push(its);
    }
    return {files, stamp: stamp.join(',')};
  }
}

class Progress {
  /** readOnly: only to look, so not even this device's folder is made. */
  constructor(dir, device, old, readOnly) {
    this.dir = dir;
    this.roots = old ? [dir, old] : [dir];
    this.devices = path.join(dir, 'devices');
    this.device = folderName(device);
    // kept.progress, kept.cards, kept.notes, kept.colors
    this.kept = Object.fromEntries(
      Object.entries(YOURS).map(([k, kind]) => [k, new Kept(this, kind)]),
    );
    if (!readOnly) {
      fs.mkdirSync(path.join(this.devices, this.device), {recursive: true});
    }
  }

  file(course, device = this.device) {
    return path.join(this.devices, device, `${course}.json`);
  }

  /**
   * A progress file. Null if there is none; an unreadable one throws, so it is
   * never written over.
   */
  load(file, kind = YOURS.progress) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
    return kind.parse(text);
  }

  /**
   * Every folder with progress files in it: [its name for a message, its path,
   * whether it's a device's].
   */
  folders() {
    const list = d => {
      try {
        return fs.readdirSync(d, {withFileTypes: true});
      } catch (e) {
        if (e.code === 'ENOENT') return [];
        throw e;
      }
    };
    return this.roots.flatMap((root, n) => {
      const name = n ? 'old progress folder: ' : '';
      const devices = path.join(root, 'devices');
      return [
        [name, root, false],
        ...list(devices)
          .filter(d => d.isDirectory())
          .map(d => [`${name}${d.name}/`, path.join(devices, d.name), true]),
      ];
    });
  }

  /**
   * A course's progress from every device, the changes not written yet
   * included.
   *  of(id, was): what's known about an item; `was` is the id it had before.
   *  problems: the files that can't be read.
   */
  get(course) {
    const problems = [];
    const first = [];
    const all = [];
    for (const [name, dir, device] of this.folders()) {
      const file = path.join(dir, `${course}.json`);
      try {
        const d = this.load(file);
        if (d) {
          (device ? all : first).push({
            items: d.items,
            time: fs.statSync(file).mtimeMs,
          });
        }
      } catch (e) {
        problems.push(`${name}${course}.json (${e.message})`);
      }
    }
    // these don't say when a place in a vid was saved, so the newer file's
    // counts
    first.sort((a, b) => b.time - a.time);
    if (this.kept.progress.waits[course]) {
      all.push(this.kept.progress.waits[course]);
    }
    const of = (id, was) =>
      rules.merge([
        ...first.map(f => f.items[id] || (was && f.items[was])),
        ...all.map(f => f.items[id]),
      ]);
    return {of, problems};
  }

  change(course, id, patch, was) {
    // a place doesn't need to be: it's saved every second
    const sure = ['done', 'planned'].find(k => k in patch);
    const newest = sure ? this.get(course).of(id, was).set[sure] : 0;
    this.kept.progress.keep(course, {id, patch, now: Date.now(), newest});
  }

  /** A sitting with a vid. */
  record(course, sitting) {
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
  conflicts(courses) {
    const ends = Object.values(YOURS)
      .filter(k => !k.whole)
      .map(k => k.ext);
    const whole = Object.values(YOURS)
      .filter(k => k.whole)
      .map(k => k.whole + k.ext);
    const ok = new Set(
      [...whole, ...courses.flatMap(c => ends.map(e => `${c}${e}`))].map(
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
              (whole.some(w => f.startsWith(w)) ||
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
