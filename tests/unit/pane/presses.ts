// What one press of a global hotkey is (apps/windows/presses.ts). The times are
// what Windows' clock would say, in ms.
import test from 'node:test';
import {
  ACTIONS,
  GLOBAL,
  accelerator,
  canBeGlobal,
  keyName,
} from '../../../apps/shared/rules/keys.ts';
import {Presses, REPEATS, forWindows} from '../../../apps/windows/presses.ts';
import type {Said} from '../../../apps/windows/presses.ts';
import {assert} from '../../helpers/unit.kit.ts';

/** Presses, and what they said so far: down play, again back, up play 120. */
const heard = () => {
  const said: string[] = [];
  const its = new Presses((s: Said) => {
    said.push(`${s.is} ${s.action}${s.is === 'up' ? ` ${s.ms}` : ''}`);
  });
  return {its, said};
};
/** Look at a key every 5 ms, as the process does. */
const look = (
  its: Presses,
  action: string,
  isDown: boolean,
  from: number,
  to: number,
) => {
  for (let now = from; now <= to; now += 5) its.looked(action, isDown, now);
};

void test('a press counts when it goes down, and once, however long it is held', () => {
  const {its, said} = heard();
  its.struck('play', 1000);
  assert.deepEqual(said, ['down play'], 'at once, and not when it is let go');
  look(its, 'play', true, 1000, 3500);
  assert.deepEqual(its.held, ['play']);
  its.looked('play', false, 3505);
  assert.deepEqual(said, ['down play', 'up play 2505']);
  assert.deepEqual(its.held, [], 'and its key is not looked at anymore');
  its.looked('play', false, 3510);
  assert.equal(said.length, 2, 'it is over once');
});

void test('a press that Windows says again while its key is held is the same one', () => {
  const {its, said} = heard();
  its.struck('play', 0);
  look(its, 'play', true, 0, 500);
  for (let at = 500; at < 1100; at += 30) {
    its.struck('play', at);
    look(its, 'play', true, at, at + 25);
  }
  its.looked('play', false, 1105);
  assert.deepEqual(said, ['down play', 'up play 1105']);
  // also when the looks are late: what's said that often is a key that repeats
  its.struck('play', 2000);
  for (let at = 2030; at < 2300; at += 30) its.struck('play', at);
  its.looked('play', true, 2300);
  its.looked('play', false, 2310);
  assert.deepEqual(said.slice(2), ['down play', 'up play 310']);
});

void test('two quick presses are two', () => {
  const {its, said} = heard();
  its.struck('play', 0);
  its.looked('play', true, 5);
  its.looked('play', false, 60);
  its.struck('play', 90);
  its.looked('play', true, 95);
  // let go and pressed again between two looks
  its.struck('play', 140);
  its.looked('play', true, 145);
  its.looked('play', false, 200);
  assert.deepEqual(said, [
    'down play',
    'up play 60',
    'down play',
    'up play 50',
    'down play',
    'up play 60',
  ]);
});

void test('back and ahead go on while they are held, and are one press', () => {
  for (const action of ['back', 'ahead']) {
    assert.ok(REPEATS.has(action));
    const {its, said} = heard();
    its.struck(action, 0);
    look(its, action, true, 0, 495);
    for (const at of [500, 530, 560]) {
      its.struck(action, at);
      its.looked(action, true, at);
    }
    its.looked(action, false, 600);
    assert.deepEqual(said, [
      `down ${action}`,
      `again ${action}`,
      `again ${action}`,
      `again ${action}`,
      `up ${action} 600`,
    ]);
  }
});

void test('two that are down at the same time are two presses', () => {
  const {its, said} = heard();
  its.struck('play', 0);
  its.looked('play', true, 5);
  its.struck('slower', 100);
  assert.deepEqual(its.held, ['play', 'slower']);
  its.looked('slower', true, 105);
  its.looked('slower', false, 150);
  its.looked('play', false, 300);
  assert.deepEqual(said, [
    'down play',
    'down slower',
    'up slower 50',
    'up play 300',
  ]);
});

