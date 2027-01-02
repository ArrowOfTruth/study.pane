// One text from two that were typed on from the same one
// (apps/shared/rules/together.ts).
import test from 'node:test';
import type {How} from '../../../apps/shared/rules/together.ts';
import {added, together} from '../../../apps/shared/rules/together.ts';
import {assert} from '../../helpers/unit.kit.ts';

const line = (x: string) => `<div>${x}</div>`;
const BLANK = line('<br>');
/** The lines of both, as they'd be on the page. */
const both = (
  base: readonly string[],
  here: readonly string[],
  there: readonly string[],
  how: Partial<How> = {},
) =>
  together(base, here, there, {knew: true, ...how}).map(x =>
    typeof x === 'number' ? here[x] : x,
  );

void test('what only one of them changed is there as it was changed', () => {
  const base = ['a', 'b', 'c', 'd', 'e'].map(x => line(x));
  const [a = '', b = '', c = '', d = '', e = ''] = base;
  const x = line('new');
  const ways: Array<readonly [there: string[], why: string]> = [
    [base, 'nothing'],
    [[a, b, x, c, d, e], 'a new line'],
    [[x, a, b, c, d, e], 'one at the top'],
    [[...base, x], 'one at the end'],
    [[a, c, d, e], 'one less'],
    [[a, line('b on'), c, d, e], 'one typed on'],
    [[], 'all gone'],
  ];
  for (const [there, why] of ways) {
    assert.deepEqual(both(base, base, there), there, why);
    assert.deepEqual(both(base, there, base), there, `here: ${why}`);
  }
  // and what each did in another place is all there
  assert.deepEqual(
    both(base, [line('a here'), b, c, d, e], [a, b, c, line('d there'), e, x]),
    [line('a here'), b, c, line('d there'), e, x],
  );
});

void test('a line both typed on stays as it is here, with what the other one added under it', () => {
  const [a = '', b = ''] = ['alpha', 'beta'].map(x => line(x));
  assert.deepEqual(
    both([a, b], [line('alpha one'), b], [line('alpha two'), b]),
    [line('alpha one'), line('two'), b],
  );
  // also when new lines came with it
  assert.deepEqual(
    both([a], [line('alpha one')], [line('alpha two'), line('three')]),
    [line('alpha one'), line('two'), line('three')],
  );
  // something was put within a word, of a line that's long enough to know it by
  assert.deepEqual(
    both(
      [line('alpha bravocharlie')],
      [line('alpha bravocharlie echo')],
      [line('alpha bravo deltacharlie')],
    ),
    [line('alpha bravocharlie echo'), line('delta')],
  );
  assert.deepEqual(both([line('a7c')], [line('a7c x')], [line('a97c')]), [
    line('a7c x'),
    line('a97c'),
  ]);
  // it did more than add: all of its line is there
  assert.deepEqual(both([a], [line('alpha one')], [line('omega')]), [
    line('alpha one'),
    line('omega'),
  ]);
  // it only looks another way there
  assert.deepEqual(both([a], [line('alpha one')], [line('<b>alpha</b>')]), [
    line('alpha one'),
  ]);
  // the same was typed in both
  assert.deepEqual(both([a], [a, b], [a, b]), [a, b]);
  // the first words on an empty page
  assert.deepEqual(both([BLANK], [a], [b]), [a, b]);
});

void test('what was added to a line is in the tags it was in', () => {
  const list = (...x: string[]) =>
    `<ul>${x.map(y => `<li>${y}</li>`).join('')}</ul>`;
  assert.equal(added(list('a'), list('a', 'b')), list('b'));
  assert.equal(added(list('a'), list('b', 'a')), list('b'));
  assert.equal(added(line('a'), line('a <b>c</b>')), line(' <b>c</b>'));
  assert.equal(added(line('a &amp; b'), line('a &amp; &lt; b')), line('&lt; '));
  assert.equal(added(line('ab'), line('a')), null, 'less is no more');
  assert.equal(added(line('ab'), line('cabd')), null, 'in two places');
});

void test('a line that was typed on here stays, whatever the other one did to it', () => {
  const [a, b, on] = [line('alpha'), line('beta'), line('alpha on')];
  for (const there of [[b], [line('<br>'), b], [b, a]]) {
    const all = both([a, b], [on, b], there);
    assert.equal(all.filter(x => x === on).length, 1, all.join(''));
  }
});

void test("nothing goes that the other one hadn't seen", () => {
  const [a = '', b = '', c = ''] = ['alpha', 'beta', 'gamma'].map(x => line(x));
  assert.deepEqual(both([a, b], [a, b], [a, c], {knew: false}), [a, b, c]);
  assert.deepEqual(both([a, b], [a, b], [c], {knew: false}), [a, b, c]);
  assert.deepEqual(both([a, b], [a, b], [], {knew: false}), [a, b]);
});

