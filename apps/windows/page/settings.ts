// Settings, on the computer: the keys, the calendar's colors, the version, and
// how it syncs (syncing.ts).
import './syncing.ts';
import {colors} from '../../shared/page/colors.ts';
import {icon, one} from '../../shared/page/el.ts';
import {
  ACTIONS,
  CARD,
  GLOBAL,
  GROUPS,
  canBeGlobal,
  claim,
  defaults,
  hintOf,
  keyName,
  readKeys,
  shown,
  single,
  slots,
} from '../../shared/rules/keys.ts';
import * as rules from '../../shared/rules/rules.ts';
import {sure} from '../../shared/rules/sure.ts';

type Group = (typeof GROUPS)[number];
type Row = (typeof ACTIONS)[number];
/** The action whose new key it waits for. */
interface Waiting {
  readonly a: string;
  /** Its first key, when it's the second one that's waited for. */
  readonly first?: string;
  /** The first letter of two. */
  half?: string;
}
/** What Settings says about an action. */
interface About {
  readonly label: string;
  readonly more: string | undefined;
}

const said = one('#said');
// waiting: the action whose new key it waits for, with its first one, and the
// first letter of two: { a, first, half }. opened: the line that's open, by its
// first action
let keys: Record<string, readonly string[]> = defaults();
let taken: string[] = [];
let waiting: Waiting | null = null;
let opened: string | null = null;

const part = <T extends keyof HTMLElementTagNameMap>(
  tag: T,
  look: string,
  text: string,
  ...its: Array<Node | string>
) => {
  const e = document.createElement(tag);
  e.className = look;
  e.textContent = text;
  e.append(...its);
  return e;
};

const RESET =
  'M5.500 9.500h8.500a4.700 4.700 0 0 1 0 9.400H9M9 6L5.500 9.500 9 13';
/**
 * Puts one action's keys back to how they started, its global one too. Dim when
 * they are.
 */
const reset = (a: string, label: string) => {
  const first = defaults();
  const its = [a, GLOBAL + a].filter(
    x => keys[x] && String(keys[x]) !== String(first[x]),
  );
  const b = part('button', 'btn icon', '', icon(RESET));
  b.title = its.length
    ? `Back to ${readKeys(sure(first[a], a))}`
    : 'As it started';
  b.setAttribute('aria-label', `Reset the keys for "${label}"`);
  b.dataset['k'] = `reset.${a}`;
  b.disabled = !its.length;
  b.onclick = async () => {
    wait(null);
    let says = '';
    for (const x of its) {
      await set(x, sure(first[x], x));
      says ||= said.textContent;
    }
    said.textContent = says || `Back to how it started: ${label}.`;
    draw();
  };
  return b;
};
/**
 * Wait for a new key, or stop. While it waits, none is one of the pane's own.
 */
function wait(to: Waiting | null) {
  waiting = to;
  pane.catching(!!to);
}

const CAP: Readonly<Record<string, string>> = {
  ArrowLeft: '\u2190',
  ArrowRight: '\u2192',
  ArrowUp: '\u2191',
  ArrowDown: '\u2193',
};
/** A key as its caps: two for two letters. */
const caps = (k: string) =>
  part(
    'span',
    'caps',
    '',
    ...k.split(' ').map(x => part('kbd', '', CAP[x] || shown(x))),
  );
// Actions that share a line, by the first one's name: what the line says, and
// the others on it
const TOGETHER: Readonly<Record<string, [name: string, ...more: string[]]>> = {
  back: ['10 seconds back, ahead', 'ahead'],
  slower: ['Slower, faster', 'faster'],
  smaller: ['Smaller, larger captions', 'larger'],
  'card.1': ['Again to Easy, or the choices', 'card.2', 'card.3', 'card.4'],
  'card.before': ['The flashcard before, after', 'card.after'],
};
// the groups in the right half
const RIGHT = new Set([
  'In a window of its own',
  'Vids and wkshts',
  'While a flashcard shows',
  'One press',
]);
const about = Object.fromEntries(
  GROUPS.flatMap(([, , ...its]) =>
    its.map(([a, label, , more]): [string, About] => [a, {label, more}]),
  ),
);

/**
 * What a line opens: each of its actions with its keys in the app, its global
 * one, and a button to reset them.
 */
