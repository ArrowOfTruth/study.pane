// Where everything is: the study pane's code, the pane in use, and the courses.
// where.py is the same for the scripts. A file beside the pane's folder can say
// so, named after it: study.pane.places.json. { courses, live, away }, each
// only when it isn't where it's expected:
//   PANE   the study pane's folder that this code is in
//   LIVE   study.pane/ in the courses' folder ("live"), with what syncs and the
//          keys: this same folder, unless it says otherwise
//   DEV    true where that's another one: this is where the code is worked on.
//          The pane, run from here, has progress, settings, and a list for the
//          tablet of its own
//   OWN    this computer's own folder for the pane, study.pane in yours: which
//          folder the courses are in, and the courses, unless you moved them.
//          (STUDY_PANE_OWN, for tests)
//   HOME   the folder with the courses in it: the one the pane keeps in step
//          with OneDrive (syncing.ts), or the variable STUDY_PANE_COURSES, for
//          tests.
//          null: there is none yet, so main.ts has you sign in and fills it
//   SYNC   what syncs between your devices: study.pane/cloud.sync/ in the
//          courses' folder. While working on the code it's another one, in AWAY
//   YOURS  the one your devices really use. The scripts that make something for
//          them write there (snapshot.ts, cards.py)
//   AWAY   a folder for what's only here: downloaded, tried, or built ("away",
//          or the variable PANE_AWAY)
//   PROGRAM  Electron, for running the pane from here (get_program.py)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readOwn} from '../shared/rules/sure.ts';

const PANE = path.resolve(import.meta.dirname, '../..');
let said: {courses?: string; live?: string; away?: string} = {};
try {
  said = readOwn(fs.readFileSync(`${PANE}.places.json`, 'utf8'));
} catch {
  /* everything is where it's expected */
}
/**
 * A course's own file: course.json, or schedule.md. It's in agent/course/, or
 * where it was until 2026.12.25. null: the course has none.
 */
const its = (course: string, name: string) =>
  [
    path.join(course, 'agent', 'course', name),
    path.join(course, name === 'course.json' ? '.claude' : '', name),
  ].find(f => fs.existsSync(f)) ?? null;
/** Whether there's a course in this folder: a folder with a course.json. */
const courses = (at: string) => {
  try {
    return fs.readdirSync(at).some(d => its(path.join(at, d), 'course.json'));
  } catch {
    return false;
  }
};
const {live} = said;
const DEV = Boolean(live);
const test = process.env['STUDY_PANE_OWN'];
const OWN = path.resolve(test || path.join(os.homedir(), 'study.pane'));
/**
 * The folder the pane keeps in step with OneDrive (syncing.ts), if there's a
 * course in it. where.py and the workspace's home.py read the same file.
 */
const chosen = (() => {
  try {
    const {courses: at} = readOwn<{courses: string}>(
      fs.readFileSync(path.join(OWN, 'courses.folder.json'), 'utf8'),
    );
    return courses(at) ? at : null;
  } catch {
    return null;
  }
})();
const LIVE = !live
  ? PANE
  : path.resolve(chosen ? path.join(chosen, 'study.pane') : live);
const told =
  process.env['STUDY_PANE_COURSES'] || chosen || (!test && said.courses);
const HOME = told ? path.resolve(told) : null;
const AWAY = path.resolve(
  process.env['PANE_AWAY'] ||
    said.away ||
    path.join(os.homedir(), '.study.pane'),
);
/** What syncs, for the courses in this folder. */
const sync = (home: string) =>
  path.join(
    DEV ? path.join(AWAY, 'pane.trial') : path.join(home, 'study.pane'),
    'cloud.sync',
  );
/**
 * What kinds of files a course keeps: the one list of them, for the pane and
 * for whatever makes files for it.
 */
const KINDS = path.join(PANE, 'apps/shared/kinds.json');
const SYNC = HOME && sync(HOME);
const YOURS = HOME && path.join(HOME, 'study.pane', 'cloud.sync');
const PROGRAM = path.join(DEV ? AWAY : LIVE, 'program');
export {
  PANE,
  OWN,
  LIVE,
  HOME,
  AWAY,
  DEV,
  SYNC,
  YOURS,
  PROGRAM,
  courses,
  its,
  KINDS,
  sync,
};
