// What's yours (apps/shared/rules/yours.ts), kept in this device's own files:
// for the main screen, and for the typed page beside the written one
// (typed.html).
//   What can't be written waits, and is tried again until it is. It waits in
// the app and not in a page, and in a file of its own (Waits.kt). So closing a
// page drops nothing, and neither does the end of the app.
import {readOwn, sure, wordsOf} from '../../shared/rules/sure.ts';
import {YOURS} from '../../shared/rules/yours.ts';
import type {AnyKind} from '../../shared/rules/yours.ts';
import type {DeviceFile} from '../../shared/rules/list.ts';
import type {
  Note,
  NotesChange,
  NotesFile,
} from '../../shared/rules/notebook.ts';
import type {YoursDevice} from './device.ts';

declare const device: YoursDevice;

// for each kind, the courses whose changes wait here until you stop
const unsent: Partial<Record<string, Set<string>>> = {};
/**
 * What of a kind couldn't be written, by course: each as text, which the app
 * keeps to the letter and doesn't look into.
 */
const held = (kind: string) =>
  readOwn<Record<string, string>>(device.held(kind) || '{}');
/** The same of one course, or nothing. */
const heldOf = (kind: string, course: string): unknown => {
  const text = held(kind)[course];
  return text ? readOwn(text) : undefined;
};
const hold = (kind: string, course: string, waits?: unknown) => {
  const all = held(kind);
  if (waits) all[course] = JSON.stringify(waits);
  else delete all[course];
  device.hold(kind, Object.keys(all).length ? JSON.stringify(all) : '');
};
/**
 * One more typed note's change after those that wait. What was typed on from
 * one of them takes its place, so they don't pile up. One from another page
 * goes after.
 */
const after = (
  before: readonly NotesChange[] | undefined,
  change: NotesChange,
) => {
  const waits = before ?? [];
  const was = waits.find(
    w => w.key === change.key && w.note.at === change.last,
  );
  return [
    ...waits.filter(w => w !== was),
    was ? {...change, last: was.last} : change,
  ];
};
/**
 * Whether this very change is in the file: as it is, or with what was there
 * before under it (put(), notebook.ts).
 */
const isIn = (n: Note | undefined, {note}: NotesChange) =>
  n?.at === note.at &&
  (n.html === note.html || n.html.startsWith(`${note.html}<div><br></div>`));
/**
 * Those that aren't in the file yet. The app can end, or a write be called
 * failed, just when they got there and before they're let go of: put there once
 * more, a text would be in the note twice. They're all written at once, so with
 * one of them, the ones before it are there too.
 */
const notIn = (d: NotesFile, waits: readonly NotesChange[]) =>
  waits.filter(
    (c, n) =>
      !waits.some(
        (w, m) => m >= n && w.key === c.key && isIn(d.notes[w.key], w),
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
      const {add, join} = sure(YOURS['notes'], 'notes');
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own: add() above gave it, and d is a file of notes
      for (const c of notIn(d as NotesFile, waits as NotesChange[])) {
        join(d, add(undefined, c), me);
      }
    },
  },
};
const kindOf = (kind: string) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a kind that isn't on the list fails where it's used, in keep()'s try
  ({...YOURS[kind], ...ONE_BY_ONE[kind]}) as AnyKind;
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
/**
 * Keep a change here, at once, with what waits. Gives what went wrong, or
 * nothing. Without a change, only what waits.
 */
function keep(kind: string, course: string, change?: unknown) {
  const its = kindOf(kind);
  const were = heldOf(kind, course);
  let waits = were;
  try {
    if (change) {
      if (!its.fits(change)) throw new Error("this can't be kept");
      waits = its.add(waits, change);
    }
    const d = written(kind, course);
    its.join(d, waits, device.name());
    if (
      !device.keep(
        course + its.ext,
        its.text ? its.text(d) : `${JSON.stringify(d, null, 1)}\n`,
      )
    ) {
      throw new Error("the file can't be written");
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
