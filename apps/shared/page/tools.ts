// What the menu with the three lines has (menus.ts): the calendar, the
// flashcards, the maps, and the app itself. It's the same list on every device,
// and nothing in it ever moves: one whose map isn't made yet is dim.
//   A long press, a right click, or the Menu key gives a button's menu. A menu
//   is only a shortcut: all of it can be reached without one.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {plural} from './chapters.ts';
import {aloud, el, icon} from './el.ts';
import {menus} from './menus.ts';
import {act, enlarge, fit, focusFirst, look, there, whereNow} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {defaults, keyTip, readKeys} from '../rules/keys.ts';
import * as rules from '../rules/rules.ts';
import {sure, wordsOf} from '../rules/sure.ts';
import type {Entry, Part} from './parts.ts';
import type {SyncState} from './pane.ts';

/** How a button looks now. n: how many of something wait. */
interface Looks {
  readonly name: string;
  readonly dim?: boolean;
  readonly warns?: boolean;
  readonly n?: number | string | null | undefined;
}
/** A button of the menu. */
interface Tool extends Looks {
  readonly id: string;
  /** Its action in keys.ts, and the part whose color it has. */
  readonly key: string;
  readonly its?: string;
  readonly icon: string;
  readonly title?: string;
  readonly on?: boolean;
  readonly off?: boolean;
  /** The part that can have a window of its own. */
  readonly pop?: string;
  readonly act: (how?: string) => unknown;
  readonly menu?: (() => Entry[] | Promise<Entry[]>) | undefined;
}

state.hot = defaults(); // until load() in main.ts has asked for yours
const PLAN = 'M7 4h10v16H7zM10 8h4M10 11.500h4M10 15h2.500';
const WHOLE1 = {lec: 'Lecture', lab: 'Lab'};
const SYNC =
  'M18.900 9.500A7.500 7.500 0 0 0 5.500 8.300M5.100 14.500a7.500 7.500 0 0 0 13.400 1.200M5.500 4.500v4h4M18.500 19.500v-4h-4';
const SETS = 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5';
const WHOLE =
  'M4.500 9V4.500H9M15 4.500h4.500V9M19.500 15v4.500H15M9 19.500H4.500V15';
const LARGER = 'M4 5h16v14H4zM11 5v14M17.500 12h-3.500M15.500 10l-2 2 2 2';
const PLUS1 = 'M12 5v14M5 12h14';
const LEAVE = 'M6.500 6.500l11 11M17.500 6.500l-11 11';
let told = ''; // what the Sync button says right after you press it

/**
 * What shows it beside the chapter, or on the whole window where there's no
 * room for that.
 */
const open = (id: string) => {
  if (apart.away(id, 'open', id)) return;
  const {alone} = parts.its(id);
  if (alone && state.looks !== id) {
    state.before = state.looks;
    state.from = whereNow();
  }
  if (fit.hidden || alone) {
    state.looks = id;
    enlarge(true);
  } else {
    look(id);
  }
  // one that has the whole window covers what you were on
  if (alone && !fit.contains(document.activeElement)) focusFirst();
};
/** A part's menu: what's in it happens there, so it's shown first. */
const menuOf = (p: Part) => {
  const its = p.menu;
  return (
    its &&
    (async () =>
      (await its()).map(([text, f]): Entry => [
        text,
        f &&
          (() => {
            open(p.id);
            f();
          }),
      ]))
  );
};

/** Have the Sync button say this for a moment, and a screen reader too. */
function say(says: string) {
  told = says || '';
  draw();
  if (told) {
    aloud([told]);
    setTimeout(() => {
      told = '';
      draw();
    }, 4000);
  }
}
async function signIn() {
  try {
    const its = await pane.signIn?.();
    if (typeof its === 'string') aloud([its]);
  } catch (e) {
    say(wordsOf(e));
  }
}
function sync() {
  const s = pane.status();
  if (s.state === 'off') {
    void signIn();
    return;
  }
  if (s.state === 'trouble' || s.state === 'asks') {
    void menu('sync');
    return;
  }
  told = 'Syncing';
  draw();
  aloud([told]);
  Promise.resolve(pane.sync())
    .then(say)
    .catch((e: unknown) => {
      say(wordsOf(e));
    });
}
/** The syllabus, for its key. */
function plan() {
  const t = list().find(x => x.id === 'plan');
  if (t && !t.off) t.act();
}
/** How the Sync button looks: its word, and a number of files that wait. */
const syncs = (s: SyncState): Looks =>
  told
    ? {name: told, dim: told === 'Syncing'}
    : {
        ok: {name: 'Sync'},
        busy: {name: 'Syncing', dim: true},
        trouble: {name: 'Not synced', warns: true},
        asks: {name: 'Not synced', warns: true},
        off: {name: 'Signed out', warns: true},
        waits: {name: 'Sync', n: s.n},
      }[s.state];

