// The computer's syncing, ended at every step and started again
// (apps/windows/syncing/cloud.ts): a process of its own is really ended, at each
// moment in turn, and then the next one finishes. Nothing may be lost, cut off,
// there twice, or taken for the same when it isn't, and no question may be gone.
// No list says which steps there are: computer/steps.ts finds them.
//   It shows a process that ends, and no power cut: what the disk was waited
// for is tried in unit/pane/whole.ts.
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Choice} from '../../../apps/windows/syncing/cloud.ts';
import {PANE, assert, folder, fs, os, path} from '../../helpers/unit.kit.ts';
import {PASS, WHERE, engineOf, starts} from './computer/one.sync.ts';
import type {Asked, Device, Engine} from './computer/one.sync.ts';
import {neverWaits} from './computer/steps.ts';
import {server} from './computer/server.ts';
import type {Stand} from './computer/server.ts';

/**
 * The code that's tried: this one's, or another copy, such as an older version
 * or one with a step taken out, to see it fail.
 */
const CODE = process.env['PANE_CODE'] ?? PANE;
/** How many processes at once. */
const AT_ONCE = Math.max(2, Math.min(6, os.availableParallelism()));
const MINUTE = 60_000;
const LATER = 2 * 60 * MINUTE; // what a crash left is cleared after an hour
const BEFORE = Date.now() - 60 * MINUTE; // when each file was written
const COURSE = 'kite.101/agent/course/course.json';
const A = 'kite.101/product/a.md';
const B = 'kite.101/product/b.md'; // nobody touches it
/** Each file, by its place, and what's in it. */
type Files = Record<string, string>;
const FIRST: Files = {[COURSE]: '{"code": 1}', [A]: 'a first', [B]: 'b first'};

/** One try: both sides, and what someone does to them. */
class Try {
  readonly code: string;
  readonly device: Device;
  readonly engine: Engine;
  readonly one: Stand;
  /** All that was ever in a file, on either side. */
  readonly ever = new Set<string>();

  constructor(one: Stand, device: Device, code: string, engine: Engine) {
    this.one = one;
    this.device = device;
    this.code = code;
    this.engine = engine;
    one.passes.add(PASS);
  }
  static async make(t: TestContext, code: string) {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'every.step.'));
    const one = await server();
    t.after(() => {
      one.close();
      fs.rmSync(top, {recursive: true, force: true});
    });
    const device = {
      top,
      root: path.join(top, 'courses.here'),
      keep: path.join(top, 'keep'),
      at: one.at,
      isFirst: false,
      off: '',
      ahead: 0,
    };
    return new Try(one, device, code, await engineOf(code));
  }
  at(p: string) {
    return path.join(this.device.root, ...p.split('/'));
  }
  here(p: string, text: string, minute = 1) {
    const time = new Date(BEFORE + minute * MINUTE);
    fs.mkdirSync(path.dirname(this.at(p)), {recursive: true});
    fs.writeFileSync(this.at(p), text);
    fs.utimesSync(this.at(p), time, time);
    this.ever.add(text);
  }
  there(p: string, text: string, minute = 1) {
    this.one.fake.put(
      `${WHERE}/${p}`,
      Buffer.from(text),
      BEFORE + minute * MINUTE,
    );
    this.ever.add(text);
  }
  /** Do this once, as soon as OneDrive is asked something like that. */
  when(asked: RegExp, does: () => void) {
    let isDone = false;
    this.one.say = (q, at) => {
      if (!isDone && asked.test(`${q.method ?? ''} ${at}`)) {
        isDone = true;
        does();
      }
      return null;
    };
  }
  starts(more: Partial<Device> = {}) {
    return starts(this.engine, {...this.device, ...more});
  }
}