function change(a: string, any: boolean, alone: boolean) {
  const own = sure(about[a], a);
  const bubble = (x: string) => {
    const on = waiting?.a === x ? waiting : null;
    const b = part(
      'button',
      `btn key${on ? ' main' : sure(keys[x], x).length ? '' : ' soft'}`,
      on
        ? on.half
          ? `${on.half} and ...`
          : on.first
            ? `${shown(on.first)} or ...`
            : 'Press it'
        : readKeys(sure(keys[x], x)) || 'None',
    );
    b.setAttribute(
      'aria-label',
      `${own.label}, ${x === a ? 'in app' : 'global'}: ${b.textContent}`,
    );
    b.dataset['k'] = x;
    b.onclick = () => {
      wait({a: x});
      said.textContent = '';
      draw();
    };
    return b;
  };
  return part(
    'div',
    'change',
    '',
    part(
      'p',
      'soft small',
      [alone ? '' : `${own.label}.`, own.more ? `${own.more}.` : '']
        .filter(Boolean)
        .join(' '),
    ),
    part('label', 'small', 'In app', bubble(a)),
    any
      ? part('label', 'small', 'Global', bubble(GLOBAL + a))
      : part('span', '', ''),
    reset(a, own.label),
  );
}
/**
 * Every group, in two halves: what each line does, with its keys at the right.
 * A click on one opens it, to change them.
 */
function draw() {
  const line = (any: boolean, [a, label]: Row) => {
    const [name, ...more] = TOGETHER[a] ?? [label];
    const its = [a, ...more];
    const open = opened === a;
    const extra = its.filter(x => keys[GLOBAL + x]?.length);
    const b = part(
      'button',
      'row keyrow',
      '',
      part(
        'span',
        'what',
        name,
        ...(its.some(x => taken.includes(GLOBAL + x))
          ? [part('span', 'small bad', ' Another program uses its global key')]
          : extra.length
            ? [
                part(
                  'span',
                  'small soft',
                  ` ${extra.map(x => readKeys(sure(keys[GLOBAL + x], x))).join(', ')} anywhere`,
                ),
              ]
            : []),
      ),
      part(
        'span',
        'krow',
        '',
        ...its.flatMap(x => {
          const all = sure(keys[x], x);
          return (its.length > 1 ? all.slice(0, 1) : all).map(k => caps(k));
        }),
        ...(its.some(x => sure(keys[x], x).length)
          ? []
          : [part('span', 'small soft', 'None')]),
      ),
    );
    b.setAttribute('aria-expanded', String(open));
    b.dataset['k'] = `line.${a}`;
    b.onclick = () => {
      wait(null);
      opened = open ? null : a;
      said.textContent = '';
      draw();
    };
    return [
      b,
      ...(open
        ? its.map(x => change(x, any && !x.startsWith(CARD), its.length === 1))
        : []),
    ];
  };
  const shared = new Set(
    Object.values(TOGETHER).flatMap(([, ...more]) => more),
  );
  const e = document.activeElement;
  const has =
    e instanceof HTMLElement || e instanceof SVGElement
      ? e.dataset['k']
      : undefined;
  const group = ([name, any, ...its]: Group) =>
    part(
      'section',
      'group',
      '',
      part('h3', '', name),
      part(
        'div',
        'list',
        '',
        ...its.filter(([a]) => !shared.has(a)).flatMap(x => line(any, x)),
        ...(name === 'One press'
          ? [
              part(
                'div',
                'row keyrow',
                '',
                part('span', 'what', 'Back, close'),
                part('span', 'krow', '', part('kbd', '', 'Esc')),
              ),
            ]
          : []),
      ),
    );
  one('#keys').replaceChildren(
    ...[false, true].map(right =>
      part(
        'div',
        '',
        '',
        ...GROUPS.filter(([name]) => RIGHT.has(name) === right).map(x =>
          group(x),
        ),
      ),
    ),
  );
  document
    .querySelector<HTMLElement>(
      `[data-k="${waiting ? waiting.a : String(has)}"]`,
    )
    ?.focus({preventScroll: true});
}

