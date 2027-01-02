// A note that's open in two places in the Android app, in the app's own editor:
// both are there, and time goes by as the test says (tests/helpers/two.editors.ts).
import {twoEditors} from '../../helpers/two.editors.ts';
import type {Two} from '../../helpers/two.editors.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const line = (...all: string[]) => all.map(x => `<div>${x}</div>`).join('');
const list = (...all: string[]) =>
  `<ul>${all.map(x => `<li>${x}</li>`).join('')}</ul>`;

/** What's done in the place you're in. */
type Step =
  | readonly [what: 'type' | 'press', text: string]
  | readonly [what: 'key', name: 'Enter' | 'Backspace']
  | readonly [what: 'wait' | 'go', n: number]
  | readonly [what: 'full', isIt: boolean]
  | readonly [what: 'caret', line: number, letters?: number]
  | readonly [what: 'select', line: number, from?: number, to?: number];

/** Do these in the first place, and give what's in the file and on both pages. */
async function does(
  two: Two,
  [html, steps]: readonly [html: string, steps: readonly Step[]],
) {
  let at = 0;
  await two.fresh(html);
  // the cursor was in the other one once
  two.front(1);
  two.caret(1, 0);
  await two.tick(900);
  two.front(0);
  two.caret(0, Infinity);
  await two.heard();
  for (const step of steps) {
    const [what, a] = step;
    if (what === 'type') await two.type(a);
    else if (what === 'press') two.press(at, a);
    else if (what === 'key') await two.key(a);
    else if (what === 'wait') await two.tick(a);
    else if (what === 'full') two.full(a);
    else if (what === 'caret') two.caret(at, a, step[2]);
    else if (what === 'select') two.select(at, a, step[2], step[3]);
    else if (what === 'go') {
      at = a;
      two.front(at);
      await two.heard();
    }
  }
  const cursor = two.cursor(at);
  await two.tick(4000);
  const before = two.saves();
  await two.tick(10_000);
  return {
    file: two.note(),
    pages: [0, 1].map(n =>
      two.page(n).textContent.trim().split(/\n+/).join('|'),
    ),
    cursor,
    more: two.saves() - before,
  };
}

const PAUSE: Step = ['wait', 1500];
/** Nothing can be written from then on. */
const FULL: Step = ['full', true];
/** And then it can be, and what waited is. */
const ROOM: readonly Step[] = [
  ['full', false],
  ['wait', 11_000],
];
/** What's done, from what, and what has to be in the note then. */
const WAYS: ReadonlyArray<
  readonly [name: string, from: string, steps: readonly Step[], want: string]
