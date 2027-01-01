// What one press of a global hotkey is, how long it was, and which ones repeat.
// Only rules: what asks Windows is in hotkeys.process.ts, and what keeps that
// running in hotkeys.ts.

/** A hotkey: what it does, such as play, and its key as Electron names it. */
export type Hotkey = readonly [action: string, key: string];
/** What's said of a press. */
export type Said =
  // it went down. It acts now
  | {readonly is: 'down'; readonly action: string}
  // it's held, and this one repeats
  | {readonly is: 'again'; readonly action: string}
  // it's over, so many ms after it went down. null: Windows didn't say
  | {readonly is: 'up'; readonly action: string; readonly ms: number | null};

/** The ones that go on for as long as they're held. */
export const REPEATS: ReadonlySet<string> = new Set(['back', 'ahead']);
/**
 * While a program run as administrator is in front, Windows says of every key
 * that it's up. So one that was never seen down counts as let go after this
 * many ms, and how long it was isn't known.
 */
const UNSEEN = 30;
/**
 * Windows is asked to say a press once (MOD_NOREPEAT), but it forgets that
 * whenever any program takes a hotkey or gives one back, and says it again for
 * as long as the key is held. So one that's said again this many ms after its key
 * was down, or sooner, is the same press. Nobody lets go and presses again that
 * fast without a look in between that sees the key up.
 */
const SAME = 40;
/** And one that Windows never calls up is let go of after this many ms. */
const LONGEST = 10_000;

/** The ms from one time to another. Windows' clock starts over after 49 days. */
const between = (from: number, to: number) => {
  const ms = (to - from) >>> 0;
  return ms > 0x7f_ff_ff_ff ? 0 : ms; // it was just before, and not 49 days ago
};

/** The presses that go on, by what Windows says. Every time is by its clock. */
export class Presses {
  readonly #held = new Map<
    string,
    // last: when its key was down for sure. said: when Windows last said it
    {readonly at: number; last: number; said: number; seen: boolean}
  >();
  readonly #say: (said: Said) => void;
  constructor(say: (said: Said) => void) {
    this.#say = say;
  }

  /** The ones that are down: only their keys are looked at. */
  get held() {
    return [...this.#held.keys()];
  }

  /** Windows said that this one was pressed. */
  struck(action: string, at: number) {
    const its = this.#held.get(action);
    if (its && REPEATS.has(action)) {
      its.last = at;
      its.said = at;
      this.#say({is: 'again', action});
      return;
    }
    if (its && between(its.last, at) <= SAME) {
      its.last = at;
      return;
    }
    // it was let go meanwhile, and no look came in between
    if (its) this.#over(action, at);
    this.#held.set(action, {at, last: at, said: at, seen: false});
    this.#say({is: 'down', action});
  }

  /** What Windows said of its key just now. */
  looked(action: string, isDown: boolean, now: number) {
    const its = this.#held.get(action);
    if (!its) return;
    if (isDown) {
      its.seen = true;
      its.last = now;
    }
    const waits = isDown
      ? between(its.said, now) < LONGEST
      : !its.seen && between(its.at, now) < UNSEEN;
    if (!waits) this.#over(action, now);
  }

  #over(action: string, now: number) {
    const its = this.#held.get(action);
    if (!its) return;
    this.#held.delete(action);
    this.#say({
      is: 'up',
      action,
      ms: its.seen ? between(its.at, now) : null,
    });
  }
}

const HELD_WITH: Readonly<Record<string, number>> = {
  Alt: 1,
  Ctrl: 2,
  Shift: 4,
};
/** Windows' own numbers of the keys that have a name. */
const NAMED: Readonly<Record<string, number>> = {
  Backspace: 0x08,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  Left: 0x25,
  Up: 0x26,
  Right: 0x27,
  Down: 0x28,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  ScrollLock: 0x91,
  MediaNextTrack: 0xb0,
  MediaPreviousTrack: 0xb1,
  MediaStop: 0xb2,
  MediaPlayPause: 0xb3,
  // where they are on a US keyboard, as Electron has them
  ';': 0xba,
  '=': 0xbb,
  ',': 0xbc,
  '-': 0xbd,
  '.': 0xbe,
  '/': 0xbf,
  '`': 0xc0,
  '[': 0xdb,
  '\\': 0xdc,
  ']': 0xdd,
  "'": 0xde,
};
/**
 * A key as Windows wants it: its number, and a number for what's held with it.
 * null: it can't be a hotkey.
 */
export function forWindows(key: string) {
  const all = key.split('+');
  const own = all.pop() ?? '';
  let held = 0;
  for (const k of all) {
    const its = HELD_WITH[k];
    if (!its) return null;
    held |= its;
  }
  const f = Number(/^F(\d{1,2})$/.exec(own)?.[1]);
  const number = /^[0-9A-Z]$/.test(own)
    ? own.codePointAt(0)
    : f >= 1 && f <= 24
      ? 0x6f + f
      : NAMED[own];
  return number ? {number, held} : null;
}
