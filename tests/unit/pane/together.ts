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

void test('a line you type in stays, whatever the other one did to it', () => {
  const [a = '', b = ''] = ['alpha', 'beta'].map(x => line(x));
  const stays = {stays: 0};
  assert.deepEqual(both([a, b], [a, b], [line('alpha on'), b], stays), [
    a,
    line('on'),
    b,
  ]);
  assert.deepEqual(both([a, b], [a, b], [b], stays), [a, b]);
  assert.deepEqual(both([a, b], [a, b], [b]), [b], 'without it, it goes');
});

void test("nothing goes that the other one hadn't seen", () => {
  const [a = '', b = '', c = ''] = ['alpha', 'beta', 'gamma'].map(x => line(x));
  assert.deepEqual(both([a, b], [a, b], [a, c], {knew: false}), [a, b, c]);
  assert.deepEqual(both([a, b], [a, b], [c], {knew: false}), [a, b, c]);
  assert.deepEqual(both([a, b], [a, b], [], {knew: false}), [a, b]);
});

void test('words that only went to another line there are where they are here', () => {
  const [a = '', b = '', c = ''] = ['alpha', 'beta', 'gamma'].map(x => line(x));
  // all of a line
  assert.deepEqual(
    both([a, b, c], [a, b, line('gamma one')], [line('beta two'), c, a]),
    [a, line('beta two'), line('gamma one')],
  );
  // a part of one, as when both were typed on twice
  const two = line('alpha two');
  assert.deepEqual(
    both(
      [two, b],
      [line('alpha two more'), b],
      [line('alpha one'), b, line('two')],
    ),
    [line('alpha two more'), line('one'), b],
  );
  // and onto a line that was there already
  assert.deepEqual(
    both(
      [two, c],
      [line('alpha two more'), c],
      [line('alpha one'), line('two gamma')],
    ),
    [line('alpha two more'), c, line('one')],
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

void test('with any two that were typed at once, each word is there once', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    let now = seed;
    const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
    const words: string[] = [];
    const typed = (from: readonly string[], who: string) => {
      const out = [...from];
      for (let n = any(4); n > 0; n--) {
        const word = `${who}${words.length}.`;
        const at = any(out.length + 1);
        words.push(word);
        const its = out[at];
        if (any(2) || its === undefined) out.splice(at, 0, line(word));
        else out[at] = its.replace('</div>', ` ${word}</div>`);
      }
      return out;
    };
    const base = Array.from({length: any(6)}, (_, n) => {
      words.push(`w${n}.`);
      return line(`w${n}.`);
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
