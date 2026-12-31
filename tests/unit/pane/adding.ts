// Adding files to a course (apps/windows/adding.ts): what each one looks like,
// where it goes and under what name, and that nothing is ever written over.
import test from 'node:test';
import zlib from 'node:zlib';
import type {Added} from '../../../apps/shared/page/pane.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  all,
  choices,
  dayIn,
  guess,
  places,
  put,
  waiting,
  words,
} from '../../../apps/windows/adding.ts';
import type {ToAdd} from '../../../apps/windows/adding.ts';
import {scan} from '../../../apps/windows/courses.ts';
import {HOME, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

const home = sure(HOME, 'the courses');
const {courses} = scan(home);
const TODAY = '2027-01-28';
const kite = courses.find(c => c.code === 'kite.101');
const like = (name: string, text = '') => {
  const g = guess(name, text, courses, TODAY);
  return `${g.what} ${g.where} ${g.sure}`;
};
const unit = (u: string) =>
  sure(
    sure(kite)
      .groups.flatMap(g => g.units)
      .find(x => x.scope === u),
  );

/** A zip with these files, as Word and PowerPoint make them. */
function zip(files: Readonly<Record<string, string>>) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(text));
    const n = Buffer.from(name);
    const head = Buffer.alloc(30);
    const entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, n, data);
    list.push(entry, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

void test('what a file looks like, from its name and its words', () => {
  assert.equal(
    like('KITE 101 Ch 18 slides FINAL v2.pptx'),
    'slides kite.101|lec/ch.18 true',
  );
  assert.equal(
    like(
      'scan_0412.pdf',
      `KITE 101 lab. Handout for Exercise 27: ${unit('ex.27').title}`,
    ),
    'handout kite.101|lab/ex.27 true',
  );
  assert.equal(
    like('KITE101 lark kites chapter 18 (720p).mkv'),
    'vid|dr.lark kite.101|lec/ch.18 true',
  );
  assert.equal(
    like('Syllabus Spring 2027.docx', 'TIDE 102 Tides and Shells'),
    'syllabus tide.102|lec true',
  );
  assert.equal(like('TIDE 102 lab syllabus.pdf'), 'syllabus tide.102|lab true');
  assert.equal(
    like('IMG_2291.jpg'),
    '  false',
    'what nobody can tell is said to be unsure',
  );
  const twice = courses
    .flatMap(c => c.groups.flatMap(g => g.units).map(u => u.scope))
    .find((s, n, a) => s.startsWith('ch.') && a.indexOf(s) !== n);
  assert.ok(twice);
  assert.equal(
    like(`Chapter ${Number(twice.slice(3))}.pptx`),
    'slides  false',
    'more than one course has that chapter',
  );
  assert.match(
    like('KITE 101 ch 18 my outline.pdf'),
    /^notes kite\.101\|lec\/20\d\d-\d\d-\d\d true$/,
  );
  assert.equal(
    like('KITE 101 ch 18 my outline.docx').startsWith('notes'),
    false,
    'only a PDF can be notes',
  );
  const v = sure(unit('ch.18').items.find(i => i.type === 'vid'));
  assert.deepEqual(
    guess(`whatever [${v.id.slice(4)}].mp4`, '', courses, TODAY),
    {
      what: `vid|${v.from}`,
      where: 'kite.101|lec/ch.18',
      stem: v.stem,
      sure: true,
    },
    'a vid that is on the list, by its address',
  );
});

void test('a day in a name', () => {
  for (const [name, day] of [
    ['notes 2027-01-28', '2027-01-28'],
    ['2027.02.03 class', '2027-02-03'],
    ['Jan 28 notes', '2027-01-28'],
    ['notes 1.28', '2027-01-28'],
    ['kites 3', ''],
    ['v1.2.3', ''],
  ] satisfies Array<[string, string]>) {
    assert.equal(dayIn(name, TODAY), day, name);
  }
});

void test('the words of a Word or PowerPoint file, and none of a damaged one', async t => {
  const dir = folder(t);
  const at = (n: string, b: string | Buffer) => {
    fs.writeFileSync(path.join(dir, n), b);
    return path.join(dir, n);
  };
  assert.equal(
    (
      await words(
        at(
          'a.docx',
          zip({
            'x.xml': 'no',
            'word/document.xml':
              '<w:p><w:t>Long</w:t></w:p><w:p><w:t>tails</w:t></w:p>',
          }),
        ),
      )
    )
      .replaceAll(/\s+/g, ' ')
      .trim(),
    'Long tails',
  );
  assert.match(
    await words(
      at('a.pptx', zip({'ppt/slides/slide1.xml': '<a:t>Chapter 18</a:t>'})),
    ),
    /Chapter 18/,
  );
  assert.equal(await words(at('b.docx', Buffer.from('not a zip'))), '');
  assert.equal(
    // oxlint-disable-next-line typescript/require-await -- a reader of PDFs answers with a promise, and this one's fails
    await words(at('c.pdf', 'x'), async () => {
      throw new Error('damaged');
    }),
    '',
  );
});

void test('what a file can be goes by its type, and every place has a course', () => {
  const ids = (f: string) => choices(f, courses).map(x => x.id);
  assert.ok(
    ids('a.mkv').includes('vid|dr.lark') &&
      !ids('a.mkv').includes('slides') &&
      ids('a.mkv').at(-1) === 'claude',
  );
  assert.deepEqual(ids('a.zip'), ['claude']);
  const p = places(courses);
  assert.ok(
    sure(p.unit.find(x => x.course === 'KITE 101')).all.some(
      ([v, l]) => v === 'kite.101|lec/ch.18' && l === 'KITE 101, Ch 18',
    ),
  );
  assert.ok(
    p.class.every(x =>
      x.all.every(([v]) => /^[\w.]+\|(lec|lab)\/\d{4}-\d\d-\d\d$/.test(v)),
    ) &&
      !sure(p.side.find(x => x.course === 'WOOL 130')).all.some(([v]) =>
        v.endsWith('lab'),
      ),
  );
});

void test('a file is copied under the name the pane looks for, never over another, and what gets made from it is written down', async t => {
  const root = folder(t);
  const list = path.join(folder(t), 'added');
  const from = folder(t);
  const mine = (n: string, text: string) => {
    const f = path.join(from, n);
    fs.writeFileSync(f, text);
    return f;
  };
  for (const c of ['kite.101', 'tide.102']) {
    fs.cpSync(path.join(home, c, 'agent'), path.join(root, c, 'agent'), {
      recursive: true,
    });
  }
  const its = scan(root).courses;
  const slides = mine('Ch 18 slides.pptx', 'one');
  const at = 'kite.101|lec/ch.18';
  const add = async (rows: ToAdd[]) => put(root, list, rows, its, 'pc');
  /** What became of the first. */
  const first = (rows: Added[]) => sure(rows[0]);
  /** Where a file went. */
  const placed = (x: Added | undefined) =>
    sure(x?.ok ? x.at : null, 'a place for it');
  let r = first(await add([{id: 1, file: slides, what: 'slides', where: at}]));
  assert.deepEqual(r, {
    id: 1,
    ok: true,
    at: 'kite.101/source/slides/lec/ch.18/professor/kite.101.ch.18.professor.lecture.pptx',
    there: false,
  });
  assert.ok(fs.existsSync(slides), 'the original stays');
  r = first(await add([{id: 1, file: slides, what: 'slides', where: at}]));
  assert.ok(r.ok && r.there, 'the same file again changes nothing');
  r = first(
    await add([
      {id: 2, file: mine('new.pptx', 'two'), what: 'slides', where: at},
    ]),
  );
  assert.match(placed(r), /lecture\.2\.pptx$/);
  assert.equal(
    fs.readFileSync(
      path.join(
        root,
        'kite.101/source/slides/lec/ch.18/professor/kite.101.ch.18.professor.lecture.pptx',
      ),
      'utf8',
    ),
    'one',
  );
  const got = await add([
    {
      id: 3,
      file: mine('scan.pdf', 'h'),
      what: 'handout',
      where: 'kite.101|lab/ex.27',
    },
    {
      id: 4,
      file: mine('Lark long tails 3 (720p).mkv', 'v'),
      what: 'vid|dr.lark',
      where: at,
    },
    {
      id: 5,
      file: mine('my outline.pdf', 'n'),
      what: 'notes',
      where: `kite.101|${sure(
        sure(
          sure(places(its).class.find(x => x.course === 'KITE 101')).all[0],
        )[0].split('|')[1],
      )}`,
    },
    {
      id: 6,
      file: mine('Syllabus.docx', 's'),
      what: 'syllabus',
      where: 'kite.101|lab',
    },
    {id: 7, file: mine('x.jpg', 'j'), what: 'claude', where: ''},
    {id: 8, file: mine('y.mkv', 'j'), what: 'slides', where: at},
    {
      id: 9,
      file: mine('z.pdf', 'z'),
      what: 'slides',
      where: 'kite.101|lec/ch.99',
    },
    {id: 10, file: path.join(from, 'gone.pdf'), what: 'slides', where: at},
  ]);
  assert.deepEqual(
    got.map(x => !!x.ok),
    [true, true, true, true, true, false, false, false],
    JSON.stringify(got),
  );
  assert.match(
    placed(got[1]),
    /^kite\.101\/_untracked\/source\/vids\/lec\/ch\.18\/extracurricular\.dr\.lark\/kite\.101\.ch\.18\.extracurricular\.dr\.lark\.long\.tails\.3\.mkv$/,
  );
  assert.match(
    placed(got[2]),
    /\/product\/notes\/l..\/[\d.]+\/kite\.101\.l..\.[\d.]+\.added\.outline\.notes\.pdf$/,
  );
  const now = sure(scan(root).courses.find(c => c.code === 'kite.101'));
  const u = (s: string) =>
    sure(now.groups.flatMap(g => g.units).find(x => x.scope === s));
  assert.equal(u('ch.18').links.filter(l => l.kind === 'lecture').length, 2);
  assert.ok(
    u('ex.27').links.some(l => l.kind === 'handout') &&
      now.links.some(l => l.kind === 'syllabus' && l.side === 'lab'),
  );
  const lists = fs
    .readdirSync(list)
    .filter(f => f.endsWith('.json'))
    .map(f =>
      readOwn<{files: Array<{file: string; beside?: string}>}>(
        fs.readFileSync(path.join(list, f), 'utf8'),
      ),
    );
  const made = lists.flatMap(l => l.files);
  assert.equal(
    made.length,
    6,
    'one for each that something gets made from: not your own notes, or one that was there',
  );
  assert.ok(
    made.some(
      x =>
        x.beside ===
        'source/slides/lec/ch.18/professor/kite.101.ch.18.professor.lecture.pptx',
    ) &&
      made.some(
        x =>
          x.file.startsWith('files/') && fs.existsSync(path.join(list, x.file)),
      ),
  );
  assert.deepEqual(
    waiting(list),
    [],
    'what is on the list no longer waits to be looked at',
  );
});

void test('what the tablet or phone was given waits, and leaves once it has its place', async t => {
  const root = folder(t);
  const list = path.join(folder(t), 'added');
  const f = path.join(list, 'files/tablet.1/Ch 18.pptx');
  fs.cpSync(
    path.join(home, 'kite.101/agent'),
    path.join(root, 'kite.101/agent'),
    {recursive: true},
  );
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, 'x');
  assert.deepEqual(waiting(list), [f]);
  const [r] = await put(
    root,
    list,
    [{id: 1, file: f, what: 'slides', where: 'kite.101|lec/ch.18'}],
    scan(root).courses,
    'pc',
  );
  assert.ok(
    sure(r).ok && !fs.existsSync(path.dirname(f)) && !waiting(list).length,
  );
});

