// Settings, on the computer: the keys, the calendar's colors, the version, and
// how it syncs (syncing.js).
import './syncing.js';
import {colors} from '../../shared/page/colors.js';
import {icon} from '../../shared/page/el.js';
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
} from '../../shared/rules/keys.js';
import * as rules from '../../shared/rules/rules.js';

const said = document.querySelector('#said');
// waiting: the action whose new key it waits for, with its first one, and the
// first letter of two: { a, first, half }. opened: the line that's open, by its
// first action
let keys = defaults();
let taken = [];
let waiting = null;
let opened = null;

const part = (tag, look, text, ...its) => {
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
const reset = (a, label) => {
  const first = defaults();
  const its = [a, GLOBAL + a].filter(
    x => keys[x] && String(keys[x]) !== String(first[x]),
  );
  const b = part('button', 'btn icon', '', icon(RESET));
  b.title = its.length ? `Back to ${readKeys(first[a])}` : 'As it started';
  b.setAttribute('aria-label', `Reset the keys for "${label}"`);
  b.dataset.k = `reset.${a}`;
  b.disabled = !its.length;
  b.onclick = async () => {
    wait(null);
    let says = '';
    for (const x of its) {
      await set(x, first[x]);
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
function wait(to) {
  waiting = to;
  pane.catching(!!to);
}

const CAP = {
  ArrowLeft: '\u2190',
  ArrowRight: '\u2192',
  ArrowUp: '\u2191',
  ArrowDown: '\u2193',
};
/** A key as its caps: two for two letters. */
const caps = k =>
  part(
    'span',
    'caps',
    '',
    ...k.split(' ').map(x => part('kbd', '', CAP[x] || shown(x))),
  );
// Actions that share a line, by the first one's name: what the line says, and
// the others on it
const TOGETHER = {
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
    its.map(([a, label, , more]) => [a, {label, more}]),
  ),
);

/**
 * What a line opens: each of its actions with its keys in the app, its global
 * one, and a button to reset them.
 */
function change(a, any, alone) {
  const bubble = x => {
    const on = waiting && waiting.a === x;
    const b = part(
      'button',
      `btn key${on ? ' main' : keys[x].length ? '' : ' soft'}`,
      on
        ? waiting.half
          ? `${waiting.half} and ...`
          : waiting.first
            ? `${shown(waiting.first)} or ...`
            : 'Press it'
        : readKeys(keys[x]) || 'None',
    );
    b.setAttribute(
      'aria-label',
      `${about[a].label}, ${x === a ? 'in app' : 'global'}: ${b.textContent}`,
    );
    b.dataset.k = x;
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
      [
        alone ? '' : `${about[a].label}.`,
        about[a].more ? `${about[a].more}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    ),
    part('label', 'small', 'In app', bubble(a)),
    any
      ? part('label', 'small', 'Global', bubble(GLOBAL + a))
      : part('span', '', ''),
    reset(a, about[a].label),
  );
}
/**
 * Every group, in two halves: what each line does, with its keys at the right.
 * A click on one opens it, to change them.
 */
function draw() {
  const line = (any, [a, label]) => {
    const [name, ...more] = TOGETHER[a] || [label];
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
                  ` ${extra.map(x => readKeys(keys[GLOBAL + x])).join(', ')} anywhere`,
                ),
              ]
            : []),
      ),
      part(
        'span',
        'krow',
        '',
        ...its.flatMap(x =>
          (its.length > 1 ? keys[x].slice(0, 1) : keys[x]).map(k => caps(k)),
        ),
        ...(its.some(x => keys[x].length)
          ? []
          : [part('span', 'small soft', 'None')]),
      ),
    );
    b.setAttribute('aria-expanded', open);
    b.dataset.k = `line.${a}`;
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
  const has = document.activeElement?.dataset.k;
  const group = ([name, any, ...its]) =>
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
  document
    .querySelector('#keys')
    .replaceChildren(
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
    .querySelector(`[data-k="${waiting ? waiting.a : has}"]`)
    ?.focus({preventScroll: true});
}

/** Give an action these keys, and take them from any other that had one. */
async function set(a, its) {
  const lost = ACTIONS.filter(
    ([x]) =>
      x !== a && keys[x].some(k => its.some(y => claim(x, k) === claim(a, y))),
  );
  const keys1 = {...keys};
  for (const [x] of lost) {
    keys[x] = keys[x].filter(k => !its.some(y => claim(x, k) === claim(a, y)));
  }
  keys[a] = its;
  said.textContent = lost
    .map(
      ([x, label]) =>
        `${readKeys(keys1[x].filter(k => its.some(y => claim(x, k) === claim(a, y))))} was ${x.startsWith(GLOBAL) ? 'the global key' : 'a key'} for "${label}". It isn't anymore.`,
    )
    .join(' ');
  keys = await pane.setKeys(keys);
  taken = await pane.takenKeys();
}

addEventListener(
  'keydown',
  async e => {
    if (!waiting) return;
    e.preventDefault();
    e.stopPropagation();
    const {a, first, half} = waiting;
    const k = keyName(e);
    const global = a.startsWith(GLOBAL);
    // more is coming
    if (
      ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key) ||
      e.repeat
    ) {
      return;
    }
    if (e.key === 'Escape' || (e.key === 'Enter' && first && !half)) {
      wait(null);
      return draw();
    }
    if (e.key === 'Backspace') {
      wait(null);
      await set(a, []);
      return draw();
    }
    if (k === null) {
      said.textContent = "That key can't be used. Try another.";
      return;
    }
    if (global && !canBeGlobal(k)) {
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
      return draw();
    }
    const got = half ? `${half} ${k}` : k;
    wait(first || slots(a) < 2 ? null : {a, first: got});
    await set(a, first && first !== got ? [first, got] : [got]);
    if (waiting && waiting.first === got) {
      said.textContent =
        `${said.textContent} Press another one for it, or Enter to finish.`.trim();
    }
    draw();
  },
  true,
);
// The calendar's colors, now and whenever another device's come
const palette = colors.choices();
document.querySelector('#colors').append(palette.root);
const recolor = async () => {
  const {courses} = await pane.view(false);
  await colors.load();
  palette.draw(courses);
};
pane.onChange(recolor);
recolor();

// Newer versions, where the pane was installed. The same as in the Android
// app's Settings, with its key.
const button = document.querySelector('#update');
async function version(go) {
  const says = document.querySelector('#updated');
  if (go) {
    button.disabled = true;
    says.textContent = button.textContent.startsWith('Check')
      ? 'Looking for a newer version.'
      : '';
  }
  const v = await pane.update(!!go);
  document.querySelector('#version').hidden = !v;
  button.disabled = false;
  if (!v) return;
  document.querySelector('#has').textContent =
    `You have ${v.version}.${v.newer ? ` A newer version is here: ${v.newer}.` : ' The pane looks for a newer one by itself, once an hour.'}`;
  button.textContent = `${v.newer ? 'Install update' : 'Check for update'}${hintOf(keys, 'update')}`;
  says.textContent = v.said;
}
button.onclick = () => version(true);

document.querySelector('#github').onclick = () => pane.github();
/** What the keys do in this window (main.js sends them). */
const act = a => {
  if (
    a === 'update' &&
    !document.querySelector('#version').hidden &&
    !button.disabled
  ) {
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

const follow = document.querySelector('#follow');
follow.onchange = async () => {
  follow.checked = await pane.following(follow.checked);
};

async function start() {
  document.querySelector('#asof').textContent =
    `The course folders were read ${rules.when(await pane.asOf())}. Progress, answers, and notes are saved here by themselves, and OneDrive takes them to your other devices. Sync on the main screen does both now.`;
  follow.checked = await pane.following();
  keys = await pane.keys();
  taken = await pane.takenKeys();
  draw();
  version();
}
start();

// What's asked of it from outside, by name: act by the pane itself (main.js),
// for keys, and the rest by the tests.
Object.assign(window, {act, button});
Object.defineProperty(window, 'waiting', {get: () => waiting});
