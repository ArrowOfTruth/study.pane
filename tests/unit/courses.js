// What the pane needs of a course's files. Here they're the made-up ones;
// tools/github.py check runs this on your own, and so can each course's repo.
'use strict';
const test = require('node:test');
const {
  assert,
  fs,
  path,
  HOME,
  dates,
  folder,
} = require('../runners/unit.kit.js');
const where = require('../../windows/where.js');
const {scan, answers} = require('../../windows/courses.js');
const {courses} = scan(HOME);

test('there are courses, each with something to do', () => {
  assert.ok(courses.length);
  for (const c of courses) {
    assert.ok(
      c.groups.some(g => g.units.some(u => u.items.length)),
      c.code,
    );
  }
});

test("every course's own dates can be read, name chapters there are, and give every lecture exam a day", () => {
  for (const c of courses.filter(c => c.dates)) {
    const text = fs
      .readFileSync(where.its(path.join(HOME, c.code), 'schedule.md'), 'utf8')
      .split(/^## Dates$/m)[1]
      .split(/^## /m)[0];
    assert.equal(
      c.dates.days.length,
      [...text.matchAll(/^\| \w{3}(-\w{3})? 20/gm)].length,
      `${c.code}: a row was passed over`,
    );
    assert.ok(
      c.dates.by &&
        [...new Set(c.groups.map(g => g.side))].every(s => c.dates[s].time),
    );
    const units = new Set(
      c.groups.flatMap(g =>
        g.units.map(u => u.path.replace(`${c.folder || c.code}/`, '')),
      ),
    );
    const tests = new Set(dates.tests([c]).map(t => t.id));
    for (const d of c.dates.days) {
      for (const p of [
        ...(d.lec || {units: []}).units,
        ...(d.lab || {units: []}).units,
      ]) {
        assert.ok(units.has(p), `${c.code} ${d.day}: ${p}`);
      }
    }
    for (const g of c.groups) {
      assert.ok(tests.has(g.id), `${c.code}: ${g.id} has no day`);
    }
    assert.ok(
      c.dates.days.every((d, n, all) => !n || d.day > all[n - 1].day),
      'in order',
    );
  }
});

test("every txtbk and lab manual wksht knows its book's pages: in order, with none left out and none twice", () => {
  let n = 0;
  for (const u of courses.flatMap(c => c.groups).flatMap(g => g.units)) {
    for (const w of u.items.filter(i => i.type === 'wksht' && i.file)) {
      const {pages, old} = answers(HOME, w.file);
      const at = [...pages].sort((a, b) => a.at[0] - b.at[0]);
      const rows = u.items.filter(
        i => i.type === 'reading' && i.book === w.book,
      );
      assert.ok(
        pages.length && !old,
        `${path.basename(w.file)}: run answer_times.py`,
      );
      assert.deepStrictEqual(
        at.map(p => p.page),
        pages.map(p => p.page),
        w.file,
      );
      for (const [i, p] of at.entries()) {
        assert.ok(
          p.at[1] > p.at[0] && (!i || p.at[0] >= at[i - 1].at[1]),
          `${w.file} ${p.page}`,
        );
        const r = rows.find(r => r.section === p.section);
        assert.ok(
          r && p.at[0] >= r.first && p.at[1] <= r.last + 1,
          `${w.file} ${p.page}: ${p.section} ${p.at}`,
        );
      }
      n++;
    }
  }
  assert.ok(n);
});

test('every concept map there is can be shown', () => {
  // git doesn't have them, so a clone may have none
  const maps = require('../../windows/maps.js');
  for (const f of fs.globSync('*/product/maps/*/*/*.concept.map.html', {
    cwd: HOME,
  })) {
    assert.ok(
      maps.load(path.join(HOME, f))?.panels.length,
      `${path.basename(f)}: maps.js doesn't know how it was made`,
    );
  }
});

test("the tablet's list has all that the concept map asks of a section's place on it", t => {
  const {view} = require('../../windows/snapshot.js');
  const {Progress} = require('../../windows/progress.js');
  const all = view(HOME, scan(HOME), new Progress(folder(t), 'pc'), true)
    .courses.flatMap(c => c.groups)
    .flatMap(g => g.units)
    .flatMap(u => Object.values(u.fits || {}));
  for (const f of all) {
    assert.ok(
      f.panel >= 0 &&
        f.title &&
        Array.isArray(f.main) &&
        (!f.chain || (Array.isArray(f.lit) && Array.isArray(f.arrows))),
      JSON.stringify(f).slice(0, 200),
    );
  }
  if (HOME.includes('made.up')) assert.ok(all.length);
});
