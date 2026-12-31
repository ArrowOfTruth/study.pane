// A course, read from its folders (courses.ts).
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import type {FoundItem} from '../../../apps/shared/rules/list.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  answers,
  answersPdf,
  opens,
  scan,
  slidesPdf,
} from '../../../apps/windows/courses.ts';
import {Progress} from '../../../apps/windows/progress.ts';
import {view, write} from '../../../apps/windows/snapshot.ts';
import * as where from '../../../apps/windows/where.ts';
import {V, assert, folder, fs, path, put} from '../../helpers/unit.kit.ts';
/**
 * A small course in the layout that readme.md describes: a chapter with two
 * books, a vid, and its wkshts, and an exercise.
 */
function course(d: string) {
  const r = path.join(d, 'x.1');
  const row = '| 1 | A | 5 | 2-3 |';
  const table = (scope: string, pdf: string, rows: string) =>
    `## ${scope}: T\n\n\`${pdf}\`.\n\n| Section | Title | Printed pages | PDF pages |\n|---|---|---|---|\n${rows}\n\n`;
  put(path.join(r, '.claude/course.json'), {
    code: 'x.1',
    name: 'X 1',
    lecture_book: {id: 'big', short: 'Big'},
    lab_book: {id: 'man', short: 'Man'},
    other_books: {opt: {short: 'Opt'}},
    extracurricular_sources: {'dr.a': {name: 'Dr. A'}},
  });
  put(
    path.join(r, 'schedule.md'),
    '# S\n\n## Exam 1\n\n| Folder | Title | Tested |\n|---|---|---|\n| [`lec/ch.01/`](agent/lec/ch.01/readme.md) | One | yes |\n| `lec/ch.02/` | Two | yes |\n\n' +
      '## Practical 1\n\n| Folder | Title | Tested |\n|---|---|---|\n| `lab/ex.01/` | Lab one | no: only read |\n',
  );
  put(
    path.join(r, 'source/reading/big/readme.md'),
    `# big\n\n${table(
      'ch.01',
      'chapters/ch.01.one.pdf',
      row,
    )}${table('ch.09', 'chapters/ch.09.nine.pdf', row)}`,
  );
  put(
    path.join(r, 'source/reading/opt/readme.md'),
    table('ch.01', 'chapters/ch.07.seven.pdf', '| ch.07 | O | | 1-9 |'),
  );
  put(
    path.join(r, 'source/reading/man/readme.md'),
    table('ex.01', 'chapters/ex.01.lab.pdf', '| Activity 1 | L | 1 | 1 |'),
  );
  for (const f of [
    'reading/big/chapters/ch.01.one',
    'reading/opt/chapters/ch.07.seven',
    'reading/man/chapters/ex.01.lab',
    'reading/man/review.sheets/x.1.ex.01.man.review.sheet',
    'syllabus/lec/x.1.lecture.syllabus',
    'study.guides/lec/exam.01/professor/x.1.exam.01.professor.study.guide',
  ]) {
    put(path.join(r, `source/${f}.pdf`), 'x');
  }
  const v = 'x.1.ch.01.extracurricular.dr.a.part.01';
  const by = 'extracurricular.dr.a';
  put(
    path.join(r, `source/vids/lec/ch.01/${by}/readme.md`),
    `## Vids\n\n- [ ] [A, part 1](https://www.youtube.com/watch?v=madeup01801) (66 min)\n  - \`${v}.url\`: link\n  - \`${v}.mkv\`: saved copy\n`,
  );
  put(path.join(r, `_untracked/source/vids/lec/ch.01/${by}/${v}.mkv`), 'x');
  for (const f of [
    `wkshts/lec/ch.01/${v}.wksht`,
    `wksht.answers/lec/ch.01/${v}.wksht.answers`,
    `wksht.slides/lec/ch.01/${v}.wksht.slides`,
    'wkshts/lec/ch.01/x.1.ch.01.big.wksht',
    'wksht.answers/lec/ch.01/x.1.ch.01.big.wksht.answers',
  ]) {
    put(path.join(r, `product/${f}.pdf`), 'x');
  }
  put(path.join(r, 'product/maps/lec/ch.01/x.1.ch.01.concept.map.html'), 'x');
  put(path.join(r, 'product/maps/x.1.course.map.html'), 'x');
  for (const u of ['lec/ch.01', 'lec/ch.05', 'lab/ex.01']) {
    put(path.join(r, `agent/${u}/readme.md`), 'x');
  }
  put(
    path.join(r, `agent/lec/ch.01/wkshts/${by}/${v}.wksht.answers.pdf.sha256`),
    'AA  a',
  );
  put(
    path.join(r, `agent/lec/ch.01/wkshts/${by}/${v}.wksht.slides.pdf.sha256`),
    'BB  b',
  );
  put(path.join(r, `agent/lec/ch.01/wkshts/${by}/${v}.wksht.pdf.times.json`), {
    built: 'AA',
    pages: [1],
    slides_built: 'BB',
    slides: [2],
  });
  return r;
}
/** An item that the test expects to be a section, or a vid. */
const section = (i: FoundItem | undefined) =>
  sure(i?.type === 'reading' ? i : null, 'a section');
