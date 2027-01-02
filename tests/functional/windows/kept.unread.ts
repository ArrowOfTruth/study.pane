// The pane was stopped before a note, an answer, and a color were in the
// courses' folder, and at the next start another program lets nobody read the
// files they're kept in. A real one holds them here. What's in them isn't
// written over, and it's put with what came since once they can be read.
import {app} from 'electron';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {codeOf, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const OWN = sure(process.env['STUDY_PANE_LOCAL']);
const C = 'kite.101';
const [OLD, NEW] = ['lec/2027-01-19', 'lec/2027-01-21'];
const color = (at: number, n: number) => ({is: [n, 2, 3, 4, 5, 7 - n], at});
const KEPT: Record<string, unknown> = {
  'notes.json': {
    [C]: {[OLD]: [{html: '<div>from before</div>', at: 1000, saw: {}}, 0]},
  },
  'answers.jsonl': {[C]: [['before', 3, 1000, 5]]},
  'colors.json': {all: {items: color(1000, 6)}},
};
const NAMES = Object.keys(KEPT);
const FILES = NAMES.map(f => path.join(OWN, f));
// Windows' own way to open a file so that nobody else can: share 0
const HOLD = `
import ctypes, sys
k = ctypes.windll.kernel32
k.CreateFileW.restype = ctypes.c_void_p
for f in sys.argv[1:]:
    if k.CreateFileW(f, 0x80000000, 0, None, 3, 0, None) in (None, ctypes.c_void_p(-1).value):
        sys.exit(1)
sys.stdin.read()
`;
let program: cp.ChildProcess | null = null;

const canRead = (f: string) => {
  try {
    fs.readFileSync(f);
    return true;
  } catch (e) {
    return codeOf(e) === 'ENOENT';
  }
};

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, D} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await calm();
  say(!FILES.some(f => canRead(f)), 'nobody can read them');
  const its = path.join(D, 'devices', sure(process.env['STUDY_PANE_DEVICE']));
  const read = (f: string) => {
    const file = path.join(its, f);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  };
  const keep = async (kind: string, course: string, change: unknown) =>
    js<string>(
      m,
      `pane.keep('${kind}', '${course}', ${JSON.stringify(change)})`,
    );
  const stop = async () =>
    Promise.all(
      ['notes', 'cards', 'colors'].map(async k =>
        js<string>(m, `pane.stopped('${k}')`),
      ),
    );
  const now = Date.now();
  const note = {html: '<div>typed since</div>', at: now, saw: {}};
  const kept = [
    await keep('notes', C, {key: NEW, note, last: 0}),
    await keep('cards', C, ['since', 3, now, 5]),
    await keep('colors', 'all', {list: 'courses', is: {[C]: 2}, at: now}),
  ];
  say(!kept.some(Boolean), 'what comes meanwhile is kept', kept);
  const soon = await stop();
  say(!soon.some(Boolean), 'a moment of it is not said', soon);
  say(
    read(`${C}.notes.json`).includes('typed since') &&
      read(`${C}.cards.json`).includes('since') &&
      read('all.colors.json').includes('courses'),
    "and it's in the courses' folder",
    fs.readdirSync(its),
  );
  const {now: clock} = Date;
  Date.now = () => clock() + 20_000;
  const problems = async () => {
    await stop();
    return (await js<{problems: string[]}>(m, 'pane.view()')).problems;
  };
  const wrong = await problems();
  say(
    ['notes', 'answers', 'colors'].every((what, n) =>
      wrong.some(x =>
        x.startsWith(`Couldn't save your ${what} (${NAMES[n]}: `),
      ),
    ) && wrong.length === 3,
    'after a while it is said of each, as what is not saved',
    wrong,
  );
  sure(program?.stdin).end();
  await until(() => FILES.every(f => canRead(f)));
  const over = await problems();
  say(!over.length, 'once they can be read, not anymore', over);
  Date.now = clock;
  const notes = read(`${C}.notes.json`);
  say(
    notes.includes('from before') && notes.includes('typed since'),
    'the note from before is there, and the new one',
    notes,
  );
  const answers = read(`${C}.cards.json`);
  say(
    answers.split('"before"').length === 2 && answers.includes('since'),
    'and both answers',
    answers,
  );
  const colors = read('all.colors.json');
  say(
    colors.includes('"items"') && colors.includes('"courses"'),
    'and both colors',
    colors,
  );
  const left = fs
    .readdirSync(OWN)
    .filter(f => NAMES.some(k => f.startsWith(k)));
  say(!left.length, 'and nothing of it is left on this computer', left);
  t.app.exit(0);
};
export const before: WindowTest['before'] = () => {
  for (const [f, its] of Object.entries(KEPT)) {
    fs.writeFileSync(path.join(OWN, f), JSON.stringify(its));
  }
  program = cp.spawn('python', ['-c', HOLD, ...FILES], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  app.on('quit', () => {
    program?.kill();
  });
  const clock = new Int32Array(new SharedArrayBuffer(4));
  for (let n = 0; FILES.some(f => canRead(f)); n++) {
    if (n > 200) throw new Error('the other program never had them');
    Atomics.wait(clock, 0, 0, 50);
  }
};
