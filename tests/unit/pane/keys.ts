// The keys you can change (apps/shared/rules/keys.ts).
import test from 'node:test';
import {
  ACTIONS,
  GLOBAL,
  GROUPS,
  actionOf,
  cardOf,
  claim,
  clean,
  defaults,
  pairs,
  readKeys,
  shown,
  single,
  slots,
} from '../../../apps/shared/rules/keys.ts';
import type {Did} from '../../../apps/shared/rules/keys.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {assert} from '../../helpers/unit.kit.ts';

const any = () => true;
/** What a press did, when it's waiting for the second letter. */
const waits = (did: Did | null) =>
  sure(did && 'next' in did ? did : null, 'a first letter');
/** And when the two letters were nothing. */
const lost = (did: Did | null) =>
  sure(did && 'lost' in did ? did : null, 'two letters that are nothing');

void test('two letters, one after the other: the first says what can follow, and the second does it', () => {
  const two = pairs();
  const keys = defaults();
  const {first, next} = waits(two.press(keys, 'F', any));
  assert.deepEqual(
    [first, next.map(([k, a]) => k + a).toSorted()],
    ['F', ['Bbar', 'Fcards', 'Ofolds', 'Pbig', 'Sfull']],
  );
  assert.deepEqual(two.press(keys, 'S', any), {a: 'full'});
  assert.equal(two.first, null, 'and then it starts over');
  two.press(keys, 'X', any);
  assert.deepEqual(
    two.press(keys, 'X', any),
    {a: 'quit'},
    'the same letter twice is a pair like any other, with no hurry',
  );
});

void test('two letters that are nothing do nothing, and neither does what does nothing here', () => {
  const two = pairs();
  const keys = defaults();
  two.press(keys, 'F', any);
  assert.deepEqual(
    two.press(keys, 'Z', any),
    {lost: true},
    'and Z begins nothing then',
  );
  assert.deepEqual(
    [
      two.press(keys, 'Q', any),
      two.press(keys, 'F11', any),
      two.press(keys, 'Space', any),
      two.press(keys, null, any),
      two.stop(),
    ],
    [null, null, null, null, false],
  );
  two.press(keys, 'F', any);
  assert.deepEqual(two.press(keys, null, any), {lost: true}, 'Esc has no name');
  two.press(keys, 'F', any);
  assert.deepEqual([two.stop(), two.first], [true, null]);
  assert.deepEqual(
    waits(two.press(keys, 'V', a => a === 'captions')).next,
    [['C', 'captions']],
    'only what works where you are',
  );
  assert.equal(lost(two.press(keys, 'Q', any)).lost, true);
  assert.equal(
    pairs().press(
      keys,
      'V',
      a =>
        a !== 'captions' && !['words', 'over', 'clear', 'slides'].includes(a),
    ),
    null,
  );
});

void test('a letter you chose by itself still works, and then begins no pair', () => {
  const keys = clean({...defaults(), play: ['V']});
  assert.equal(pairs().press(keys, 'V', any), null);
  assert.equal(actionOf(keys, 'V'), 'play');
});

void test('at first every letter is one of two, and no key is there twice', () => {
  const all = ACTIONS.flatMap(([a, , ks]) => ks.map(k => claim(a, k)));
  assert.equal(new Set(all).size, all.length);
  for (const [a, , ks] of ACTIONS) {
    for (const k of ks) {
      assert.ok(/^[A-Z] [A-Z]$/.test(k) || single(k), `${a}: ${k}`);
    }
  }
  for (const [, , ...its] of GROUPS) {
    for (const [a, , ks] of its) {
      const [one = ''] = ks;
      if (one.includes(' ')) {
        assert.ok(
          !ACTIONS.some(([, , y]) => y.includes(sure(one.split(' ')[0]))),
          `${a}: its first letter is also a key`,
        );
      }
    }
  }
  assert.deepEqual(
    ['A', 'Shift+A', 'Ctrl+A', 'F11', 'Space', '<', '1'].map(x => single(x)),
    [false, false, true, true, true, true, true],
  );
  assert.deepEqual(
    ACTIONS.filter(([a]) => a.startsWith(GLOBAL)).flatMap(([a, , ks]) => [
      slots(a),
      ...ks,
    ]),
    Array.from({length: 12}, () => 1),
    'the 12 global ones are empty',
  );
});

void test('they read as you press them', () => {
  assert.deepEqual(
    [
      readKeys(sure(defaults()['full'])),
      shown('X X'),
      shown('ArrowLeft'),
      shown('Ctrl+A'),
    ],
    ['FS or F11', 'XX', 'Left arrow', 'Ctrl+A'],
  );
});

void test("keys saved before there were two letters: yours stay, and the rest become today's", () => {
  const saved = {
    full: ['F', 'F11'],
    map: ['M'],
    cal: ['C'],
    over: ['Q'],
    play: ['Space', 'K'],
    quit: ['X X'],
    'global.play': ['Ctrl+Alt+P'],
  };
  const k = clean(saved);
  assert.deepEqual(
    [
      k['full'],
      k['cal'],
      k['over'],
      k['play'],
      k['quit'],
      k['global.play'],
      k['map'],
    ],
    [
      ['F S', 'F11'],
      ['K K'],
      ['Q'],
      ['Space'],
      ['X X'],
      ['Ctrl+Alt+P'],
      undefined,
    ],
  );
  assert.deepEqual(clean(k), k, 'and once saved again, they stay so');
});

void test('your own keys last when the actions change', () => {
  assert.deepEqual(clean(null), defaults());
  const old = {...defaults(), full: ['X'], pdfFull: ['F9']};
  assert.deepEqual(
    clean(old)['full'],
    ['X', 'F9'],
    'the two full screen actions from before are one now',
  );
  assert.equal(clean(old)['pdfFull'], undefined);
  assert.deepEqual(
    [clean({play: ['V U']})['play'], clean({play: ['V U']})['clear']],
    [['V U'], []],
    'a new action never takes a key you chose',
  );
  assert.deepEqual(
    clean({...defaults(), over: ['F S'], full: ['F S']})['over'],
    [],
    'no key twice',
  );
  assert.equal(actionOf(defaults(), 'F11'), 'full');
  // the flashcards' own keys: Space and the arrows are a vid's too, and no
  // other key is used twice
  assert.deepEqual(
    [
      actionOf(defaults(), 'Space'),
      cardOf(defaults(), 'Space'),
      cardOf(defaults(), '3'),
      actionOf(defaults(), '3'),
      cardOf(defaults(), 'K'),
      cardOf(defaults(), null),
    ],
    ['play', 'show', '3', null, null, null],
  );
  assert.deepEqual(
    clean({...defaults(), play: ['1'], 'card.1': ['1', 'F9']})['card.1'],
    ['F9'],
  );
});
