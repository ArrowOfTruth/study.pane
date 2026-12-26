// The typed notes (shared/page/notes.js).
'use strict';
const test = require('node:test'), { assert, notes, C, every } = require('../runners/unit.kit.js');

test('a note typed on two devices: the one that has seen the other wins, else both stay, in every order', () => {
  const v = (device, html, at, saw = {}) => ({ device, html, at, saw }), A = v('a', '<div>one</div>', 10), B = v('b', '<div>two</div>', 20, { a: 10 }), C = v('c', '<div>three</div>', 15, { a: 10 });
  const orders = all => all.length < 2 ? [all] : all.flatMap((x, n) => orders(all.filter((_, k) => k !== n)).map(r => [x, ...r]));
  for (const o of orders([A, B])) assert.equal(notes.best(o).html, '<div>two</div>');
  for (const o of orders([A, B, C])) { const b = notes.best(o); assert.ok(b.both && b.html.startsWith('<div>two</div>') && b.html.includes('Also typed on c') && b.html.includes('three') && !b.html.includes('one'), b.html); assert.deepEqual(b.saw, { a: 10, b: 20, c: 15 }); }
  const D = v('a', '<div>all</div>', 30, notes.best([A, B, C]).saw);
  for (const o of orders([D, B, C])) assert.deepEqual([notes.best(o).html, notes.best(o).both], ['<div>all</div>', false]);
  assert.equal(notes.best([v('a', '<div>x</div>', 9, { a: 5, b: 3 }), v('b', '<div>x</div>', 8, {})]).both, false, 'the same text twice is one');
  assert.equal(notes.best([v('a', '<div>x</div>', 9), v('b', '<div><br></div>', 12)]).html.includes('x'), true, 'an empty one never hides what was typed');
  const { notes: got, problems } = notes.gather([{ device: 'a', text: '{broken' }, { device: 'b', text: JSON.stringify({ version: 1, notes: { 'lec/2027-01-19': { html: 'k', at: 1, saw: {} }, '../x': { html: 'k', at: 1, saw: {} } } }) }]);
  assert.deepEqual([Object.keys(got), problems.length], [['lec/2027-01-19'], 1]);
  assert.throws(() => notes.parse('{"version":2,"notes":{}}'), /newer/);
});

test('a note as Markdown, and where its files are', () => {
  assert.deepEqual(notes.LEVELS.ol.slice(0, 5), ['upper-roman', 'decimal', 'upper-alpha', 'lower-alpha', '\u2022']);
  const css = notes.levels();
  assert.match(css, /^\.typed ol \{ list-style-type: upper-roman; \}$/m);
  assert.match(css, /^\.typed ol ol ol ol \{ list-style-type: lower-alpha; \}$/m);
  assert.match(css, /^\.typed ol ol ol ol ol ol \{ list-style-type: "\u25e6\\00a0\\00a0"; \}$/m);
  assert.equal(notes.markdown('<h2>Kites</h2><div>a <b>b</b> &amp; Ca<sup>2+</sup></div><ul><li>one<ul><li>in</li></ul></li><li>two</li></ul><ol><li>x</li><li>y</li></ol><div><br></div><div>end</div>'), '## Kites\na **b** & Ca<sup>2+</sup>\n- one\n  - in\n- two\n\n<ol type="I">\n  <li>x</li>\n  <li>y</li>\n</ol>\n\nend');
  assert.equal(notes.place('kite.101', 'lab/2027-01-19'), 'product/notes/lab/2027.01.19/kite.101.lab.2027.01.19.notes');
});

test('its numbered lists count the same way in Markdown as on the page: I, 1, A, a, and then bullets', () => {
  const deep = n => n ? `<ol><li>${n} &amp; <b>b</b></li>${deep(n - 1)}</ol>` : '', md = notes.markdown(deep(6));
  assert.deepEqual([...md.matchAll(/<(?:ol type="(.)"|(ul))>/g)].map(m => m[1] || m[2]), ['I', '1', 'A', 'a', 'ul', 'ul']);
  assert.match(md, /^<ol type="I">\n  <li>6 &amp; <b>b<\/b><\/li>\n  <ol type="1">\n    <li>5 /, 'marks and signs a page can read, each level further in');
  assert.doesNotMatch(md, /\n\n/, 'an empty line would end the list on GitHub');
  assert.match(notes.markdown('<div>a</div><ul><li>one<ol><li>two<br>more</li></ol></li></ul><div>b</div>'), /^a\n\n<ul>\n  <li>one\n  <ol type="I">\n    <li>two<br>more<\/li>\n  <\/ol><\/li>\n<\/ul>\n\nb$/, 'inside one with bullets too');
});