void test('a folder gives every file in it, but not what a computer makes for itself', t => {
  const d = folder(t);
  fs.mkdirSync(path.join(d, 'in'));
  for (const n of [
    'a.pdf',
    'in/b.pptx',
    'desktop.ini',
    '~$a.docx',
    '.hidden',
  ]) {
    fs.writeFileSync(path.join(d, n), 'x');
  }
  assert.deepEqual(
    all([d]).map(f => path.basename(f)),
    ['a.pdf', 'b.pptx'],
  );
});

void test('a file that only says who made it is taken for their study guide, slides, or handout', () => {
  for (const [name, what] of [
    ['KITE 101 Lark chapter 18 study guide.pdf', 'their.guide|dr.lark'],
    ['KITE 101 Lark chapter 18.pptx', 'their.slides|dr.lark'],
    ['KITE 101 Lark chapter 18 summary.pdf', 'their.handout|dr.lark'],
  ] satisfies Array<[string, string]>) {
    assert.equal(guess(name, '', courses, TODAY).what, what, name);
  }
});

void test('the words are read of a text file, and of a Word file with something after its end', async t => {
  const dir = folder(t);
  const at = (n: string, b: string | Buffer) => {
    fs.writeFileSync(path.join(dir, n), b);
    return path.join(dir, n);
  };
  for (const n of ['a.txt', 'a.md', 'a.url', 'a.csv']) {
    assert.equal(await words(at(n, 'Long tails')), 'Long tails', n);
  }
  const docx = zip({'word/document.xml': '<w:p><w:t>Bridles</w:t></w:p>'});
  const more = Buffer.concat([docx, Buffer.from('a note added after it')]);
  assert.match(await words(at('a.docx', more)), /Bridles/);
});