> = [
  [
    'the last letters are taken out after a pause',
    '',
    [
      ['type', 'abc def'],
      PAUSE,
      ['key', 'Backspace'],
      ['key', 'Backspace'],
      ['key', 'Backspace'],
    ],
    line('abc '),
  ],
  [
    'a word is put right after a pause',
    '',
    [
      ['type', 'The haert pumps'],
      PAUSE,
      ['select', 0, 4, 9],
      ['type', 'heart'],
    ],
    line('The heart pumps'),
  ],
  [
    'a line is taken out after a pause',
    line('one', 'two', 'three'),
    [['type', ' x'], PAUSE, ['select', 1], ['key', 'Backspace']],
    line('one', '<br>', 'three x'),
  ],
  [
    'a pause in the middle of a word, and then a new line',
    '',
    [
      ['type', 'The mito'],
      PAUSE,
      ['type', 'chondria'],
      ['key', 'Enter'],
      ['type', 'make energy'],
    ],
    line('The mitochondria', 'make energy'),
  ],
  [
    'a line becomes a list after a pause',
    '',
    [
      ['type', 'One'],
      ['key', 'Enter'],
      ['type', 'Two'],
      PAUSE,
      ['press', 'ul'],
    ],
    `${line('One')}<div>${list('Two')}</div>`,
  ],
  [
    'an item is added to a list, and one is written over',
    list('one', 'two'),
    [
      ['type', ' more'],
      PAUSE,
      ['key', 'Enter'],
      ['type', 'three'],
      PAUSE,
      ['select', 0, 3, 11],
      ['type', 'TWO'],
    ],
    list('one', 'TWO', 'three'),
  ],
  [
    'what was typed is undone after a pause',
    line('one'),
    [['type', ' two'], PAUSE, ['press', 'undo']],
    line('one'),
  ],
  [
    'you go to the other place, and take out what was typed here',
    line('one', 'two'),
    [['type', ' three'], ['go', 1], ['select', 1], ['key', 'Backspace'], PAUSE],
    line('one', '<br>'),
  ],
  [
    'you go to the other place within a moment, and type on in the list there',
    list('one', 'two'),
    [
      ['key', 'Enter'],
      ['type', 'three'],
      ['go', 1],
      ['caret', 0],
      ['type', ' on'],
      ['go', 0],
      ['type', '!'],
    ],
    list('one', 'two', 'three! on'),
  ],
  [
    'a list with nothing in it yet makes way for what the other place has',
    '',
    [['press', 'ul'], PAUSE, ['go', 1], ['type', 'one'], PAUSE],
    line('one'),
  ],
  [
    'a line under a list begins with a space',
    list('one', 'two', 'three'),
    [['select', 0, 6, 6], ['type', ' x '], ['press', 'ul'], PAUSE],
    `${list('one', 'two')} x three`,
  ],
  [
    'a line under a list has letters that look different, and is typed on',
    list('one', 'two three'),
    [
      ['press', 'ul'],
      ['select', 1, 0, 3],
      ['press', 'bold'],
      PAUSE,
      ['go', 1],
      ['caret', 9],
      ['type', ' more'],
      PAUSE,
      ['go', 0],
      ['caret', 9],
      ['type', ' and more'],
      PAUSE,
    ],
    `${list('one')}<b>two</b> three more and more`,
  ],
  [
    'the same line is typed on in both by turns, while nothing can be written',
    line('alpha'),
    [
      FULL,
      ['type', ' bravo'],
      PAUSE,
      ['go', 1],
      ['caret', 0],
      ['type', ' charlie'],
      PAUSE,
      ['go', 0],
      ['caret', 0],
      ['type', ' delta'],
      PAUSE,
      ...ROOM,
    ],
    line('alpha bravo charlie delta'),
  ],
  [
    'what was typed while nothing can be written is taken out in the other place',
    line('one', 'two'),
    [
      FULL,
      ['caret', 0],
      ['type', ' more'],
      PAUSE,
      ['go', 1],
      ['select', 0, 3, 8],
      ['key', 'Backspace'],
      PAUSE,
      ['go', 0],
      ['caret', 1],
      ['type', ' end'],
      PAUSE,
      ...ROOM,
    ],
    line('one', 'two end'),
  ],
];

/**
 * Something is typed in one place, and undone before it was kept. Meanwhile the
 * other one was typed in too. Gives what's in the file, and on both pages.
 */
async function undone(two: Two, [html, first]: readonly [string, string]) {
  await two.fresh(html);
  two.front(1);
  two.caret(1, 0);
  await two.type(' other');
  // what it kept isn't heard here before this one is typed in
  two.front(0);
  two.caret(0, 1);
  await two.type(first);
  await two.heard();
  two.press(0, 'undo');
  await two.tick(5000);
  return [two.note(), two.page(0).innerHTML, two.page(1).innerHTML];
}

/**
 * A text comes in that was typed without what's here, which the file then
 * lacks. Nobody types after that. Gives what's in the file, and on both pages.
 */
async function joins(two: Two, [html, other]: readonly [string, string]) {
  await two.fresh(html);
  two.front(0);
  two.caret(0, 0);
  await two.type(' here');
  await two.tick(3000);
  two.comes(other);
  await two.tick(3000);
  return [two.note(), two.page(0).innerHTML, two.page(1).innerHTML];
}

/** Both are typed in, in the same line, before either hears of the other. */
async function atOnce(two: Two, [html, at]: readonly [string, number]) {
  await two.fresh(html);
  two.front(0);
  two.caret(0, at);
  await two.type(' left');
  two.front(1);
  two.caret(1, at);
  await two.type(' right');
  await two.tick(3000);
  await two.type('X');
  await two.tick(3000);
  return [two.note(), two.page(0).innerHTML, two.page(1).innerHTML];
}

/**
 * In a long note, lines come in above the one you're at: out of sight, and in
 * sight. Gives how far down the cursor is, before and after each.
 */
async function longOne(two: Two, html: string) {
  await two.fresh(html);
  two.front(1);
  two.caret(1, 60);
  const line60 = two.page(1).children[60];
  line60?.scrollIntoView({block: 'center'});
  const down = [two.down(1)];
  for (const at of [3, 58]) {
    two.front(0);
    two.caret(0, at);
    await two.key('Enter');
    await two.type('new');
    two.front(1);
    await two.heard();
    down.push(two.down(1));
  }
  return {down, size: two.page(1).children.length};
}

/**
 * The cursor is in a line, after so many letters. In the other place, something
 * is typed in that line, or all of it is taken out. Then you type on here.
 */
