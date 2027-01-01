// The one way a file gets into its place, for the whole pane on a computer:
// written beside it, on the disk for sure, and then moved over it in one step.
// Its new name is waited for too, so what's saved is still there after a crash.
// So whatever happens meanwhile, a crash, a full disk, or a program that's
// stopped by force, the place has the file from before or the new one, whole.
// The scripts do the same (course.data/whole_file.py), and the Android app
// (Store.kt).
//   What fails throws, and leaves the file from before as it was. Whoever asked
// for it keeps what wasn't written, and says so.
import fs from 'node:fs';
import path from 'node:path';
import {codeOf} from '../shared/rules/sure.ts';

/**
 * How the name of one that's being written ends. The study pane on the computer
 * never sends a name that ends in .tmp (cloud.ts, passed), and this very form
 * is only ours, so what a crash left can be told from anyone else's.
 */
const OURS = /\.study\.pane\.\d+\.\d+\.tmp$/;
const LONGEST = 250; // letters: Windows allows 259 to a path in most programs
const OLD = 3_600_000; // ms: nothing is being written for an hour
const TRIES = 5;
const PAUSE = 40; // ms between two

let count = 0;
/** A place beside a file to write it first, which nothing ever had. */
function ready(to: string) {
  const {dir, base} = path.parse(path.resolve(to));
  for (;;) {
    count++;
    const end = `.study.pane.${process.pid}.${count}.tmp`;
    // cut short if need be: only its end says what it is
    const room = Math.max(1, LONGEST - dir.length - 1 - end.length);
    const at = path.join(dir, base.slice(0, room) + end);
    if (!fs.existsSync(at)) return at;
  }
}

/** Wait until the disk has all of a file that was just written. */
function settle(f: string) {
  const its = fs.openSync(f, 'r+');
  try {
    fs.fsyncSync(its);
  } finally {
    fs.closeSync(its);
  }
}
/** The same for one that can be large: the windows go on meanwhile. */
async function settled(f: string) {
  // Windows has only one that may be written wait for the disk
  const {mode} = await fs.promises.stat(f);
  const isLocked = !(mode & 0o200);
  if (isLocked) await fs.promises.chmod(f, 0o666);
  const its = await fs.promises.open(f, 'r+');
  try {
    await its.sync();
  } finally {
    await its.close();
    if (isLocked) await fs.promises.chmod(f, mode);
  }
}

/**
 * Whether a file can't be waited for itself: a program has it open just now, or
 * it's gone on to another place.
 */
const isAway = (e: unknown) => isBusy(e) || codeOf(e) === 'ENOENT';
/**
 * Wait until the disk has every name on it that was given up to now, with a new
 * file of our own in this folder. NTFS writes its moves down in their order, so
 * once it has this one it has all the earlier ones. false: not even that could be
 * made just now, so it's left to Windows, which takes a few seconds.
 */
function through(dir: string) {
  const at = ready(path.join(dir, 'names'));
  try {
    fs.writeFileSync(at, '');
    settle(at);
    return true;
  } catch (e) {
    if (!isAway(e)) throw e;
    return false;
  } finally {
    gone(at);
  }
}
/**
 * Wait until the disk also has the name of a file that was just moved there, and
 * with it all the earlier ones. Up to then a crash leaves the one from before,
 * though the new one was called saved. dir: a folder on the same disk, if its own
 * can be gone by now. Whether it has it for sure.
 */
function named(f: string, dir = path.dirname(f)) {
  try {
    settle(f);
    return true;
  } catch (e) {
    if (!isAway(e)) throw e;
    return through(dir);
  }
}

/** Take one away that's not needed anymore, or leave it to clear(). */
function gone(part: string) {
  try {
    fs.rmSync(part, {force: true});
  } catch {
    /* a program has it open */
  }
}

/** Whether a program has a file open just now, so that it can't be moved. */
const isBusy = (e: unknown) =>
  ['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(e) ?? '');
const clock = new Int32Array(new SharedArrayBuffer(4));
/**
 * Move one that's on the disk over the place it's meant for. A program can have
 * that open for a moment, such as one that looks for viruses, so it's tried a
 * few times. Then it throws: writing over it instead could leave half of it.
 */
function moved(from: string, to: string) {
  for (let n = 1; ; n++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (n === TRIES || !isBusy(e)) throw e;
      Atomics.wait(clock, 0, 0, PAUSE);
    }
  }
}
/**
 * Move a file into an empty place on the same disk. One that came there
 * meanwhile is never replaced: false.
 */
function into(from: string, to: string) {
  try {
    fs.linkSync(from, to);
  } catch (e) {
    if (codeOf(e) === 'EEXIST' || fs.existsSync(to)) return false;
    // a disk that can't do that, such as a USB stick
    fs.renameSync(from, to);
    return true;
  }
  gone(from);
  return true;
}

/** Put this in a file, over the one that's there. Its folder is made too. */
function whole(to: string, data: string | Uint8Array) {
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    fs.writeFileSync(part, data);
    settle(part);
    moved(part, to);
    named(to);
  } finally {
    gone(part); // it's only there if something went wrong
  }
}
/** The same for a new one. One that's there already stays: false. */
function wholeNew(to: string, data: string | Uint8Array) {
  if (fs.existsSync(to)) return false;
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    fs.writeFileSync(part, data);
    settle(part);
    const isIn = into(part, to);
    if (isIn) named(to);
    return isIn;
  } finally {
    gone(part);
  }
}
/** Copy a file beside the place it's meant for, with its time. */
async function copy(from: string, part: string) {
  await fs.promises.copyFile(from, part);
  const s = await fs.promises.stat(from);
  await fs.promises.utimes(part, s.atime, s.mtime);
  await settled(part);
}
/** A copy of a file in a new place. False: there's one already. */
async function copied(from: string, to: string) {
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    await copy(from, part);
    const isIn = into(part, to);
    if (isIn) {
      await settled(to).catch((e: unknown) => {
        if (!isAway(e)) throw e;
        through(path.dirname(to));
      });
    }
    return isIn;
  } finally {
    gone(part);
  }
}

/**
 * Take away what a crash left of these: only files, only with a name of ours,
 * and only once nothing can be writing them anymore. By when they were made and
 * last touched, since one that comes from OneDrive has the time it has there, and
 * not every disk knows both.
 */
function clear(files: readonly string[], now: number) {
  for (const f of files) {
    if (!OURS.test(f) || f.split(/[\\/]/).includes('_archive')) continue;
    try {
      const s = fs.lstatSync(f);
      const last = Math.max(s.ctimeMs, s.birthtimeMs);
      if (s.isFile() && now - last > OLD) fs.rmSync(f);
    } catch {
      /* another time */
    }
  }
}
/** The same for all that's right in a folder. */
function clearIn(dir: string, now: number) {
  try {
    clear(
      fs.readdirSync(dir).map(name => path.join(dir, name)),
      now,
    );
  } catch {
    /* there's no such folder yet */
  }
}

export {
  OURS,
  clear,
  clearIn,
  copied,
  copy,
  into,
  moved,
  named,
  ready,
  settle,
  settled,
  through,
  whole,
  wholeNew,
};