void test("a saved vid goes by the name its link has, another one isn't put over it, and nobody's files go where the course has none from them", async t => {
  const root = folder(t);
  const from = folder(t);
  fs.cpSync(
    path.join(home, 'kite.101/agent'),
    path.join(root, 'kite.101/agent'),
    {recursive: true},
  );
  const its = scan(root).courses;
  const mine = (n: string, text: string) => {
    fs.writeFileSync(path.join(from, n), text);
    return path.join(from, n);
  };
  const at = 'kite.101|lec/ch.18';
  const add = async (file: string, what = 'vid|dr.lark') =>
    sure(
      (
        await put(
          root,
          path.join(from, 'added'),
          [{id: 1, file, what, where: at, stem: 'its.own.name'}],
          its,
          'pc',
        )
      )[0],
    );
  const one = mine('one.mkv', 'one');
  const first = await add(one);
  assert.match(sure(first.ok ? first.at : null), /\/its\.own\.name\.mkv$/);
  const again = await add(one);
  assert.ok(again.ok && again.there, 'the same one is there already');
  assert.deepEqual(await add(mine('two.mkv', 'two')), {
    id: 1,
    wrong: "There's another saved copy of this vid already.",
  });
  assert.deepEqual(await add(mine('n.pdf', 'n'), 'their.handout|dr.nobody'), {
    id: 1,
    wrong:
      'KITE 101 has nothing from dr nobody yet. Leave it for Claude, who can add them.',
  });
});

