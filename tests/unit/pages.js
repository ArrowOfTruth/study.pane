// The pages and what's around them fit together, on the computer and in the
// Android app.
'use strict';
const test = require('node:test');
const {
  assert,
  fs,
  path,
  vm,
  HOME,
  PANE,
  read,
  bundle,
} = require('../runners/unit.kit.js');

const all = (dir, ends) =>
  fs.readdirSync(path.join(PANE, dir)).filter(f => f.endsWith(ends));
/**
 * The main screen's files: every one of shared/page/ that its start loads, and
 * what those load.
 */
function reached(f, had = new Set()) {
  if (had.has(f)) return had;
  had.add(f);
  for (const [, to] of read(f).matchAll(/^import [^\n]*?'(\.[^']+)';/gm)) {
    reached(path.posix.join(path.posix.dirname(f), to), had);
  }
  return had;
}
const PAGE = [...reached('shared/page/start.js')].filter(f =>
  f.startsWith('shared/page/'),
);
const text = Object.fromEntries(PAGE.map(f => [path.basename(f), read(f)]));
/**
 * The main screen's files but main.js, run without a screen: whatever they ask
 * of one gives nothing. What they made is there to look at. pane comes after
 * them, as in the Android app, so one that asks it for something while it loads
 * fails here.
 */
function screenless(pane) {
  const nothing = new Proxy(function () {}, {
    get: (_, k) =>
      k === Symbol.toPrimitive
        ? () => ''
        : k === Symbol.iterator
          ? function* () {}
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
    addEventListener() {},
    localStorage: {getItem: () => null, setItem() {}},
    CSSStyleSheet: class {
      replaceSync() {}
    },
    setTimeout() {},
    clearTimeout() {},
    setInterval() {},
    visualViewport: nothing,
    Node: class {},
  });
  vm.runInContext(
    bundle(`import './shared/page/screen.js';
${['parts', 'tools', 'calendar', 'study', 'map', 'notes', 'editor', 'colors'].map(f => `export { ${f === 'map' ? 'concept' : f} } from './shared/page/${f}.js';`).join('\n')}
export * as rules from './shared/rules/rules.js'; export * as dates from './shared/rules/dates.js'; export * as cards from './shared/rules/cards.js'; export { defaults } from './shared/rules/keys.js';`),
    box,
  );
  box.pane = pane || nothing;
  return vm.runInContext('its', box);
}

test('every part of the panel has the whole shape, a key, and a line in screen.js, and the buttons are in the order you chose', () => {
  const {parts, defaults} = screenless();
  const keys = defaults();
  const files = fs
    .readdirSync(path.join(PANE, 'shared/page'))
    .filter(
      f =>
        f.endsWith('.js') &&
        /\bparts\.add\(/.test(read(`shared/page/${f}`)) &&
        f !== 'parts.js',
    );
  assert.deepEqual(
    files.filter(f => !read('shared/page/screen.js').includes(`'./${f}'`)),
    [],
    'a part that screen.js leaves out',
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
    assert.ok(keys[p.key] && keys[p.key].length, `${p.id} has no key`);
    for (const a of Object.keys(p.acts || {})) {
      assert.ok(keys[a], `${p.id}: ${a} isn't in keys.js`);
    }
  }
  for (const wrong of [
    {},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal'},
    {...parts.all[0]},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, back: true},
    {id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, where() {}},
  ]) {
    assert.throws(() => parts.add(wrong));
  }
});

