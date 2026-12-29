// What's yours (apps/shared/rules/yours.ts), kept in this device's own files:
// for the main screen, and for the typed page beside the written one
// (typed.html).
//   What can't be written waits, and is tried again until it is. It waits in
// the app and not in a page (Yours.kt), so closing one drops nothing, for as
// long as the app runs.
import {YOURS} from '../../shared/rules/yours.ts';

// for each kind, the courses whose changes wait here until you stop
const unsent = {};
/** What of a kind couldn't be written, by course. */
const held = kind => JSON.parse(device.held(kind) || '{}');
const hold = (kind, course, waits) => {
  const all = held(kind);
  if (waits) all[course] = waits;
  else delete all[course];
  device.hold(kind, Object.keys(all).length ? JSON.stringify(all) : '');
};
/**
 * One more typed note's change after those that wait. What was typed on from
 * one of them takes its place, so they don't pile up. One from another page
 * goes after.
 */
const after = (before, change) => {
  const waits = before || [];
  const was = waits.find(
    w => w.key === change.key && w.note.at === change.last,
  );
  return [
    ...waits.filter(w => w !== was),
    was ? {...change, last: was.last} : change,
  ];
};
/**
 * How what waits comes together, and goes into the file: by each kind's own add
 * and join, as on a computer. Typed notes can't: their add keeps only the
 * newest, so what another page typed meanwhile would be dropped. So their
 * changes wait one by one.
 */
const ONE_BY_ONE = {
  notes: {
    add: after,
    join: (d, changes, me) => {
      for (const c of changes) {
        YOURS.notes.join(d, YOURS.notes.add(undefined, c), me);
      }
    },
  },
};
const kindOf = kind => ({...YOURS[kind], ...ONE_BY_ONE[kind]});
/**
 * This device's own file of a course, as it is. Throws if it's there but can't
 * be read, so it's never written over.
 */
function written(kind, course) {
  const {ext, blank, parse} = YOURS[kind];
  const text = device.mine(course + ext);
  if (text == null) throw new Error("the file can't be opened");
  return text ? parse(text) : blank(course);
}
/** The same with what waits to be written in it. */
function own(kind, course) {
  const d = written(kind, course);
  const waits = held(kind)[course];
  if (waits) kindOf(kind).join(d, waits, device.name());
  return d;
}
/**
 * Keep a change here, at once, with what waits. Gives what went wrong, or
 * nothing. Without a change, only what waits.
 */
function keep(kind, course, change) {
  const its = kindOf(kind);
  const were = held(kind)[course];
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
    (unsent[kind] ||= new Set()).add(course);
    return '';
  } catch (e) {
    if (waits) hold(kind, course, waits);
    return e.message;
  }
}

export const keptHere = {
  own,
  keep,
  /**
   * Try what waits again, and take what's written to OneDrive. Gives what still
   * can't be written, or nothing.
   */
  stopped(kind) {
    let wrong = '';
    for (const course of Object.keys(held(kind))) {
      wrong = keep(kind, course) || wrong;
    }
    for (const c of unsent[kind] || []) {
      device.send(c + YOURS[kind].ext);
    }
    unsent[kind]?.clear();
    return wrong;
  },
  /** What of this kind waits to be written, or nothing. */
  waits: kind => device.held(kind),
  /** A course's files from every device: [{ device, text }], with what waits. */
  files(kind, course) {
    const all = JSON.parse(device.files(course, YOURS[kind].ext));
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
  say(kind, course, change) {
    const wrong = keep(kind, course, change);
    if (wrong) device.say(`Couldn't save your ${YOURS[kind].what}: ${wrong}.`);
    return wrong;
  },
};