const vid = (i: FoundItem | undefined) =>
  sure(i?.type === 'vid' ? i : null, 'a vid');
void test("a course's own files are read in agent/course/, and where they were before", t => {
  const d = folder(t);
  const r = course(d);
  const before = scan(d);
  assert.ok(where.courses(d) && !where.courses(r));
  fs.mkdirSync(path.join(r, 'agent/course'));
  fs.renameSync(
    path.join(r, '.claude/course.json'),
    path.join(r, 'agent/course/course.json'),
  );
  fs.renameSync(
    path.join(r, 'schedule.md'),
    path.join(r, 'agent/course/schedule.md'),
  );
  assert.deepEqual(structuredClone(scan(d)), structuredClone(before));
  assert.ok(where.courses(d) && sure(before.courses[0]).groups.length === 2);
});
void test('only a file of a kind that is in kinds.json gets a button, and is opened', t => {
  const d = folder(t);
  const r = course(d);
  const at = path.join(r, 'source/study.guides/lec/exam.01/professor');
  const yes = ['a.docx', 'b.PPTX', 'c.exe.pdf', 'd.url', 'e.png', 'f.md'];
  const no = ['g.exe', 'h.pdf.exe', 'i.LNK', 'j.txt', 'k', 'pdf', '.pdf'];
  for (const name of [...yes, ...no]) put(path.join(at, name), 'x');
  const {links} = sure(scan(d).courses[0]?.groups[0]);
  assert.deepEqual(
    links.map(l => path.basename(l.file)),
    ['x.1.exam.01.professor.study.guide.pdf', ...yes],
  );
  for (const name of yes) assert.ok(opens(path.join(at, name)), name);
  // a dot or a space at its end is another ending
  for (const name of [...no, 'l.pdf.', 'm.pdf ', 'n.exe. ']) {
    assert.ok(!opens(path.join(at, name)), name);
  }
});
void test('a course is read from its source, product, and agent folders', t => {
  const d = folder(t);
  const r = course(d);
  const {
    courses: [first],
    problems,
  } = scan(d);
  const c = sure(first);
  const at = (f: string) => path.relative(r, f).split(path.sep).join('/');
  assert.deepEqual(problems, [
    "X 1's schedule.md lists lec/ch.02, but it has no folder in agent/.",
    "X 1's schedule.md doesn't list lec/ch.05, so it isn't shown.",
  ]);
  const exam = sure(c.groups[0]);
  const practical = sure(c.groups[1]);
  const one = sure(exam.units[0]);
  const lab = sure(practical.units[0]);
  assert.deepEqual(
    one.items.map(i => [i.id, i.file && at(i.file)]),
    [
      ['read:ch.01:big:1', 'source/reading/big/chapters/ch.01.one.pdf'],
      ['wksht:ch.01:big', 'product/wkshts/lec/ch.01/x.1.ch.01.big.wksht.pdf'],
      ['read:ch.01:opt:ch.07', 'source/reading/opt/chapters/ch.07.seven.pdf'],
      [
        V,
        '_untracked/source/vids/lec/ch.01/extracurricular.dr.a/x.1.ch.01.extracurricular.dr.a.part.01.mkv',
      ],
      [
        `wksht:${V}`,
        'product/wkshts/lec/ch.01/x.1.ch.01.extracurricular.dr.a.part.01.wksht.pdf',
      ],
      ...one.items.slice(5).map(i => [i.id, at(sure(i.file))]),
    ],
  );
  assert.deepEqual(
    [
      section(one.items[0]).first,
      section(one.items[0]).last,
      section(one.items[2]).optional,
      vid(one.items[3]).by,
    ],
    [2, 3, true, 'Dr. A'],
  );
  assert.ok(
    one.links.some(l => l.label === 'Concept map') &&
      !one.waiting.includes('Chapter'),
  );
  assert.deepEqual(
    [sure(lab.items[0]).id, lab.notTested],
    ['read:ex.01:man:Activity 1', 'only read'],
  );
  assert.ok(
    lab.links.some(
      l =>
        l.label === 'Review sheet' &&
        at(l.file) ===
          'source/reading/man/review.sheets/x.1.ex.01.man.review.sheet.pdf',
    ),
  );
  assert.deepEqual(
    [exam.links.map(l => at(l.file)), c.links.map(l => at(l.file))],
    [
      [
        'source/study.guides/lec/exam.01/professor/x.1.exam.01.professor.study.guide.pdf',
      ],
      [
        'source/syllabus/lec/x.1.lecture.syllabus.pdf',
        'product/maps/x.1.course.map.html',
      ],
    ],
  );
  assert.deepEqual(
    c.links.map(l => [l.side, l.short]),
    [
      ['lec', 'Syllabus'],
      [undefined, undefined],
    ],
    "a syllabus goes with its side's view",
  );
  const w = sure(sure(one.items[4]).file);
  assert.ok(fs.existsSync(answersPdf(w)) && fs.existsSync(slidesPdf(w)));
  assert.deepEqual(answers(d, w), {pages: [1], slides: [2], old: false});
  put(
    path.join(
      r,
      'agent/lec/ch.01/wkshts/extracurricular.dr.a/x.1.ch.01.extracurricular.dr.a.part.01.wksht.answers.pdf.sha256',
    ),
    'CC  a',
  );
  assert.deepEqual(
    answers(d, w).pages,
    [],
    'built again since: its times are old',
  );
});

