// The keys you can change, for main.ts and the pages both. Settings shows them;
// main.ts saves your own.

import {hasFields} from './sure.ts';

// 'global.play' and so on: these work in any program, on the vid used last.
// None has a key until you choose one.
export const GLOBAL = 'global.';
// these work while a flashcard is asked, in study.ts
export const CARD = 'card.';
// Two letters, one after the other, for everything but what you press again and
// again (the user, 2026.12.27). "M M" is M twice, and shows as MM. After the
// first, the window says what can follow (apps/windows/which.ts).
// as Settings shows them: [its name, whether they can be global too, [action,
// what it is, its keys at first, more about it] ...]
type Row = [action: string, name: string, keys: string[], more?: string];
type Group = [name: string, isGlobalToo: boolean, ...rows: Row[]];
/** The keys of every action, by its name. */
export type Keys = Readonly<Record<string, readonly string[]>>;
/** A press: a page's, or one from Electron. */
export type Press = Partial<
  Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> &
    Record<'control' | 'alt' | 'shift' | 'meta', boolean>
>;
/** What a press did: an action, the first of two letters, or nothing. */
export type Did =
  | {readonly a: string}
  | {readonly lost: true}
  | {readonly first: string; readonly next: Array<[string, string]>};
export const GROUPS: Group[] = [
  [
    'Show',
    false,
    ['mapkey', 'Concept map', ['M M']],
    ['guidekey', 'Study guide', ['S S']],
    ['coursekey', 'Course map', ['C C']],
    ['cal', 'Calendar', ['K K']],
    ['cards', 'Flashcards', ['F F']],
    [
      'notes',
      'Notes of this class',
      ['N N'],
      "The class that's on, or was last",
    ],
    ['allnotes', 'All class notes', ['N A'], 'By date'],
    ['syllabus', 'Syllabus', ['Y Y']],
    ['classes', 'Classes', ['G G']],
    [
      'menu',
      'Menu',
      ['T T'],
      'The calendar, the flashcards, and everything else',
    ],
    ['settings', 'Settings', ['O O']],
    ['calview', 'Month or week', ['K V'], 'In the calendar'],
    [
      'calcourse',
      'One course at a time',
      ['K C'],
      'In the calendar, then all of them again',
    ],
    ['marks', 'Highlight in the book', ['H H'], 'Hide it, or show it'],
  ],
  [
    'The pane',
    false,
    ['full', 'Full screen', ['F S', 'F11'], 'In any window'],
    [
      'big',
      'Only the panel',
      ['F P'],
      'What the right half shows, on the whole window',
    ],
    [
      'folds',
      'Fold the parts',
      ['F O'],
      "A chapter's parts, or show them all again",
    ],
    [
      'bar',
      'Bar of a vid or PDF',
      ['F B'],
      'In full screen: show it, or put it away',
    ],
    ['add', 'Add files', ['A F']],
    ['sync', 'Sync', ['R R']],
    ['update', 'Check for update', ['U U'], 'In Settings'],
    ['github', 'Page on GitHub', ['G H'], 'In Settings'],
    ['quit', 'Close the pane', ['X X'], 'With every window'],
  ],
  [
    'In a window of its own',
    false,
    [
      'pop.concept.map',
      'Concept map',
      ['P M'],
      'On any of your screens. Again, in that window, and it goes back beside the chapter',
    ],
    ['pop.study.guide', 'Study guide', ['P S']],
    ['pop.course.map', 'Course map', ['P C']],
    ['pop.calendar', 'Calendar', ['P K']],
    ['pop.cards', 'Flashcards', ['P F']],
    ['pop.class.notes', 'Class notes', ['P N']],
    ['pop.syllabus', 'Syllabus', ['P Y'], 'It always has one'],
  ],
  [
    'Vids and wkshts',
    true,
    ['captions', 'Captions', ['V C'], 'On or off'],
    ['words', 'Transcript', ['V T'], 'Beside the vid'],
    [
      'over',
      'Answers',
      ['V A'],
      'Show or hide them, or unblur them in their own window',
    ],
    ['clear', 'Unblur the answers', ['V U'], 'Or blur them again'],
    ['slides', 'Answers or slides', ['V S']],
  ],
  [
    'While a flashcard shows',
    false,
    [`${CARD}vid`, 'To the vid', ['G V'], 'When it says this'],
    [`${CARD}book`, 'To the book', ['G B']],
    [`${CARD}slide`, 'To the slide', ['G S']],
    [`${CARD}map`, 'To the map', ['G M']],
    [`${CARD}undo`, 'Take the last answer back', ['Z Z']],
  ],
  [
    'One press',
    true,
    ['play', 'Play or pause', ['Space']],
    ['back', '10 seconds back', ['ArrowLeft']],
    ['ahead', '10 seconds ahead', ['ArrowRight']],
    ['slower', 'Slower', ['<']],
    ['faster', 'Faster', ['>']],
    ['smaller', 'Smaller captions', ['-']],
    ['larger', 'Larger captions', ['+', '=']],
    [`${CARD}1`, 'Again, or the first choice', ['1']],
    [`${CARD}2`, 'Hard, or the second choice', ['2']],
    [`${CARD}3`, 'Good, or the third choice', ['3']],
    [`${CARD}4`, 'Easy, or the fourth choice', ['4']],
    [
      `${CARD}show`,
      'Show the answer, then the button that stands out',
      ['Space'],
    ],
    [`${CARD}before`, 'The one before', ['ArrowLeft']],
    [`${CARD}after`, 'The next one', ['ArrowRight']],
  ],
];
// Until 2026.12.27 most were one letter. Saved keys still like these weren't
// chosen by you, so they become today's.
const BEFORE: Readonly<Record<string, string>> = {
  full: 'F,F11',
  bar: 'Shift+F',
  classes: 'G',
  menu: 'T',
  cal: 'C',
  calview: 'V',
  calcourse: 'D',
  cards: 'Q',
  mapkey: 'Shift+M',
  guidekey: 'Shift+S',
  coursekey: 'Shift+C',
  folds: 'E',
  notes: 'N',
  allnotes: 'B',
  big: 'W',
  syllabus: 'Y',
  marks: 'H',
  sync: 'R',
  settings: 'P,,',
  play: 'Space,K',
  back: 'J,ArrowLeft',
  ahead: 'L,ArrowRight',
  captions: 'X',
  words: 'Shift+X',
  over: 'A',
  clear: 'U',
  slides: 'S',
  [`${CARD}undo`]: 'Z',
  [`${CARD}book`]: 'O',
};
export const ACTIONS: Row[] = GROUPS.flatMap(([, , ...its]) => its);
for (const [, any, ...its] of GROUPS) {
  if (any) {
    for (const [a, label] of its) {
      if (!a.startsWith(CARD)) ACTIONS.push([GLOBAL + a, label, []]);
    }
  }
}
// keys an action can have
export const slots = (a: string) => (a.startsWith(GLOBAL) ? 1 : 2);

