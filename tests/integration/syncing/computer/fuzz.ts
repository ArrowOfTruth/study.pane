// The computer's syncing (apps/windows/syncing/cloud.ts) against a OneDrive in
// memory: people, builders, and other devices change, move, and remove files at
// random on both sides, also while it runs. Nothing anyone wrote may be lost.
// What only this computer writes goes in OneDrive, or is an older one again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Changed,
  Cloud,
  Missing,
  Over,
  Quick,
  Trouble,
} from '../../../../apps/windows/syncing/cloud.ts';
import type {Choice, Item} from '../../../../apps/windows/syncing/cloud.ts';
import {sure} from '../../../../apps/shared/rules/sure.ts';
import type {Memory, Stored} from '../../../helpers/unit.kit.ts';

const quick = (b: Uint8Array) => new Quick().add(b).end();
/** What was worked out already: a file is never changed, only replaced. */
const known = new WeakMap<Uint8Array, string>();
const once = (b: Uint8Array) => {
  const h = known.get(b) ?? quick(b);
  known.set(b, h);
  return h;
};

/** A OneDrive in memory, with what onedrive.ts has. */
class Fake implements Memory {
  readonly items: Map<string, Stored>;
  n: number;
  /** The ids of what changed, one change after the other. */
  readonly log: string[];
  /** What was in every file that was taken away. */
  readonly bin: Array<Buffer | undefined>;
  readonly rnd: () => number;
  /** How often a question gets no answer, 0 to 1. */
  trouble: number;
  /** What someone else does while a question is on its way. */
  between: (() => void) | null;
  /**
   * How many more times a folder's list is late: it still has the version before
   * of a file, also of one that this computer itself put there.
   */
  late: number;

  constructor(rnd: () => number) {
    this.items = new Map<string, Stored>([
      ['R', {id: 'R', up: null, name: 'top', folder: true}],
    ]);
    this.n = 0;
    this.log = [];
    this.bin = [];
    this.rnd = rnd;
    this.trouble = 0;
    this.between = null;
    this.late = 0;
  }
  // oxlint-disable-next-line typescript/require-await -- what it throws has to reach the caller as a refused promise
  async turn(may = true) {
    if (this.between && this.rnd() < 0.15) this.between();
    if (may && this.rnd() < this.trouble) {
      throw this.rnd() < 0.5
        ? new Trouble('busy', 0)
        : new Trouble('offline', -1);
    }
  }
  kids(id: string) {
    return [...this.items.values()].filter(x => x.up === id);
  }
  /** The files and folders in one, as OneDrive lists them. */
  listed(id: string) {
    const all = this.kids(id);
    const isLate = this.late > 0 && all.some(x => x.was);
    if (isLate) this.late--;
    return all.map(x => {
      if (isLate) return x.was ?? x;
      delete x.was;
      return x;
    });
  }
  look(p: string) {
    let at = 'R';
    for (const n of p.split('/')) {
      const x = this.kids(at).find(
        k => k.name.toLowerCase() === n.toLowerCase(),
      );
      if (!x) return null;
      at = x.id;
    }
    return this.items.get(at);
  }
  dir(p: string) {
    let at = 'R';
    for (const n of p.split('/').filter(Boolean)) {
      let x: Stored | undefined = this.kids(at).find(k => k.name === n);
      if (!x) {
        x = {id: `i${++this.n}`, up: at, name: n, folder: true};
        this.items.set(x.id, x);
        this.log.push(x.id);
      }
      at = x.id;
    }
    return at;
  }
  give(x: Stored): Item {
    return {
      id: x.id,
      name: x.name,
      folder: !!x.folder,
      file: !x.folder,
      size: x.data?.length || 0,
      hash: x.folder ? '' : once(sure(x.data)),
      tag: `${x.id}.${String(x.v)}`,
      time: x.time || 0,
    };
  }
  put(p: string, data: Buffer, time: number) {
    const cut = p.lastIndexOf('/');
    const up = this.dir(p.slice(0, cut));
    const name = p.slice(cut + 1);
    let x: Stored | undefined = this.kids(up).find(k => k.name === name);
    if (!x) {
      x = {id: `i${++this.n}`, up, name};
      this.items.set(x.id, x);
    }
    if (x.data) {
      const {was: _, ...before} = x;
      x.was = before;
    }
    x.data = data;
    x.v = ++this.n;
    x.time = time;
    this.log.push(x.id);
    return x;
  }
  /**
   * Work out every file's check value now, before anyone asks. Else the first
   * question about a folder waits for all of its files, and with it the pane,
   * which runs in the same program: for longer than it waits for Microsoft, on a
   * slow computer that also counts what runs (2026.12.30).
   */
  async ready() {
    for (const x of this.items.values()) {
      if (x.data) once(x.data);
      // whatever else waits comes in between
      await new Promise<void>(resolve => {
        setImmediate(resolve);
      });
    }
  }
  del(p: string) {
    const x = this.look(p);
    if (x) this.gone(x);
  }
  gone(x: Stored) {
    this.bin.push(x.data);
    this.log.push(sure(x.up), x.id);
    this.items.delete(x.id);
  }
  files(top: string) {
    const out = new Map<string, Buffer>();
    const go = (id: string, at: string) => {
      for (const x of this.kids(id)) {
        const p = at ? `${at}/${x.name}` : x.name;
        if (x.folder) {
          go(x.id, p);
        } else {
          out.set(p, sure(x.data));
        }
      }
    };
    go(sure(this.look(top)).id, '');
    return out;
  }
  // what onedrive.ts has
  async since(mark: string, changed: Set<string>) {
    await this.turn();
    if (mark && this.rnd() < 0.05) throw new Over();
    for (const id of this.log.slice(mark ? Number(mark) : this.log.length)) {
      changed.add(id);
      const x = this.items.get(id);
      if (x?.up) changed.add(x.up);
    }
    return String(this.log.length);
  }
  async at(p: string) {
    await this.turn();
    const x = this.look(p);
    if (!x) throw new Missing();
    return this.give(x);
  }
  async item(id: string) {
    await this.turn();
    const x = this.items.get(id);
    if (!x) throw new Missing();
    return this.give(x);
  }
  async list(id: string) {
    await this.turn();
    if (!this.items.has(id)) throw new Missing();
    return this.listed(id).map(x => this.give(x));
  }
  async download(id: string, to: string) {
    await this.turn();
    const x = this.items.get(id);
    if (!x) throw new Missing();
    const d = x.data;
    fs.writeFileSync(to, this.rnd() < 0.02 ? Buffer.from('cut') : sure(d));
    await this.turn();
  }
  async upload(
    p: string,
    was: Item | null,
    from: string,
    _size: number,
    time: number,
  ) {
    await this.turn();
    const d = fs.readFileSync(from);
    const x = this.look(p);
    if (was ? !x || `${x.id}.${String(x.v)}` !== was.tag : x) {
      throw new Changed();
    }
    const r = this.give(this.put(p, d, time));
    await this.turn();
    return r;
  }
  async move(old: Item, p: string) {
    await this.turn();
    const x = this.items.get(old.id);
    if (!x || `${x.id}.${String(x.v)}` !== old.tag || this.look(p)) {
      throw new Changed();
    }
    const cut = p.lastIndexOf('/');
    this.log.push(sure(x.up));
    x.up = this.dir(p.slice(0, cut));
    x.name = p.slice(cut + 1);
    x.v = ++this.n;
    delete x.was;
    this.log.push(x.id);
    return this.give(x);
  }
  async remove(t: Item | null | undefined) {
    await this.turn();
    const {id, tag} = sure(t);
    const x = this.items.get(id);
    if (!x) throw new Missing();
    if (`${x.id}.${String(x.v)}` !== tag) throw new Changed();
    this.gone(x);
  }
}

