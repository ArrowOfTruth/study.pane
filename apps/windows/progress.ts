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
import type {Kind, Parts, Was} from '../shared/rules/yours.ts';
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

/** The text of a file, or null if it isn't there. It throws when it can't be read. */
function read(file: string) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (codeOf(e) === 'ENOENT') return null;
    throw e;
  }
}
const hasAny = (x: object) => Object.keys(x).length > 0;

/** ms between two tries with a file that's held: twice as long each time. */
const SOONEST = 10_000;
const LATEST = 600_000;

/** What's beside the safe file while something is done during a write. */
interface Apart<W> {
  /** The safe file that these are the parts of, and the one before it. */
  readonly of: string;
  readonly before: string;
  readonly parts: Record<string, W[]>;
}

/** What waits in a file on this computer. */
interface Found<W> {
  readonly text: string;
  readonly waits: Record<string, W[]>;
  readonly joined: Record<string, W>;
  readonly was: Record<string, Was>;
}
/**
 * A file on this computer that something waits in, and that isn't written in
 * anymore: a program kept it from being read as the pane started. What's in it
 * goes in the courses' files once it can be read, and then the file goes.
 */
interface Old<W> {
  readonly file: string;
  /** Once it's read: what of it isn't in the courses' files yet. */
  its: Found<W> | null;
  /** The same as it shows from then on (comes), by the course. */
  readonly late: Record<string, W[]>;
}
/** What's in the next ones, which no version of the pane before 2027.01.02 reads. */
interface Next<W> {
  readonly was: Record<string, Was>;
  readonly waits: Record<string, W>;
}

/** Something done one at a time. What's asked for meanwhile is done once after. */
class InTurn<T> {
  readonly act: () => Promise<T>;
  now: Promise<T> | null = null;
  after: Promise<T> | null = null;
  constructor(act: () => Promise<T>) {
    this.act = act;
  }
  private async next(now: Promise<T>) {
    await now.catch(() => {}); // whoever asked for that one hears of it
    this.after = null;
    return this.ask();
  }
  async ask(): Promise<T> {
    if (!this.now) {
      this.now = this.act().finally(() => {
        this.now = null;
      });
      return this.now;
    }
    this.after ??= this.next(this.now);
    return this.after;
  }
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
  /**
   * With more parts than one, all of them in one, as if nothing had been on its
   * way. A version of the pane before 2027.01.02 knows no parts, so that's what
   * is in the safe file, and the parts are beside it. Without them a note would
   * be in its file twice, if a crash came right after its first part was.
   */
  joined: Record<string, W> = {};
  /** Whether that can be there: at the start one may be left. */
  isApart = true;
  /**
   * Whether the safe file is older than it should be: it couldn't be written, or
   * taken away. A program can have it open.
   */
  isBehind = false;
  /** When tidy() tries again, and how long it waits after that. */
  next = 0;
  pause = SOONEST;
  /** What was in the safe file the last time: it can be held from reading too. */
  there = '';
  /** What was done since those, to put it with them if they don't get there. */
  since: Record<string, C[]> = {};
  /** The first of these files. The next ones are this with .2 after it, and on. */
  first = '';
  /** The ones from before that still have something, or can't be read. */
  olds: Array<Old<W>> = [];
  /**
   * For each course that changed while one of those couldn't be read, what its
   * file had of that before. It may be what's in there, and then it's been seen,
   * and isn't put in again over what was made from it.
   */
  was: Record<string, Was> = {};
  /** What of that was looked at: it's done once, also over several starts. */
  seen = new Set<string>();
  /** What came from before and is in the courses' files by now. */
  arrived: Record<string, W[]> = {};
  /**
   * For each course, what its pages were given while its file couldn't be read:
   * only what waits. They haven't seen the rest, and what's typed on from there
   * doesn't take its place. A page can be there as long as the pane is, so this is
   * too. What's typed on says it itself, also after the pane ends.
   */
  partly: Record<string, Parts> = {};
  /** The courses whose file couldn't be read for it, and why. */
  readonly blind = new Map<string, unknown>();
  /** When the pane began: one that's held for just a moment isn't said. */
  began = Date.now();
  /**
   * How many changes there were, also to what was seen, and how many of them the
   * safe file had.
   */
  made = 0;
  had = 0;
  /** How often the pane wrote all of it at once, since it closes. */
  left = 0;
  /** One at a time, or a change made between two would be with neither. */
  readonly saving = new InTurn(async () => this.saves());
  readonly safing = new InTurn(async () => this.safes());