/** The list for the tablet and phone, as far as what's asked of it here. */
const listed = (file: string) =>
  readOwn<{courses: Array<{code: string}>}>(fs.readFileSync(file, 'utf8'));

void test("on the tablet, a book's wksht turns to the page that goes with where its section starts, and stays where it is for a section it leaves out", t => {
  const d = folder(t);
  const agent = path.join(course(d), 'agent/lec/ch.01/wkshts/big');
  const wksht = 'x.1.ch.01.big.wksht';
  put(path.join(agent, `${wksht}.answers.pdf.sha256`), 'CC  c');
  const turn = (pages: unknown[]) => {
    put(path.join(agent, `${wksht}.pdf.times.json`), {built: 'CC', pages});
    const progress = new Progress(path.join(d, 'progress'), 'pc');
    const its = view(d, scan(d), progress, true);
    const reading = its.courses[0]?.groups[0]?.units[0]?.items[0];
    return reading && 'turn' in reading ? reading.turn : undefined;
  };
  const before = {page: 1, section: '0', at: [1, 2]};
  assert.equal(turn([before, {page: 4, section: '1', at: [3, 5]}]), 4);
  assert.equal(turn([before, {page: 4, section: '2', at: [3, 5]}]), 0);
});

void test("the tablet's list can be made on its own, and says whether anything in it changed", t => {
  const d = folder(t);
  course(d);
  const make = () => {
    const made = spawnSync(
      process.execPath,
      [path.join(where.PANE, 'apps/windows/snapshot.ts')],
      {encoding: 'utf8', env: {...process.env, STUDY_PANE_COURSES: d}},
    );
    assert.equal(made.status, 0, made.stderr);
    return made.stdout.trim();
  };
  assert.equal(make(), "The tablet's list: updated.");
  const file = path.join(d, 'study.pane/cloud.sync/tablet/snapshot.json');
  assert.deepEqual(
    listed(file).courses.map(c => c.code),
    ['x.1'],
  );
  assert.equal(make(), "The tablet's list: nothing in it changed.");
});

void test("the tablet's list is written also while something holds the one that's there, and nothing half made is left", t => {
  const d = folder(t);
  course(d);
  const file = path.join(d, 'tablet', 'snapshot.json');
  const progress = new Progress(path.join(d, 'progress'), 'pc');
  put(file, 'an older one');
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('held'), {code: 'EPERM'});
  });
  assert.equal(write(d, file, progress), true);
  assert.deepEqual(
    listed(file).courses.map(c => c.code),
    ['x.1'],
  );
  assert.deepEqual(
    fs.readdirSync(path.dirname(file)).filter(f => f.endsWith('.tmp')),
    [],
  );
});
