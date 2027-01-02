// Several computers that do things and sync at random, each with its own files
// of progress (apps/windows/progress.ts, syncing/cloud.ts), and a OneDrive in
// memory where those files go away, or are older ones again. Everything that
// any of them did has to be everywhere in the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readOwn, sure, wordsOf} from '../../../../apps/shared/rules/sure.ts';
import type {ProgressFile} from '../../../../apps/shared/rules/rules.ts';
import {Progress, isOwn} from '../../../../apps/windows/progress.ts';
import {Cloud, Trouble} from '../../../../apps/windows/syncing/cloud.ts';
import {Fake, random} from './fuzz.ts';

const T = 'T'; // the courses' folder there
const COURSE = 'kite.101';
const AT = 'study.pane/cloud.sync/progress';
const didIn = (text: string) =>
  readOwn<ProgressFile>(text)
    .log.map(x => x.id)
    .toSorted();

/** A OneDrive with a course in it, that remembers every version of a file. */
class OneDrive extends Fake {
  /** What each file ever had in it, by its place. */
  readonly had = new Map<string, Buffer[]>();
  ups = 0;
  constructor(rnd: () => number) {
    super(rnd);
    const course = `${T}/${COURSE}/agent/course/course.json`;
    this.put(course, Buffer.from('{}'), 1.7e12);
  }
  override put(p: string, data: Buffer, time: number) {
    this.had.set(p, [...(this.had.get(p) ?? []), data]);
    return super.put(p, data, time);
  }
  override async upload(...a: Parameters<Fake['upload']>) {
    const its = await super.upload(...a);
    this.ups++;
    return its;
  }
  text(p: string) {
    return String(sure(this.look(`${T}/${p}`)?.data, p));
  }
  /** What's done by one of a device's files. */
  did(p: string) {
    return didIn(this.text(p));
  }
}

/** A computer with the pane on it. */
class Computer {
  readonly dir: string;
  readonly name: string;
  readonly drive: OneDrive;
  progress: Progress | null = null;
  cloud: Cloud;
  constructor(dir: string, name: string, drive: OneDrive) {
    this.dir = dir;
    this.name = name;
    this.drive = drive;
    fs.mkdirSync(path.join(dir, 'courses'), {recursive: true});
    this.cloud = this.make(true);
  }
  private make(first: boolean) {
    const c = new Cloud({
      root: path.join(this.dir, 'courses'),
      keep: path.join(this.dir, 'keep'),
      drive: this.drive,
      where: T,
      its: isOwn(this.name),
      first,
    });
    c.quick = true;
    return c;
  }
  at(p: string) {
    return path.join(this.dir, 'courses', ...p.split('/'));
  }
  text(p: string) {
    return fs.readFileSync(this.at(p), 'utf8');
  }
  /** Started again. The pane opens only once its folder was filled. */
  starts() {
    this.cloud = this.make(false);
    this.progress = new Progress(this.at(AT), this.name);
  }
  /** Everything of the pane's is gone here, and it's set up again. */
  wipe() {
    fs.rmSync(this.dir, {recursive: true});
    fs.mkdirSync(path.join(this.dir, 'courses'), {recursive: true});
    this.progress = null;
    this.cloud = this.make(true);
  }
  async does(id: string) {
    const p = sure(this.progress, 'the pane is open');
    p.record(COURSE, {id, start: '2027-02-02', seconds: 60});
    const wrong = await p.save();
    if (wrong.length) throw new Error(wrong.join(','));
  }
  /** isFilling: and the folder isn't full yet after it. */
  async sync({isFilling = false} = {}) {
    const {came, went, asks, waits} = await this.cloud.run();
    if (!this.progress && !waits.length && !isFilling) this.starts();
    return {came, went, asks: Object.keys(asks)};
  }
  /** What this computer did, by its own file. */
  did() {
    const name = fs
      .readdirSync(this.at(`${AT}/devices`))
      .find(d => isOwn(this.name)(`${AT}/devices/${d}/${COURSE}.json`));
    return didIn(this.text(`${AT}/devices/${sure(name)}/${COURSE}.json`));
  }
  /** What every device did, as this one has it. */
  all() {
    const dir = this.at(`${AT}/devices`);
    return fs
      .readdirSync(dir)
      .map(d => path.join(dir, d, `${COURSE}.json`))
      .filter(f => fs.existsSync(f))
      .flatMap(f => didIn(fs.readFileSync(f, 'utf8')))
      .toSorted();
  }
}