  constructor(home: Progress, kind: Kind<D, C, W>) {
    this.home = home;
    this.kind = kind;
  }
  get busy() {
    return Object.keys(this.waits).length > 0;
  }
  /** Whether a save has anything to do, also only with the safe file. */
  get isDue() {
    return this.busy || this.isBehind || this.olds.length > 0;
  }
  /** Whether something may wait in a file that can't be read. */
  get isHeld() {
    return this.olds.some(o => !o.its);
  }
  file(course: string) {
    return this.home.file(`${course}${this.kind.ext}`);
  }
  /** The file with the parts, beside the safe one. */
  get apart() {
    return `${this.safe}.parts`;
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
    this.first = this.safe;
    const all = this.numbers(folder);
    const last = all.at(-1) ?? 1;
    this.olds = all
      .slice(0, -1)
      .map(n => ({file: this.numbered(n), its: null, late: {}}));
    this.safe = this.numbered(last);
    try {
      const its = this.found(this.safe);
      if (!its) return;
      this.there = its.text;
      this.waits = its.waits;
      this.joined = its.joined;
      this.was = its.was;
      this.looked(its.was);
      this.isBehind = !this.busy; // it couldn't be taken away
    } catch {
      // it's there, and what's in it is only there. So it's left as it is, and
      // what comes goes in the next one
      this.olds.push({file: this.safe, its: null, late: {}});
      this.safe = this.numbered(last + 1);
    }
  }
  private numbered(n: number) {
    return n < 2 ? this.first : `${this.first}.${n}`;
  }
  /** The numbers of these files that are in this folder. */
  private numbers(folder: string) {
    const name = path.basename(this.first);
    let all: string[] = [];
    try {
      all = fs.readdirSync(folder);
    } catch {
      /* there's no such folder yet */
    }
    const isOne = (f: string) =>
      f === name ||
      (f.startsWith(name) && /^\.\d+$/.test(f.slice(name.length)));
    for (const f of all.filter(x => x.endsWith('.parts'))) {
      const of = f.slice(0, -'.parts'.length);
      if (!isOne(of) || all.includes(of)) continue;
      try {
        away(path.join(folder, f)); // a crash left it, and it says nothing alone
      } catch {
        /* the next start */
      }
    }
    return all
      .filter(f => isOne(f))
      .map(f => Number(f.slice(name.length + 1)) || 1)
      .toSorted((a, b) => a - b);
  }
  /**
   * What waits in one of these files, with what's beside it. null: it isn't
   * there. It throws when it's there and can't be read, or what's beside it: that
   * can have what the file itself couldn't be given anymore.
   */
  private found(file: string): Found<W> | null {
    const text = read(file);
    if (text === null) return null;
    const out: Found<W> = {text, waits: {}, joined: {}, was: {}};
    let its: unknown = null;
    try {
      its = JSON.parse(text);
    } catch {
      /* lines */
    }
    if (hasFields(its) && !its['line']) {
      const apart = this.partsOf(file, text);
      const {waits, was} = this.inside(file, apart?.of ?? text);
      Object.assign(out.was, was);
      for (const [course, w] of Object.entries(waits)) {
        const parts = apart?.parts[course] ?? [w];
        out.waits[course] = parts;
        if (parts.length > 1) out.joined[course] = w;
      }
      return out;
    }
    // the answers' until 2026.12.25: a line for each, and the last one can be
    // cut off
    for (const l of text.split('\n')) {
      try {
        const {course, line} = readOwn<{course: string; line: unknown}>(l);
        if (this.kind.fits(line)) {
          out.waits[course] = [
            this.kind.add(out.waits[course]?.[0], line, this.home.device),
          ];
        }
      } catch {
        /* not a whole one */
      }
    }
    return out;
  }
  /** The first one has only what waits, as every version of the pane reads it. */
  private inside(file: string, text: string): Next<W> {
    return file === this.first
      ? {was: {}, waits: readOwn<Record<string, W>>(text)}
      : readOwn<Next<W>>(text);
  }
  /** The parts beside a safe file, if they're of just this one. */
  private partsOf(file: string, text: string): Apart<W> | null {
    const parts = read(`${file}.parts`);
    if (parts === null) return null;
    try {
      const its = readOwn<Apart<W>>(parts);
      return its.of === text || its.before === text ? its : null;
    } catch {
      return null; // it makes no sense: all of it is in the safe file
    }
  }
  /** What goes in the safe file, and beside it. null: nothing. */
  private said() {
    this.sees();
    const waits =
      this.busy && (this.isAlways || this.failed.size) ? this.ones() : null;
    const was = this.lists();
    if (!waits && !(this.olds.length && hasAny(was))) return null;
    const text = this.textOf(this.safe, waits ?? {}, was);
    if (Object.values(this.waits).every(all => all.length < 2)) {
      return {text, apart: ''};
    }
    return {text, apart: this.besides(text)};
  }
  /** What waits, in one part for each course. */
  private ones(waits = this.waits, all = this.joined) {
    return Object.fromEntries(
      Object.entries(waits).flatMap(([c, parts]) => {
        const one = all[c] ?? parts[0];
        return one === undefined ? [] : [[c, one] as const];
      }),
    );
  }
  /** One of these files, as text. */
  private textOf(
    file: string,
    waits: Record<string, W>,
    was: Record<string, Was>,
  ) {
    const next: Next<W> = {was, waits};
    return JSON.stringify(file === this.first ? waits : next);
  }
  /**
   * While something from before is still there: what a course's file has of what
   * changes now. It's in the safe file before the change is in the course's: one
   * that can't be read for it isn't written either. It's looked at once, before
   * anything typed since then or taken up is in it. So one that's still held can't
   * have seen what isn't in the list.
   */
  private sees() {
    const {has} = this.kind;
    this.blind.clear();
    if (!has || !this.olds.length) return;
    const all = [this.waits, ...this.olds.map(o => o.its?.waits ?? {})];
    for (const [course, parts] of all.flatMap(x => Object.entries(x))) {
      let d: D | null = null;
      for (const key of parts.flatMap(w =>
        hasFields(w) ? Object.keys(w) : [],
      )) {
        const name = `${course} ${key}`;
        if (this.seen.has(name)) continue;
        try {
          d ??=
            this.home.load(this.file(course), this.kind) ??
            this.kind.blank(course);
        } catch (e) {
          this.blind.set(course, e);
          break;
        }
        this.seen.add(name);
        this.notes(course, {[key]: has(d, key)});
      }
    }
  }
  /** Throws if this course's file couldn't be read for that. */
  private canSee(course: string) {
    if (this.blind.has(course)) throw this.blind.get(course);
  }
  /** What was seen of every course, also by the ones from before. */
  private lists() {
    const all = [this.was, ...this.olds.map(o => o.its?.was ?? {})];
    return Object.fromEntries(
      all
        .flatMap(x => Object.keys(x))
        .map(course => [course, this.list(course)]),
    );
  }
  /** What was seen of a course, by this one and the ones from before. */
  private list(course: string) {
    const out: Record<string, Was[string]> = {...this.was[course]};
    for (const o of this.olds) {
      for (const [key, x] of Object.entries(o.its?.was[course] ?? {})) {
        out[key] = [...(out[key] ?? []), ...x];
      }
    }
    return out;
  }
  /** These lists are there already: what they're of isn't looked at again. */
  private looked(was: Record<string, Was>) {
    for (const [course, its] of Object.entries(was)) {
      for (const key of Object.keys(its)) this.seen.add(`${course} ${key}`);
    }
  }
  /** Put these with what was seen of a course. */
  private notes(course: string, its: Was) {
    const all = {...this.was[course]};
    for (const [key, x] of Object.entries(its)) {
      all[key] = [...(all[key] ?? []), ...x];
    }
    this.was[course] = all;
    this.made++;
  }
  /** What goes beside the safe file, when this goes in it. */
  private besides(text: string) {
    let before = this.there;
    try {
      before = fs.readFileSync(this.safe, 'utf8');
    } catch {
      /* there's none yet, or it's held */
    }
    const its: Apart<W> = {before, of: text, parts: this.waits};
    return JSON.stringify(its);
  }
  /**
   * The safe file couldn't be written, or taken away. The files get what waits
   * all the same, and after that the old one would put an older text under a note
   * at the next start. So what should be in it goes beside it, and counts for just
   * the one that's there now.
   */
  private instead() {
    this.isBehind = true;
    this.isApart = true;
    return this.besides(this.said()?.text ?? this.textOf(this.safe, {}, {}));
  }
  /** Put a change with what waits, but never in a part that's on its way. */
  private add(course: string, typed: C) {
    const change =
      this.kind.low?.(typed, this.partly[course] ?? {}, this.home.device) ??
      typed;
    // what the page was given of what came from before, it typed over
    const came = [...(this.arrived[course] ?? []), ...this.came(course)];
    for (const w of this.olds.length ? came : []) {
      const its = this.kind.given?.(w, change, this.home.device);
      if (its) this.notes(course, its);
    }
    const all = this.waits[course] ?? [];
    this.waits[course] = all;
    const last = all.at(-1);
    if (last !== undefined && !this.going.has(last)) {
      all[all.length - 1] = this.kind.add(last, change, this.home.device);
    } else {
      all.push(this.kind.add(undefined, change, this.home.device));
      if (last !== undefined) {
        this.joined[course] ??= structuredClone(last);
      }
    }
    const one = this.joined[course];
    if (one !== undefined) {
      this.joined[course] = this.kind.add(one, change, this.home.device);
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
    const came = this.came(course);
    for (const w of came) this.kind.join(d, w, this.home.device);
    // what's in the file already isn't put in it twice (yours.ts, join)
    for (const w of this.kind.left?.(d, parts) ?? parts) {
      this.kind.join(d, w, this.home.device);
    }
    if (came.length && this.kind.times) {
      const alone =
        this.home.load(this.file(course), this.kind) ?? this.kind.blank(course);
      for (const w of this.kind.left?.(alone, parts) ?? parts) {
        this.kind.join(alone, w, this.home.device);
      }
      this.kind.times(d, alone);
    }
    this.kind.apart?.(d, this.partly[course] ?? {});
    return {...d, course};
  }
  /** Only what waits of a course, since its file can't be read. */
  private waiting(course: string) {
    const d = this.kind.blank(course);
    for (const w of this.parts(course)) {
      this.kind.join(d, w, this.home.device);
    }
    return d;
  }
  /** A page is given this, which is only what waits. others: the other devices'. */
  private gives(course: string, d: D, others: readonly string[]) {
    const all = others.flatMap(text => {
      try {
        return [this.kind.parse(text)];
      } catch {
        return []; // the page doesn't get it either
      }
    });
    const waits = this.parts(course);
    const its = this.kind.part?.(d, waits, this.home.device, all);
    if (!its) return;
    const was = this.partly[course] ?? {};
    const isNew = (key: string, x: unknown) =>
      !was[key]?.some(y => JSON.stringify(y) === JSON.stringify(x));
    const now = {...was};
    for (const [key, parts] of Object.entries(its)) {
      const more = parts.filter(x => isNew(key, x));
      if (more.length) now[key] = [...(was[key] ?? []), ...more];
    }
    this.partly[course] = now;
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
      if (this.isAlways) await this.safing.ask();
      return '';
    } catch (e) {
      return wordsOf(e);
    }
  }
  /**
   * Have the safe file as it should be by then: with what waits, or gone. What's
   * beside it is there first, and goes last.
   */
  private async safes(): Promise<void> {
    const {made, left} = this;
    let isOld = false;
    const still = (text: string) => () => {
      // the pane closed meanwhile, and wrote all of it then
      isOld ||= left !== this.left;
      return isOld ? null : text;
    };
    try {
      const its = this.said();
      if (its?.text === this.there && !this.isBehind && !this.isApart) {
        this.had = Math.max(this.had, made);
        return; // it's there already
      }
      if (its?.apart) {
        this.isApart = true;
        await wholeLater(this.apart, still(its.apart));
      }
      if (its) await wholeLater(this.safe, still(its.text));
      else this.noSafe();
      // also once it was there, and only its name waited for the disk
      isOld ||= left !== this.left;
      if (!isOld) {
        if (its) this.had = Math.max(this.had, made);
        if (its && !its.apart) this.noApart();
        this.isRight(its?.text);
        return;
      }
    } catch (e) {
      await wholeLater(this.apart, still(this.instead())).catch(() => {});
      throw e;
    }
    // what the pane wrote then can have failed, and this is said to be kept
    await this.safes();
  }
  /** The same before the next line runs. */
  private safeNow() {
    try {
      const its = this.said();
      if (its?.apart) {
        this.isApart = true;
        whole(this.apart, its.apart);
      }
      if (its) {
        whole(this.safe, its.text);
        this.had = this.made;
        if (!its.apart) this.noApart();
      } else {
        this.noSafe();
      }
      this.isRight(its?.text);
    } catch (e) {
      try {
        whole(this.apart, this.instead());
      } catch {
        /* then a note can be there twice, if the pane ends before it can be */
      }
      throw e;
    }
  }
  /** The safe file is as it should be: this is in it, or it's gone. */
  private isRight(text = '') {
    this.there = text;
    this.isBehind = false;
    if (this.olds.length) return;
    this.next = 0;
    this.pause = SOONEST;
    this.back();
  }
  /** With nothing left in any of them, the first one is used again. */
  private back() {
    if (this.olds.length || this.busy || this.there || this.isBehind) return;
    this.was = {};
    this.seen.clear();
    this.arrived = {};
    if (this.safe === this.first) return;
    this.safe = this.first;
    this.isApart = true;
  }
  /**
   * Try again to have it so, when nothing else waits. A program can hold it for
   * good, so that's less and less often. One that can't be read is tried each
   * time: what's in it may be nowhere else. Gives what's still wrong, or null when
   * there was nothing to do.
   */
  async tidy(): Promise<string[] | null> {
    if (this.busy || !this.isDue) return null;
    if (this.olds.every(o => o.its && !hasAny(o.its.waits))) {
      if (Date.now() < this.next) return null;
      this.next = Date.now() + this.pause;
      this.pause = Math.min(this.pause * 2, LATEST);
    }
    if (this.olds.length) return this.saving.ask();
    await this.safing.ask().catch(() => {});
    return this.isBehind ? null : [];
  }

