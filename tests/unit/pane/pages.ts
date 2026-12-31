// The pages and what's around them fit together, on the computer and in the
// Android app.
import test from 'node:test';
import type {calendar} from '../../../apps/shared/page/calendar.ts';
import type {colors} from '../../../apps/shared/page/colors.ts';
import type {editor} from '../../../apps/shared/page/editor.ts';
import type {concept} from '../../../apps/shared/page/map.ts';
import type {notes} from '../../../apps/shared/page/notes.ts';
import type {Pane, Yours} from '../../../apps/shared/page/pane.ts';
import type {parts} from '../../../apps/shared/page/parts.ts';
import type {study} from '../../../apps/shared/page/study.ts';
import type {tools} from '../../../apps/shared/page/tools.ts';
import type * as cards from '../../../apps/shared/rules/cards.ts';
import type * as dates from '../../../apps/shared/rules/dates.ts';
import type {defaults} from '../../../apps/shared/rules/keys.ts';
import type {Course} from '../../../apps/shared/rules/list.ts';
import type * as rules from '../../../apps/shared/rules/rules.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {PROGRAM} from '../../../apps/windows/where.ts';
import {
  PANE,
  assert,
  bundle,
  fs,
  path,
  ran,
  read,
  standIn,
  vm,
  wrong,
} from '../../helpers/unit.kit.ts';
import type {Part} from '../../helpers/unit.kit.ts';

/** What the page's own things are, here where there's no page to have them. */
// oxlint-disable-next-line typescript/no-extraneous-class -- it stands in for what a page has
class Kind {}
/** What screenless gives of the main screen's files. */
interface Its {
  readonly parts: typeof parts;
  readonly tools: typeof tools;
  readonly calendar: typeof calendar;
  readonly study: typeof study;
  readonly concept: typeof concept;
  readonly notes: typeof notes;
  readonly editor: typeof editor;
  readonly colors: typeof colors;
  readonly rules: typeof rules;
  readonly dates: typeof dates;
  readonly cards: typeof cards;
  readonly defaults: typeof defaults;
}

/**
 * A file that another loads, on one line or on several. `import type` loads
 * nothing.
 */