/** What someone did before the sync that's ended, and what comes of it. */
interface State {
  readonly name: string;
  /** With both sides the same. */
  readonly does: (its: Try) => Promise<void> | void;
  readonly device?: Partial<Device>;
  /** Every file on both sides in the end, but for the two that stay. */
  readonly here: Files;
  /** And there, where that's something else. */
  readonly there?: Files;
  /** What's in the recycle bin, and with the older copies. */
  readonly bin?: readonly string[];
  readonly older?: readonly string[];
  /** The one that you're asked about. */
  readonly asks?: string;
}
/** Changed on both sides, and what you chose. */
const both = (its: Try) => {
  its.here(A, 'a mine', 2);
  its.there(A, 'a theirs', 3);
};
const chose = (pick: Choice) => async (its: Try) => {
  both(its);
  const c = its.starts();
  const q = sure((await c.run()).asks[A], 'the question');
  assert.ok(c.choose(A, pick, q.here, q.there));
};
const NEW = 'kite.101/product/lec/ch.02/new.md';
/** More than OneDrive is sent at once (onedrive.ts, PIECE). */
const LARGE = `a large one${'.'.repeat(10 * 1024 * 1024)}`;
const STATES: readonly State[] = [
  {
    name: 'a file was changed here',
    does: its => its.here(A, 'a mine', 2),
    here: {[A]: 'a mine'},
  },
  {
    name: 'a large file was changed here, and goes up in two pieces',
    does: its => its.here(A, LARGE, 2),
    here: {[A]: LARGE},
  },
  {
    name: "a file was changed here and went up, and OneDrive's list is late",
    does: async its => {
      its.here(A, 'a mine', 2);
      await its.starts().run();
      its.one.fake.late = 1;
    },
    here: {[A]: 'a mine'},
  },
  {
    name: 'a file was changed there',
    does: its => its.there(A, 'a theirs', 2),
    here: {[A]: 'a theirs'},
    older: ['a first'],
  },
  {
    name: 'a file was changed on both sides',
    does: both,
    here: {[A]: 'a mine'},
    there: {[A]: 'a theirs'},
    asks: A,
  },
  {
    name: "changed on both sides, and you chose this computer's",
    does: chose('mine'),
    here: {[A]: 'a mine'},
    older: ['a theirs'],
  },
  {
    name: "changed on both sides, and you chose OneDrive's",
    does: chose('theirs'),
    here: {[A]: 'a theirs'},
    older: ['a mine'],
  },
  {
    name: 'changed on both sides, and you chose both',
    does: chose('both'),
    here: {[A]: 'a theirs', 'kite.101/product/a.copy.2.md': 'a mine'},
  },
  {
    name: 'a file was removed here',
    does: its => fs.rmSync(its.at(A)),
    here: {},
    bin: ['a first'],
  },
  {
    name: 'a file was removed there',
    does: its => its.one.fake.del(`${WHERE}/${A}`),
    here: {},
    older: ['a first'],
  },
  {
    name: 'a file was moved here, into a new folder',
    does: its => {
      fs.mkdirSync(path.dirname(its.at(NEW)), {recursive: true});
      fs.renameSync(its.at(A), its.at(NEW));
    },
    here: {[NEW]: 'a first'},
  },
  {
    name: 'a new folder with two files came here',
    does: its => {
      its.here(NEW, 'new here', 2);
      its.here(`${NEW}.2.md`, 'new here too', 2);
    },
    here: {[A]: 'a first', [NEW]: 'new here', [`${NEW}.2.md`]: 'new here too'},
  },
  {
    name: 'a new folder with two files came there',
    does: its => {
      its.there(NEW, 'new there', 2);
      its.there(`${NEW}.2.md`, 'new there too', 2);
    },
    here: {
      [A]: 'a first',
      [NEW]: 'new there',
      [`${NEW}.2.md`]: 'new there too',
    },
  },
  {
    name: 'a file of 0 bytes is new here',
    does: its => its.here(NEW, '', 2),
    here: {[A]: 'a first', [NEW]: ''},
  },
  {
    name: 'a file of 0 bytes is new there',
    does: its => its.there(NEW, '', 2),
    here: {[A]: 'a first', [NEW]: ''},
  },
  {
    name: 'a file is written once more while it goes up',
    does: its => {
      its.here(A, 'a mine', 2);
      its.when(/^PUT \/put\//, () => its.here(A, 'a mine, later', 3));
    },
    here: {[A]: 'a mine, later'},
  },
  {
    name: 'a file is changed there while it goes up',
    does: its => {
      its.here(A, 'a mine', 2);
      its.when(/^PUT \/put\//, () => its.there(A, 'a theirs', 3));
    },
    here: {[A]: 'a mine'},
    there: {[A]: 'a theirs'},
    asks: A,
  },
  {
    name: 'a file is written here while a newer one comes',
    does: its => {
      its.there(A, 'a theirs', 2);
      its.when(/^GET \/data\//, () => its.here(A, 'a mine', 3));
    },
    here: {[A]: 'a mine'},
    there: {[A]: 'a theirs'},
    asks: A,
  },
  {
    name: "a file isn't wanted on this computer anymore",
    does: () => {},
    device: {off: A},
    here: {},
    there: {[A]: 'a first'},
  },
  {
    name: 'the folder is filled for the first time',
    does: its => {
      fs.rmSync(its.device.root, {recursive: true});
      fs.mkdirSync(its.device.root);
    },
    device: {isFirst: true},
    here: {[A]: 'a first'},
  },
];

/** What a fault is, by what's wrong then. */
type Kind =
  | 'lost'
  | 'cut off'
  | 'there twice'
  | 'not the right one'
  | 'taken for the same'
  | 'a question is gone'
  | 'asked for nothing'
  | 'left behind'
  | 'never done';
interface Found {
  readonly kind: Kind;
  readonly words: string;
}
/**
 * What's known, and not corrected yet: it's said in the output, and doesn't
 * fail. One that doesn't happen anymore does, so it's taken out of here.
 */
const KNOWN: ReadonlyArray<{
  readonly kind: Kind;
  readonly at: RegExp;
  readonly why: string;
}> = [
  {
    kind: 'there twice',
    at: /\/a\.copy\.2\.md is (?:here|in OneDrive) too/,
    why: 'the older file was moved beside its place, and stays there',
  },
  {
    kind: 'left behind',
    at: /: keep[\\/]parts[\\/][\da-f-]{36}\.part never goes$/,
    why: 'the copy that goes up, or came down, is never cleared',
  },
  {
    kind: 'asked for nothing',
    at: /^a file is written once more while it goes up: .*(?: PUT | send: | soon > write > ).*: kite\.101\/product\/a\.md was changed only on one side$/,
    why: 'OneDrive has the version before the last one, and nobody wrote that down',
  },
];

/** A file's text, as it's said: a large one only by how it begins. */
const said = (text: string) =>
  `"${text.slice(0, 40)}"${text.length > 40 ? ` and on, ${text.length} letters` : ''}`;
const filesHere = (its: Try): Files =>
  Object.fromEntries(
    [...its.starts().list().keys()].map(p => [
      p,
      fs.readFileSync(its.at(p), 'utf8'),
    ]),
  );
const filesThere = (its: Try): Files =>
  Object.fromEntries(
    [...its.one.fake.files(WHERE)].map(([p, b]) => [p, String(b)]),
  );

/** Sync until nothing is left to do, and give what's wrong with the end of it. */
async function finished(its: Try, state: State) {
  const found: Found[] = [];
  const says = (kind: Kind, words: string) => found.push({kind, words});
  let asks: string[] = [];
  try {
    for (let n = 0; ; n++) {
      // everything there is read anew, as it is every few hours
      const ahead = n > 1 ? LATER : 0;
      const went = await its.starts({...state.device, ahead}).run(n > 1);
      asks = Object.keys(went.asks);
      if (n > 1 && !went.came && !went.went && !went.waits.length) break;
      if (n > 6) {
        says('never done', 'it syncs something each time');
        break;
      }
    }
  } catch (e) {
    says('never done', String(e));
  }
  const here = filesHere(its);
  const there = filesThere(its);
  const older = its
    .starts()
    .copies()
    .map(x => fs.readFileSync(x.file, 'utf8'));
  const bin = its.one.fake.bin.map(String);

  const stay: Files = {[COURSE]: sure(FIRST[COURSE]), [B]: sure(FIRST[B])};
  const sides = [
    ['here', here, {...stay, ...state.here}],
    ['in OneDrive', there, {...stay, ...(state.there ?? state.here)}],
  ] as const;
  for (const [side, has, want] of sides) {
    for (const [p, text] of Object.entries(has)) {
      if (!its.ever.has(text)) {
        says('cut off', `${p} ${side} has ${said(text)}, which nobody wrote`);
      } else if (want[p] === undefined) {
        says('there twice', `${p} is ${side} too, with ${said(text)}`);
      } else if (asks.includes(p) && p !== state.asks) {
        says('asked for nothing', `${p} was changed only on one side`);
      } else if (want[p] !== text) {
        says('not the right one', `${p} ${side} has ${said(text)}`);
      }
    }
  }
  const all = new Set([
    ...Object.values(here),
    ...Object.values(there),
    ...older,
    ...bin,
  ]);
  const keep = [
    ...sides.flatMap(([, , want]) => Object.values(want)),
    ...(state.older ?? []),
    ...(state.bin ?? []),
  ];
  for (const text of new Set(keep)) {
    if (!all.has(text)) says('lost', `${said(text)} is nowhere anymore`);
  }
  for (const [side, has, want] of sides) {
    for (const p of Object.keys(want)) {
      if (has[p] === undefined) says('lost', `${p} isn't ${side}`);
    }
  }
  for (const p of Object.keys({...here, ...there})) {
    const isApart = here[p] !== there[p] && !asks.includes(p);
    if (isApart && p !== state.device?.off) {
      says('taken for the same', `${p} isn't the same on both sides`);
    }
  }
  if (state.asks && !asks.includes(state.asks)) {
    says('a question is gone', `nobody is asked about ${state.asks}`);
  }
  const last = its.starts();
  const kept = new Set([
    last.at,
    ...last.copies().map(x => x.file),
    ...Object.keys(here).map(p => its.at(p)),
  ]);
  for (const d of fs.readdirSync(its.device.top, {
    recursive: true,
    withFileTypes: true,
  })) {
    const file = path.join(d.parentPath, d.name);
    if (d.isFile() && !kept.has(file)) {
      says('left behind', `${path.relative(its.device.top, file)} never goes`);
    }
  }
  return found;
}

/** Run one sync in a process of its own: what it said, and whether it ended. */
async function synced(its: Try, state: State, moment: number) {
  const program = path.join(import.meta.dirname, 'computer/one.sync.ts');
  const asked: Asked = {...its.device, ...state.device, code: its.code, moment};
  const p = cp.spawn(process.execPath, [program, JSON.stringify(asked)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let told = '';
  let wrong = '';
  p.stdout.on('data', (d: Buffer) => {
    told += String(d);
  });
  p.stderr.on('data', (d: Buffer) => {
    wrong += String(d);
  });
  const code = await new Promise<number | null>(resolve => {
    p.on('close', resolve);
  });
  assert.equal(wrong, '');
  return {moments: told.split('\n').filter(Boolean), isDone: code === 0};
}

/** Both sides the same, then what someone did, and then one sync. */
async function tried(
  t: TestContext,
  state: State,
  moment: number,
  code: string,
) {
  const its = await Try.make(t, code);
  for (const [p, text] of Object.entries(FIRST)) {
    its.here(p, text);
    its.there(p, text);
  }
  await its.starts().run();
  await state.does(its);
  const went = await synced(its, state, moment);
  return {...went, its};
}

/** Each moment of one state, a few at once. What went wrong, and how many. */
async function everyMoment(t: TestContext, state: State, code: string) {
  const whole = await tried(t, state, 0, code);
  assert.ok(whole.isDone, `it ended by itself: ${whole.moments.join('\n')}`);
  assert.deepEqual(
    await finished(whole.its, state),
    [],
    'when it is not ended',
  );
  const count = whole.moments.length;
  const found: Array<Found & {readonly moment: string}> = [];
  let next = 1;
  await Promise.all(
    Array.from({length: AT_ONCE}, async () => {
      while (next <= count) {
        const n = next++;
        const {its, moments, isDone} = await tried(t, state, n, code);
        assert.ok(!isDone, `moment ${n} of ${count} never came`);
        const moment = `${n} of ${count}, ${moments.join(',')}`;
        found.push(...(await finished(its, state)).map(x => ({...x, moment})));
      }
    }),
  );
  return {count, found};
}

await neverWaits();
const seen = new Set<(typeof KNOWN)[number]>();
let ran = 0;
for (const state of STATES) {
  void test(`ended at any step, and started again, nothing is lost: ${state.name}`, async t => {
    const {count, found} = await everyMoment(t, state, CODE);
    t.diagnostic(`${count} moments`);
    const bad: string[] = [];
    const known = new Map<(typeof KNOWN)[number], string[]>();
    for (const {kind, words, moment} of found) {
      const line = `${kind}, when it's ended at moment ${moment}: ${words}`;
      const its = KNOWN.find(
        k => k.kind === kind && k.at.test(`${state.name}: ${line}`),
      );
      if (its) known.set(its, [...(known.get(its) ?? []), line]);
      else bad.push(line);
    }
    for (const [its, lines] of known) {
      seen.add(its);
      t.diagnostic(
        `known, and not corrected yet: ${its.why}. ${lines.length} times, such as ${sure(lines[0])}`,
      );
    }
    ran++;
    assert.equal(bad.join('\n'), '');
  });
}

void test('what is known and not corrected yet still happens', t => {
  if (ran < STATES.length) {
    t.skip('not every state was tried');
    return;
  }
  assert.deepEqual(
    KNOWN.filter(k => !seen.has(k)).map(k => k.why),
    [],
    'corrected: take it out of KNOWN',
  );
});

void test('a step that somebody adds to the syncing is tried by itself', async t => {
  const code = folder(t);
  for (const part of ['package.json', 'apps/windows', 'apps/shared/rules']) {
    fs.cpSync(path.join(PANE, part), path.join(code, part), {recursive: true});
  }
  const file = path.join(code, 'apps/windows/syncing/cloud.ts');
  const text = fs.readFileSync(file, 'utf8');
  const at = '    this.state.asks = asks;\n';
  assert.equal(text.split(at).length, 2, 'the place for it');
  const more = `${at}    fs.chmodSync(this.root, 0o777);\n`;
  fs.writeFileSync(file, text.replace(at, more));
  const state = sure(STATES[0]);
  const before = (await tried(t, state, 0, PANE)).moments;
  const {moments} = await tried(t, state, 0, code);
  assert.deepEqual(
    moments.filter(x => !before.includes(x)),
    ['before pass: chmodSync courses.here'],
  );
  assert.equal(moments.length, before.length + 1);
});