  /**
   * Read what can be read of the files from before. It shows from here on, and
   * it's later than all that was shown up to here. So whether a page was given it
   * never hangs on a clock, or on how long the disk takes. Gives what's wrong.
   */
  private comes() {
    // all of them first: a later one has the list of what was seen of this one
    const problems = this.olds.flatMap(o => this.reads(o));
    this.sees();
    for (const [n, o] of this.olds.entries()) {
      for (const [course, parts] of Object.entries(o.its?.waits ?? {})) {
        if (o.late[course]) continue;
        try {
          const d = this.own(course);
          const late =
            this.kind.late?.(parts, d, {
              was: this.list(course),
              since: this.typed(course, n, d),
              me: this.home.device,
            }) ?? parts;
          o.late[course] = late.filter(w => !hasFields(w) || hasAny(w));
        } catch (e) {
          this.failed.add(course);
          problems.push(this.problem(course, e));
        }
      }
    }
    return problems;
  }
  /**
   * What the nth of them can't have seen of what shows now: it came from one
   * before it, or it was typed later.
   */
  private typed(course: string, n: number, d: D) {
    const {has} = this.kind;
    const out: Record<string, Was[string]> = {};
    if (!has) return out;
    // The next one that has a list of it says what was there then. One that's still
    // held can have it
    const next = [...this.olds.slice(n + 1).map(o => o.its), {was: this.was}];
    const isHeld = next.includes(null);
    const parts = this.olds[n]?.its?.waits[course] ?? [];
    for (const key of parts.flatMap(w =>
      hasFields(w) ? Object.keys(w) : [],
    )) {
      const later = next.find(x => x?.was[course]?.[key])?.was[course]?.[key];
      const there = new Set(isHeld ? [] : later?.map(x => x.join(' ')));
      out[key] = has(d, key).filter(x => !there.has(x.join(' ')));
    }
    return out;
  }
  /** What came of a course from the files from before, and isn't in its file. */
  private came(course: string) {
    return this.olds.flatMap(o => o.late[course] ?? []);
  }
  /** All that a course's file doesn't have yet. */
  parts(course: string) {
    return [...this.came(course), ...(this.waits[course] ?? [])];
  }
  /** The courses that have something to write. */
  private due() {
    const all = [this.waits, ...this.olds.map(o => o.late)];
    return [...new Set(all.flatMap(x => Object.keys(x)))];
  }
  /** These are in the course's file, and the disk has it. */
  private took(course: string, parts: readonly W[]) {
    for (const o of this.olds) {
      const late = o.late[course];
      if (!o.its || !late?.every(w => parts.includes(w))) continue;
      this.arrived[course] = [...(this.arrived[course] ?? []), ...late];
      delete o.its.waits[course];
      delete o.late[course];
    }
  }
  /** What's in the courses' files goes from here. Gives what's wrong. */
  private async goes() {
    const problems: string[] = [];
    for (const o of this.olds) {
      try {
        this.ends(o);
      } catch (e) {
        problems.push(`${path.basename(o.file)}: ${wordsOf(e)}`);
        await wholeLater(`${o.file}.parts`, () => this.rest(o)).catch(() => {});
      }
    }
    return problems;
  }
  /** The same before the next line runs. */
  private goesNow() {
    const problems: string[] = [];
    for (const o of this.olds) {
      try {
        this.ends(o);
      } catch (e) {
        problems.push(`${path.basename(o.file)}: ${wordsOf(e)}`);
        try {
          whole(`${o.file}.parts`, sure(this.rest(o)));
        } catch {
          /* then a note can be there twice, if the pane ends before it can be */
        }
      }
    }
    return problems;
  }
  /** Read one of them, if it can be. Gives what to say if it can't. */
  private reads(o: Old<W>) {
    if (o.its) return [];
    try {
      o.its = this.found(o.file) ?? {text: '', waits: {}, joined: {}, was: {}};
      if (hasAny(o.its.was)) this.made++; // it's needed longer than that file
      return [];
    } catch (e) {
      return Date.now() - this.began < SOONEST
        ? []
        : [`${path.basename(o.file)}: ${wordsOf(e)}`];
    }
  }
  /** Take one away once all of it is in the courses' files. */
  private ends(o: Old<W>) {
    // the pane can have closed meanwhile, and the first can be in use again
    if (!o.its || !this.olds.includes(o)) return;
    if (hasAny(o.its.waits)) throw new Error('not all of it is saved yet');
    away(o.file);
    away(`${o.file}.parts`);
    this.olds = this.olds.filter(x => x !== o);
    // One before it that's still held needs it, and not what was there later
    for (const [course, its] of Object.entries(o.its.was)) {
      this.was[course] = {...this.was[course], ...its};
      this.made++;
    }
    this.looked(o.its.was);
    this.back();
  }
  /** What goes beside one that's still there: what of it still counts. */
  private rest(o: Old<W>) {
    if (!o.its || !this.olds.includes(o)) return null;
    const {text, waits, joined: all, was} = o.its;
    const its: Apart<W> = {
      before: text,
      of: this.textOf(o.file, this.ones(waits, all), was),
      parts: waits,
    };
    return JSON.stringify(its);
  }
  private noSafe() {
    away(this.safe);
    this.noApart();
  }
  private noApart() {
    if (!this.isApart) return;
    away(this.apart);
    this.isApart = false;
  }