void test('when Windows never shows the key down, it is let go of soon, and its length is not known', () => {
  const {its, said} = heard();
  its.struck('play', 0);
  its.looked('play', false, 0);
  its.looked('play', false, 15);
  assert.deepEqual(said, ['down play'], 'it can be said a moment later');
  its.looked('play', false, 30);
  assert.deepEqual(said, ['down play', 'up play null']);
  assert.deepEqual(its.held, [], 'and nothing waits for it');
  its.struck('play', 400);
  assert.equal(said.at(-1), 'down play', 'the next one counts');
  // shown down only at the second look
  its.looked('play', false, 400);
  its.looked('play', true, 405);
  its.looked('play', false, 460);
  assert.equal(said.at(-1), 'up play 60');
});

void test('a key that Windows never calls up is let go of after 10 s', () => {
  const {its, said} = heard();
  its.struck('play', 0);
  look(its, 'play', true, 0, 9995);
  assert.deepEqual(its.held, ['play']);
  its.looked('play', true, 10_000);
  assert.deepEqual(said, ['down play', 'up play 10000']);
  // one that repeats shows by that that it's still held
  its.struck('back', 0);
  for (let at = 500; at <= 20_000; at += 500) {
    its.struck('back', at);
    its.looked('back', true, at);
  }
  assert.deepEqual(its.held, ['back']);
});

void test("the time is right when Windows' clock starts over, and is never below nothing", () => {
  const {its, said} = heard();
  its.struck('play', 0xff_ff_ff_00);
  its.looked('play', true, 0xff_ff_ff_10);
  its.looked('play', false, 0x10);
  assert.equal(said.at(-1), 'up play 272');
  its.struck('play', 1000);
  its.looked('play', true, 999);
  its.looked('play', false, 999);
  assert.equal(said.at(-1), 'up play 0');
});

void test("a key gets Windows' own number, and one for what is held with it", () => {
  const all: Array<[string, number, number]> = [
    ['Ctrl+Alt+Shift+F20', 0x83, 7],
    ['F1', 0x70, 0],
    ['Shift+F24', 0x87, 4],
    ['Ctrl+K', 0x4b, 2],
    ['Alt+1', 0x31, 1],
    ['Ctrl+Shift+,', 0xbc, 6],
    ['Ctrl+Space', 0x20, 2],
    ['MediaPlayPause', 0xb3, 0],
  ];
  for (const [key, number, held] of all) {
    assert.deepEqual(forWindows(key), {number, held}, key);
  }
  for (const key of ['Ctrl+Nothing', 'F25', 'F0', 'Meta+A', '', 'Ctrl+É']) {
    assert.equal(forWindows(key), null, key);
  }
});

void test('every key that Settings takes for a global hotkey, and a US keyboard has, is one for Windows', () => {
  const signs =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`-=[]\\;\',./~!@#$%^&*()_+{}|:"<>?';
  const keys = [
    ...signs.split(''),
    ...Array.from({length: 24}, (_, n) => `F${n + 1}`),
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    ' ',
    'Insert',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    'Delete',
    'Backspace',
  ];
  for (const key of keys) {
    const name = keyName({key, ctrlKey: true});
    assert.ok(name && canBeGlobal(name), key);
    assert.ok(forWindows(accelerator(name)), name);
  }
  for (const key of ['PlayPause', 'Stop', 'TrackNext', 'TrackPrevious']) {
    assert.ok(forWindows(accelerator(`Media${key}`)), key);
  }
});

void test('the ones that repeat are actions that can be a global hotkey', () => {
  for (const action of REPEATS) {
    assert.ok(
      ACTIONS.some(([a]) => a === GLOBAL + action),
      action,
    );
  }
});