async function stays(
  two: Two,
  [html, line1, letters, at, what]: readonly [
    html: string,
    line: number,
    letters: number,
    at: number,
    what: string | null,
  ],
) {
  await two.fresh(html);
  two.front(1);
  two.caret(1, line1, letters);
  const was = two.cursor(1);
  // you're there again before it hears of what was typed in the first
  two.front(0);
  two.caret(0, line1, at);
  if (what === null) {
    two.select(0, line1);
    await two.key('Backspace');
    await two.key('Backspace');
  } else await two.type(what);
  two.front(1);
  await two.heard();
  const now = two.cursor(1);
  await two.type('X');
  await two.tick(3000);
  return {was, now, file: two.note()};
}

/**
 * Random use, in short. Gives what went wrong, with what was done. Else than
 * isBoth, one person goes from one to the other: what's left is kept at once.
 *   isBoth: both are typed in before either hears of the other, which takes two
 * people. Then a line that both changed can be there as each has it, and one
 * that was taken out stays when the other one was typing in it (together.ts).
 *   hasFull: now and then nothing can be written for a while.
 */
async function rounds(
  two: Two,
  [isBoth, hasFull, starts, from, to]: readonly [
    isBoth: boolean,
    hasFull: boolean,
    starts: readonly string[],
    from: number,
    to: number,
  ],
) {
  const wrong: string[] = [];
  const inNote = (html: string): string[] => html.match(/[wb]\d+z/g) ?? [];
  for (let seed = from; seed < to; seed++) {
    let now = (seed * 7919) % 2_147_483_647;
    const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
    const html = starts[seed % starts.length] ?? '';
    await two.fresh(html);
    const there = new Set(inNote(html));
    const gone = new Set<string>();
    // what you see twice, after the browser's own undo put back a line from
    // before the other place's came in, or since both typed in it. Each can be
    // taken out by itself
    const seenTwice = new Set<string>();
    const said: string[] = [];
    let at = any(2);
    two.front(at);
    const lines = () => two.page(at).childNodes.length;
    let isFull = false;
    for (let k = 0; k < 14; k++) {
      if (hasFull && !any(5)) {
        isFull = !isFull;
        two.full(isFull);
        said.push(isFull ? 'full' : 'not full');
      }
      if (isBoth) {
        at = any(2);
        two.front(at);
        said.push(`in ${at}`);
      } else if (!any(4)) {
        at = 1 - at;
        two.front(at);
        if (any(3)) two.caret(at, any(lines()), any(2) ? undefined : any(9));
        await two.heard();
        said.push(`to ${at}`);
      }
      const what = any(14);
      const word = `w${k}z`;
      const before = inNote(two.page(at).textContent);
      if (what < 6) {
        await two.type(` ${word} `);
      } else if (what < 8) {
        await two.key('Enter');
        await two.type(word);
      } else if (what < 9) {
        two.select(at, any(lines()));
        await two.key('Backspace');
      } else if (what < 10) {
        two.select(at, any(lines()));
        await two.type(word);
      } else if (what < 11) {
        two.press(at, 'undo');
      } else if (what < 12) {
        two.press(at, 'bold');
      } else if (what < 13) {
        two.press(at, any(2) ? 'ul' : 'in');
      } else {
        two.caret(at, any(lines()));
      }
      // what you see is what should be in the note
      const after = inNote(two.page(at).textContent);
      for (const x of before) {
        if (!after.includes(x)) {
          there.delete(x);
          gone.add(x);
        }
      }
      for (const x of after) {
        if (before.includes(x)) continue;
        there.add(x);
        gone.delete(x);
      }
      for (const [n, x] of after.entries()) {
        if ((isBoth || what === 10) && after.indexOf(x) < n) seenTwice.add(x);
      }
      said.push(`${what} ${word}`);
      await two.tick([0, 100, 300, 800, 1500][any(5)] ?? 0);
    }
    two.full(false);
    await two.tick(hasFull ? 12_000 : 8000);
    const before = two.saves();
    await two.tick(8000);
    const words = inNote(two.note());
    const count = (x: string) => words.filter(y => y === x).length;
    // one with only a tab in it is as empty as the other
    const pages = [0, 1].map(n =>
      two.page(n).textContent.replaceAll(/\s+/g, ' ').trim(),
    );
    for (const x of seenTwice) {
      there.delete(x);
      gone.delete(x);
    }
    const faults = [
      ...[...there].filter(x => !count(x)).map(x => `${x} is gone`),
      ...(isBoth
        ? []
        : [
            ...[...there]
              .filter(x => count(x) > 1)
              .map(x => `${x} is there twice`),
            ...[...gone].filter(x => count(x)).map(x => `${x} is back`),
          ]),
      ...(two.saves() === before ? [] : ['it goes on saving']),
      ...(pages[0] === pages[1] ? [] : ['the two differ']),
    ];
    if (faults.length) {
      wrong.push(
        `${seed}: ${faults.join(', ')}. ${said.join('; ')}. ${two.note()}`,
      );
    }
  }
  return wrong;
}

