// How much longer the computer's first sync takes when each file waits for the
// disk before it's put in its place. The pane's own syncing, with a OneDrive in
// memory, so nothing waits for a network: that makes the wait look as large as
// it can. In turns, so what else runs here is the same for each.
//   PANE_SIZES=<sizes.json> node first.sync.computer.ts <rounds> <way> ...
//     now     as it is: no wait
//     each    each file waits, then it's moved into its place
//     small   only those under 100 KB
//     after   each is put in its place at once, and all wait at the end
// sizes.json: {"<kind>": [bytes, ...]}. Those over 10 MB, the vids mostly, are
// measured apart, with PANE_LARGE=1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Cloud, hash} from '../../../apps/windows/syncing/cloud.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {Fake} from '../../integration/syncing/computer/fuzz.ts';

const [, , times = '5', ...ways] = process.argv;
const LARGE = 10_000_000;
const isLarge = !!process.env['PANE_LARGE'];
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own file
const said = JSON.parse(
  fs.readFileSync(sure(process.env['PANE_SIZES']), 'utf8'),
) as Record<string, number[]>;
const sizes = isLarge
  ? Array.from({length: 8}, () => 150_000_000)
  : Object.values(said)
      .flat()
      .filter(n => n < LARGE);
const T = 'T';
const pool = crypto.randomBytes(LARGE);
const drive = new Fake(() => 0.9);
drive.put(`${T}/kite.101/agent/course/course.json`, Buffer.from('{}'), 1.7e12);
for (const [i, n] of sizes.entries()) {
  const at = crypto.randomInt(1 + Math.max(0, LARGE - n));
  drive.put(
    `${T}/kite.101/w${Math.floor(i / 6)}/f${i}.bin`,
    isLarge ? crypto.randomBytes(n) : pool.subarray(at, at + n),
    1.7e12,
  );
}
await drive.ready();
const all = sizes.reduce((a, b) => a + b, 0);
console.log(`${sizes.length} files, ${Math.round(all / 1e6)} MB`);

let how = 'now';
let waited = 0;
let waits = 0;
/** Wait until the disk has a file. */
async function flush(f: string) {
  const from = performance.now();
  const its = await fs.promises.open(f, 'r+');
  try {
    await its.sync();
  } finally {
    await its.close();
  }
  waited += performance.now() - from;
  waits++;
}
// as onedrive.ts writes it: piece by piece, as it comes
drive.download = async (id: string, to: string) => {
  const b = sure(drive.items.get(id)?.data);
  const out = await fs.promises.open(to, 'w');
  try {
    for (let i = 0; i < b.length; i += 65_536) {
      await out.write(b.subarray(i, i + 65_536));
    }
  } finally {
    await out.close();
  }
  if (how === 'each' || (how === 'small' && b.length < 100_000)) {
    await flush(to);
  }
};
const busy = () => {
  const t = os.cpus().map(c => c.times);
  const idle = t.reduce((n, x) => n + x.idle, 0);
  return {
    idle,
    all: t.reduce((n, x) => n + x.idle + x.user + x.sys + x.irq, 0),
  };
};

const got: Record<string, number[]> = {};
const read: number[] = [];
for (let n = 0; n <= Number(times); n++) {
  for (const way of ways.toSorted(() => Math.random() - 0.5)) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.first.sync.'));
    const root = path.join(d, 'r');
    fs.mkdirSync(root);
    how = way;
    waited = 0;
    waits = 0;
    const was = busy();
    const from = performance.now();
    const c = new Cloud({root, keep: path.join(d, 'k'), drive, where: T});
    c.quick = true;
    c.free = () => 1e12;
    await c.run();
    if (way === 'after') {
      const files = [...c.list().keys()].map(p => c.file(p));
      let i = 0;
      await Promise.all(
        Array.from({length: 4}, async () => {
          while (i < files.length) await flush(sure(files[i++]));
        }),
      );
    }
    const ms = performance.now() - from;
    const is = busy();
    const cpu = 1 - (is.idle - was.idle) / (is.all - was.all);
    if (n) (got[way] ??= []).push(ms); // the first round warms it up
    console.log(
      `${n} ${way.padEnd(6)} ${Math.round(ms)} ms, waited ${Math.round(waited)} ms in ${waits}, processor ${Math.round(cpu * 100)}%`,
    );
    if (way === 'now' && n) {
      const at = performance.now();
      for (const p of c.list().keys()) await hash(c.file(p));
      read.push(performance.now() - at);
    }
    fs.rmSync(d, {recursive: true, force: true, maxRetries: 20});
  }
}
const middle = (x: number[]) =>
  Math.round(sure(x.toSorted((a, b) => a - b)[Math.floor(x.length / 2)]));
for (const [way, x] of Object.entries(got)) {
  console.log(
    `${way.padEnd(6)} middle ${middle(x)} ms, from ${Math.round(Math.min(...x))} to ${Math.round(Math.max(...x))}`,
  );
}
if (read.length) {
  console.log(
    `reading every file again to compare it: middle ${middle(read)} ms`,
  );
}