  /**
   * Write what waits to this device's files. Returns the problems, one line
   * each, once the disk has the rest; a course that failed keeps its changes for
   * next time.
   */
  async save() {
    return this.saving.ask();
  }
  private async saves() {
    const late = this.comes();
    const all = this.due().map(
      course => [course, [...(this.waits[course] ?? [])]] as const,
    );
    for (const [course, parts] of all) {
      for (const w of parts) this.going.add(w);
      this.since[course] = [];
    }
    // The safe file never has less than the files get: after a crash it would
    // put an older version of a note over the newer one. If it can't be
    // written, they're written all the same: twice is better than gone
    if (this.isAlways && this.had < this.made) {
      await this.safing.ask().catch(() => {});
    }
    const problems = (
      await Promise.all(
        all.map(async ([course, parts]) => this.writes(course, parts)),
      )
    ).flat();
    for (const w of all.flatMap(([, parts]) => parts)) this.going.delete(w);
    this.since = {};
    late.push(...(await this.goes()));
    if (this.safe && !(this.isAlways && this.busy)) {
      try {
        await this.safing.ask();
      } catch (e) {
        problems.push(`${path.basename(this.safe)}: ${wordsOf(e)}`);
      }
    }
    return [...new Set([...problems, ...late])]; // one can be in both
  }
  /** Write these parts to a course's file. */
  private async writes(course: string, parts: readonly W[]) {
    const file = this.file(course);
    let text = '';
    let came: W[] = [];
    try {
      await wholeLater(file, () => {
        // all of it can have been written meanwhile, as the pane closed
        // And only these: what's done meanwhile isn't said to be in it
        const its = parts.filter(w => this.waits[course]?.includes(w));
        came = this.came(course);
        if (!its.length && !came.length) return null;
        this.canSee(course);
        text = said(this.kind, this.own(course, its));
        return text;
      });
      this.took(course, came);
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
    if (left.length < 2) delete this.joined[course];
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
    for (const change of more) {
      one = this.kind.add(one, change, this.home.device);
    }
    this.waits[course] = [...all.slice(0, all.indexOf(last)), one];
    if (this.waits[course].length < 2) delete this.joined[course];
  }
  /**
   * The same before the next line runs, also for what's on its way: the pane
   * closes, or Windows does.
   */
  saveNow() {
    const problems: string[] = [];
    if (!this.isDue) return problems;
    this.left++;
    problems.push(...this.comes());
    try {
      // as in saves()
      if (this.isAlways && this.had < this.made) this.safeNow();
    } catch {
      /* then it's all the more needed in the files */
    }
    for (const course of this.due()) {
      try {
        const parts = this.waits[course] ?? [];
        this.canSee(course);
        whole(this.file(course), said(this.kind, this.own(course)));
        this.took(course, this.came(course));
        this.drop(course, parts);
      } catch (e) {
        this.failed.add(course);
        problems.push(this.problem(course, e));
      }
    }
    problems.push(...this.goesNow());
    if (!this.safe) return problems;
    try {
      if (!this.busy || !this.isAlways) this.safeNow();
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
    let part: D | undefined;
    const me = path.join(this.home.devices, this.home.device);
    for (const [name, dir, device] of this.home.folders()) {
      const file = path.join(dir, `${course}${this.kind.ext}.json`);
      const its = {device: name.replace(/\/$/, ''), text: ''};
      const waits = this.parts(course);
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
        if (dir === me && waits.length) {
          part = this.waiting(course);
          files.push({...its, text: JSON.stringify(part)});
          stamp.push(JSON.stringify(this.kind.mark(part)));
        }
      }
      files.push(its);
    }
    if (part) {
      const own = path.basename(me);
      const others = files.filter(f => f.device !== own).map(f => f.text);
      this.gives(course, part, others);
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
    return Object.values(this.kept).some(k => k.busy || k.isHeld);
  }
  file(course: string, device = this.device) {
    return path.join(this.devices, device, `${course}.json`);
  }

  /**
   * A progress file. Null if there is none; an unreadable one throws, so it is
   * never written over.
   */
  load<D>(file: string, kind: Pick<Kind<D, never, never>, 'parse'>) {
    const text = read(file);
    return text === null ? null : kind.parse(text);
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
    all.push(...this.kept.progress.parts(course));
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
    const all = Object.values(this.kept).filter(k => k.isDue);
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

export {Progress, folderName, said};
