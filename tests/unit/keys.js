// The keys you can change (shared/page/keys.js).
'use strict';
const test = require('node:test'), { assert, key } = require('../runners/unit.kit.js');

test('X twice closes the pane: two presses close together, and nothing between them', () => {
  const { pressedTwice, defaults, readKeys, actionOf } = require('../../shared/page/keys.js');
  const second = pressedTwice();
  assert.deepEqual(['X', 'X', 'X', 'K', 'X', 'X'].map((k, n) => second(k, 1000 + n * 100)), [null, 'X X', null, null, null, 'X X'], 'a third press starts over');
  assert.equal(second('X', 9000), null);
  assert.equal(second('X', 9700), null, 'too slow');
  assert.equal(second(null, 9750), null);
  assert.deepEqual([defaults().quit, readKeys(defaults().quit), actionOf(defaults(), 'X')], [['X X'], 'X twice', 'captions']);
});

test('your own keys last when the actions change', () => {
  const { clean, defaults, actionOf, cardOf, readKeys, GROUPS, ACTIONS, claim } = require('../../shared/page/keys.js');
  assert.deepEqual(clean(null), defaults());
  const old = { ...defaults(), full: ['X'], pdfFull: ['F9'] };
  assert.deepEqual(clean(old).full, ['X', 'F9'], 'the two full screen actions from before are one now');
  assert.equal(clean(old).pdfFull, undefined);
  const mine = { play: ['U'], full: ['F'], pdfFull: ['F11'] }; // U was free before there was an Unblur
  assert.deepEqual(clean(mine).play, ['U']);
  assert.deepEqual(clean(mine).clear, [], 'a new action never takes a key you chose');
  assert.deepEqual(clean({ ...defaults(), over: ['F'], full: ['F'] }).over, [], 'no key twice');
  assert.equal(actionOf(defaults(), 'F11'), 'full');
  // the flashcards' own keys: Space and the arrows are a vid's too, and no other key is used twice
  assert.deepEqual([actionOf(defaults(), 'Space'), cardOf(defaults(), 'Space'), cardOf(defaults(), '3'), actionOf(defaults(), '3'), cardOf(defaults(), 'K'), cardOf(defaults(), null)], ['play', 'show', '3', null, null, null]);
  const all = ACTIONS.flatMap(([a, , ks]) => ks.map(k => claim(a, k)));
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(clean({ ...defaults(), play: ['1'], 'card.1': ['1', 'F9'] })['card.1'], ['F9']);
  assert.equal(readKeys(defaults().play), 'Space or K');
  assert.deepEqual(GROUPS.map(g => g[0]), ['General', 'Vids', 'Answers and slides', 'Flashcards']);
});