const LOADS = /^import (?!type )[^;']*'(\.[^']+)';/gm;
/** A file's text without its `import type`s, which ask for nothing. */
const asks = (f: string) => read(f).replaceAll(/^import type [^;]*;$/gm, '');
/**
 * The main screen's files: every one of apps/shared/page/ that its start loads,
 * and what those load.
 */
function reached(f: string, had = new Set<string>()) {
  if (had.has(f)) return had;
  had.add(f);
  for (const [, to] of read(f).matchAll(LOADS)) {
    reached(path.posix.join(path.posix.dirname(f), sure(to)), had);
  }
  return had;
}
const PAGE = [...reached('apps/shared/page/start.ts')].filter(f =>
  f.startsWith('apps/shared/page/'),
);
const text = Object.fromEntries(PAGE.map(f => [path.basename(f), asks(f)]));
/**
 * The main screen's files but main.ts, run without a screen: whatever they ask
 * of one gives nothing. What they made is there to look at. pane comes after
 * them, as in the Android app, so one that asks it for something while it loads
 * fails here.
 */
function screenless(pane?: Part<Pane>) {
  const none = {*[Symbol.iterator]() {}}[Symbol.iterator];
  const nothing: object = new Proxy<object>(() => {}, {
    get: (_, k): unknown =>
      k === Symbol.toPrimitive
        ? () => ''
        : k === Symbol.iterator
          ? none
          : k === 'then'
            ? undefined
            : nothing,
    set: () => true,
    apply: () => nothing,
    construct: () => nothing,
  });
  const box = vm.createContext({
    console,
    URLSearchParams,
    location: {search: ''},
    document: nothing,
    innerWidth: 1440,
    innerHeight: 900,
    matchMedia: () => nothing,
    getComputedStyle: () => ({fontSize: '15px'}),
    addEventListener() {},
    localStorage: {getItem: () => null, setItem() {}},
    CSSStyleSheet: class {
      replaceSync() {}
    },
    setTimeout() {},
    clearTimeout() {},
    setInterval() {},
    visualViewport: nothing,
    // what el() and the pages ask whether a thing is
    Node: Kind,
    Element: Kind,
    HTMLElement: Kind,
    SVGElement: Kind,
  });
  vm.runInContext(
    bundle(`import './apps/shared/page/screen.ts';
${['parts', 'tools', 'calendar', 'study', 'map', 'notes', 'editor', 'colors'].map(f => `export { ${f === 'map' ? 'concept' : f} } from './apps/shared/page/${f}.ts';`).join('\n')}
export * as rules from './apps/shared/rules/rules.ts'; export * as dates from './apps/shared/rules/dates.ts'; export * as cards from './apps/shared/rules/cards.ts'; export { defaults } from './apps/shared/rules/keys.ts';`),
    box,
  );
  box['pane'] = pane ?? nothing;
  return ran<Its>(box, 'its');
}

void test('every part of the panel has the whole shape, a key, and a line in screen.ts, and the buttons are in the order you chose', () => {
  const {parts, defaults} = screenless();
  const keys = defaults();
  const files = fs
    .readdirSync(path.join(PANE, 'apps/shared/page'))
    .filter(
      f =>
        f.endsWith('.ts') &&
        /\bparts\.add\(/.test(read(`apps/shared/page/${f}`)) &&
        f !== 'parts.ts',
    );
  assert.deepEqual(
    files.filter(f => !asks('apps/shared/page/screen.ts').includes(`'./${f}'`)),
    [],
    'a part that screen.ts leaves out',
  );
  assert.equal(parts.all.length, files.length);
  assert.deepEqual(
    parts.all.filter(p => p.row !== false).map(p => p.name),
    [
      'Calendar',
      'Flashcards',
      'Study guide',
      'Course map',
      'Concept map',
      'Class notes',
    ],
  );
  for (const p of parts.all) {
    assert.ok(keys[p.key]?.length, `${p.id} has no key`);
    for (const a of Object.keys(p.acts ?? {})) {
      assert.ok(keys[a], `${p.id}: ${a} isn't in keys.ts`);
    }
  }
  for (const bad of [
    {},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal'},
    {...sure(parts.all[0])},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, back: true},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, where() {}},
  ]) {
    assert.throws(() => parts.add(wrong<Parameters<typeof parts.add>[0]>(bad)));
  }
});

void test('what one script asks of another is there', () => {
  const its: Readonly<Record<string, object>> = {...screenless()};
  const app = [
    'kept.ts',
    'tablet.ts',
    'typed.ts',
    'in.settings.ts',
    'in.vid.ts',
  ].map((f): [string, string] => [
    `apps/android/page/${f}`,
    read(`apps/android/page/${f}`),
  ]);
  let n = 0;
  for (const [f, s] of [...Object.entries(text), ...app]) {
    for (const [, who, what] of s.matchAll(
      /(?<![.\w$'"-])(parts|tools|calendar|study|concept|notes|rules|dates|colors|cards)\.(\w+)\(/g,
    )) {
      n++;
      assert.equal(
        typeof Reflect.get(sure(its[sure(who)]), sure(what)),
        'function',
        `${f} asks ${who} for ${what}`,
      );
    }
  }
  assert.ok(n > 60);
});

void test('everything the main screen asks for is there in both apps', () => {
  const asked = new Set(
    Object.values(text)
      .flatMap(s => [...s.matchAll(/\bpane\.(\w+)/g)])
      .map(m => sure(m[1])),
  );
  const can = new Set(
    Object.values(text)
      .flatMap(s => [...s.matchAll(/\bpane\.can\.(\w+)/g)])
      .map(m => sure(m[1])),
  );
  assert.ok(asked.size > 5 && can.size);
  for (const f of [
    'apps/windows/page/preload.ts',
    'apps/android/page/tablet.ts',
  ]) {
    for (const a of asked) {
      // Android's page is told by the app itself (window.synced)
      if (a !== 'onStatus' || f !== 'apps/android/page/tablet.ts') {
        assert.match(
          read(f),
          new RegExp(`^\\s+${a}: `, 'm'),
          `${f} has no ${a}`,
        );
      }
    }
    for (const c of can) {
      assert.match(
        read(f),
        new RegExp(`can: \\{[^}]*\\b${c}:`),
        `${f} doesn't say whether it can: ${c}`,
      );
    }
  }
});

void test("the vid's page is one page: everything it asks for is there in both apps, or it asks first whether it is", () => {
  const its = ['vid', 'sheet', 'captions']
    .map(f => read(`apps/shared/page/${f}.ts`))
    .join('\n')
    .replace(/class Sheet \{[\s\S]*/, '');
  const app = read('apps/android/page/in.vid.ts');
  const can = (f: string) => new RegExp(`^\\s+(?:async )?${f}(?:: |\\()`, 'm');
  const asked = new Set(
    [...its.matchAll(/\bpane\.(\w+)(?:\?\.)?\(/g)].map(m => sure(m[1])),
  );
  const first = new Set(
    [...its.matchAll(/(?:!|if \(|= !*)pane\.(\w+)\b(?!(?:\?\.)?\()/g)].map(m =>
      sure(m[1]),
    ),
  );
  // only with its answers in their own window, or with keys: the app gives no
  // wksht, links, or keys
  const WINDOWS = new Set([
    'time',
    'sheet',
    'unblur',
    'flip',
    'openAnswers',
    'hasWindow',
    'link',
    'open',
    'settings',
  ]);
  assert.ok(asked.size > 10);
  for (const a of asked) {
    if (!first.has(a)) {
      assert.match(
        read('apps/windows/page/preload.ts'),
        can(a),
        `preload.ts has no ${a}`,
      );
    }
    if (!WINDOWS.has(a)) {
      assert.ok(
        can(a).test(app) ||
          new RegExp(`on\\w+: nothing.*\\b${a}: nothing|\\b${a}: nothing`).test(
            app,
          ),
        `in.vid.ts has no ${a}`,
      );
    }
  }
});

void test('a page of the app hears no keys: that comes before everything else it loads', () => {
  for (const f of ['start', 'start.vid', 'typed', 'in.settings']) {
    assert.equal(
      sure(/^import '([^']+)'/m.exec(read(`apps/android/page/${f}.ts`)))[1],
      './no.keys.ts',
      f,
    );
  }
  for (const f of ['start', 'start.vid', 'typed', 'in.settings']) {
    assert.ok(
      read(`apps/android/page/${f}.ts`).search(/^import/m) ===
        read(`apps/android/page/${f}.ts`).indexOf("import './no.keys.ts'"),
      `${f} loads something sooner`,
    );
  }
});

void test('a file loads only what comes before it, so none asks for something that is not made yet', () => {
  for (const start of [
    'apps/shared/page/start.ts',
    'apps/shared/page/vid.ts',
    'apps/windows/page/pdf.ts',
    'apps/windows/page/settings.ts',
    'apps/windows/page/answers.ts',
    'apps/windows/page/syncing.ts',
    'apps/android/page/start.ts',
    'apps/android/page/start.vid.ts',
    'apps/android/page/typed.ts',
    'apps/android/page/in.settings.ts',
  ]) {
    const walk = (f: string, way: string[]) => {
      assert.ok(!way.includes(f), [...way, f].join(' loads '));
      for (const [, to] of read(f).matchAll(LOADS)) {
        walk(path.posix.join(path.posix.dirname(f), sure(to)), [...way, f]);
      }
    };
    walk(start, []);
  }
});

void test("everything the app's pages ask the device for is there", () => {
  const kotlin = (f: string) =>
    read(`apps/android/kotlin/study/pane/app/${f}.kt`);
  const main = kotlin('MainActivity');
  const yours = kotlin('Yours');
  const its = kotlin('Colors');
  const vid = kotlin('VidActivity');
  const pairs: Array<[from: string, to: string]> = [
    ['tablet', main + yours],
    ['kept', main + yours],
    ['kept', yours],
    ['in.settings', yours + its],
    ['in.vid', vid],
  ];
  for (const [from, to] of pairs) {
    for (const [, a] of read(`apps/android/page/${from}.ts`).matchAll(
      /\bdevice\.(\w+)\(/g,
    )) {
      assert.match(
        to,
        new RegExp(
          `@JavascriptInterface\\s+(?:open |override )*fun ${sure(a)}\\(`,
        ),
        a,
      );
    }
  }
});

void test('Electron is the version the pane was tested with', t => {
  const f = path.join(PROGRAM, 'version');
  if (!fs.existsSync(f)) {
    t.skip('program/ is not here');
    return;
  }
  assert.equal(
    fs.readFileSync(f, 'utf8').trim(),
    sure(/VERSION = '([\d.]+)'/.exec(read('tools/build/get_program.py')))[1],
  );
});

void test("a class's notes open to the pen where there is one, and to typing where there isn't, whatever is there already", async () => {
  for (const pen of [true, false]) {
    for (const there of ['nothing', 'typed', 'written', 'both']) {
      const wrote: unknown[] = [];
      const C = 'test.999';
      const key = 'lec/2027-01-19';
      const file = `product/notes/lec/2027.01.19/${C}.lec.2027.01.19.notes.pdf`;
      // oxlint-disable typescript/require-await -- it answers as pane does, with a promise
      const {notes} = screenless({
        can: {pen},
        write: (...a) => {
          wrote.push(a);
        },
        keep: async () => '',
        stopped: async () => '',
        yours: async () =>
          standIn<Yours>({
            stamp: 'x',
            files: {
              [C]: /typed|both/.test(there)
                ? [
                    {
                      device: 'x',
                      text: JSON.stringify({
                        version: 1,
                        notes: {[key]: {html: '<div>a</div>', at: 5, saw: {}}},
                      }),
                    },
                  ]
                : [],
            },
            written: {[C]: /written|both/.test(there) ? [file] : []},
          }),
      });
      // oxlint-enable typescript/require-await
      await notes.load();
      // there's no screen here to show the typed page on
      try {
        const c = standIn<Course>({code: C, name: 'TEST 999'});
        notes.open(c, 'lec', '2027-01-19');
      } catch (e) {
        if (pen) throw e;
      }
      assert.deepEqual(
        [wrote.length, !!notes.now()],
        pen ? [1, false] : [0, true],
        `${pen ? 'a pen' : 'no pen'}, ${there} there`,
      );
    }
  }
});
