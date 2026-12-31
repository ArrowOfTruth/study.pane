// The program that measures the app's pages (measure.pages.ts) ends with the
// run that started it, also when that run is stopped from outside.
import test from 'node:test';
import cp from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {PANE, assert, path} from '../../helpers/unit.kit.ts';

void test('what measures the pages ends with its run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measuring.'));
  const its = cp.spawn(process.execPath, [
    path.join(PANE, 'tests/helpers/measure.pages.ts'),
    'no.such.adb',
    'emulator-1',
    'no.such.app',
    path.join(dir, 'javascript'),
  ]);
  const over = once(its, 'exit');
  while (!fs.existsSync(path.join(dir, 'javascript'))) await sleep(50); // it has begun
  await sleep(300);
  assert.equal(its.exitCode, null, 'it goes on for as long as its run does');
  its.stdin.end(); // the system does this when a run ends, however it ends
  const ended = await Promise.race([over, sleep(20_000)]);
  its.kill();
  fs.rmSync(dir, {recursive: true, force: true});
  assert.deepEqual(ended, [0, null]);
});