test('what one script asks of another is there', () => {
  const its = screenless();
  const app = [
    'kept.js',
    'tablet.js',
    'typed.js',
    'in.settings.js',
    'in.vid.js',
  ].map(f => [`android/page/${f}`, read(`android/page/${f}`)]);
  let n = 0;
  for (const [f, s] of [...Object.entries(text), ...app]) {
    for (const [, who, what] of s.matchAll(
      /(?<![.\w$'"-])(parts|tools|calendar|study|concept|notes|rules|dates|colors|cards)\.(\w+)\(/g,
    )) {
      n++;
      assert.equal(
        typeof its[who][what],
        'function',
        `${f} asks ${who} for ${what}`,
      );
    }
  }
  assert.ok(n > 60);
});

test('nothing on the main screen hides one of the names its scripts share', () => {
  for (const [f, s] of Object.entries(text)) {
    assert.deepEqual(
      [
        ...s.matchAll(
          /^[ \t]+(?:for \()?(?:const|let) ((?:parts|panel|tools|calendar|study|concept|notes|rules|dates|colors|cards|pane|YOURS))\b(?= =| of)/gm,
        ),
      ].map(m => m[1]),
      [],
      f,
    );
  }
});

test('everything the main screen asks for is there in both apps', () => {
  const asked = new Set(
    Object.values(text)
      .flatMap(s => [...s.matchAll(/\bpane\.(\w+)/g)])
      .map(m => m[1]),
  );
  const can = new Set(
    Object.values(text)
      .flatMap(s => [...s.matchAll(/\bpane\.can\.(\w+)/g)])
      .map(m => m[1]),
  );
  assert.ok(asked.size > 5 && can.size);
  for (const f of ['windows/page/preload.js', 'android/page/tablet.js']) {
    for (const a of asked) {
      if (a !== 'signIn' || f !== 'windows/page/preload.js') {
        assert.match(
          read(f),
          new RegExp(`^\\s+${a}: `, 'm'),
          `${f} has no ${a}`,
        );
      }
    }
    // only the Android app signs in
    for (const c of can) {
      assert.match(
        read(f),
        new RegExp(`can: \\{[^}]*\\b${c}:`),
        `${f} doesn't say whether it can: ${c}`,
      );
    }
  }
});

test("the vid's page is one page: everything it asks for is there in both apps, or it asks first whether it is", () => {
  const its = ['vid', 'sheet', 'captions']
    .map(f => read(`shared/page/${f}.js`))
    .join('\n')
    .replace(/class Sheet \{[\s\S]*/, '');
  const app = read('android/page/in.vid.js');
  const can = f => new RegExp(`^\\s+(?:async )?${f}(?:: |\\()`, 'm');
  const asked = new Set([...its.matchAll(/\bpane\.(\w+)\(/g)].map(m => m[1]));
  const first = new Set(
    [...its.matchAll(/(?:!|if \(|= !*)pane\.(\w+)\b(?!\()/g)].map(m => m[1]),
  );
  // only with its answers in their own window, or with keys: the app gives no
  // wksht, links, or keys
  const WINDOWS = [
    'time',
    'sheet',
    'unblur',
    'flip',
    'openAnswers',
    'hasWindow',
    'link',
    'open',
    'settings',
  ];
  assert.ok(asked.size > 10);
  for (const a of asked) {
    if (!first.has(a)) {
      assert.match(
        read('windows/page/preload.js'),
        can(a),
        `preload.js has no ${a}`,
      );
    }
    if (!WINDOWS.includes(a)) {
      assert.ok(
        can(a).test(app) ||
          new RegExp(`on\\w+: nothing.*\\b${a}: nothing|\\b${a}: nothing`).test(
            app,
          ),
        `in.vid.js has no ${a}`,
      );
    }
  }
});

test('a page of the app hears no keys: that comes before everything else it loads', () => {
  for (const f of ['start', 'start.vid', 'typed', 'in.settings']) {
    assert.equal(
      /^import '([^']+)'/m.exec(read(`android/page/${f}.js`))[1],
      './no.keys.js',
      f,
    );
  }
  for (const f of ['start', 'start.vid', 'typed', 'in.settings']) {
    assert.ok(
      read(`android/page/${f}.js`).search(/^import/m) ===
        read(`android/page/${f}.js`).indexOf("import './no.keys.js'"),
      `${f} loads something sooner`,
    );
  }
});

test('a file loads only what comes before it, so none asks for something that is not made yet', () => {
  for (const start of [
    'shared/page/start.js',
    'shared/page/vid.js',
    'windows/page/pdf.js',
    'windows/page/settings.js',
    'windows/page/answers.js',
    'windows/page/syncing.js',
    'android/page/start.js',
    'android/page/start.vid.js',
    'android/page/typed.js',
    'android/page/in.settings.js',
  ]) {
    const walk = (f, way) => {
      assert.ok(!way.includes(f), `${[...way, f].join(' loads ')}`);
      for (const [, to] of read(f).matchAll(/^import [^\n]*?'(\.[^']+)';/gm)) {
        walk(path.posix.join(path.posix.dirname(f), to), [...way, f]);
      }
    };
    walk(start, []);
  }
});

test("everything the app's pages ask the device for is there", () => {
  const [main, yours, its, vid] = [
    'MainActivity',
    'Yours',
    'Colors',
    'VidActivity',
  ].map(f => read(`android/kotlin/study/pane/app/${f}.kt`));
  for (const [from, to] of [
    ['tablet', main + yours],
    ['kept', main + yours],
    ['kept', yours],
    ['in.settings', yours + its],
    ['in.vid', vid],
  ]) {
    for (const [, a] of read(`android/page/${from}.js`).matchAll(
      /\bdevice\.(\w+)\(/g,
    )) {
      assert.match(
        to,
        new RegExp(`@JavascriptInterface\\s+(?:open |override )*fun ${a}\\(`),
        a,
      );
    }
  }
});

test('Electron is the version the pane was tested with', t => {
  const f = path.join(require('../../windows/where.js').PROGRAM, 'version');
  if (!fs.existsSync(f)) return t.skip('program/ is not here');
  assert.equal(
    fs.readFileSync(f, 'utf8').trim(),
    /VERSION = '([\d.]+)'/.exec(read('windows/get_program.py'))[1],
  );
});

test("a class's notes open to the pen where there is one, and to typing where there isn't, whatever is there already", async () => {
  for (const pen of [true, false]) {
    for (const there of ['nothing', 'typed', 'written', 'both']) {
      const wrote = [];
      const C = 'test.999';
      const key = 'lec/2027-01-19';
      const path = `product/notes/lec/2027.01.19/${C}.lec.2027.01.19.notes.pdf`;
      const {notes} = screenless({
        can: {pen},
        write: (...a) => wrote.push(a),
        keep: async () => '',
        stopped() {},
        yours: async () => ({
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
          written: {[C]: /written|both/.test(there) ? [path] : []},
        }),
      });
      await notes.load();
      // there's no screen here to show the typed page on
      try {
        notes.open({code: C, name: 'TEST 999'}, 'lec', '2027-01-19');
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
