// A test's pane has only the folder it's given, from the very start: Chromium's
// own is set by --user-data-dir, so that nothing that throws or ends early can
// have yours (2026.12.28). And it ends by itself: when the helper throws while
// it starts, and when the pane starts again. inside.the.pane.ts loads this
// before anything else of its own.
import {app} from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const GIVEN = '--user-data-dir=';
// what a pane that the pane itself started again is told
const AGAIN = '--again-in-a-test';
const T0 = Date.now();

/** Write down why it ends, and end it. */
const end = (why: string, code: number): never => {
  const line = `${((Date.now() - T0) / 1000).toFixed(1)}s FAIL ${why.replaceAll(/\s*\n\s*/g, ' | ')}\n`;
  const log = process.env['PT_LOG'];
  if (log) fs.appendFileSync(log, line);
  else process.stderr.write(line);
  process.exit(code);
};

const given = app.commandLine.getSwitchValue('user-data-dir');
if (!given) end('the pane was started with no folder of its own', 4);
const folder = path.resolve(given);
fs.mkdirSync(folder, {recursive: true});
// which panes started in it: own.folder's test reads it
fs.appendFileSync(
  path.join(folder, 'starts.txt'),
  `${JSON.stringify({pid: process.pid, folder: app.getPath('userData')})}\n`,
);

// A pane that started again runs nothing: a test that wants a new start makes
// one itself (windows.ts). So it can't stay open, or start yet another
if (process.argv.includes(AGAIN)) process.exit(0);
const relaunch = app.relaunch.bind(app);
app.relaunch = (o = {}) => {
  // the new one loads this too, whatever the test took away
  process.env['STUDY_PANE_TEST'] = path.join(
    import.meta.dirname,
    'inside.the.pane.ts',
  );
  const args = (o.args ?? process.argv.slice(1)).filter(
    a => !a.startsWith(GIVEN),
  );
  relaunch({...o, args: [...args, `${GIVEN}${folder}`, AGAIN]});
};

const threw = (e: unknown) =>
  end(`the helper threw: ${(e instanceof Error && e.stack) || String(e)}`, 5);
process.on('uncaughtException', threw);
/** The helper has started: from here on, what goes wrong is written down. */
const started = () => process.off('uncaughtException', threw);

export {folder, started};