/**
 * A key's name, like "Ctrl+Shift+A" or "<". Takes a page's key event or one
 * from Electron. Null if it can't be used.
 */
export function keyName(e: Press) {
  const ctrl = e.ctrlKey ?? e.control;
  const alt = e.altKey ?? e.alt;
  const shift = e.shiftKey ?? e.shift;
  const meta = e.metaKey ?? e.meta;
  if (
    meta ||
    !e.key ||
    [
      'Escape',
      'Tab',
      'Enter',
      'Control',
      'Alt',
      'AltGraph',
      'Shift',
      'Meta',
      'CapsLock',
      'NumLock',
      'Dead',
      'Process',
      'Unidentified',
    ].includes(e.key)
  ) {
    return null;
  }
  if (alt && e.key === 'F4') return null; // Windows closes the window with it
  const key =
    e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  // with a sign, Shift is already part of it: "<" is Shift and a comma
  const letter = key.length > 1 || key !== e.key.toLowerCase();
  return `${ctrl ? 'Ctrl+' : ''}${alt ? 'Alt+' : ''}${shift && letter ? 'Shift+' : ''}${key}`;
}
/**
 * Whether a press is a key by itself: Space, an arrow, a sign, a digit, F11, or
 * one with Ctrl or Alt. A letter is only the first or the second of two.
 */
export const single = (k: string) => !/^(Shift\+)?[A-Z]$/.test(k);
/** Whether an action has this key. */
const has = (keys: Keys, a: string, k: string) => !!keys[a]?.includes(k);
/**
 * The presses in one window: `press` gives { a } for what to do, { first, next:
 * [[second, action] ...] } when it waits for a second one, { lost } when the
 * two are nothing, or null when it isn't the start of anything.
 *  `can(action)`: whether it does something where you are.
 */
export const pairs = () => {
  let first: string | null = null;
  return {
    get first(): string | null {
      return first;
    },
    /** Let go of the first letter. False when there was none. */
    stop() {
      const was = first;
      first = null;
      return !!was;
    },
    press(
      keys: Keys,
      name: string | null,
      can: (a: string) => boolean,
    ): Did | null {
      if (first) {
        const two = `${first} ${name}`;
        const hit = ACTIONS.find(
          ([a]) => !a.startsWith(GLOBAL) && has(keys, a, two) && can(a),
        );
        first = null;
        return hit ? {a: hit[0]} : {lost: true};
      }
      // it's a key by itself
      if (
        !name ||
        ACTIONS.some(
          ([a]) => !a.startsWith(GLOBAL) && has(keys, a, name) && can(a),
        )
      ) {
        return null;
      }
      const next = ACTIONS.flatMap(([a]) =>
        a.startsWith(GLOBAL) || !can(a)
          ? []
          : (keys[a] ?? [])
              .filter(k => k.startsWith(`${name} `))
              .map((k): [string, string] => [k.slice(name.length + 1), a]),
      );
      if (!next.length) return null;
      first = name;
      return {first, next};
    },
  };
};
export const defaults = (): Record<string, string[]> =>
  Object.fromEntries(ACTIONS.map(([a, , k]) => [a, [...k]]));
