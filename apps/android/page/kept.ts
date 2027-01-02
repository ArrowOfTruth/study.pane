// What's yours (apps/shared/rules/yours.ts), kept in this device's own files:
// for the main screen, and for the typed page beside the written one
// (typed.html).
//   What can't be written waits, and is tried again until it is. It waits in
// the app and not in a page, and in a file of its own (Waits.kt). So closing a
// page drops nothing, and neither does the end of the app.
//   Each kind puts itself on the list as its file is read. They're all named
// here, so that what waits of any kind is tried as soon as the app starts.
import '../../shared/rules/cards.ts';
import * as notebook from '../../shared/rules/notebook.ts';
import '../../shared/rules/palette.ts';
import '../../shared/rules/rules.ts';
import {readOwn, sure, wordsOf} from '../../shared/rules/sure.ts';
import {YOURS} from '../../shared/rules/yours.ts';
import type {AnyKind} from '../../shared/rules/yours.ts';
import type {DeviceFile} from '../../shared/rules/list.ts';
import type {
  Had,
  Note,
  NotesChange,
  NotesFile,
  Version,
} from '../../shared/rules/notebook.ts';
import type {YoursDevice} from './device.ts';

declare const device: YoursDevice;

/** Where what waited goes when it can't be used. Nothing takes it from there. */
const DAMAGED = 'damaged';
/** What was taken from a wksht's or a vid's screen, and waits (tablet.ts). */
const TAKEN = 'taken';

// for each kind, the courses whose changes wait here until you stop
const unsent: Partial<Record<string, Set<string>>> = {};
/**
 * What of a kind couldn't be written, by course: each as text, which the app
 * keeps to the letter and doesn't look into.
 */
const held = (kind: string) =>
  readOwn<Record<string, string>>(device.held(kind) || '{}');
const hold = (kind: string, course: string, waits?: unknown) => {
  const all = held(kind);
  if (waits) all[course] = JSON.stringify(waits);
  else delete all[course];
  device.hold(kind, Object.keys(all).length ? JSON.stringify(all) : '');
};
/**
 * A typed note's change that waits. from: the versions it was typed on from,
 * which waited before it. A write can be called failed though it got there, so
 * it takes the place of any of them. since: later than all a page here has seen
 * of the note, whatever the clock says.
 */
interface Waiting extends NotesChange {
  readonly from?: readonly Had[];
  readonly since?: number;
}
/**
 * One more typed note's change after those that wait. What was typed on from
 * one of them takes its place, so they don't pile up. One from another page
 * goes after.
 */
const after = (
  before: readonly Waiting[] | undefined,
  change: Waiting,
): readonly Waiting[] => {
  const waits = before ?? [];
  const was = waits.find(
    w =>
      w.key === change.key &&
      w.note.at === change.last &&
      (change.sum === undefined || change.sum === notebook.sum(w.note.html)),
  );
  return [
    ...waits.filter(w => w !== was),
    was
      ? {
          ...change,
          last: was.last ?? 0,
          sum: was.sum,
          from: [
            ...(was.from ?? []),
            [was.note.at, notebook.sum(was.note.html)],
          ],
        }
      : change,
  ];
};
/**
 * Those that aren't in the file yet. The app can end, or a write be called
 * failed, just when they got there and before they're let go of: put there once
 * more, a text would be in the note twice. They're all written at once, so with
 * one of them, the ones before it are there too.
 */
const notIn = (d: NotesFile, waits: readonly Waiting[]) =>
  waits.filter(
    (c, n) =>
      !waits.some(
        (w, m) =>
          m >= n && w.key === c.key && notebook.isIn(d.notes[w.key], w.note),
      ),
  );
/**
 * How what waits comes together, and goes into the file: by each kind's own add
 * and join, as on a computer. Typed notes can't: their add keeps only the
 * newest, so what another page typed meanwhile would be dropped. So their
 * changes wait one by one.
 */
const ONE_BY_ONE: Partial<Record<string, Pick<AnyKind, 'add' | 'join'>>> = {
  notes: {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own: what waits is what this gave, and a change has gone through fits()
    add: after as AnyKind['add'],
    join: (d, waits, me) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own: a file of notes, and what add() above gave
      const [its, all] = [d as NotesFile, waits as Waiting[]];
      if (!all.every(x => notebook.KIND.fits(x))) throw new Error('damaged');
      for (const c of notIn(its, all)) {
        const had: Had[] = [[c.last ?? 0, c.sum], ...(c.from ?? [])];
        notebook.put(its, c.key, c.note, me, had, c.since);
      }
    },
  },
};
const kindOf = (kind: string) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a kind that isn't on the list fails where it's used, in keep()'s try
  ({...YOURS[kind], ...ONE_BY_ONE[kind]}) as AnyKind;
/**
 * What of a kind waits in a course, or nothing. What's damaged would hold up
 * all that comes after it, at each start. So it's kept aside, as it is.
 */
