// What's yours (apps/shared/rules/yours.js), kept in this device's own files:
// for the main screen, and for the typed page beside the written one
// (typed.html).
//   A typed note that can't be written waits, and is tried again until it is.
// It waits in the app and not in a page (Yours.kt), so closing one drops
// nothing, for as long as the app runs.
import {YOURS} from '../../shared/rules/yours.js';

// for each kind, the courses whose changes wait here until you stop
const unsent = {};
/** The typed notes that couldn't be written, by course, the oldest first. */
const held = () => JSON.parse(device.held('notes') || '{}');
const hold = (course, changes) => {
  const all = held();
  if (changes.length) all[course] = changes;
  else delete all[course];
  device.hold('notes', Object.keys(all).length ? JSON.stringify(all) : '');
};
/**
 * One more change after those that wait. What was typed on from one of them
 * takes its place, so they don't pile up. One from another page goes after.
 */
const after = (waits, change) => {
  const was = waits.find(
    w => w.key === change.key && w.note.at === change.last,
  );
  return [
    ...waits.filter(w => w !== was),
    was ? {...change, last: was.last} : change,
  ];
};
/**
 * This device's own file of a course. Throws if it's there but can't be read,
 * so it's never written over.
 */
function own(kind, course) {
  const {ext, blank, parse} = YOURS[kind];
  const text = device.mine(course + ext);
  if (text == null) throw new Error("the file can't be opened");
  return text ? parse(text) : blank(course);
}
/** Put these changes in it. */
function join(kind, d, changes) {
  const its = YOURS[kind];
  for (const c of changes) {
    its.join(d, its.add(undefined, c), device.name());
  }
  return d;
}
/**
 * Keep a change here, at once, with what waits. Gives what went wrong, or
 * nothing. Without a change, only what waits.
 */
function keep(kind, course, change) {
  const its = YOURS[kind];
  // only typed notes wait: what else can't be written is said
  const waits = kind === 'notes' ? held()[course] || [] : [];
  let all = waits;
  try {
    if (change) {
      if (!its.fits(change)) throw new Error("this can't be kept");
      all = kind === 'notes' ? after(waits, change) : [change];
    }
    const d = join(kind, own(kind, course), all);
    if (
      !device.keep(
        course + its.ext,
        its.text ? its.text(d) : `${JSON.stringify(d, null, 1)}\n`,
      )
    ) {
      throw new Error("the file can't be written");
    }
    if (waits.length) hold(course, []);
    (unsent[kind] ||= new Set()).add(course);
    return '';
  } catch (e) {
    if (kind === 'notes') hold(course, all);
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
    if (kind === 'notes') {
      for (const course of Object.keys(held())) {
        wrong = keep(kind, course) || wrong;
      }
    }
    for (const c of unsent[kind] || []) {
      device.send(c + YOURS[kind].ext);
    }
    unsent[kind]?.clear();
    return wrong;
  },
  /** What of this kind waits to be written, or nothing. */
  waits: kind => (kind === 'notes' ? device.held(kind) : ''),
  /** A course's files from every device: [{ device, text }], with what waits. */
  files(kind, course) {
    const all = JSON.parse(device.files(course, YOURS[kind].ext));
    const waits = kind === 'notes' && held()[course];
    if (!waits) return all;
    try {
      const d = join(kind, own(kind, course), waits);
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
