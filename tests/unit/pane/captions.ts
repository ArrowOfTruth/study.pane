// A vid's captions, made from the time of each word (apps/windows/captions.ts).
import test from 'node:test';
import type {Caption} from '../../../apps/shared/page/pane.ts';
import type {FoundItem} from '../../../apps/shared/rules/list.ts';
import * as rules from '../../../apps/shared/rules/rules.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {captions, name, write} from '../../../apps/windows/captions.ts';
import {scan} from '../../../apps/windows/courses.ts';
import {HOME, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

const talk = (text: string, at = 0, each = 0.4) =>
  text
    .split(' ')
    .map((w, n) => {
      const t = at + n * each;
      return `${Math.floor(t / 3600)}:${String(Math.floor((t / 60) % 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')} ${w}`;
    })
    .join('\n');

void test('a sentence is a caption, a long one is parted near a comma, and a pause ends one', () => {
  const got = captions(
    `# Word times\n\nOne line per word.\n\n${talk('The flyer holds the reel all day. Dr. Lark says so.')}\n${talk('After that pause', 20)}\n`,
  );
  assert.deepEqual(
    got.map(c => c[2]),
    [
      'The flyer holds the reel all day.',
      'Dr. Lark says so.',
      'After that pause',
    ],
  );
  // the last word, and 1.5 seconds
  assert.equal(
    sure(got[1])[1],
    5.5,
    'it goes away when nothing is said for a while',
  );
  assert.equal(
    sure(got[0])[1],
    sure(got[1])[0],
    'and stays until the next one otherwise',
  );
  const long = captions(
    talk(
      'When the wind is strong enough to lift the paper and the spars, the flyer lets the line run out slowly until the kite is above the trees.',
    ),
  ).map(c => c[2]);
  assert.ok(
    long.length === 2 &&
      long.every(x => x.length <= 80) &&
      sure(long[0]).endsWith('spars,'),
    long.join(' | '),
  );
  assert.equal(
    sure(
      captions(
        talk('gluing ? the paper').replace(' gluing\n', ' gluing ?\n'),
      )[0],
    )[2].includes('gluing'),
    true,
  );
  assert.deepEqual(captions('nothing here'), []);
});

void test('every made transcript gives captions in order, two lines at most, with paragraphs to read', () => {
  let n = 0;
  for (const i of scan(sure(HOME, 'the courses'))
    .courses.flatMap(c => c.groups)
    .flatMap(g => g.units)
    .flatMap(u => u.items)
    .filter(
      (x): x is Extract<FoundItem, {type: 'vid'}> =>
        x.type === 'vid' && !!x.words,
    )) {
    const words = sure(i.words);
    const all = captions(fs.readFileSync(words, 'utf8'));
    n++;
    assert.ok(all.length > 3 && sure(all[0])[3], words);
    for (const [k, [from, to, text]] of all.entries()) {
      assert.ok(
        to > from &&
          text.length <= 90 &&
          (!k ||
            (from >= sure(all[k - 1])[0] &&
              sure(all[k - 1])[1] <= from + 0.01)),
        `${path.basename(words)}: ${from} ${text}`,
      );
    }
  }
  assert.ok(n, 'none has word times');
});

void test('the tablet gets one file for each vid, written again only when its words change', async t => {
  const d = folder(t);
  const from = path.join(d, 'kite.101.ch.18.moss.transcript.words.md');
  const out = path.join(d, 'captions');
  const to = path.join(out, name(from));
  fs.writeFileSync(from, talk('The bridle sets the angle.'));
  await write([from], out);
  const one = readOwn<{format: number; captions: Caption[]}>(
    fs.readFileSync(to, 'utf8'),
  );
  const when = fs.statSync(to).mtimeMs;
  assert.deepEqual(
    [one.format, sure(one.captions[0])[2], path.basename(to)],
    [1, 'The bridle sets the angle.', 'kite.101.ch.18.moss.json'],
  );
  await write([from, path.join(d, 'gone.transcript.words.md')], out);
  assert.equal(fs.statSync(to).mtimeMs, when);
  fs.writeFileSync(from, talk('The tail does the rest of it.'));
  fs.utimesSync(from, new Date(), new Date(Date.now() + 5000));
  await write([from], out);
  assert.match(fs.readFileSync(to, 'utf8'), /The tail/);
});

void test('the Android app has the same sizes', () => {
  const kotlin = fs.readFileSync(
    path.join(
      import.meta.dirname,
      '../../../apps/android/kotlin/study/pane/app/Said.kt',
    ),
    'utf8',
  );
  const of = (w: string) =>
    sure(
      sure(
        new RegExp(
          `${w}[^=]*= \\w+ArrayOf\\(([^)]+)\\)|${w}[^=]*= arrayOf\\(([^)]+)\\)`,
        ).exec(kotlin),
      )
        .slice(1)
        .find(Boolean),
    )
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
  assert.deepEqual(
    of('NAMES').map((x): unknown => JSON.parse(x)),
    rules.CAPTIONS.map(x => x[1]),
  );
  assert.deepEqual(
    of('SIZES').map(x => Number(x.replace(/[^\d.]+$/, ''))),
    rules.CAPTIONS.map(x => x[2]),
  );
});