void test('a list that is only half here says nothing yet, and placing one waiting file leaves the others', async t => {
  const root = folder(t);
  const list = path.join(folder(t), 'added');
  const waits = path.join(list, 'files/tablet.1');
  fs.cpSync(
    path.join(home, 'kite.101/agent'),
    path.join(root, 'kite.101/agent'),
    {recursive: true},
  );
  fs.mkdirSync(waits, {recursive: true});
  for (const n of ['Ch 18.pptx', 'other.pdf']) {
    fs.writeFileSync(path.join(waits, n), n);
  }
  fs.writeFileSync(path.join(list, 'pc.json'), '{"format": 1, "files": [');
  assert.equal(waiting(list).length, 2);
  const [r] = await put(
    root,
    list,
    [
      {
        id: 1,
        file: path.join(waits, 'Ch 18.pptx'),
        what: 'slides',
        where: 'kite.101|lec/ch.18',
      },
    ],
    scan(root).courses,
    'pc',
  );
  assert.ok(sure(r).ok);
  assert.deepEqual(waiting(list), [path.join(waits, 'other.pdf')]);
});

void test('a file that has gone meanwhile is passed over, and the others are added', t => {
  const d = folder(t);
  const there = path.join(d, 'there.pdf');
  fs.writeFileSync(there, 'x');
  assert.deepEqual(all([path.join(d, 'gone.pdf'), there]), [there]);
});
