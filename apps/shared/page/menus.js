// The two round buttons at the upper left, or in the bar at the bottom of a
// phone, and what opens from them: a cap for all your classes, and three lines
// for everything else (tools.js has that list). And the one panel over the
// page, for them, for a button's own menu, and for the calendar's questions.
import {app, state} from './app.js';
import {SIDES, sidesOf} from './chapters.js';
import {BACK, el, icon} from './el.js';
import {shape} from './shape.js';
import {hintOf} from '../rules/keys.js';

const CAP =
  'M12 4.500L2 9.500l10 5 10-5zM6 11.500v4.500c0 1.400 2.700 3 6 3s6-1.600 6-3v-4.500M22 9.500v6';
const LINES = 'M4 7h16M4 12h16M4 17h16';
// what's open: { d: its element, build, kind: 'classes', 'menu', or nothing }
let now = null;

/**
 * A panel over the page: `build` gives what's in it, now and after each change.
 * A menu (`kind`) opens beside its button, and anything else over the panel.
 */
function ask(build, kind = '') {
  const from = now ? now.from : document.activeElement?.dataset.k;
  close(false);
  const d = el(`dialog.ask${kind ? '.menu' : ''}`);
  const me = {d, build, kind, from};
  now = me;
  d.onclose = () => {
    if (now === me) close();
  }; // Esc, by the browser itself
  d.onclick = e => {
    if (e.target === d) close();
  }; // beside it
  d.onkeydown = arrows;
  document.body.append(d);
  fill();
  d.showModal();
  if (kind) d.querySelector('[aria-pressed=true]:not(:disabled)')?.focus();
  // a phone has it at the bottom, by its style
  if (shape.is === 'small') return;
  const b =
    kind &&
    document.querySelector(`.dock [data-k="${kind}"]`).getBoundingClientRect();
  const f = app.fit.getBoundingClientRect();
  if (b) {
    Object.assign(d.style, {
      margin: '0',
      left: `${b.right + 14}px`,
      top: `${Math.max(12, Math.min(b.top - 8, innerHeight - d.offsetHeight - 12))}px`,
    });
  } else if (!app.fit.hidden) {
    d.style.marginRight = `${Math.max(12, innerWidth - f.right + (f.width - d.offsetWidth) / 2)}px`;
  }
}
/** Draw what's open again, with the keyboard and the list where they were. */
function fill() {
  if (!now) return;
  const {d, build} = now;
  const f =
    d.contains(document.activeElement) && document.activeElement.dataset.k;
  const y = d.querySelector('.pickfrom')?.scrollTop;
  d.replaceChildren(...build().filter(Boolean));
  if (y) d.querySelector('.pickfrom').scrollTop = y;
  if (f) {
    d.querySelector(`[data-k="${CSS.escape(f)}"]`)?.focus({
      preventScroll: true,
    });
  }
}
/** Close what's open. False when nothing is. */
function close(back = true) {
  if (!now) return false;
  const {d, from} = now;
  now = null;
  d.close();
  d.remove();
  if (back && from) {
    document
      .querySelector(`[data-k="${CSS.escape(from)}"]`)
      ?.focus({preventScroll: true});
  }
  return true;
}
/**
 * The arrows go through a list: up and down by lines, and left and right in a
 * line that has more than one button.
 */
function arrows(e) {
  const list = e.target.closest?.('.pickfrom');
  const dy = {ArrowDown: 1, ArrowUp: -1}[e.key];
  const dx = {ArrowRight: 1, ArrowLeft: -1}[e.key];
  if (!list || !(dy || dx)) return;
  e.preventDefault();
  const lines = [...list.children]
    .map(x =>
      (x.matches('button') ? [x] : [...x.querySelectorAll('button')]).filter(
        b => !b.disabled,
      ),
    )
    .filter(x => x.length);
  const n = Math.max(
    0,
    lines.findIndex(x => x.includes(document.activeElement)),
  );
  const line = lines[n];
  const at = line.indexOf(document.activeElement);
  if (dx) return line[at + dx]?.focus();
  const to = lines[(n + dy + lines.length) % lines.length];
  // LEC is always the last, also where there's no lab
  to[Math.max(0, to.length - line.length + at)].focus();
}

/** All your classes: the one place to pick one, and its lab or its lecture. */
const classes = () => [
  el('h2', 'Classes'),
  el(
    'div.pickfrom.courses',
    ...state.data.courses.map(x => {
      const has = sidesOf(x);
      const on = state.it && state.it.c === x;
      const pick = (y, text) =>
        el(
          `button.btn${y ? `.${y}` : ''}`,
          {
            'aria-pressed': on && (state.it.s || '') === y,
            'aria-label': [x.name, SIDES[y]].filter(Boolean).join(' '),
            'data-k': `${x.code}|${y}`,
            onclick: () => {
              close();
              app.show(x.code, y);
            },
          },
          text,
        );
      return el(
        'div.course1',
        el(
          'span.name1',
          x.name,
          x.title && x.title !== x.name ? el('span.small.soft', x.title) : null,
        ),
        ...(has.length ? has.map(y => pick(y, SIDES[y])) : [pick('', 'Open')]),
      );
    }),
  ),
];
const HAS = {classes, menu: () => app.tools.lines()};
/** Open one of the two, or close it when it's the one that's open. */
function open(kind) {
  if (now?.kind === kind) {
    close();
  } else {
    ask(HAS[kind], kind);
  }
}

/**
 * The two buttons. What's behind the second one must not hide that something
 * didn't sync: it says so itself.
 */
function dock() {
  const box = document.querySelector('.dock');
  const focus =
    box.contains(document.activeElement) && document.activeElement.dataset.k;
  const {warns, n, says} = app.tools.mark();
  const button = (kind, name, d, ...more) =>
    el(
      `button.btn.icon${warns && more.length ? '.warns' : ''}`,
      {
        'data-k': kind,
        'aria-haspopup': 'dialog',
        'aria-label': [name, more.length && says].filter(Boolean).join(', '),
        title: `${name}${hintOf(state.hot, kind)}${more.length && says ? `: ${says}` : ''}`,
        onclick: () => open(kind),
      },
      icon(d),
      ...more,
    );
  box.replaceChildren(
    button('classes', 'Classes', CAP),
    button(
      'menu',
      'Menu',
      LINES,
      warns ? el('span.count', '!') : n ? el('span.num.count', `${n}`) : '',
    ),
  );
  if (focus) {
    box.querySelector(`[data-k="${focus}"]`).focus({preventScroll: true});
  }
  if (now?.kind) fill();
}

export const menus = {
  ask,
  fill,
  close,
  open,
  dock,
  BACK: f =>
    el(
      'button.btn.icon',
      {
        'data-k': 'tomenu',
        'aria-label': 'Back to the menu',
        title: 'Back to the menu',
        onclick: f,
      },
      icon(BACK),
    ),
  get kind() {
    return now && now.kind;
  },
  get on() {
    return !!now;
  },
};
