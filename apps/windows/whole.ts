// The one way a file gets into its place, for the whole pane on a computer:
// written beside it, on the disk for sure, and then moved over it in one step.
// Its new name is waited for too, so what's saved is still there after a crash.
// So whatever happens meanwhile, a crash, a full disk, or a program that's
// stopped by force, the place has the file from before or the new one, whole.
// The scripts do the same (course.data/whole_file.py), and the Android app
// (Store.kt).
//   Waiting for the disk can take a second or more while it has much to do. In
// the main program every window stands still for that long, so what a click or a
// key asks for is written with wholeLater(): only the two waits are in the back, and
// the move itself is one step of the program, like all that's read or written in
// between. What has to be there before the next line runs is written with
// whole(), as when the pane closes.
//   What fails throws, and leaves the file from before as it was. Whoever asked
// for it keeps what wasn't written, and says so.
import fs from 'node:fs';
import path from 'node:path';
import {codeOf, sure} from '../shared/rules/sure.ts';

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
const TICKS = 100; // ms: some ticks of Windows' clock, and then some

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

/**
 * The same in the back, with a file of our own beside it, as in through(). The
 * file itself would be open for as long as the disk takes, and Windows lets
 * nothing be put over an open one: not even what's newest, as the pane closes.
 */
async function namedLater(f: string) {
  const at = ready(`${f}.name`);
  try {
    fs.writeFileSync(at, '');
    await settled(at);
    return true;
  } catch (e) {
    if (!isAway(e)) throw e;
    return false;
  } finally {
    gone(at);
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
 *   isStill: whether the one that's there is still the one to replace, asked
 * before each try, since what had it open can have written in it. If it isn't,
 * nothing is moved: false. null: nobody can read it just now to say so. Then it's
 * waited for too, and the last try goes on without an answer.
 */
function moved(
  from: string,
  to: string,
  isStill: () => boolean | null = () => true,
) {
  for (let n = 1; ; n++) {
    const its = isStill();
    if (its === false) return false;
    try {
      if (its ?? n === TRIES) {
        fs.renameSync(from, to);
        return true;
      }
    } catch (e) {
      if (n === TRIES || !isBusy(e)) throw e;
    }
    Atomics.wait(clock, 0, 0, PAUSE);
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

type Data = string | Uint8Array;
/**
 * What goes in a file, as it is right when it's asked. null: there's nothing to
 * write anymore.
 */
type Make = () => Data | null;
/** One write in the back: what it's of, and whether it's been done elsewhere. */
interface Turn {
  make: Make;
  isOver: boolean;
  readonly whenOver: Promise<null>;
  readonly done: () => void;
  readonly failed: (e: unknown) => void;
}
/** The one that's being written to a place, and the one after it. */
interface Line {
  now: Turn;
  next: Turn | null;
  /** How often something was put there, or taken away, without this line. */
  others: number;
}
const lines = new Map<string, Line>();
const turn = (make: Make): Turn => {
  const {promise, resolve, reject} = Promise.withResolvers<null>();
  return {
    make,
    isOver: false,
    whenOver: promise,
    done: () => {
      resolve(null);
    },
    failed: reject,
  };
};
/** What a file is right now, to tell later whether it's still that one. */
interface Look {
  /** Which one is there: another, or the same changed, is another. */
  readonly its: string;
  /** What was in it, if its time alone can't say that. */
  readonly data: Buffer | null;
}
/** What's in a file. null: a program lets nobody read it, so its time decides. */
function within(f: string) {
  try {
    return fs.readFileSync(f);
  } catch {
    return null;
  }
}
/**
 * Look at a file before another is made in its place. Windows' clock goes on in
 * ticks, mostly of 1 ms and at most of 16, and two writes within one leave the
 * same time. So one that was written just now is read too, and any other isn't.
 */
function look(f: string): Look {
  const s = fs.statSync(f, {bigint: true, throwIfNoEntry: false});
  if (!s) return {its: '', data: null};
  const isNew = Date.now() - Number(s.mtimeMs) < TICKS;
  return {
    its: `${s.ino} ${s.size} ${s.mtimeNs}`,
    data: isNew ? within(f) : null,
  };
}
/** Whether it's still as it was at that look. null: that can't be read now. */
function isSame(f: string, was: Look) {
  const now = look(f);
  if (now.its !== was.its) return false;
  if (!was.data) return true;
  return (now.data ?? within(f))?.equals(was.data) ?? null;
}
const AGAIN = 3; // times that another program may come in between

/** Write one in the back, once. false: another was put there meanwhile. */
async function tried(to: string, line: Line, its: Turn) {
  // all of this up to the first wait is one step
  const {others} = line;
  const was = look(to);
  const data = its.make();
  if (data === null) return true;
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    fs.writeFileSync(part, data);
    await settled(part);
    if (its.isOver) return true;
    // and this is one: nothing gets between the look and the move
    if (line.others !== others) return false;
    if (!moved(part, to, () => isSame(to, was))) return false;
  } finally {
    gone(part);
  }
  await namedLater(to);
  return true;
}
async function write(to: string, line: Line) {
  const its = line.now;
  try {
    for (let n = 1; !its.isOver && !(await tried(to, line, its)); n++) {
      if (n < AGAIN) continue;
      // it never gets its turn in the back: then in one step
      const data = its.make();
      if (data !== null) whole(to, data);
      break;
    }
    its.done();
  } catch (e) {
    // what's been written elsewhere is there, whatever went wrong here
    if (its.isOver) its.done();
    else its.failed(e);
  }
  if (line.next) {
    line.now = line.next;
    line.next = null;
    void write(to, line);
  } else {
    lines.delete(to);
  }
}
/**
 * Put this in a file, over the one that's there, and have the disk take it in
 * the back. It's over once the disk has it, and its name. One at a time for each
 * place: what's asked for meanwhile is written once after it, as it is by then.
 *   make() is asked right before it's written, in the same step. If anything
 * else was put in that place while the disk was waited for, it's asked again, so
 * what it reads there and adds to is never lost.
 */
async function wholeLater(file: string, make: Make) {
  const to = path.resolve(file);
  const line = lines.get(to);
  if (line?.next) {
    line.next.make = make;
    return line.next.whenOver;
  }
  const its = turn(make);
  if (line) {
    line.next = its;
  } else {
    const first = {now: its, next: null, others: 0};
    lines.set(to, first);
    void write(to, first);
  }
  return its.whenOver;
}
/**
 * Write everything that's still in the back, before the next line runs: the pane
 * closes, or Windows does. What can't be written stays in the back.
 */
function allNow() {
  for (const [to, line] of lines) {
    const all = [line.now, ...(line.next ? [line.next] : [])];
    try {
      const data = sure(all.at(-1)).make();
      if (data !== null) whole(to, data);
      for (const its of all) its.isOver = true;
      // what's asked for from here on is a new one, and not put with this
      line.next?.done();
      line.next = null;
    } catch {
      /* it's tried for as long as the pane is still there */
    }
  }
}
/** Whether anything is still being written in the back. */
const isWriting = () => lines.size > 0;
/** Say that something was put there, or taken away, without the line. */
function other(file: string) {
  const line = lines.get(path.resolve(file));
  if (line) line.others++;
}
/** Take a file away. One that's being written there in the back is asked again. */
function away(file: string) {
  fs.rmSync(file, {force: true});
  other(file);
}

/** Put this in a file, over the one that's there. Its folder is made too. */
function whole(to: string, data: Data) {
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    fs.writeFileSync(part, data);
    settle(part);
    moved(part, to);
    other(to);
    named(to);
  } finally {
    gone(part); // it's only there if something went wrong
  }
}
/** The same for a new one. One that's there already stays: false. */
function wholeNew(to: string, data: Data) {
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
/** The same in the back. */
async function wholeNewLater(to: string, data: Data) {
  if (fs.existsSync(to)) return false;
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const part = ready(to);
  try {
    fs.writeFileSync(part, data);
    await settled(part);
    const isIn = into(part, to);
    if (isIn) await namedLater(to);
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
      await namedLater(to);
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
  allNow,
  away,
  OURS,
  clear,
  clearIn,
  copied,
  copy,
  into,
  isWriting,
  wholeNewLater,
  moved,
  named,
  ready,
  settle,
  settled,
  through,
  whole,
  wholeLater,
  wholeNew,
};