void test('words that only went to another line there are where they are here', () => {
  const [a = '', b = '', c = ''] = [
    'alphabetical',
    'beta',
    'gammaradiation',
  ].map(x => line(x));
  // all of a line
  assert.deepEqual(
    both(
      [a, b, c],
      [a, b, line('gammaradiation one')],
      [line('beta two'), c, a],
    ),
    [a, line('beta two'), line('gammaradiation one')],
  );
  // a part of one, as when both were typed on twice
  const two = line('alphabetical somethingelse');
  assert.deepEqual(
    both(
      [two, b],
      [line('alphabetical somethingelse more'), b],
      [line('alphabetical one'), b, line('somethingelse')],
    ),
    [line('alphabetical somethingelse more'), line('one'), b],
  );
  // and onto a line that was there already, which only the other one touched
  assert.deepEqual(
    both(
      [two, c],
      [line('alphabetical somethingelse more'), c],
      [line('alphabetical one'), line('somethingelse gammaradiation')],
    ),
    [line('alphabetical somethingelse more'), line('one'), c],
  );
  // what was taken out there is no reason to take it out of what's new
  assert.deepEqual(
    both(
      [line('the kite'), b],
      [line('the kite!'), b],
      [line('see the tide'), b],
    ),
    [line('the kite!'), line('see the tide'), b],
  );
});

void test('words between those of two other lines are found too, whichever is first', () => {
  // the third one went in front of the first, and something was typed after it
  const [first, third] = ['alphabetical', 'gammaradiation'];
  const base = [first, 'two', third].map(x => line(x));
  const there = [line(`${third} ${first} deltawaves`), line('two')];
  assert.deepEqual(both(base, base, there, {knew: false}), there);
});

void test('words that left a line nobody else changed are known on the new line too', () => {
  const [a, b, c] = ['alphabetical', 'betamaximum', 'gammaradiation'];
  const [d, x, y] = ['delta', ' typedhere', ' typedthere'];
  const all = (...these: string[]) => these.map(z => line(z));
  // the third one was typed on here, and put on the first one's line there
  assert.deepEqual(
    both(
      all(`${a} ${b}`, d, c),
      all(`${a} ${b}`, d, `${c}${x}`),
      all(`${a} ${c}${y}`, b, d),
    ),
    all(`${a} ${y}`, b, d, `${c}${x}`),
  );
});

void test('a sentence is never cut, though it has the words of a line that went', () => {
  const ways: Array<
    readonly [base: string[], here: string[], there: string[], want: string[]]
  > = [
    // in the middle of it, at its start, and at its end
    [
      ['heart', 'x'],
      ['heart rate', 'x'],
      ['x', 'the heart pumps blood'],
      ['heart rate', 'x', 'the heart pumps blood'],
    ],
    [
      ['heart', 'x'],
      ['heart rate', 'x'],
      ['x', 'heart pumps blood'],
      ['heart rate', 'x', 'heart pumps blood'],
    ],
    [
      ['heart', 'x'],
      ['heart rate', 'x'],
      ['x', 'see the heart'],
      ['heart rate', 'x', 'see the heart'],
    ],
    // here and there in it
    [
      ['the valve opens'],
      ['the valve opens first'],
      ['when pressure rises the valve slowly opens again'],
      [
        'the valve opens first',
        'when pressure rises the valve slowly opens again',
      ],
    ],
    // the whole line went somewhere else, and its first word is in another one
    [
      ['the heart', 'x'],
      ['the heart!', 'x'],
      ['the kite', 'x', 'the heart'],
      ['the heart!', 'the kite', 'x'],
    ],
    // it wasn't touched here, so it goes, and is where it was put there
    [
      ['a', 'heart', 'b'],
      ['a', 'heart', 'b here'],
      ['a', 'b', 'heart pumps'],
      ['a', 'heart pumps', 'b here'],
    ],
  ];
  for (const [base, here, there, want] of ways) {
    const all = [base, here, there].map(x => x.map(y => line(y)));
    const [b = [], h = [], t = []] = all;
    assert.deepEqual(
      both(b, h, t),
      want.map(x => line(x)),
      there.join(', '),
    );
  }
});

void test('with any two that were typed at once, each word is there once', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    let now = seed;
    const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
    const words: string[] = [];
    const typed = (from: readonly string[], who: string) => {
      const out = [...from];
      for (let n = any(4); n > 0; n--) {
        const word = `${who}${words.length}.longenough.`;
        const at = any(out.length + 1);
        words.push(word);
        const its = out[at];
        if (any(2) || its === undefined) out.splice(at, 0, line(word));
        else out[at] = its.replace('</div>', ` ${word}</div>`);
      }
      return out;
    };
    const base = Array.from({length: any(6)}, (_, n) => {
      words.push(`w${n}.longenough.`);
      return line(`w${n}.longenough.`);
    });
    const [here, there] = [typed(base, 'h'), typed(base, 't')];
    for (const knew of [true, false]) {
      const end = both(base, here, there, {knew}).join('');
      for (const x of words) {
        assert.equal(
          end.split(x).length - 1,
          1,
          `${seed} ${x}: ${end}\n${base.join('')}\n${here.join('')}\n${there.join('')}`,
        );
      }
    }
  }
});