/**
 * One round, made from its number. Gives how many uploads it took at the end,
 * with nothing new anymore.
 */
async function round(
  seed: number,
  names: readonly string[] = ['MY-PC', 'laptop', 'Work_PC'],
) {
  const rnd = random(seed);
  const pick = <X>(a: readonly X[]) => sure(a[Math.floor(rnd() * a.length)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own.'));
  const drive = new OneDrive(rnd);
  const all = names.map(
    (n, i) => new Computer(path.join(dir, `${i}`), n, drive),
  );
  const did: string[] = [];
  const story: string[] = [];
  /** Someone takes one away in OneDrive, or has an older one there again. */
  const meddle = () => {
    const files = [...drive.had.keys()].filter(p => p.includes('/devices/'));
    if (!files.length) return;
    const p = pick(files);
    if (rnd() < 0.5) {
      drive.del(p);
      story.push(`gone: ${p}`);
    } else {
      const old = pick(sure(drive.had.get(p)));
      drive.put(p, old, 1.9e12);
      story.push(`older: ${p} ${didIn(String(old)).join('+')}`);
    }
  };
  /** Whether it went well, with nothing in its way at the end. */
  const sync = async (c: Computer, i: number) => {
    try {
      const r = await c.sync();
      story.push(`${i} syncs: ${r.came} came, ${r.went} went`);
      return !r.asks.length;
    } catch (e) {
      if (!(e instanceof Trouble)) throw e;
      story.push(`${i} syncs: ${wordsOf(e)}`);
      return false;
    }
  };
  try {
    for (let n = 0; n < 60; n++) {
      const i = Math.floor(rnd() * all.length);
      const c = sure(all[i]);
      const what = rnd();
      if (what < 0.35) {
        if (!c.progress) continue;
        const id = `${i}.${n}`;
        await c.does(id);
        did.push(id);
        story.push(`${i} does ${id}`);
      } else if (what < 0.8) {
        drive.trouble = rnd() < 0.3 ? 0.08 : 0;
        drive.between = rnd() < 0.4 ? meddle : null;
        await sync(c, i);
        drive.trouble = 0;
        drive.between = null;
      } else if (what < 0.92) {
        meddle();
      } else if (what < 0.96) {
        if (c.progress) c.starts();
      } else if (c.progress && (await sync(c, i))) {
        // only OneDrive has it now: what's taken away there just then is gone
        c.wipe();
        await c.sync();
        story.push(`${i} is set up again`);
      }
    }
    // everyone syncs until nothing is left to do
    let ups = 0;
    for (let turn = 0; ; turn++) {
      const before = drive.ups;
      let isCalm = true;
      for (const [i, c] of all.entries()) {
        const {came, went, asks} = await c.sync();
        story.push(`at the end ${i}: ${came} came, ${went} went`);
        if (came || went || asks.length) isCalm = false;
      }
      ups += drive.ups - before;
      if (isCalm) break;
      if (turn > 8) throw new Error('it never came to rest');
    }
    for (const [i, c] of all.entries()) {
      const its = new Set(c.all());
      const lost = did.filter(id => !its.has(id));
      if (lost.length) throw new Error(`${i} doesn't have ${lost.join(',')}`);
    }
    return ups;
  } catch (e) {
    throw new Error(`round ${seed}: ${wordsOf(e)}\n  ${story.join('\n  ')}`, {
      cause: e,
    });
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

export {AT, COURSE, Computer, OneDrive, T, round};
if (import.meta.main) {
  const [first = 0, count = 100] = process.argv.slice(2).map(Number);
  let most = 0;
  for (let i = first; i < first + count; i++) {
    most = Math.max(most, await round(i));
  }
  console.log(`${count} rounds, at most ${most} uploads at the end of one`);
}
