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
/** How long the other program tries to have them all, in seconds. */
const LONGEST = 30;
// Windows' own way to open a file so that nobody else can: share 0. That only
// works while nobody else has it open, and a file that was just written can be
// open in a virus scanner. So each is tried until it's had.
//   An administrator's program, as on GitHub, can read it all the same: Node opens
// every file for a backup, which may do that. So its bytes are locked too, and
// that holds for everyone
const HOLD = `
import ctypes, sys, time
k = ctypes.WinDLL('kernel32', use_last_error=True)
k.CreateFileW.restype = ctypes.c_void_p
k.LockFileEx.argtypes = [ctypes.c_void_p, *[ctypes.c_uint32] * 4, ctypes.c_void_p]
k.CloseHandle.argtypes = [ctypes.c_void_p]
def has(f):
    its = k.CreateFileW(f, 0x80000000, 0, None, 3, 0, None)
    if its == ctypes.c_void_p(-1).value:
        return False
    # 3: for itself alone, and without waiting. From the first byte to the last
    if k.LockFileEx(its, 3, 0, 0xFFFFFFFF, 0xFFFFFFFF, ctypes.create_string_buffer(32)):
        return True
    e = ctypes.get_last_error()
    k.CloseHandle(its)
    ctypes.set_last_error(e)
    return False
print('Python', sys.version.split()[0], flush=True)
left, said, end = sys.argv[1:], set(), time.monotonic() + ${LONGEST}
while left and time.monotonic() < end:
    for f in list(left):
        if has(f):
            left.remove(f)
        elif (f, e := ctypes.get_last_error()) not in said:
            said.add((f, e))
            print(f, ctypes.FormatError(e), e, flush=True)
    time.sleep(0.02)
print('left: ' + ', '.join(left) if left else 'it has them all', flush=True)
if not left:
    sys.stdin.read()
`;
/** What the other program prints, beside this test's log. */
const PRINTED = path.join(path.dirname(OWN), 'other.program.txt');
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
  // its end is waited for, since being read isn't all that it kept from them
  const other = sure(program);
  sure(other.stdin).end();
  await until(() => other.exitCode !== null);
  say(
    FILES.every(f => canRead(f)),
    'the other program lets them go',
  );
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
  const printed = fs.openSync(PRINTED, 'w');
  program = cp.spawn('python', ['-c', HOLD, ...FILES], {
    stdio: ['pipe', printed, printed],
  });
  fs.closeSync(printed);
  app.on('quit', () => {
    program?.kill();
  });
  // nothing here looks at the files meanwhile: then they'd be open for a moment
  const clock = new Int32Array(new SharedArrayBuffer(4));
  const said = () => fs.readFileSync(PRINTED, 'utf8');
  for (let n = 0; !said().includes('it has them all'); n++) {
    if (!program.pid || said().includes('left: ') || n > LONGEST * 30) {
      throw new Error(
        `the other program never had them: ${program.pid ? said() || 'it printed nothing' : "it didn't start"}`,
      );
    }
    Atomics.wait(clock, 0, 0, 50);
  }
};
