// The pages and what's around them fit together, on the computer and in the Android app.
'use strict';
const test = require('node:test'), { assert, fs, path, vm, HOME, PANE, read } = require('../runners/unit.kit.js');

const PAGE = [...read('shared/page/main.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]), text = Object.fromEntries(PAGE.map(f => [f, read(`shared/page/${f}`)]));
/** The main screen's scripts, up to main.js, run without a screen: whatever they ask of one gives nothing. What they made is there to look at. */
function screenless(pane) {
  const nothing = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : nothing, set: () => true, apply: () => nothing, construct: () => nothing });
  const box = vm.createContext({ console, document: nothing, matchMedia: () => nothing, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} }, CSSStyleSheet: class { replaceSync() {} }, setTimeout() {}, clearTimeout() {}, setInterval() {}, visualViewport: nothing, Node: class {}, pane: pane || nothing });
  vm.runInContext(PAGE.filter(f => f !== 'main.js').map(f => text[f]).join('\n').replace(/^'use strict';/gm, '') + '\nthis.its = { parts, tools, calendar, study, concept, notes, rules, dates, cards, YOURS, defaults };', box);
  return box.its;
}

test('every part of the panel has the whole shape, a key, and a line in main.html, and the buttons are in the order you chose', () => {
  const { parts, defaults } = screenless(), keys = defaults(), files = fs.readdirSync(path.join(PANE, 'shared/page')).filter(f => f.endsWith('.js') && /\bparts\.add\(/.test(read(`shared/page/${f}`)) && f !== 'parts.js');
  assert.deepEqual(files.filter(f => !PAGE.includes(f)), [], 'a part that main.html leaves out');
  assert.equal(parts.all.length, files.length);
  assert.deepEqual(parts.all.filter(p => p.row !== false).map(p => p.name), ['Calendar', 'Flashcards', 'Study guide', 'Course map', 'Concept map', 'Class notes']);
  for (const p of parts.all) {
    assert.ok(keys[p.key] && keys[p.key].length, `${p.id} has no key`);
    for (const a of Object.keys(p.acts || {})) assert.ok(keys[a], `${p.id}: ${a} isn't in keys.js`);
  }
  for (const wrong of [{}, { id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal' }, { ...parts.all[0] }, { id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, back: true }, { id: 'x', k: 'x', name: 'X', icon: 'M', key: 'cal', draw() {}, where() {} }]) assert.throws(() => parts.add(wrong));
});

test('what one script asks of another is there', () => {
  const its = screenless(), app = ['kept.js', 'tablet.js', 'typed.js'].map(f => [`android/page/${f}`, read(`android/page/${f}`)]);
  let n = 0;
  for (const [f, s] of [...Object.entries(text), ...app]) for (const [, who, what] of s.matchAll(/(?<![.\w$'"-])(parts|tools|calendar|study|concept|notes|rules|dates|cards)\.(\w+)\(/g)) { n++; assert.equal(typeof its[who][what], 'function', `${f} asks ${who} for ${what}`); }
  assert.ok(n > 60);
});

test("nothing on the main screen hides one of the names its scripts share", () => {
  for (const [f, s] of Object.entries(text)) assert.deepEqual([...s.matchAll(/^[ \t]+(?:for \()?(?:const|let) ((?:parts|panel|tools|calendar|study|concept|notes|rules|dates|cards|pane|YOURS))\b(?= =| of)/gm)].map(m => m[1]), [], f);
});

test('everything the main screen asks for is there in both apps', () => {
  const asked = new Set(Object.values(text).flatMap(s => [...s.matchAll(/\bpane\.(\w+)/g)]).map(m => m[1])), can = new Set(Object.values(text).flatMap(s => [...s.matchAll(/\bpane\.can\.(\w+)/g)]).map(m => m[1]));
  assert.ok(asked.size > 5 && can.size);
  for (const f of ['windows/page/preload.js', 'android/page/tablet.js']) {
    for (const a of asked) if (a !== 'signIn' || f !== 'windows/page/preload.js') assert.match(read(f), new RegExp(`^\\s+${a}: `, 'm'), `${f} has no ${a}`);
    // only the Android app signs in
    for (const c of can) assert.match(read(f), new RegExp(`can: \\{[^}]*\\b${c}:`), `${f} doesn't say whether it can: ${c}`);
  }
});

test("no two scripts of a page give a name to different things: the page wouldn't start", () => {
  const its = f => [...read(f).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]), PAGES = ['shared/page', 'windows/page', 'android/page'], own = f => read(PAGES.map(d => `${d}/${path.basename(f)}`).find(n => fs.existsSync(path.join(PANE, n))));
  const pages = PAGES.slice(0, 2).flatMap(d => fs.readdirSync(path.join(PANE, d)).filter(f => f.endsWith('.html')).map(f => [f, its(`${d}/${f}`)]));
  pages.push(['typed.html', its('android/page/typed.html')], ['app.html', its('shared/page/main.html').flatMap(f => f === 'main.js' ? ['kept.js', 'tablet.js', f] : [f])]);
  for (const [name, list] of pages) if (list.length) assert.doesNotThrow(() => new vm.Script(list.map(own).join('\n').replace(/^'use strict';/gm, '')), name);
});

test('everything the tablet page asks the device for is in MainActivity.java', () => {
  const java = read('android/java/study/pane/app/MainActivity.java');
  for (const [from, to] of [['tablet', java], ['kept', java], ['kept', read('android/java/study/pane/app/Typed.java')]]) for (const [, a] of read(`android/page/${from}.js`).matchAll(/\bdevice\.(\w+)\(/g)) assert.match(to, new RegExp(`@JavascriptInterface public \\w+ ${a}\\(`), a);
});

test('Electron is the version the pane was tested with', t => {
  const f = path.join(require('../../windows/where.js').PROGRAM, 'version');
  if (!fs.existsSync(f)) return t.skip('program/ is not here');
  assert.equal(fs.readFileSync(f, 'utf8').trim(), /VERSION = '([\d.]+)'/.exec(read('windows/get_program.py'))[1]);
});

test("a class's notes open to the pen where there is one, and to typing where there isn't, whatever is there already", async () => {
  for (const pen of [true, false]) for (const there of ['nothing', 'typed', 'written', 'both']) {
    const wrote = [], C = 'test.999', key = 'lec/2027-01-19', path = `product/notes/lec/2027.01.19/${C}.lec.2027.01.19.notes.pdf`;
    const { notes } = screenless({ can: { pen }, write: (...a) => wrote.push(a), keep: async () => '', stopped() {},
      yours: async () => ({ stamp: 'x', files: { [C]: /typed|both/.test(there) ? [{ device: 'x', text: JSON.stringify({ version: 1, notes: { [key]: { html: '<div>a</div>', at: 5, saw: {} } } }) }] : [] }, written: { [C]: /written|both/.test(there) ? [path] : [] } }) });
    await notes.load();
    try { notes.open({ code: C, name: 'TEST 999' }, 'lec', '2027-01-19'); } catch (e) { if (pen) throw e; } // there's no screen here to show the typed page on
    assert.deepEqual([wrote.length, !!notes.now()], pen ? [1, false] : [0, true], `${pen ? 'a pen' : 'no pen'}, ${there} there`);
  }
});
