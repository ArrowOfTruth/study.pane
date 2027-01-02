// One sync of the computer's own, in a process by itself, which is ended at one
// moment (steps.ts). every.step.ts starts it, and has the OneDrive it asks.
//   node one.sync.ts <what to do, as JSON>
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readOwn, sure} from '../../../../apps/shared/rules/sure.ts';
import type * as cloudType from '../../../../apps/windows/syncing/cloud.ts';
import type * as onedriveType from '../../../../apps/windows/syncing/onedrive.ts';
import {neverWaits, steps} from './steps.ts';

/** One device's syncing, and where it is. */
interface Device {
  /** The folder of this try, which has the two after it. */
  readonly top: string;
  readonly root: string;
  readonly keep: string;
  /** Where the stand-in for OneDrive listens. */
  readonly at: string;
  /** Whether the folder is being filled for the first time. */
  readonly isFirst: boolean;
  /** What isn't wanted on this computer, or ''. */
  readonly off: string;
  /** How far its clock is ahead, in ms. */
  readonly ahead: number;
}
/** What the process is told. */
interface Asked extends Device {
  /** The folder with the pane's code: this one's, or a changed copy. */
  readonly code: string;
  /** The moment it's ended at, counted from 1. 0: never, and each is said. */
  readonly moment: number;
}
/** The pane's syncing, as one folder with its code has it. */
interface Engine {
  readonly cloud: typeof cloudType;
  readonly onedrive: typeof onedriveType;
}
const WHERE = 'courses'; // the courses' folder in OneDrive
const PASS = 'made up'; // it's signed in already

/** Load it from a folder: this one's, or a changed copy. */
async function engineOf(code: string) {
  const at = pathToFileURL(path.join(code, 'apps/windows/syncing/')).href;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a copy of these two files
  const [cloud, onedrive] = (await Promise.all([
    import(`${at}cloud.ts`),
    import(`${at}onedrive.ts`),
  ])) as [Engine['cloud'], Engine['onedrive']];
  return {cloud, onedrive};
}

/** The syncing of a device, as it is right after the pane began. */
function starts({cloud, onedrive}: Engine, its: Device) {
  const drive = new onedrive.Drive({
    fetch: async (url, how) => fetch(url, how),
    kept: {get: () => 'one', set: () => {}, drop: () => {}},
    test: {login: its.at, files: its.at},
  });
  drive.pass = PASS;
  drive.until = Infinity;
  const one = new cloud.Cloud({
    root: its.root,
    keep: its.keep,
    drive,
    where: WHERE,
    first: its.isFirst,
    kept: p => p !== its.off,
    now: () => Date.now() + its.ahead,
  });
  one.quick = true;
  return one;
}

if (import.meta.main) {
  const its = readOwn<Asked>(sure(process.argv[2], 'what to do'));
  const say = fs.writeSync;
  let count = 0;
  await neverWaits();
  steps(its.top, moment => {
    count++;
    const isIt = count === its.moment;
    if (isIt || !its.moment) say(1, `${moment}\n`);
    return isIt;
  });
  await starts(await engineOf(its.code), its).run();
}
export {PASS, WHERE, engineOf, starts};
export type {Asked, Device, Engine};