function list(): Tool[] {
  const {it} = state;
  const plans = !it
    ? []
    : it.c.links
        .map((l, n) => ({l, n}))
        .filter(
          ({l}) =>
            l.kind === 'syllabus' &&
            !l.gone &&
            (!l.side || !it.s || l.side === it.s),
        );
  const s = pane.status();
  const sy = syncs(s);
  // the parts between them are in the order of main.html, which is the one the
  // user asked for (2026.12.25)
  const all: Array<Tool | false> = [
    // named and done as in every other window
    shape.is !== 'small' && (!!it || pane.can.window)
      ? {
          id: 'full',
          name: 'Full screen',
          key: 'full',
          icon: WHOLE,
          act: () => {
            act('full');
          },
        }
      : false,
    // the Android app has only the one: there, that is full screen
    it && shape.is !== 'small' && pane.can.window
      ? {
          id: 'big',
          name: 'Whole window',
          key: 'big',
          icon: LARGER,
          title: 'What the right half shows, on the whole window',
          act: () => {
            enlarge(true);
          },
        }
      : false,
    ...parts.all
      .filter(
        p =>
          it &&
          p.row !== false &&
          !(shape.is === 'small' && ['calendar', 'cards'].includes(p.id)),
      )
      .map((p): Tool => ({
        id: p.k,
        name: p.name,
        key: p.key,
        its: p.id,
        icon: p.icon,
        on: !fit.hidden && it?.tab === p.id,
        pop: p.id,
        off: !there(p),
        n: p.count?.(),
        act: () => {
          open(p.id);
        },
        menu: menuOf(p),
      })),
    !!it && {
      id: 'plan',
      name: 'Syllabus',
      its: 'syllabus',
      key: 'syllabus',
      icon: PLAN,
      off: !plans.length,
      act: beside =>
        pane.link(it.c.code, null, sure(plans[0]).n, beside === 'beside'),
      menu: () =>
        plans.length < 2
          ? []
          : plans.map(({l, n}) => [
              [l.label, l.side ? WHOLE1[l.side] : '']
                .filter(Boolean)
                .join(', '),
              () => pane.link(it.c.code, null, n),
            ]),
    },
    it && pane.can.add
      ? {
          id: 'add',
          name: 'Add files',
          key: 'add',
          icon: PLUS1,
          n: state.data.adds,
          act: () => {
            open('adding');
          },
        }
      : false,
    {
      id: 'sync',
      ...sy,
      key: 'sync',
      icon: SYNC,
      title: s.how,
      act: sync,
      menu: (): Entry[] => [
        [
          [s.asOf ? `This list is from ${rules.when(s.asOf)}.` : '', s.more]
            .filter(Boolean)
            // each thing that waits has a line of its own
            .join(s.state === 'asks' ? '\n' : ' '),
        ],
        ...(s.asks && s.state !== 'off'
          ? [['Choose', () => pane.choose()] satisfies Entry]
          : []),
        s.state === 'off'
          ? ['Sign in', signIn]
          : ['Sync now', async () => pane.sync(true)],
        ['Settings', () => pane.settings()],
      ],
    },
    {
      id: 'set',
      name: 'Settings',
      key: 'settings',
      icon: SETS,
      act: () => pane.settings(),
    },
  ];
  return all.filter(x => x !== false);
}
/** The first key of an action, as it's read, or nothing. */
const keyOf = (a: string) => {
  const its = state.hot[a];
  return its?.length
    ? el('kbd.keys', {'aria-hidden': 'true'}, readKeys(its.slice(0, 1)))
    : null;
};
/**
 * One line of the menu: its icon, its name, and its key. The Sync button stays
 * in sight, since it says how it goes.
 */
