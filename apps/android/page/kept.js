// What's yours (apps/shared/rules/yours.js), kept in this device's own files:
// for the main screen, and for the typed page beside the written one
// (typed.html).
import {YOURS} from '../../shared/rules/yours.js';

// for each kind, the courses whose changes wait here until you stop
const unsent = {};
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
/** Keep a change here, at once. Gives what went wrong, or nothing. */
function keep(kind, course, change) {
  const its = YOURS[kind];
  try {
    if (!its.fits(change)) throw new Error("this can't be kept");
    const d = own(kind, course);
    its.join(d, its.add(undefined, change), device.name());
    if (
      !device.keep(
        course + its.ext,
        its.text ? its.text(d) : `${JSON.stringify(d, null, 1)}\n`,
      )
    ) {
      throw new Error("the file can't be written");
    }
    (unsent[kind] ||= new Set()).add(course);
    return '';
  } catch (e) {
    return e.message;
  }
}

export const keptHere = {
  own,
  keep,
  /** And take it to OneDrive. */
  stopped(kind) {
    for (const c of unsent[kind] || []) {
      device.send(c + YOURS[kind].ext);
    }
    unsent[kind]?.clear();
    return '';
  },
  /** A course's files from every device: [{ device, text }]. */
  files: (kind, course) => JSON.parse(device.files(course, YOURS[kind].ext)),
  /** The same for a page: what goes wrong is said on the screen too. */
  say(kind, course, change) {
    const wrong = keep(kind, course, change);
    if (wrong) device.say(`Couldn't save your ${YOURS[kind].what}: ${wrong}.`);
    return wrong;
  },
};