/** Give an action these keys, and take them from any other that had one. */
async function set(a: string, its: readonly string[]) {
  const lost = ACTIONS.filter(
    ([x]) =>
      x !== a &&
      sure(keys[x], x).some(k => its.some(y => claim(x, k) === claim(a, y))),
  );
  const keys1 = {...keys};
  for (const [x] of lost) {
    keys[x] = sure(keys[x], x).filter(
      k => !its.some(y => claim(x, k) === claim(a, y)),
    );
  }
  keys[a] = its;
  said.textContent = lost
    .map(
      ([x, label]) =>
        `${readKeys(sure(keys1[x], x).filter(k => its.some(y => claim(x, k) === claim(a, y))))} was ${x.startsWith(GLOBAL) ? 'the global key' : 'a key'} for "${label}". It isn't anymore.`,
    )
    .join(' ');
  keys = await pane.setKeys(keys);
  taken = await pane.takenKeys();
}

/** A press while a new key is waited for. */
async function pressed(e: KeyboardEvent) {
  if (!waiting) return;
  e.preventDefault();
  e.stopPropagation();
  const {a, first, half} = waiting;
  const k = keyName(e);
  const anywhere = a.startsWith(GLOBAL);
  // more is coming
  if (
    ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key) ||
    e.repeat
  ) {
    return;
  }
  if (e.key === 'Escape' || (e.key === 'Enter' && first && !half)) {
    wait(null);
    draw();
    return;
  }
  if (e.key === 'Backspace') {
    wait(null);
    await set(a, []);
    draw();
    return;
  }
  if (k === null) {
    said.textContent = "That key can't be used. Try another.";
    return;
  }
  if (anywhere && !canBeGlobal(k)) {
    said.textContent =
      'A global hotkey needs Ctrl or Alt with it, or has to be a function key. Try another.';
    return;
  }
  if (half && single(k)) {
    said.textContent = `After ${half} comes a letter. Try another.`;
    return;
  }
  if (!half && !single(k)) {
    waiting.half = k;
    said.textContent = 'Now the second letter.';
    draw();
    return;
  }
  const got = half ? `${half} ${k}` : k;
  wait(first || slots(a) < 2 ? null : {a, first: got});
  await set(a, first && first !== got ? [first, got] : [got]);
  if (waiting?.first === got) {
    said.textContent =
      `${said.textContent} Press another one for it, or Enter to finish.`.trim();
  }
  draw();
}
addEventListener(
  'keydown',
  e => {
    void pressed(e);
  },
  true,
);
// The calendar's colors, now and whenever another device's come
const palette = colors.choices();
one('#colors').append(palette.root);
const recolor = async () => {
  const {courses} = await pane.view(false);
  await colors.load();
  palette.draw(courses);
};
pane.onChange(() => {
  void recolor();
});
void recolor();

// Newer versions, where the pane was installed. The same as in the Android
// app's Settings, with its key.
const button = sure(
  document.querySelector<HTMLButtonElement>('#update'),
  '#update',
);
async function version(go?: boolean) {
  const says = one('#updated');
  if (go) {
    button.disabled = true;
    says.textContent = button.textContent.startsWith('Check')
      ? 'Looking for a newer version.'
      : '';
  }
  const v = await pane.update(!!go);
  one('#version').hidden = !v;
  button.disabled = false;
  if (!v) return;
  one('#has').textContent =
    `You have ${v.version}.${v.newer ? ` A newer version is here: ${v.newer}.` : ' The pane looks for a newer one by itself, once an hour.'}`;
  button.textContent = `${v.newer ? 'Install update' : 'Check for update'}${hintOf(keys, 'update')}`;
  says.textContent = v.said;
}
button.onclick = async () => version(true);

one('#github').onclick = () => pane.github();
/** What the keys do in this window (main.ts sends them). */
const act = (a: string) => {
  if (a === 'update' && !one('#version').hidden && !button.disabled) {
    button.click();
  } else if (a === 'github') {
    pane.github();
  }
};

addEventListener('blur', () => {
  if (waiting) {
    wait(null);
    draw();
  }
});

const follow = sure(
  document.querySelector<HTMLInputElement>('#follow'),
  '#follow',
);
follow.onchange = async () => {
  follow.checked = await pane.following(follow.checked);
};

async function start() {
  one('#asof').textContent =
    `The course folders were read ${rules.when(await pane.asOf())}. Progress, answers, and notes are saved here by themselves, and OneDrive takes them to your other devices. Sync on the main screen does both now.`;
  follow.checked = await pane.following();
  keys = await pane.keys();
  taken = await pane.takenKeys();
  draw();
  void version();
}
void start();

// What's asked of it from outside, by name: act by the pane itself (main.ts),
// for keys, and the rest by the tests.
Object.assign(window, {act, button});
Object.defineProperty(window, 'waiting', {get: () => waiting});
