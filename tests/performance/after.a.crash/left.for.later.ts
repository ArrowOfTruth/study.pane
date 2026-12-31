// What gets up to OneDrive while another program saves a file slowly, when the
// pane leaves a file for the next sync that changed in the last seconds, or that
// a program still has open. The pane's own syncing in a throwaway folder, with a
// OneDrive in memory. The time that passes is made up: only the pane's clock.
//   node left.for.later.ts
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Cloud} from '../../../apps/windows/syncing/cloud.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {Fake} from '../../integration/syncing/computer/fuzz.ts';

const T = 'T';
const PAGE = 'kite.101/product/notes/a.html';
const page = `<p>${'words '.repeat(1000)}<end>\n`;
const REST = 10_000; // ms: left alone while it changed in the last 10 seconds

/**
 * Whether a program has it open in a way that keeps it from being moved: it's
 * moved to its own name, which changes nothing.
 */
function isOpen(f: string) {
  try {
    fs.renameSync(f, f);
    return false;
  } catch {
    return true;
  }
}
const ways: Record<string, (f: string, now: number) => boolean> = {
  'as it is': () => false,
  'changed in the last 10 s': (f, now) => now - fs.statSync(f).mtimeMs < REST,
  'open in a program': f => isOpen(f),
  both: (f, now) => now - fs.statSync(f).mtimeMs < REST || isOpen(f),
};
// each empties the file, writes half of it, and waits to be told to go on
const NODE = `const fs=require('fs');const f=fs.openSync(process.argv[1],'w');
fs.writeSync(f,process.argv[2].slice(0,3000));console.log(1);
process.stdin.once('data',()=>{fs.writeSync(f,process.argv[2].slice(3000));fs.closeSync(f);process.exit()})`;
const PY = `import sys
f=open(sys.argv[1],'w',newline='')
f.write(sys.argv[2][:3000]);f.flush();print(1,flush=True);sys.stdin.readline()
f.write(sys.argv[2][3000:]);f.close()`;
const PY_CLOSES = `import sys
f=open(sys.argv[1],'w',newline='')
f.write(sys.argv[2][:3000]);f.close();print(1,flush=True);sys.stdin.readline()
f=open(sys.argv[1],'a',newline='');f.write(sys.argv[2][3000:]);f.close()`;
const programs: Record<string, [string, string[]]> = {
  'Python, keeps it open': ['python', ['-c', PY]],
  'Python, closes it in between': ['python', ['-c', PY_CLOSES]],
  'Node, keeps it open': ['node', ['-e', NODE]],
};
const table: Record<string, Record<string, string>> = {};
for (const [who, [exe, args]] of Object.entries(programs)) {
  for (const [way, held] of Object.entries(ways)) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.later.'));
    const root = path.join(d, 'r');
    const f = path.join(root, PAGE);
    fs.mkdirSync(root);
    const drive = new Fake(() => 0.9);
    drive.put(`${T}/kite.101/agent/course/course.json`, Buffer.from('{}'), 1);
    drive.put(`${T}/${PAGE}`, Buffer.from('<p>the good one<end>\n'), 1.7e12);
    let later = 0;
    const now = () => Date.now() + later;
    const c = new Cloud({
      root,
      keep: path.join(d, 'k'),
      drive,
      where: T,
      now,
      held: p => p === PAGE && fs.existsSync(f) && held(f, now()),
    });
    c.quick = true;
    await c.run();
    const there = () => {
      const b = sure(drive.look(`${T}/${PAGE}`)?.data).toString();
      if (b === page) return 'the new one';
      return b.endsWith('<end>\n') ? 'the good one' : 'CUT SHORT';
    };
    const its = spawn(exe, [...args, f, page], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    await once(its.stdout, 'data');
    const row: Record<string, string> = {};
    table[`${who} | ${way}`] = row;
    for (const s of [3, 60]) {
      later = s * 1000;
      await c.run();
      Object.assign(row, {[`half written, ${s} s later`]: there()});
    }
    its.stdin.end('\n');
    await once(its, 'exit');
    later = 0;
    await c.run();
    row['finished, at once'] = there();
    later = 11_000;
    await c.run();
    row['11 s after that'] = there();
    fs.rmSync(d, {recursive: true, force: true, maxRetries: 20});
  }
}
console.table(table);
