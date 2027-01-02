// Several computers that do things and sync at random, each with its own files
// of progress (apps/windows/progress.ts, syncing/cloud.ts), and a OneDrive in
// memory where those files go away, or are older ones again. Two can have the
// same name, and so the same file. Everything that any of them did has to be
// everywhere in the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readOwn, sure, wordsOf} from '../../../../apps/shared/rules/sure.ts';
import * as notes from '../../../../apps/shared/rules/notebook.ts';
import type {ProgressFile} from '../../../../apps/shared/rules/rules.ts';
import {isOwn, weigh} from '../../../../apps/windows/syncing/own.ts';
import {Progress, folderName} from '../../../../apps/windows/progress.ts';
import {Cloud, Trouble} from '../../../../apps/windows/syncing/cloud.ts';
import {Fake, random} from './fuzz.ts';

const DAY = 'lec/2027-02-02';
const T = 'T'; // the courses' folder there
const COURSE = 'kite.101';
const AT = 'study.pane/cloud.sync/progress';
/** Two computers that Windows gave one name, and a third. */
const TWINS = ['MY-PC', 'MY-PC', 'laptop'];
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
      weigh,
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
    await this.saves(p);
  }
  /** The note of a day, as this computer's own file has it. */
  note() {
    const device = `${AT}/devices/${folderName(this.name)}`;
    const f = this.at(`${device}/${COURSE}.notes.json`);
    return fs.existsSync(f)
      ? notes.parse(fs.readFileSync(f, 'utf8')).notes[DAY]
      : undefined;
  }
  /**
   * A page is opened with that note, and this is made of it, as editor.ts does.
   * from: the page was open before, with this in it.
   */
  async types(
    at: number,
    change: (html: string) => string,
    from = this.note(),
  ) {
    const p = sure(this.progress, 'the pane is open');
    const n = from ?? {html: '', at: 0, saw: {}};
    const saw = {...n.saw, ...(n.at && {[folderName(this.name)]: n.at})};
    const note = {html: change(n.html), at: Math.max(at, n.at + 1), saw};
    const had = {last: n.at, sum: notes.sum(n.html)};
    void p.kept.notes.keep(COURSE, {key: DAY, note, ...had});
    await this.saves(p);
  }
  private async saves(p: Progress) {
    // what couldn't be written waits, such as while the syncing has it open
    for (let n = 0; ; n++) {
      const wrong = await p.save();
      if (!wrong.length) return;
      if (n > 200) throw new Error(wrong.join(','));
      await new Promise(resolve => {
        setTimeout(resolve, 10);
      });
    }
  }
  /** The whole computer as it is now: what gives it back puts it back to that. */
  image() {
    const to = `${this.dir}.image`;
    fs.cpSync(this.dir, to, {recursive: true});
    return () => {
      fs.rmSync(this.dir, {recursive: true});
      fs.renameSync(to, this.dir);
      this.starts();
    };
  }
  /**
   * isFilling: and the folder isn't full yet after it. isAll: every folder there
   * is read again, as it is every few hours.
   */
  async sync({isFilling = false, isAll = false} = {}) {
    const {came, went, asks, waits} = await this.cloud.run(isAll);
    if (!this.progress && !waits.length && !isFilling) this.starts();
    return {came, went, asks: Object.keys(asks)};
  }
  /** What this computer did, by its own file. */
  did() {
    const name = fs
      .readdirSync(this.at(`${AT}/devices`))
      .find(d => this.cloud.its(`${AT}/devices/${d}/${COURSE}.json`));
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
  /** Every text of every device in the notes of that day, as they are shown. */
  shown() {
    const dir = this.at(`${AT}/devices`);
    const files = fs
      .readdirSync(dir)
      .map(device => ({
        device,
        f: path.join(dir, device, `${COURSE}.notes.json`),
      }))
      .filter(({f}) => fs.existsSync(f))
      .map(({device, f}) => ({device, text: fs.readFileSync(f, 'utf8')}));
    return notes.gather(files).notes[DAY]?.html ?? '';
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
  // of a note that two of one name typed in, or one that was put back to an
  // image, a text can give way: then it's in the older copies
  let canGive = new Set(names).size < names.length;
  const copies: string[] = [];
  const keepsCopies = (c: Computer) => {
    for (const x of c.cloud.copies()) {
      copies.push(fs.readFileSync(x.file, 'utf8'));
    }
  };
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
      const what = p.endsWith('.notes.json') ? '' : didIn(String(old));
      story.push(`older: ${p} ${String(what || old).replaceAll('\n', '')}`);
    }
  };
  /** You do something there. It's on its way to the file when this is over. */
  const does = async (i: number) => {
    const c = sure(all[i]);
    if (!c.progress) return;
    const id = `${i}.${did.length}`;
    did.push(id);
    story.push(`${i} does ${id}`);
    await c.does(id);
  };
  // what was typed, and what of it was taken out again
  const typed: string[] = [];
  const out = new Set<string>();
  const types = async (i: number) => {
    const c = sure(all[i]);
    if (!c.progress) return;
    const its = (c.note()?.html.match(/<div>t\d+<\/div>/g) ?? []).map(String);
    const old = its.length && rnd() < 0.35 ? pick(its) : '';
    const more = old ? '' : `<div>t${typed.length}</div>`;
    if (old) out.add(old);
    else typed.push(more);
    story.push(`${i} ${old ? `takes out ${old}` : `types ${more}`}`);
    now += Math.floor(rnd() * 90_000);
    const off = rnd() < 0.1 ? 3_600_000 : 0;
    await c.types(now - off, html => `${html.replace(old, '')}${more}`);
  };
  let now = 1.8e12;
  const going: Array<Promise<void>> = [];
  /** Whether it went well, with nothing in its way at the end. */
  const sync = async (c: Computer, i: number, isAll = false) => {
    try {
      const r = await c.sync({isAll});
      story.push(`${i} syncs: ${r.came} came, ${r.went} went`);
      for (const p of r.asks) {
        if (c.cloud.its(p)) throw new Error(`it asks about its own ${p}`);
        // Another one's file came, and the connection went before that was
        // written down. Then it changed there again
        const q = sure(c.cloud.state.asks[p]);
        c.cloud.choose(p, 'theirs', q.here, q.there);
        story.push(`${i} is asked about ${p}`);
      }
      return !r.asks.length;
    } catch (e) {
      if (!(e instanceof Trouble)) throw e;
      story.push(`${i} syncs: ${wordsOf(e)}`);
      return false;
    }
  };
  try {
    for (let n = 0; n < 40; n++) {
      const i = Math.floor(rnd() * all.length);
      const c = sure(all[i]);
      const what = rnd();
      if (what < 0.15) {
        await does(i);
      } else if (what < 0.35) {
        await types(i);
      } else if (what < 0.8) {
        drive.trouble = rnd() < 0.3 ? 0.08 : 0;
        drive.late = rnd() < 0.15 ? 1 + Math.floor(rnd() * 3) : 0;
        const other = Math.floor(rnd() * all.length);
        drive.between =
          rnd() < 0.3
            ? meddle
            : rnd() < 0.6
              ? () => going.push(does(rnd() < 0.5 ? i : other))
              : null;
        await sync(c, i);
        await Promise.all(going.splice(0));
        drive.trouble = 0;
        drive.between = null;
      } else if (what < 0.92) {
        meddle();
      } else if (what < 0.95) {
        if (c.progress) c.starts();
      } else if (what < 0.97) {
        // put back to what it was, with all it did since in OneDrive
        if (!c.progress) continue;
        const back = c.image();
        await does(i);
        await types(i);
        if (await sync(c, i)) {
          keepsCopies(c);
          back();
          canGive = true;
          story.push(`${i} is put back to before that`);
          // only OneDrive has the rest now, as after it's set up again. So it
          // has to see that before someone takes it away there
          drive.late = 0;
          for (let k = Math.floor(rnd() * 3); k > 0; k--) await types(i);
          while (!(await sync(c, i)));
        } else {
          fs.rmSync(`${c.dir}.image`, {recursive: true});
        }
      } else if (c.progress && (await sync(c, i))) {
        // only OneDrive has it now: what's taken away there just then is gone
        keepsCopies(c);
        c.wipe();
        drive.late = 0;
        while (!c.progress) await sync(c, i);
        story.push(`${i} is set up again`);
      }
    }
    story.push('at the end');
    // everyone syncs until nothing is left to do. What another one did, and a
    // late list hid, comes once every folder is read again
    drive.late = 0;
    let ups = 0;
    for (let turn = 0; ; turn++) {
      const before = drive.ups;
      let isCalm = true;
      for (const [i, c] of all.entries()) {
        const had = drive.ups;
        if (!(await sync(c, i, !turn)) || c.cloud.came || drive.ups > had) {
          isCalm = false;
        }
      }
      ups += drive.ups - before;
      if (isCalm) break;
      if (turn > 8) throw new Error('it never came to rest');
    }
    for (const c of all) keepsCopies(c);
    for (const [i, c] of all.entries()) {
      const its = new Set(c.all());
      const lost = did.filter(id => !its.has(id));
      if (lost.length) throw new Error(`${i} doesn't have ${lost.join(',')}`);
      const html = c.shown();
      if (html !== sure(all[0]).shown()) throw new Error(`${i} shows another`);
      const where = [html, ...(canGive ? copies : [])];
      const gone = typed.filter(
        x => !out.has(x) && !where.some(text => text.includes(x)),
      );
      if (gone.length) throw new Error(`${i} doesn't have ${gone.join(',')}`);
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

export {AT, COURSE, Computer, OneDrive, T, TWINS, round};
if (import.meta.main) {
  const [first = 0, count = 100] = process.argv.slice(2).map(Number);
  let most = 0;
  for (let i = first; i < first + count; i++) {
    most = Math.max(most, await round(i), await round(i, TWINS));
  }
  console.log(`${count} rounds, at most ${most} uploads at the end of one`);
}