export const actionOf = (keys: Keys, name: string | null) =>
  name &&
  (ACTIONS.find(
    ([a]) => !a.startsWith(GLOBAL) && !a.startsWith(CARD) && has(keys, a, name),
  )?.[0] ??
    null);
/** The same for a flashcard: 'show', '1' and so on. */
export const cardOf = (keys: Keys, name: string | null) => {
  const hit =
    name && ACTIONS.find(([a]) => a.startsWith(CARD) && has(keys, a, name));
  return hit ? hit[0].slice(CARD.length) : null;
};
/**
 * Which keys can't be used twice: one mark for each. Space and the arrows are
 * left to the window you're in (listen in main.ts), so a flashcard can have the
 * ones a vid has.
 */
export const claim = (a: string, k: string) =>
  (a.startsWith(CARD) && /^(Space|Arrow\w+)$/.test(k) ? CARD : '') + k;
/**
 * Whether a key can work in any program: alone, only a function or media key,
 * or every program would lose a key it types with.
 */
export const canBeGlobal = (k: string) =>
  /^(Ctrl\+|Alt\+)/.test(k) || /^(Shift\+)?(F\d+|Media\w+)$/.test(k);
/**
 * A key's name the way Electron's globalShortcut wants it. A sign made with
 * Shift goes by the key it's on (US keyboard).
 */
export function accelerator(k: string) {
  const [, before = '', own = ''] =
    /^((?:Ctrl\+|Alt\+|Shift\+)*)(.+)$/.exec(k) ?? [];
  const on = '~!@#$%^&*()_+{}|:"<>?'.indexOf(own);
  const names: Readonly<Record<string, string>> = {
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    MediaTrackNext: 'MediaNextTrack',
    MediaTrackPrevious: 'MediaPreviousTrack',
  };
  return (
    before +
    (names[own] ||
      (own.length === 1 && on !== -1
        ? `Shift+${"`1234567890-=[]\\;',./"[on]}`
        : own))
  );
}

/**
 * Keys as saved, made safe: only actions there are, and no key twice. A key you
 * chose wins over a newer action's first one.
 */
export function clean(saved: unknown) {
  const out = defaults();
  const used = new Set<string>();
  const yours: Record<string, unknown[]> = {};
  for (const [a, its] of Object.entries(hasFields(saved) ? saved : {})) {
    if (Array.isArray(its)) yours[a] = its;
  }
  const {full, pdfFull, map} = yours;
  // until 2026.12.22 a PDF's full screen had keys of its own
  if (full && pdfFull) {
    const [f, ...f2] = full;
    const [p, ...p2] = pdfFull;
    yours['full'] = [f, p, ...f2, ...p2];
  }
  // saved before there were two letters
  if (map) {
    for (const [a, its] of Object.entries(yours)) {
      if (its.join(',') === BEFORE[a]) delete yours[a];
    }
  }
  for (const [a] of ACTIONS) {
    const its = yours[a];
    if (its) {
      out[a] = its
        .filter(k => typeof k === 'string')
        .filter(
          k => k && k.length < 40 && (!a.startsWith(GLOBAL) || canBeGlobal(k)),
        )
        .slice(0, slots(a));
    }
  }
  for (const mine of [true, false]) {
    for (const [a] of ACTIONS) {
      if (!!yours[a] === mine) {
        out[a] = (out[a] ?? []).filter(
          k => !used.has(claim(a, k)) && used.add(claim(a, k)),
        );
      }
    }
  }
  return out;
}
export const shown = (k: string) =>
  k
    .replace(/^(\S) (\S)$/, '$1$2')
    .replace('ArrowLeft', 'Left arrow')
    .replace('ArrowRight', 'Right arrow')
    .replace('ArrowUp', 'Up arrow')
    .replace('ArrowDown', 'Down arrow');
/** An action's keys, to read: "FS or F11". */
export const readKeys = (its: readonly string[]) =>
  its.map(x => shown(x)).join(' or ');
/** The same, after what a button does: " (FS or F11)", or nothing. */
export const hintOf = (keys: Keys, a: string) =>
  keys[a]?.length ? ` (${readKeys(keys[a])})` : '';
/**
 * Whether there are keys to tell about. The Android app has none
 * (apps/android/page/no.keys.ts).
 */
export const tips = {on: true};
/** For a key that's always the same. */
export const keyTip = (key: string) => (tips.on ? ` (${key})` : '');
