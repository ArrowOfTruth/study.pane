// What the computer's syncing (apps/windows/syncing/cloud.ts) does with a file
// that Windows itself left broken as it crashed, with a OneDrive in memory. It
// only prints: nothing of the pane is changed by it, and only throwaway folders
// are touched.
//   node tests/performance/after.a.crash/broken.computer.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Cloud} from '../../../apps/windows/syncing/cloud.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {Fake} from '../../integration/syncing/computer/fuzz.ts';

const T = 'T'; // the courses' folder there
const PDF = 'k/product/wkshts/lec/ch.01/a.wksht.pdf';
const OWN = 'study.pane/cloud.sync/progress/devices/pc/k.json';
const LIST = 'study.pane/cloud.sync/tablet/snapshot.json';
const size = 20_000;
/** What's in a good file. */
const good = (p: string) =>
  Buffer.from(
    p.endsWith('.pdf')
      ? `%PDF-1.7\n${'x'.repeat(size - 15)}\n%%EOF`
      : `{"x":"${'x'.repeat(size - 8)}"}`,
  );

type Break = (f: string) => void;
/** What a crash can leave. The time stays what it was: that's in the folder. */
const BREAKS: Record<string, Break> = {
  'empty (0 bytes)': f => {
    keepsTime(f, () => {
      fs.truncateSync(f, 0);
    });
  },
  'half of it': f => {
    keepsTime(f, () => {
      fs.truncateSync(f, size / 2);
    });
  },
  'right size, all zeros': f => {
    keepsTime(f, () => {
      fs.writeFileSync(f, Buffer.alloc(size));
    });
  },
};
function keepsTime(f: string, does: () => void) {
  const {atime, mtime} = fs.statSync(f);
  does();
  fs.utimesSync(f, atime, mtime);
}
const state = (b?: Buffer | null) =>
  !b
    ? 'gone'
    : !b.length
      ? 'EMPTY'
      : b.length < size
        ? 'HALF'
        : b.every(x => !x)
          ? 'ZEROS'
          : 'good';

/**
 * One case: three files came from OneDrive, one breaks, and it syncs again. lost:
 * whether what's known of the files was lost in the same crash.
 */
async function one(p: string, breaks: Break, lost: boolean) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.after.a.crash.'));
  try {
    const root = path.join(d, 'r');
    fs.mkdirSync(root);
    const drive = new Fake(() => 0.9);
    for (const x of ['k/agent/course/course.json', PDF, OWN, LIST]) {
      drive.put(`${T}/${x}`, good(x), 1.7e12);
    }
    const make = () => {
      const c = new Cloud({
        root,
        keep: path.join(d, 'k'),
        drive,
        where: T,
        its: x => x === OWN,
        made: x => x === LIST,
      });
      c.quick = true;
      return c;
    };
    await make().run();
    const f = path.join(root, ...p.split('/'));
    breaks(f);
    if (lost) fs.truncateSync(path.join(d, 'k', 'onedrive.json'), 0);
    const r = await make().run(true); // the pane starts again
    const there = sure(drive.look(`${T}/${p}`)).data;
    return {
      onedrive: state(there),
      here: state(fs.readFileSync(f)),
      asks: Object.keys(r.asks).length,
    };
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
}

for (const lost of [false, true]) {
  console.log(
    `\nWhat the pane knows of the files is ${lost ? 'lost in the same crash' : 'still there'}`,
  );
  const rows: Record<string, Record<string, string>> = {};
  for (const [kind, p] of [
    ['a wksht', PDF],
    ["this computer's own progress", OWN],
    ["the tablet's list", LIST],
  ] as const) {
    for (const [what, breaks] of Object.entries(BREAKS)) {
      const {onedrive, here, asks} = await one(p, breaks, lost);
      rows[`${kind}: ${what}`] = {
        'in OneDrive after': onedrive,
        'here after': here,
        asked: asks ? 'yes' : 'no',
      };
    }
  }
  console.table(rows);
}