function heldOf(kind: string, course: string): unknown {
  const text = held(kind)[course];
  if (!text) return undefined;
  const {blank} = sure(YOURS[kind], kind);
  try {
    // whether it can be used at all. It's read again after, since this can
    // change it
    kindOf(kind).join(blank(course), sure(readOwn(text), 'it'), device.name());
    return readOwn(text);
  } catch {
    // what was taken from a wksht's screen can be in it, and only in it. Its mark
    // is there still, and is put in again
    if (kind === 'progress') device.hold(TAKEN, '');
    const all = held(DAMAGED);
    all[`${kind} ${course} ${Object.keys(all).length}`] = text;
    device.hold(DAMAGED, JSON.stringify(all));
    hold(kind, course);
    return undefined;
  }
}
/**
 * This device's own file of a course, as it is. Throws if it's there but can't
 * be read, so it's never written over.
 */
function written(kind: string, course: string) {
  const {ext, blank, parse} = sure(YOURS[kind], kind);
  const text = device.mine(course + ext);
  if (text == null) throw new Error("the file can't be opened");
  return text ? parse(text) : blank(course);
}
/** The same with what waits to be written in it. */
function own(kind: string, course: string) {
  const d = written(kind, course);
  const waits = heldOf(kind, course);
  if (waits) kindOf(kind).join(d, waits, device.name());
  return d;
}
/** A kind's file, when that's the typed notes. */
const notesIn = (kind: string, d: unknown) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 'notes' reads its own kind of file (notebook.ts)
  kind === 'notes' ? (d as NotesFile) : null;
/** A typed note as this device has it by now, or nothing when it can't be read. */
function noteNow(course: string, key: string): Note | undefined {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 'notes' reads its own kind of file (notebook.ts)
    return (own('notes', course) as NotesFile).notes[key];
  } catch {
    return undefined;
  }
}
/** A typed note's change, with how late it is. */
function late(course: string, change: unknown): Waiting {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it has gone through fits()
  const c = change as NotesChange;
  return {...c, since: (noteNow(course, c.key)?.at ?? 0) + 1};
}
/**
 * Keep a change here, at once, with what waits. Gives what went wrong, or
 * nothing. Without a change, only what waits.
 */
function keep(kind: string, course: string, change?: unknown) {
  const its = kindOf(kind);
  let waits: unknown;
  try {
    const were = heldOf(kind, course);
    waits = were;
    if (change) {
      if (!its.fits(change)) throw new Error("this can't be kept");
      waits = its.add(waits, kind === 'notes' ? late(course, change) : change);
      // The app can end once it's in the file and before the older one is let
      // go of. That one would go over it at the next start
      if (were) hold(kind, course, waits);
    }
    if (!waits) return ''; // it was damaged, and is kept aside
    const d = written(kind, course);
    const was = {...notesIn(kind, d)?.notes};
    its.join(d, waits, device.name());
    if (
      !device.keep(
        course + its.ext,
        its.text ? its.text(d) : `${JSON.stringify(d, null, 1)}\n`,
      )
    ) {
      throw new Error("the file can't be written");
    }
    for (const n of notebook.bothIn(was, notesIn(kind, d))) {
      device.both(course, n.key, n.at);
    }
    if (were) hold(kind, course);
    (unsent[kind] ??= new Set()).add(course);
    return '';
  } catch (e) {
    if (waits) hold(kind, course, waits);
    return wordsOf(e);
  }
}

export const keptHere = {
  own,
  keep,
  /**
   * Try what waits again, and take what's written to OneDrive. Gives what still
   * can't be written, or nothing.
   */
  stopped(kind: string) {
    let wrong = '';
    for (const course of Object.keys(held(kind))) {
      wrong = keep(kind, course) || wrong;
    }
    for (const c of unsent[kind] ?? []) {
      device.send(c + sure(YOURS[kind], kind).ext);
    }
    unsent[kind]?.clear();
    return wrong;
  },
  /** Say that a note was typed in two places at once, and both texts show. */
  both: (course: string, key: string, at: number) => {
    device.both(course, key, at);
  },
  /** What of this kind waits to be written, or nothing. */
  waits: (kind: string) => device.held(kind),
  /** A course's files from every device: [{ device, text }], with what waits. */
  files(kind: string, course: string): DeviceFile[] {
    const all = readOwn<DeviceFile[]>(
      device.files(course, sure(YOURS[kind], kind).ext),
    );
    if (!held(kind)[course]) return all;
    try {
      const d = own(kind, course);
      const mine = {device: device.name(), text: JSON.stringify(d)};
      return [...all.filter(f => f.device !== mine.device), mine];
    } catch {
      return all; // this device's own can't be read: that's what gets said
    }
  },
  /**
   * A typed note as this device has it by now, written or not: another page can
   * have put more in it. Nothing when it can't be read.
   */
  note(course: string, key: string): Version | undefined {
    const n = noteNow(course, key);
    return n && {...n, device: device.name()};
  },
  /** The same for a page: what goes wrong is said on the screen too. */
  say(kind: string, course: string, change: unknown) {
    const wrong = keep(kind, course, change);
    if (wrong) {
      device.say(
        `Couldn't save your ${sure(YOURS[kind], kind).what}: ${wrong}.`,
      );
    }
    return wrong;
  },
};