const line = (t: Tool) =>
  el(
    `button.tool.row.line${t.warns ? '.warns' : ''}`,
    {
      'data-k': t.id,
      ...(t.its && {'data-its': t.its}),
      ...('on' in t && {'aria-pressed': t.on}),
      ...(t.off && {disabled: ''}),
      // while it syncs: dim, and the keyboard stays on it
      ...(t.dim && !t.off && {'aria-disabled': 'true'}),
      title: t.off ? `${t.name}: not made yet` : t.title || t.name,
      // the first one. Settings has both
      onclick: () => {
        if (t.dim) return;
        if (t.id !== 'sync') menus.close();
        t.act();
      },
      oncontextmenu: e => {
        e.preventDefault();
        void menu(t.id);
      },
    },
    icon(t.icon),
    el('span.name.t', t.name),
    t.n ? el('span.num.count', `${t.n}`) : null,
    t.off ? el('span.soft.small.yet', 'not made yet') : keyOf(t.key),
  );
const popped = (t: Tool) => {
  const b =
    !t.off &&
    (t.pop
      ? apart.button(t.pop)
      : t.id === 'plan'
        ? apart.button('syllabus', t.name, t.act)
        : null);
  return b ? el('div.toolrow', line(t), b) : line(t);
};
const lines = () => [
  el('h2', 'Menu'),
  el(
    'div.pickfrom.tools',
    {role: 'group', 'aria-label': 'Calendar, flashcards, maps, and the app'},
    ...list().map(x => popped(x)),
  ),
];
/**
 * What the menu's own button has to say while the menu is closed: that
 * something didn't sync, or else how many flashcards are ready.
 */
function mark(): {
  readonly warns?: boolean;
  readonly n?: Looks['n'];
  readonly says?: string;
} {
  const all = list();
  const syncing = all.find(t => t.id === 'sync');
  const some = all.find(t => t.id !== 'sync' && t.n);
  return syncing?.warns
    ? {warns: true, says: syncing.name.toLowerCase()}
    : some?.id === 'add'
      ? {n: some.n, says: `${plural(Number(some.n), 'file')} to add`}
      : some
        ? {n: some.n, says: `${some.n} ${some.name.toLowerCase()} ready`}
        : {};
}

/**
 * Show how things are now, on the menu's button, and in the menu while it's
 * open.
 */
function draw() {
  menus.dock();
}

/**
 * A button's menu: what it does, one under the other. A line with nothing to do
 * is only words.
 */
async function menu(id: string) {
  const t = list().find(x => x.id === id);
  if (!t?.menu || t.off) return;
  const all = (await t.menu()).filter(([text]) => text);
  const from = menus.kind === 'menu';
  if (!all.length || (menus.on && !from)) return;
  menus.ask(() => [
    el(
      'div.over3',
      from
        ? menus.BACK(() => {
            menus.open('menu');
          })
        : null,
      el('h2', t.name),
    ),
    el(
      'div.pickfrom',
      ...all.map(([text, f], n) =>
        f
          ? el(
              'button.row.line',
              {
                'data-k': `menu${n}`,
                onclick: () => {
                  menus.close();
                  f();
                },
              },
              el('span.t', text),
            )
          : el('p.soft.says', text),
      ),
    ),
  ]);
}
/** What leaves the whole window, at its upper right. */
const leave = () =>
  el(
    'button.btn.icon.leave',
    {
      'data-k': 'close',
      'aria-label': 'Close',
      title: apart.OWN
        ? 'Close: it goes back beside the chapter'
        : `Close${keyTip('Esc')}`,
      onclick: () => {
        if (apart.OWN) {
          void pane.back(apart.OWN);
        } else {
          enlarge(false);
        }
      },
    },
    icon(LEAVE),
  );

export const tools = {draw, lines, mark, leave, open, sync, plan, menu};

Object.assign(app, {tools});