// Undo's own button takes back what the page then puts in a line, in one go
export const refused = /We don't execute document\.execCommand\(\) this time/;

export const run: WindowTest['run'] = async t => {
  const {say} = t;
  const both = await twoEditors(t);
  for (const [name, from, steps, want] of WAYS) {
    const {file, pages, more} = await both.run(does, [from, steps] as const);
    say(
      file === want && pages[0] === pages[1] && !more,
      name,
      JSON.stringify({file, pages, more}),
    );
  }
  const is = await both.run(undone, [line('one', 'two'), 'x'] as const);
  say(
    is.every(x => x === line('one other', 'two')),
    'what was typed in the other place comes in, though what was typed here is undone',
    JSON.stringify(is),
  );
  const joined = await both.run(joins, [line('one'), line('other')] as const);
  say(
    joined.every(x => x === line('one here', 'other')),
    'what another place typed is put together with what is here, and saved without typing again',
    JSON.stringify(joined),
  );
  for (const [name, html, at, want] of [
    ['', line('one', 'two'), 0, line('one rightX', 'left', 'two')],
    [
      ', also outside of any block',
      `${list('one')}two`,
      1,
      `${list('one')}two rightX${line('left')}`,
    ],
  ] as const) {
    const same = await both.run(atOnce, [html, at] as const);
    say(
      same.every(x => x === want),
      `the line you type in stays when both are typed in at once, with the other text under it${name}`,
      JSON.stringify(same),
    );
  }
  const {down, size} = await both.run(
    longOne,
    line(...Array.from({length: 120}, (_, n) => `line ${n}`)),
  );
  say(
    size === 122 && down.every(x => Math.abs(x - Number(down[0])) < 2),
    "what you're at stays where it is on the screen when lines come in above it",
    JSON.stringify({down, size}),
  );
  const whole = line('alpha beta', 'second');
  const bare = `${list('one')}<b>two</b> three`;
  for (const [name, html, at, letters, other, what, file] of [
    [
      'before its end',
      whole,
      0,
      5,
      10,
      ' on',
      line('alphaX beta on', 'second'),
    ],
    ['at its end', whole, 0, 10, 10, ' on', line('alpha betaX on', 'second')],
    ['at its start', whole, 0, 0, 10, ' on', line('Xalpha beta on', 'second')],
    ['after it', whole, 0, 5, 0, 'on ', line('on alphaX beta', 'second')],
    [
      'before the cursor and on the same letters',
      line('aaaa bbbb'),
      0,
      7,
      2,
      'cc',
      line('aaccaa bbXbb'),
    ],
    ['in a list', list('one', 'two'), 0, 6, 3, ' on', list('one on', 'twoX')],
    [
      'in a line outside of any block',
      bare,
      1,
      0,
      3,
      ' on',
      `${list('one')}<b>Xtwo on</b> three`,
    ],
    ['and its line is taken out', whole, 1, 3, 0, null, line('alpha betaX')],
  ] as const) {
    const its = await both.run(stays, [
      html,
      at,
      letters,
      other,
      what,
    ] as const);
    say(
      its.file === file,
      `the cursor stays when the other place changes its line, ${name}`,
      JSON.stringify(its),
    );
  }
  const starts = [
    line('b0z alpha', 'b1z', 'b2z beta'),
    list('b0z alpha', 'b1z', 'b2z beta'),
    '',
    `${line('b0z')}${list('b1z', 'b2z')}${line('b3z')}`,
  ];
  const asked = process.env['PT_ROUNDS']?.split(',');
  for (const [isBoth, hasFull, name] of [
    [false, false, 'one and then the other, nothing is gone, twice, or back'],
    [true, false, 'both at once, nothing is gone, and it comes to rest'],
    [false, true, "one and then the other, while it often can't be written"],
    [true, true, "both at once, while it often can't be written"],
  ] as const) {
    const T = Date.now();
    const wrong = await both.run(rounds, [
      isBoth,
      hasFull,
      starts,
      Number(asked?.[0] ?? 1),
      // the test's own time has to do for all of them, also on a slow computer
      Number(asked?.[1] ?? (hasFull ? 20 : 40)),
    ] as const);
    say(
      !wrong.length,
      `whatever is done in ${name}`,
      `${wrong.length} in ${Date.now() - T} ms: ${wrong
        .toSorted((a, b) => a.length - b.length)
        .slice(0, 6)
        .join('\n')}`,
    );
  }
  both.close();
  t.app.exit(0);
};