function random(seed: number) {
  let s = Math.imul(seed + 0x6d2b79f5, 1);
  return () => {
    s = Math.imul(s + 0x6d2b79f5, 1);
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

async function round(seed: number) {
  const rnd = random(seed);
  const pick = <T>(a: readonly T[]) => sure(a[Math.floor(rnd() * a.length)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud.'));
  const root = path.join(dir, 'courses');
  const keep = path.join(dir, 'keep');
  const TOP = 'edu/current';
  const names = [
    'a/product/x.wksht.pdf',
    'a/product/y.wksht.pdf',
    'a/agent/one.md',
    'a/agent/two.md',
    'b/source/s.pdf',
    'b/agent/deep/er/three.md',
    'study.pane/cloud.sync/progress/devices/me/a.json',
    'study.pane/cloud.sync/tablet/snapshot.json',
    'Ü é.md',
    'b/new name.md',
  ];
  const drive = new Fake(rnd);
  const wrote = new Map<string, string>();
  let n = 0;
  let clock = 1.7e12;
  const text = (p: string, who: 'here' | 'there') => {
    const s = `${who}.${++n}`;
    wrote.set(s, p);
    return Buffer.from(s);
  };
  const its = (p: string) => p.includes('/devices/me/');
  // what was last written here in its own file, unless it was taken away here,
  // or you chose the other one
  const mine = new Map<string, string>();
  const olds: Buffer[] = [];
  const made = (p: string) => p.endsWith('snapshot.json');
  const f = (p: string) => path.join(root, ...p.split('/'));
  const here = (p: string) => {
    fs.mkdirSync(path.dirname(f(p)), {recursive: true});
    const fresh = text(p, 'here');
    fs.writeFileSync(f(p), fresh);
    if (its(p)) {
      mine.set(p, String(fresh));
      olds.push(fresh);
    }
    clock += 1000;
    fs.utimesSync(f(p), clock / 1000, clock / 1000);
  };
  const there = (p: string) => {
    if (its(p)) {
      if (olds.length) drive.put(`${TOP}/${p}`, pick(olds), (clock += 1000));
      return;
    }
    drive.put(`${TOP}/${p}`, text(p, 'there'), (clock += 1000));
  };
  // what someone took away or wrote over knowing it
  const removed = new Set<string>();
  const say = (b: Buffer | null | undefined) => b && removed.add(String(b));
  const read = (p: string) => {
    try {
      return fs.readFileSync(f(p));
    } catch {
      return null;
    }
  };
  const act = () => {
    const p = pick(names);
    const k = rnd();
    if (k < 0.3) {
      say(read(p));
      here(p);
    } else if (k < 0.6) {
      if (!its(p)) say(drive.look(`${TOP}/${p}`)?.data);
      there(p);
    } else if (k < 0.7) {
      say(read(p));
      fs.rmSync(f(p), {force: true});
      mine.delete(p);
    } else if (k < 0.8) {
      say(drive.look(`${TOP}/${p}`)?.data);
      drive.del(`${TOP}/${p}`);
    } else if (k < 0.9) {
      const q = pick(names);
      if (read(p) && !read(q) && !its(p) && !its(q) && !made(p) && !made(q)) {
        fs.mkdirSync(path.dirname(f(q)), {recursive: true});
        fs.renameSync(f(p), f(q));
      }
    }
  };
  fs.mkdirSync(root, {recursive: true});
  drive.dir(TOP);
  drive.put(`${TOP}/keep.md`, Buffer.from('keep'), 1);
  fs.writeFileSync(path.join(root, 'keep.md'), 'keep');
  let open: string | null = null;
  const make = () => {
    const c = new Cloud({
      root,
      keep,
      drive,
      where: TOP,
      its,
      made,
      held: p => p === open,
      now: () => clock++,
    });
    c.quick = true;
    return c;
  };
  let cloud = make();
  const answer = () => {
    for (const [p, q] of Object.entries(cloud.state.asks)) {
      const choice = pick<Choice>(['mine', 'theirs', 'both']);
      cloud.choose(p, choice, q.here, q.there);
      if (choice !== 'mine') mine.delete(p);
    }
  };
  try {
    for (let i = 0; i < 25; i++) {
      for (let k = Math.floor(rnd() * 4); k--;) {
        act();
      }
      open = rnd() < 0.2 ? pick(names) : null;
      drive.trouble = rnd() < 0.3 ? 0.08 : 0;
      drive.late = rnd() < 0.15 ? 1 + Math.floor(rnd() * 3) : 0;
      drive.between = rnd() < 0.4 ? act : null;
      if (rnd() < 0.15) cloud = make();
      if (rnd() < 0.5) answer();
      try {
        await cloud.run(rnd() < 0.1);
      } catch (e) {
        if (!(e instanceof Trouble)) throw e;
      }
    }
    open = null;
    drive.late = 0;
    drive.trouble = 0;
    drive.between = null;
    for (let i = 0; ; i++) {
      answer();
      let bad: Trouble | null = null;
      try {
        const r = await cloud.run(!i); // what a late list hid comes now
        if (!Object.keys(r.asks).length && !r.waits.length) break;
      } catch (e) {
        if (!(e instanceof Trouble)) throw e;
        bad = e;
      }
      if (i > 12) {
        throw new Error(
          `it never came to rest: ${bad ? bad.message : 'null'} ${JSON.stringify(cloud.state.asks)}`,
        );
      }
    }
    const a = cloud.list();
    const b = drive.files(TOP);
    const left = [...a.keys()].toSorted().join(',');
    const right = [...b.keys()].toSorted().join(',');
    if (left !== right) {
      throw new Error(`not the same files:\n${left}\n${right}`);
    }
    for (const p of a.keys()) {
      if (!fs.readFileSync(f(p)).equals(sure(b.get(p)))) {
        throw new Error(`not the same: ${p}`);
      }
    }
    for (const [p, s] of mine) {
      if (String(b.get(p)) !== s) {
        throw new Error(`its own isn't ${s}: ${String(b.get(p))}`);
      }
    }
    const all = new Set([...b.values(), ...drive.bin].map(String));
    for (const c of cloud.copies()) {
      all.add(fs.readFileSync(c.file, 'utf8'));
    }
    for (const [s, p] of wrote) {
      if (!all.has(s) && !removed.has(s) && !made(p) && !its(p)) {
        throw new Error(`lost: ${s} of ${p}`);
      }
    }
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}
export {Fake, random, round, quick};
if (import.meta.main) {
  const [first = 0, count = 200] = process.argv.slice(2).map(Number);
  const end = Date.now() + 55_000;
  let i = first;
  let bad = 0;
  for (; i < first + count && Date.now() < end; i++) {
    try {
      await round(i);
    } catch (e) {
      const stack = sure(e instanceof Error ? e.stack : null, 'its stack');
      console.log(`round ${i}: ${stack.split('\n').slice(0, 4).join('\n')}`);
      if (++bad > 3) break;
    }
  }
  console.log(`${i - first} rounds, ${bad} wrong`);
  process.exit(bad ? 1 : 0);
}
