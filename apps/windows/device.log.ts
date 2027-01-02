// This computer's log: what went wrong with the pane, a line for each, in a
// file that syncs, study.pane/cloud.sync/logs/<device>/<year>.<month>.txt. The
// Android app writes the same (DeviceLog.kt). It's for whoever looks into it
// later, and nothing of it is on any screen:
//   2027.03.09 09:24:02 -0500 | 2027.03.05 | sync failed | <why>
// It may never get in the way. A line is written in the back, one after the
// other, and what can't be written waits in memory and is gone with the pane.
// What ends the pane is written at once, in one short file in the pane's own
// folder, and goes in the log after it, or at the next start.
//   Nothing typed may be in it, no key, and no account's name. So of an error
// that isn't the system's or the pane's own there's only its kind and its
// place: its message can have what was being read in it.
//   Three months are kept, on every device. This is also who takes the older ones
// away, since the Android app never deletes anything in OneDrive.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {codeOf, hasFields} from '../shared/rules/sure.ts';

const LONGEST = 2000; // letters in a line
const PLACES = 12; // of an error
/** Lines of one day. The last one says that it's full. */
const MOST = 300;
const MONTHS = 3;
/** With less room than this, in bytes, the log leaves it to what you write. */
const ROOM = 1_000_000;
const LARGEST = 50_000; // bytes, of the file with what ended the pane
const MONTH = /^(\d{4})\.(\d\d)\.txt$/;
const LINE = /^\d{4}\.\d\d\.\d\d /;
const OUT = '(left out)';

const two = (n: number) => String(n).padStart(2, '0');
/** A moment, in this computer's time: 2027.03.09 09:24:02. */
const timeOf = (d: Date) =>
  `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${[
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  ]
    .map(n => two(n))
    .join(':')}`;
/** How far that is from UTC: -0500. */
function zoneOf(d: Date) {
  const min = -d.getTimezoneOffset();
  const all = Math.abs(min);
  return `${min < 0 ? '-' : '+'}${two(Math.floor(all / 60))}${two(all % 60)}`;
}
/** One line: when, which version of the pane, what kind of line, its words. */
function lineOf(at: Date, version: string, kind: string, words: string) {
  return `${timeOf(at)} ${zoneOf(at)} | ${version} | ${kind} | ${words}`
    .replaceAll(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, LONGEST);
}

/** Your own folder on this computer. Its name can be your account's. */
const MINE = os
  .homedir()
  .split(/[\\/]+/)
  .map(x => RegExp.escape(x))
  .join(String.raw`[\\/]+`);
