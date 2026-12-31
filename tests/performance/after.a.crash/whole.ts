// One way to write a file for every place that does it (a trial): beside it,
// with a wait for the disk, and then moved over it in one step. Whatever stops
// it, the file is the one before or the new one, and never half of one.
//   node whole.ts <times>    what that costs, in turns with writing in place
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** isSure: whether it waits for the disk. */
export function whole(to: string, data: Buffer | string, isSure = true) {
  const part = `${to}.tmp`; // one that syncing never takes (passed)
  const f = fs.openSync(part, 'w');
  try {
    fs.writeFileSync(f, data);
    if (isSure) fs.fsyncSync(f);
  } catch (e) {
    fs.closeSync(f);
    fs.rmSync(part, {force: true}); // the disk is full: the old one stays
    throw e;
  }
  fs.closeSync(f);
  fs.renameSync(part, to);
}

/** The same in Python. */
export const PYTHON = `
import os
def whole(to, data, sure=True):
    part = f'{to}.tmp'
    try:
        with open(part, 'wb') as f:
            f.write(data)
            if sure:
                f.flush()
                os.fsync(f.fileno())
    except OSError:
        os.unlink(part)
        raise
    os.replace(part, to)
`;
const COST = `${PYTHON}
import sys, time, random
to, n, times = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
data = os.urandom(n)
def place(to, data):
    with open(to, 'wb') as f:
        f.write(data)
ways = {'in its place': place, 'beside, no wait': lambda t, d: whole(t, d, False),
        'beside, with the wait': whole}
got = {k: [] for k in ways}
for i in range(times):
    for k in random.sample(list(ways), 3):
        at = time.perf_counter()
        ways[k](to, data)
        got[k].append((time.perf_counter() - at) * 1000)
for k, x in got.items():
    x.sort()
    print(f'  Python, {k}: middle {x[len(x) // 2]:.1f} ms, 9 of 10 under {x[int(len(x) * .9)]:.1f}')
`;

if (import.meta.main) {
  const times = Number(process.argv[2] ?? 100);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.whole.'));
  const to = path.join(d, 'a');
  for (const n of [3000, 100_000, 2_000_000]) {
    console.log(`${n} bytes`);
    const data = Buffer.alloc(n, 7);
    const ways: Record<string, () => void> = {
      'in its place': () => {
        fs.writeFileSync(to, data);
      },
      'beside, no wait': () => {
        whole(to, data, false);
      },
      'beside, with the wait': () => {
        whole(to, data);
      },
    };
    const got: Record<string, number[]> = {};
    for (let i = 0; i < times; i++) {
      for (const [k, f] of Object.entries(ways).toSorted(
        () => Math.random() - 0.5,
      )) {
        const at = performance.now();
        f();
        (got[k] ??= []).push(performance.now() - at);
      }
    }
    for (const k of Object.keys(ways)) {
      const x = (got[k] ?? []).toSorted((a, b) => a - b);
      console.log(
        `  the pane, ${k}: middle ${x[Math.floor(x.length / 2)]?.toFixed(1)} ms, 9 of 10 under ${x[Math.floor(x.length * 0.9)]?.toFixed(1)}`,
      );
    }
    process.stdout.write(
      spawnSync('python', ['-c', COST, to, String(n), String(times)], {
        encoding: 'utf8',
      }).stdout,
    );
  }
  fs.rmSync(d, {recursive: true, force: true});
}
