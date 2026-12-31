// what counts as a damaged file: nothing in it, or only zeros. A good one, or
// one that's only cut off, never does
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {damage, isDamaged} from '../../../apps/shared/rules/damaged.ts';

void test('a file with nothing in it but zeros, spaces, and empty lines is damaged', () => {
  for (const text of [
    '',
    '\0',
    '\0'.repeat(5000),
    ' \r\n\t\n',
    '\uFEFF',
    '\n\0 ',
  ]) {
    assert.equal(isDamaged(text), true, JSON.stringify(text.slice(0, 9)));
  }
});

void test('one that says anything at all is not', () => {
  for (const text of [
    '<',
    '0',
    '<!doctype html><html><bo',
    '\0\0<p>Hi',
    '\u200B',
  ]) {
    assert.equal(isDamaged(text), false, JSON.stringify(text));
  }
});

void test('it says what is damaged, and nothing of a good one', () => {
  assert.deepEqual(damage('\0\0', 'study guide'), {
    wrong: "This study guide can't be read.",
    damaged: true,
  });
  assert.equal(damage('<p>Hi</p>', 'study guide'), null);
});
