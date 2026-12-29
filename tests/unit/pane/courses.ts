// What the pane needs of a course's files. Here they're the made-up ones;
// tools/release/github.py check runs this on your own, and so can each course's
// repo.
import test from 'node:test';
import {answers, scan} from '../../../apps/windows/courses.ts';
import * as maps from '../../../apps/windows/maps.ts';
import type {FoundItem, Course} from '../../../apps/shared/rules/list.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {Progress} from '../../../apps/windows/progress.ts';
import {view} from '../../../apps/windows/snapshot.ts';
import * as where from '../../../apps/windows/where.ts';
import {
  HOME,
  assert,
  dates,
  folder,
  fs,
  path,
  standIn,
} from '../../helpers/unit.kit.ts';

const home = sure(HOME, 'the courses');
const {courses} = scan(home);

void test('there are courses, each with something to do', () => {
  assert.ok(courses.length);
  for (const c of courses) {
    assert.ok(
      c.groups.some(g => g.units.some(u => u.items.length)),
      c.code,
    );
  }
});

void test("every course's own dates can be read, name chapters there are, and give every lecture exam a day", () => {
  for (const c of courses.filter(x => x.dates)) {
    const when = sure(c.dates);
    const schedule = sure(where.its(path.join(home, c.code), 'schedule.md'));
    const after = fs.readFileSync(schedule, 'utf8').split(/^## Dates$/m)[1];
    const text = sure(sure(after).split(/^## /m)[0]);
    assert.equal(
      when.days.length,
      [...text.matchAll(/^\| \w{3}(-\w{3})? 20/gm)].length,
      `${c.code}: a row was passed over`,
    );
    assert.ok(
      when.by &&
        [...new Set(c.groups.map(g => g.side))].every(s => sure(when[s]).time),
    );
    const units = new Set(
      c.groups.flatMap(g =>
        g.units.map(u => u.path.replace(`${c.folder || c.code}/`, '')),
      ),
    );
    const tests = new Set(dates.tests([standIn<Course>(c)]).map(t => t.id));
    for (const d of when.days) {
      for (const p of [
        ...(d.lec ?? {units: []}).units,
        ...(d.lab ?? {units: []}).units,
      ]) {
        assert.ok(units.has(p), `${c.code} ${d.day}: ${p}`);
      }
    }
    for (const g of c.groups) {
      assert.ok(tests.has(g.id), `${c.code}: ${g.id} has no day`);
    }
    assert.ok(
      when.days.every((d, n, all) => !n || d.day > sure(all[n - 1]).day),
      'in order',
    );
  }
});

void test("every txtbk and lab manual wksht knows its book's pages: in order, with none left out and none twice", () => {
  let n = 0;
  for (const u of courses.flatMap(c => c.groups).flatMap(g => g.units)) {
    for (const w of u.items.filter(
      (i): i is Extract<FoundItem, {type: 'wksht'}> =>
        i.type === 'wksht' && !!i.file,
    )) {
      const file = sure(w.file);
      const {pages, old} = answers(home, file);
      const at = [...pages].toSorted((a, b) => a.at[0] - b.at[0]);
      const rows = u.items.filter(
        (i): i is Extract<FoundItem, {type: 'reading'}> =>
          i.type === 'reading' && i.book === w.book,
      );
      assert.ok(
        pages.length && !old,
        `${path.basename(file)}: run answer_times.py`,
      );
      assert.deepStrictEqual(
        at.map(p => p.page),
        pages.map(p => p.page),
        file,
      );
      for (const [i, p] of at.entries()) {
        assert.ok(
          p.at[1] > p.at[0] && (!i || p.at[0] >= sure(at[i - 1]).at[1]),
          `${file} ${p.page}`,
        );
        const r = rows.find(x => x.section === p.section);
        assert.ok(
          r && p.at[0] >= r.first && p.at[1] <= r.last + 1,
          `${file} ${p.page}: ${p.section} ${String(p.at)}`,
        );
      }
      n++;
    }
  }
  assert.ok(n);
});

void test('every concept map there is can be shown', () => {
  // git doesn't have them, so a clone may have none
  for (const f of fs.globSync('*/product/maps/*/*/*.concept.map.html', {
    cwd: home,
  })) {
    assert.ok(
      maps.load(path.join(home, f))?.panels.length,
      `${path.basename(f)}: maps.ts doesn't know how it was made`,
    );
  }
});

void test("the tablet's list has all that the concept map asks of a section's place on it", t => {
  const all = view(home, scan(home), new Progress(folder(t), 'pc'), true)
    .courses.flatMap(c => c.groups)
    .flatMap(g => g.units)
    .flatMap(u => Object.values(u.fits ?? {}));
  for (const f of all) {
    assert.ok(
      f.panel >= 0 &&
        f.title &&
        Array.isArray(f.main) &&
        (!f.chain || (Array.isArray(f.lit) && Array.isArray(f.arrows))),
      JSON.stringify(f).slice(0, 200),
    );
  }
  if (home.includes('made.up')) assert.ok(all.length);
});
