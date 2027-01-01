// Gives every test without a window an end. windows.ts loads it in each of
// their files, before anything else (node --import):
//   - a test that waits for something that never comes fails after LONGEST, and
//     Node names it (--test-timeout)
//   - a file whose tests are over, but that keeps something open, such as a
//     stand-in's server after a failed test, would never end: it's ended, and
//     says what is open
//   - a test that never lets anything else have a turn can't be timed from
//     inside: another thread ends the file, and names it
import fs from 'node:fs';
import path from 'node:path';
import {after, beforeEach} from 'node:test';
import {Worker} from 'node:worker_threads';

/** Seconds that one test can take: windows.ts says it. */
const LONGEST = Number(process.env['PANE_TEST_LONGEST'] ?? 240);
/** Seconds that a file can go on after its last test. */
const AFTER = Number(process.env['PANE_TEST_AFTER'] ?? 30);
/** How often it's looked at again when nothing is open. */
const LOOKS = 19;

// only in a file with tests, and not in what starts them
if (process.env['NODE_TEST_CONTEXT']) {
  // what it was started with, such as where its words go
  const had = process.getActiveResourcesInfo();
  const file = path
    .relative(path.resolve(import.meta.dirname, '../..'), process.argv[1] ?? '')
    .replaceAll('\\', '/');
  // it's told which test began. When the next word doesn't come in time, this
  // thread is stuck, since it would have failed that test itself by then
  const watch = new Worker(
    `const {parentPort, workerData: {file, most}} = require('node:worker_threads');
    let timer;
    parentPort.on('message', name => {
      clearTimeout(timer);
      if (name === null) return;
      timer = setTimeout(() => {
        require('node:fs').writeSync(2, file + ': "' + name + '" never ends, and lets nothing else have a turn.\\n');
        process.kill(process.pid, 'SIGKILL');
      }, most);
    });`,
    {eval: true, workerData: {file, most: (LONGEST + AFTER) * 1000}},
  );
  watch.unref();
  beforeEach(t => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- it's a thread, and no window
    watch.postMessage('name' in t ? t.name : file);
  });
  after(() => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- it's a thread, and no window
    watch.postMessage(null);
    let looks = 0;
    const look = () => {
      const open = process.getActiveResourcesInfo();
      for (const x of had) {
        if (open.includes(x)) open.splice(open.indexOf(x), 1);
      }
      // nothing is: it's ending, and the processor is only full
      if (!open.length && looks++ < LOOKS) {
        setTimeout(look, AFTER * 1000).unref();
        return;
      }
      fs.writeSync(
        2,
        `${file}: its tests are over, but it doesn't end. Still open: ${open.join(', ') || 'nothing that Node names'}. A test has to close what it opened also when it fails (t.after).\n`,
      );
      process.exit(1);
    };
    // it doesn't keep the file going by itself
    setTimeout(look, AFTER * 1000).unref();
  });
}