const HOME = new RegExp(
  String.raw`(?:file:/+)?(?:${MINE}|\b[a-z]:[\\/]+users[\\/]+[^\\/\s"']+)`,
  'gi',
);
/** A letter of what has no end in it: no space, and nothing that parts a path. */
const PART = String.raw`[^\s/\\"'|:,;()<>]`;
/** What may never be in a log, and what's there in its place. */
const NEVER: ReadonlyArray<readonly [RegExp, string]> = [
  [HOME, '~'],
  // what comes after an address's host can let anyone in, as an upload's
  [/\b(\w+:\/\/)(?:[^/\s@]*@)?([^/\s?#"']+)[/?#][^\s"']*/g, '$1$2/...'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, OUT],
  // what's said to be a key or a password
  [
    /\b(bearer |(?:\w*token|\w*secret|password|passwd|pwd|code|key|sig)["']?\s?[=:]\s?["']?)[^\s"'&,;]+/gi,
    `$1${OUT}`,
  ],
  [/[\da-f]{32,}/gi, OUT],
  // and what looks like one
  [
    new RegExp(
      `${[String.raw`\d`, '[a-z]', '[A-Z]']
        .map(x => `(?=${PART}*${x})`)
        .join('')}${PART}{24,}`,
      'g',
    ),
    OUT,
  ],
];
const clean = (words: string) => {
  let out = words;
  for (const [what, by] of NEVER) out = out.replaceAll(what, by);
  return out;
};

/**
 * What Node says of a promise that failed with nobody waiting for it, where that
 * ends nothing. Its stack is the error's own, and so is the name that begins it.
 */
const isUnheard = (w: Error) =>
  w.name === 'UnhandledPromiseRejectionWarning' &&
  w.message.startsWith('Unhandled promise rejection');
const nameOf = (e: Error) =>
  isUnheard(e)
    ? `${/^\w*Error\b/.exec(e.stack ?? '')?.[0] ?? 'something'}, nobody waited for it,`
    : e.name;
/** What kind of error it is, and where it came from. Never its message. */
function where(e: unknown) {
  if (!(e instanceof Error)) return `a ${typeof e} was thrown`;
  const places = (e.stack ?? '').replace(e.message, '').split('\n');
  const its = places.flatMap(l => {
    const [, name = '', file = '', line] =
      /^ {4}at (?:(.+) \()?(.+?):(\d+):\d+\)?$/.exec(l) ?? [];
    return line
      ? [`${name}${name && ' '}(${file.replace(/^.*[\\/]/, '')}:${line})`]
      : [];
  });
  const code = codeOf(e);
  return `${nameOf(e)}${code && ` ${code}`} at ${its.slice(0, PLACES).join(' < ')}`;
}
/**
 * Why something failed. isOurs: the pane worded this error itself. Only that is
 * quoted, and what the system says.
 */
const why = (e: unknown, isOurs = false) =>
  e instanceof Error && (isOurs || (hasFields(e) && 'syscall' in e))
    ? clean(e.message)
    : where(e);

/** What fails just now. */
interface Failing {
  /** Each reason is said once, or one that stays would fill the log. */
  readonly reasons: Set<string>;
  times: number;
}

interface About {
  /** The folder with every device's log. null: there are no courses yet. */
  readonly logs: string | null;
  /** This computer's name, as its folders have it. */
  readonly device: string;
  /** The pane's own folder, which never syncs. */
  readonly own: string;
  readonly version: string;
}

class DeviceLog {
  readonly about: About;
  /** What isn't in a file yet. */
  private waiting: string[] = [];
  private readonly failing = new Map<string, Failing>();
  private readonly crashes = new Set<string>();
  /** What's being written, and all that's asked for after it. */
  private going: Promise<void> = Promise.resolve();
  private readonly crash: string;
  private readonly early: string;

  constructor(about: About) {
    this.about = about;
    this.crash = path.join(about.own, 'log.crash.txt');
    this.early = path.join(about.own, 'log.early.txt');
  }

  /**
   * What ended the pane the last time goes in the log, and old months go. From
   * here on it hears of every error that nobody catches. It only listens: what
   * happens then is as it would be without it.
   */
  begin() {
    process.on('uncaughtExceptionMonitor', e => {
      this.crashed(e);
    });
    process.on('warning', w => {
      if (isUnheard(w)) this.crashed(w);
    });
    this.later(async () => {
      await this.settle();
      await this.clear();
    });
  }

  /**
   * Hears of an error that nobody caught. The pane may be ending, so it's in a
   * file when this is over. The same one is said once: a clock can bring it
   * again and again.
   */
  crashed(e: unknown) {
    try {
      const words = where(e);
      if (this.crashes.has(words)) return;
      this.crashes.add(words);
      const {own} = this.about;
      fs.mkdirSync(own, {recursive: true});
      const size = fs.statSync(this.crash, {throwIfNoEntry: false})?.size ?? 0;
      if (size > LARGEST || roomIn(own) < ROOM) return;
      fs.appendFileSync(this.crash, `${this.line('crash', words)}\n`);
      this.later(async () => this.settle()); // if it goes on all the same
    } catch {
      /* what happens then is as it would be without a log */
    }
  }

  /** Hears that something failed. of: which one, as a file's place. */
  failed(what: string, reason: string, of = '') {
    const id = `${what} ${of}`;
    const now = this.failing.get(id) ?? {reasons: new Set(), times: 0};
    this.failing.set(id, now);
    now.times++;
    // with other numbers it's the same: how much room there is, or how long
    const same = reason.replaceAll(/\d+/g, '0');
    if (now.reasons.has(same)) return;
    now.reasons.add(same);
    this.say(`${what} failed`, `${of}${of && ': '}${reason}`);
  }

  /** Hears that it works. It's only said when it failed before. */
  worked(what: string, of = '') {
    const id = `${what} ${of}`;
    const was = this.failing.get(id);
    if (!was) return;
    this.failing.delete(id);
    const words = `${of}${of && ': '}after ${was.times} that failed`;
    this.say(`${what} works again`, words);
  }

  /** Writes down anything else that went wrong, in the pane's own words. */
  say(kind: string, words: string) {
    const line = this.line(kind, words);
    this.later(async () => {
      if (this.waiting.length === MOST) this.waiting.shift();
      this.waiting.push(line);
      await this.settle();
      await this.clear(); // it can be the first one of a month
    });
  }

  /** Once all that was asked for up to now is written, or couldn't be. */
  async done() {
    await this.going;
  }

  private line(kind: string, words: string) {
    return lineOf(new Date(), this.about.version, kind, words);
  }

  private later(what: () => Promise<void>) {
    this.going = this.going.then(what).catch((e: unknown) => {
      console.warn("A line isn't in the log.", e);
    });
  }

  private async settle() {
    const {logs, own, device} = this.about;
    await fs.promises.mkdir(own, {recursive: true});
    if (roomIn(own) < ROOM) return;
    if (logs === null) {
      if (this.waiting.length) await add(this.early, this.waiting);
    } else {
      const to = path.join(logs, device);
      for (const from of [this.early, this.crash]) await moved(from, to);
      await share(to, this.waiting);
    }
    this.waiting = [];
  }

  /**
   * Takes the months away that aren't kept, of every device. Only those that are
   * too old by the clock, and that the device has three newer ones of: so a
   * clock that's wrong takes nothing away, or a device that was off for long.
   */
  async clear(now = new Date()) {
    const {logs} = this.about;
    if (logs === null) return;
    const all = await listed(logs);
    for (const at of all.filter(d => d.isDirectory())) {
      const dir = path.join(logs, at.name);
      const months = (await listed(dir))
        .filter(f => f.isFile() && MONTH.test(f.name))
        .map(f => f.name)
        .toSorted();
      const old = months.slice(0, -MONTHS).filter(f => isOver(f, now));
      for (const f of old) await fs.promises.rm(path.join(dir, f));
    }
  }
}

/** Whether a month's file is older than what's kept. */
function isOver(name: string, now: Date) {
  const [, year, month] = MONTH.exec(name) ?? [];
  const at = Number(year) * 12 + Number(month);
  return at <= now.getFullYear() * 12 + now.getMonth() + 1 - MONTHS;
}
const listed = async (dir: string) =>
  fs.promises.readdir(dir, {withFileTypes: true}).catch(() => []);
/** How much room there is for a file in this folder, in bytes. */
function roomIn(dir: string) {
  const {bavail, bsize} = fs.statfsSync(dir);
  return bavail * bsize;
}
async function read(file: string) {
  try {
    return await fs.promises.readFile(file, 'utf8');
  } catch (e) {
    if (codeOf(e) === 'ENOENT') return '';
    throw e;
  }
}
const linesOf = (text: string) => text.split('\n').filter(Boolean);

/** Puts the lines of a file of the pane's own in the log, and takes it away. */
async function moved(from: string, to: string) {
  const text = await read(from);
  if (!text) return;
  await share(
    to,
    linesOf(text).filter(l => LINE.test(l)),
  );
  await fs.promises.rm(from);
}
/** Puts each line in the file of its month. */
async function share(to: string, lines: readonly string[]) {
  const months = Map.groupBy(lines, l => l.slice(0, '2027.03'.length));
  for (const [month, its] of months) {
    await add(path.join(to, `${month}.txt`), its);
  }
}
/** Adds those that aren't there yet, and at most so many of one day. */
async function add(file: string, lines: readonly string[]) {
  const text = await read(file);
  const had = new Set(linesOf(text));
  const dayOf = (l: string) => l.slice(0, '2027.03.09'.length);
  const counts = new Map<string, number>();
  for (const l of had) counts.set(dayOf(l), (counts.get(dayOf(l)) ?? 0) + 1);
  const out: string[] = [];
  for (const l of new Set(lines)) {
    const n = counts.get(dayOf(l)) ?? 0;
    if (had.has(l) || n >= MOST) continue;
    counts.set(dayOf(l), n + 1);
    out.push(n === MOST - 1 ? full(l) : l);
  }
  if (!out.length) return;
  await fs.promises.mkdir(path.dirname(file), {recursive: true});
  const isCut = text !== '' && !text.endsWith('\n'); // the pane ended right then
  const size = Buffer.byteLength(text);
  try {
    await fs.promises.appendFile(
      file,
      `${isCut ? '\n' : ''}${out.join('\n')}\n`,
    );
  } catch (e) {
    // a disk that's full can take a part of it
    await fs.promises.truncate(file, size).catch(() => {});
    throw e;
  }
}
/** A full day's last line: or what's missing would be taken for quiet. */
const full = (l: string) =>
  `${l.split(' | ').slice(0, 2).join(' | ')} | full | ${MOST} lines today: no more until tomorrow`;

/** What a part of the pane says to it: that something failed, or works. */
type Says = Pick<DeviceLog, 'failed' | 'worked'>;
/** For a part that's used without one. */
const NONE: Says = {failed: () => {}, worked: () => {}};
/** Every device's log, by its place in the courses' folder. */
const isLog = (p: string) => /^study\.pane\/cloud\.sync\/logs(?:\/|$)/.test(p);

export {DeviceLog, NONE, isLog, LARGEST, MOST, ROOM, clean, lineOf, where, why};
export type {About, Says};
