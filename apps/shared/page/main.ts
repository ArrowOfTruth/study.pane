import {adding} from './adding.ts';
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {calendar} from './calendar.ts';
import {
  SIDES,
  WHOLE,
  bar,
  groupsOf,
  hours,
  kept,
  minutesLeft,
  pagesOf,
  plays,
  plural,
  sectionsOf,
  sidesOf,
  tag,
  unfinished,
} from './chapters.ts';
import {colors} from './colors.ts';
import {BACK, GO, NEXT, PLAY, el, icon} from './el.ts';
import {words} from './map.ts';
import {act, beside, enlarge} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {study} from './study.ts';
import {tools} from './tools.ts';
import {hintOf} from '../rules/keys.ts';
import * as rules from '../rules/rules.ts';

const nav = document.querySelector('nav');
const body = document.querySelector('#body');
const problems = document.querySelector('#problems');
state.at = JSON.parse(localStorage.getItem('at') || '{}');

const {clock, counts, resumeAt, pageOf} = rules;
const WKSHT =
  'M11 20.500H6.500v-17h8l3.500 3.500v3.500M14 3.500v4h4M9.500 11.500h4M13.500 20.500l.5-2.700 5-5 2.200 2.200-5 5z';
const ANSWERS =
  'M6.500 3.500h8l3.500 3.500v13.500H6.500zM14 3.500v4h4M9.500 14l2 2 3.500-4';
const DOWN = 'M7 10l5 5 5-5';
const SLIDES = 'M3.500 5h17v11h-17zM12 16v4M8.500 20h7';
const HAS_ICON = {Wksht: WKSHT, Answers: ANSWERS, Slides: SLIDES};

/** A button for each of a course's, an exam's, or a chapter's files. */
const links = (c, at, all, k, but = []) =>
  all
    .map((l, n) =>
      l.gone || but.includes(l.kind)
        ? null
        : el(
            'button.btn',
            {
              'data-k': `${k}${n}`,
              title: l.label,
              onclick: () => pane.link(c.code, at, n),
            },
            l.short || l.label,
            tag(l.by),
          ),
    )
    .filter(Boolean);
/**
 * What only you can add to a course, in one line: how many chapters lack each
 * kind of file.
 */
function toAdd(units) {
  const n = {};
  for (const w of units.flatMap(u => u.waiting)) {
    n[w] = (n[w] || 0) + 1;
  }
  const all = Object.entries(n).map(([w, k]) => `${w.toLowerCase()} (${k})`);
  return all.length
    ? el(
        'p.missing.add',
        `Files only you can add: ${all.join(', ')}`,
        pane.can.add
          ? el(
              'button.btn.addone',
              {'data-k': 'addsome', onclick: () => adding.start()},
              'Add',
            )
          : null,
      )
    : null;
}

shape.onchange = () => {
  soon(true);
  draw();
};
// a phone has room for the list or the chapter, not both
export function side(list) {
  document.body.classList.toggle('atlist', list);
}

// the windows of the maps and the study guide go along
function keep() {
  if (apart.OWN) return;
  localStorage.setItem('at', JSON.stringify(state.at));
  if (pane.can.apart) pane.at(state.at);
}
/**
 * Go to a course's lab or lecture, where you were in it last, or to one of its
 * chapters.
 */
export function show(course, s, path) {
  if (apart.OWN) return apart.main('show', course, s, path);
  side(!path);
  const last = state.at.last || {};
  const k = `${course}|${s}`;
  if (path) last[k] = path;
  state.at = {...state.at, course, side: s, unit: path || last[k], last};
  tab = '';
  past = false;
  keep();
  draw();
  document.querySelector('main').scrollTop = 0;
}
// on a phone: which part of the chapter shows, or '' for its first. And whether
// the sections you've read do
let tab = '';
let past = false;

/** An exam or practical folds, and stays the way you left it on this device. */
const isOpen = (c, g) => (state.at.open || {})[`${c.code}|${g.id}`] ?? true;
function fold(c, g) {
  (state.at.open ||= {})[`${c.code}|${g.id}`] = !isOpen(c, g);
  keep();
  draw();
}

/**
 * One of a chapter's parts, as all of them are: its name, what's left of it at
 * the right, and one pane with everything in it (body: one list). It folds from
 * its name, and stays the way you left it on
 *  this device, for that chapter. On a phone, the ones that are tabs don't
 *  fold. `more`: what else its heading has.
 */
const TABS = new Set(['vids', 'reading', 'deck']);
const isShut = (u, id) => !!(state.at.shut || {})[`${u.path}|${id}`];
function folds(u, id, name, says, shut = isShut(u, id)) {
  const k = `${u.path}|${id}`;
  return el(
    'button.folds',
    {
      'aria-expanded': !shut,
      'data-k': `p${id}`,
      'data-fold': k,
      onclick: () => {
        if (shut) {
          delete state.at.shut[k];
        } else {
          (state.at.shut ||= {})[k] = 1;
        }
        keep();
        draw();
      },
    },
    el('span.its1', name, icon(DOWN)),
    says,
  );
}
function piece(u, id, name, says, inside, more = null) {
  const can = !(shape.is === 'small' && TABS.has(id));
  const shut = can && isShut(u, id);
  return el(
    `section.${id}`,
    el(
      `h2${shut ? '.shut' : ''}`,
      can
        ? folds(u, id, name, says)
        : el('span.folds', el('span.its1', name), says),
      more,
    ),
    ...(shut ? [] : inside),
  );
}
/**
 * Some of a pane's lines under a name of their own, such as one source's vids
 * or an optional book. It folds too.
 */
const group = (u, id, name, says, lines) => [
  el(`div.row.group${isShut(u, id) ? '.shut' : ''}`, folds(u, id, name, says)),
  ...(isShut(u, id) ? [] : lines),
];
/** Fold all of a chapter's parts, or when they all are, show them again. */
function foldAll() {
  const all = [...document.querySelectorAll('#body h2 [data-fold]')];
  const unfolded = all.filter(b => b.getAttribute('aria-expanded') === 'true');
  if (!all.length) return;
  for (const b of all) {
    if (unfolded.length) {
      (state.at.shut ||= {})[b.dataset.fold] = 1;
    } else {
      delete state.at.shut[b.dataset.fold];
    }
  }
  keep();
  draw();
}

/**
 * What the parts have for you right now, such as the notes of the class that's
 * on. As time goes by it's asked again, and only something new is drawn.
 */
export function soon(always) {
  // on a phone it's over the list too
  const its = parts.all.map(p => p.top?.()).filter(Boolean);
  const as = all => all.map(e => e.outerHTML).join('');
  const mine = shape.is === 'small' ? '.soon.above' : '#body .soon';
  for (const box of document.querySelectorAll('.soon')) {
    const want = box.matches(mine) ? its : [];
    if (always || as(want) !== as([...box.children])) {
      box.replaceChildren(...want);
    }
  }
}
setInterval(() => {
  if (!document.hidden && !pressed) soon();
}, 20e3);

/**
 * What there is to do right now, and a vid to go on with that isn't in this
 * chapter: above the chapter's reading. soon() fills in the first.
 */
function going(...first) {
  const it = unfinished();
  return el(
    'div.going',
    ...first,
    el('div.soon'),
    !it || it.x === state.now
      ? null
      : el(
          'button.btn.film',
          {
            id: 'resume',
            'data-k': 'go',
            title: `${it.c.name}, ${it.x.label} ${it.x.title}, stopped at ${clock(it.i.at)}`,
            onclick: () => open(it.c, it.i),
          },
          `Resume ${it.i.title}`,
          el(
            'span.num',
            ` ${it.x.label}, ${plays(it.i) ? `at ${clock(it.i.at)}` : 'on YouTube'}`,
          ),
        ),
  );
}

/**
 * A chapter's name, beside its number in the strip: while the mouse is over it
 * or the keyboard on it, or after a long press, which doesn't also open the
 * chapter.
 */
const label = (() => {
  const tip = el('div.tip', {hidden: '', 'aria-hidden': 'true'});
  const of = e => e.target.closest?.('.unit');
  let hold = 0;
  let held = false;
  document.body.append(tip);
  function point(b) {
    tip.hidden = !b || shape.is === 'small';
    if (tip.hidden) return;
    tip.replaceChildren(el('b', b.dataset.t), el('span.num', b.dataset.n));
    const r = b.getBoundingClientRect();
    tip.style.left = `${r.right + 10}px`;
    tip.style.top = `${Math.max(6, Math.min(innerHeight - tip.offsetHeight - 6, r.top + (r.height - tip.offsetHeight) / 2))}px`;
  }
  nav.addEventListener('pointerover', e => {
    if (e.pointerType === 'mouse') point(of(e));
  });
  nav.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') point();
  });
  nav.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) point(of(e));
  });
  for (const e of ['focusout', 'scroll']) {
    nav.addEventListener(e, () => point());
  }
  // what a long press showed stays until the next touch
  addEventListener(
    'pointerdown',
    () => {
      held = false;
      point();
    },
    true,
  );
  nav.addEventListener('pointerdown', e => {
    const b = of(e);
    if (b && e.pointerType !== 'mouse') {
      hold = setTimeout(() => {
        held = true;
        point(b);
      }, 450);
    }
  });
  for (const e of ['pointerup', 'pointercancel']) {
    addEventListener(e, () => clearTimeout(hold), true);
  }
  nav.addEventListener(
    'click',
    e => {
      if (held) {
        held = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true,
  );
  nav.addEventListener('contextmenu', e => {
    if (held || hold) e.preventDefault();
  });
  return point;
})();

export function draw() {
  label();
  const focus = document.activeElement && document.activeElement.dataset.k;
  problems.replaceChildren(
    ...[
      ...state.data.problems,
      ...colors.problems(),
      ...parts.all.flatMap(p => p.problems?.() || []),
    ].map(p => el('p', p)),
  );
  const c =
    state.data.courses.find(x => x.code === state.at.course) ||
    state.data.courses[0];
  if (!c) {
    tools.draw();
    body.replaceChildren(
      el('p', 'No course folders were found next to the pane.'),
    );
    return;
  }
  const sides = sidesOf(c);
  const was = state.at.side || (/\/lab\//.test(state.at.unit) ? 'lab' : '');
  const s = sides.includes(was)
    ? was
    : sides.includes('lec')
      ? 'lec'
      : sides[0] || '';
  const groups = groupsOf(c, s);
  const units = groups.flatMap(g => g.units);
  const u = units.find(x => x.path === state.at.unit) || units[0] || null;
  state.now = u;
  const g = groups.find(x => x.units.includes(u));

  // the chapters: round numbers in a strip, or on a phone a list with their
  // names
  const it = unfinished();
  nav.replaceChildren(
    ...[
      el('h1.phone', c.name, el('span', WHOLE[s] || '')),
      el(
        'button.btn.phone.until',
        {'data-k': 'untill', onclick: () => act('cal')},
        icon(calendar.icon),
        el('span.what', (g && calendar.until(c, g)) || 'Calendar'),
        icon(NEXT),
      ),
      el(
        'button.btn.phone.until',
        {'data-k': 'cardsl', onclick: () => act('cards')},
        icon(study.icon),
        el('span.what', `Flashcards: ${study.ready() || 'none'} ready`),
        icon(NEXT),
      ),
      u && nowCard(c, s, g, u),
      it &&
        el(
          'div.card.film.phone',
          el(
            'div.what',
            el('div', it.i.title),
            el('p.small.num', `${it.x.label}, stopped at ${clock(it.i.at)}`),
          ),
          el(
            'button.btn.dot',
            {'data-k': 'goon', onclick: () => open(it.c, it.i)},
            icon(PLAY),
            'Resume',
          ),
        ),
      ...groups.flatMap(x => {
        const all = x.units.map(y => counts(y));
        const d = all.reduce((n, y) => n + y[0], 0);
        const t = all.reduce((n, y) => n + y[1], 0);
        const on = isOpen(c, x);
        return [
          el(
            'h2',
            el(
              'button.fold',
              {
                'aria-expanded': on,
                'data-k': `g${x.id}`,
                title: `${x.label}: ${d} of ${t} completed`,
                onclick: () => fold(c, x),
              },
              el('span', x.label),
              t ? el('span.num', `${d} of ${t}`) : null,
            ),
          ),
          on && x.units.length
            ? el(
                'div.units',
                ...x.units.map(y => {
                  const [n, m] = counts(y);
                  return el(
                    'button.unit',
                    {
                      'aria-current': y === u,
                      'data-t': y.title,
                      'data-n':
                        n < m
                          ? `${m - n} of ${m} left`
                          : m
                            ? 'All completed'
                            : 'Nothing in it yet',
                      'aria-label': `${y.label}: ${y.title}, ${n} of ${m} completed`,
                      'data-k': y.path,
                      onclick: () => show(c.code, s, y.path),
                    },
                    el(
                      'span.no.num',
                      {style: `--part:${m ? (100 * n) / m : 0}%`},
                      y.label.replace(/^\D+/, '') || y.label,
                    ),
                    el('span.t', y.title),
                    el('span.n.num', `${n} of ${m}`),
                  );
                }),
              )
            : null,
        ];
      }),
    ].filter(Boolean),
  );

  const wide = shape.roomy;
  body.replaceChildren(
    ...[
      ...(u
        ? unit(c, g, u, wide)
        : [el('div.head', el('h1', c.name)), going()]),
      toAdd(units),
    ].filter(Boolean),
  );
  soon(true);
  beside({c, u, s, section: u && rules.current(sectionsOf(u))});
  if (focus) {
    document
      .querySelector(`[data-k="${CSS.escape(focus)}"]`)
      ?.focus({preventScroll: true});
  }
}

function open(c, i, how) {
  if (i.type === 'vid') localStorage.setItem('lastvid', `${c.code}|${i.id}`);
  pane.open(`${c.code}|${i.id}`, how);
}
/** Open the book at a printed page of this chapter. */
function openPage(c, u, printed) {
  const i = u.items.find(
    x =>
      x.type === 'reading' &&
      !x.optional &&
      x.file &&
      rules.pdfPage(x, printed),
  );
  if (i) open(c, i, {page: rules.pdfPage(i, printed)});
}
/**
 * Open the book where it says something: at, a flashcard's spot (places.py),
 * stands out there. False if this chapter's book hasn't got that page.
 */
function openSpot(c, u, [page, marks], first = []) {
  const i = [...first, ...sectionsOf(u)].find(
    x => x.file && x.type === 'reading' && page >= x.first && page <= x.last,
  );
  if (i) open(c, i, {page, marks});
  return !!i;
}

/** On a phone's list, the chapter you're in. */
function nowCard(c, s, g, u) {
  const [n, m] = counts(u);
  return el(
    'div.card.now.phone',
    {title: 'Open it', onclick: () => show(c.code, s, u.path)},
    el(
      'div.what',
      el('p.small', `${u.label}, ${g.label}`),
      el('h3', u.title),
      bar(m ? n / m : 0, `${n} of ${m} completed`),
    ),
    el(
      'div.end',
      el(
        'button.btn.dot.icon',
        {
          'data-k': 'now',
          'aria-label': `${u.label}: ${u.title}`,
          onclick: () => show(c.code, s, u.path),
        },
        icon(GO),
      ),
      el('p.small.num', `${n} of ${m}`),
    ),
  );
}

/** A half circle that fills up. */
function arc(n, m) {
  const s = icon('M10 60a46 46 0 0 1 92 0');
  const more = s.firstChild.cloneNode();
  const L = Math.PI * 46;
  s.setAttribute('viewBox', '0 0 112 66');
  more.setAttribute('class', 'wire full');
  more.setAttribute('stroke-dasharray', `${(L * n) / m} 999`);
  if (n) s.append(more);
  return el(
    'div.arc.num',
    {role: 'img', 'aria-label': `${n} of ${m} completed`},
    s,
    el('span', el('b', `${n}`), ` of ${m}`),
  );
}

function unit(c, g, u, wide) {
  const [n, all] = counts(u);
  const v = u.items.filter(i => i.type === 'vid');
  const box = i =>
    el(
      'label.tick',
      el('input', {
        type: 'checkbox',
        checked: !!i.done,
        'data-k': `t${i.id}`,
        'aria-label': `Completed: ${i.section || ''} ${i.title}`,
        onchange: e => pane.mark(`${c.code}|${i.id}`, e.target.checked),
      }),
    );
  const button = (i, text, how, cls = '', k = '') =>
    el(
      `button.btn${cls}`,
      {'data-k': `o${k}${i.id}`, onclick: () => open(c, i, how)},
      ...[text].flat(),
    );
  /** The title, which opens it. */
  const title = (i, ...what) =>
    i.file || i.type === 'vid'
      ? el(
          'button.what',
          {'data-k': `n${i.id}`, onclick: () => open(c, i)},
          ...what,
        )
      : el('div.what', ...what);

  // A section's part of the wksht goes with it, the way a vid's wksht goes with
  // the vid
  const books = u.items.filter(i => i.type === 'reading');
  const main = books.filter(i => !i.optional);
  const here = rules.current(main);
  const film = rules.current(v);
  const itsWksht = (i, small) => {
    const w =
      i.part && u.items.find(x => x.type === 'wksht' && x.book === i.book);
    return w
      ? el(
          'div.acts',
          ...[
            ['Wksht', WKSHT, 'wksht', 'w'],
            w.answers && ['Answers', ANSWERS, 'answers', 'a'],
          ]
            .filter(Boolean)
            .map(([text, d, part, k]) => {
              const b = button(
                i,
                small ? icon(d) : text,
                {part},
                small ? '.icon' : '',
                k,
              );
              if (small) {
                for (const a of ['aria-label', 'title']) {
                  b.setAttribute(a, text);
                }
              }
              return b;
            }),
        )
      : null;
  };
  // onto a day of the calendar
  const drag = (e, i) => calendar.drags(e, `${c.code}|${i.id}`);
  const line = (i, first) =>
    drag(
      el(
        `div.row.sec${i.done ? '.isdone' : ''}${first ? '.past' : ''}`,
        box(i),
        title(
          i,
          el('span.at.num', el('strong', i.section), el('span', pagesOf(i))),
          el('span.t', i.title),
        ),
        itsWksht(i, true),
      ),
      i,
    );
  const card = i => {
    const size = i.last - i.first + 1;
    const to = i.last - (pageOf(i) || i.first) + 1;
    return drag(
      el(
        'div.card.now',
        el(
          'div.top2',
          box(i),
          el(
            'div.what',
            el('h3', i.title),
            el(
              'p.num',
              `${i.section}, ${pagesOf(i)}, ${pageOf(i) ? `${plural(to, 'page')} left of ${size}` : plural(size, 'page')}`,
            ),
          ),
        ),
        bar(rules.readShare(i), `${size - to} of ${plural(size, 'page')} read`),
        el(
          'div.end',
          itsWksht(i),
          i.file
            ? button(
                i,
                [
                  icon(GO),
                  `${pageOf(i) ? 'Resume' : 'Start'} at p. ${rules.printedAt(i, pageOf(i) || i.first)}`,
                ],
                undefined,
                '.dot',
              )
            : null,
        ),
      ),
      i,
    );
  };
  const left = some => {
    const many = some.filter(i => !i.done).length;
    return el(
      'span.soft.num',
      some.length
        ? many
          ? `${many} of ${plural(some.length, 'section')} left`
          : 'All read'
        : '',
    );
  };
  // the ones before the first you haven't read: one line, until you ask
  const read = main.findIndex(i => !i.done);
  const first = read === -1 ? main.length : read;
  const others = [
    ...new Set(books.filter(i => i.optional).map(i => i.book)),
  ].map(b => books.filter(i => i.optional && i.book === b));
  // one that goes with no section
  const loose = u.items.filter(
    i =>
      i.type === 'wksht' &&
      i.file &&
      !books.some(r => r.book === i.book && r.part),
  );
  const reading = piece(
    u,
    'reading',
    'Reading',
    left(main),
    [
      books.length || loose.length || u.note
        ? el(
            `div.list.secs${first > 1 && !past ? '.folded' : ''}`,
            u.note && el('p.soft.note2', u.note),
            first > 1
              ? el(
                  'div.row.sum',
                  el('span.tick', icon('M5 12.500l4.500 4.500L19 7.500')),
                  el(
                    'span.what',
                    `${main[0].section} to ${main[first - 1].section} read`,
                  ),
                  el(
                    'button.btn',
                    {
                      'data-k': 'past',
                      'aria-expanded': past,
                      onclick: () => {
                        past = !past;
                        draw();
                      },
                    },
                    past ? 'Hide' : 'Show',
                  ),
                )
              : null,
            ...main.map((i, at) =>
              i === here ? card(i) : line(i, first > 1 && at < first),
            ),
            ...loose.map(i =>
              el(
                'div.row.sec',
                el('span'),
                title(i, el('span.t', i.title)),
                el('div.acts', button(i, 'Wksht')),
              ),
            ),
            ...others.flatMap(some =>
              group(
                u,
                `optional ${some[0].book}`,
                `Optional: ${some[0].bookName}`,
                left(some),
                some.map(i => line(i)),
              ),
            ),
          )
        : null,
    ].filter(Boolean),
  );
  // what the other parts have for this chapter: its flashcards, and your notes
  const its1 = Object.fromEntries(
    parts.all
      .map(p => [p.id, p.section?.(c, u)])
      .filter(([, s]) => s)
      .map(([id, s]) => [id, piece(u, s.id, s.name, s.says, s.body)]),
  );

  const toWatch = some => {
    const min = some
      .filter(i => !i.done)
      .reduce((sum, i) => sum + minutesLeft(i), 0);
    return el(
      'span.soft.num',
      min >= 1
        ? `${hours(min)} left`
        : some.every(i => i.done)
          ? 'All watched'
          : `${some.filter(i => !i.done).length} left`,
    );
  };
  const watch = i =>
    !plays(i)
      ? 'YouTube'
      : i.done
        ? 'Watch again'
        : resumeAt(i)
          ? `Resume at ${clock(i.at)}`
          : 'Watch';
  const small = (b, d, text) => {
    b.classList.add('icon');
    b.replaceChildren(icon(d));
    b.title = text;
    b.setAttribute('aria-label', text);
    return b;
  };
  const vid = i => {
    const pc = Math.floor(i.share * 100);
    const on = i === film;
    const its = u.items
      .filter(x => x.of === i.id && x.file)
      .map(w => [w, w.label.replace(/^Wksht (.)/, (m, a) => a.toUpperCase())]);
    const seen = kept(i) && pc > 0 && !i.done && `${pc}% watched`;
    const copy = !kept(i) && 'No saved copy, opens on YouTube';
    if (!on) {
      return drag(
        el(
          `div.row.sec.film1${i.done ? '.isdone' : ''}`,
          box(i),
          title(
            i,
            el(
              'span.at.num',
              el('strong', i.minutes ? hours(i.minutes) : 'Vid'),
              seen && el('span', seen),
            ),
            el('span.t', i.title, copy && el('span.small.soft', copy)),
          ),
          el(
            'div.acts',
            ...its.map(([w, text]) =>
              HAS_ICON[text]
                ? small(button(w, text), HAS_ICON[text], text)
                : button(w, text),
            ),
            i.done ? null : small(button(i, watch(i)), PLAY, watch(i)),
          ),
        ),
        i,
      );
    }
    return drag(
      el(
        'div.card.film',
        el(
          'div.top2',
          box(i),
          el(
            'div.what',
            el('span.t', i.title),
            el(
              'span.small.num',
              [i.minutes && hours(i.minutes), copy, seen]
                .filter(Boolean)
                .join(', '),
            ),
          ),
        ),
        kept(i) ? bar(i.share, `${pc}% watched`) : null,
        el(
          'div.end',
          its.length
            ? el('div.acts', ...its.map(([w, text]) => button(w, text)))
            : null,
          button(i, [icon(PLAY), watch(i)], undefined, '.dot'),
        ),
      ),
      i,
    );
  };
  // each source's vids together
  const from = [...new Set(v.map(i => i.by || ''))].map(by => [
    by,
    v.filter(i => (i.by || '') === by),
  ]);
  const vids = v.length
    ? piece(u, 'vids', 'Vids', toWatch(v), [
        el(
          'div.list.secs',
          ...from.flatMap(([by, theirs]) =>
            by || from.length > 1
              ? group(
                  u,
                  `by ${by}`,
                  tag(by) || 'From the course',
                  from.length > 1
                    ? toWatch(theirs)
                    : el('span.soft.num', plural(theirs.length, 'vid')),
                  theirs.map(x => vid(x)),
                )
              : theirs.map(x => vid(x)),
          ),
        ),
      ])
    : null;

  // Where the section you're on fits: beside the chapter when there's room for
  // the whole map, else its part of it here
  const fit = !wide && here && (u.fits || {})[here.section];
  const own = fit && (fit.chain || fit.words);
  const its = kind => u.links.findIndex(l => l.kind === kind && !l.gone);
  const opens = (kind, text) =>
    its(kind) < 0
      ? null
      : el(
          'button.btn',
          {'data-k': `f${kind}`, onclick: () => tools.open(kind)},
          text,
        );
  const where = own
    ? piece(
        u,
        'fits',
        `Where ${here.section} fits`,
        null,
        [
          el(
            'div.card.vid.chain',
            fit.chain
              ? el(
                  'div.steps',
                  ...fit.chain.map(([t, s, on]) =>
                    el(
                      `div${on ? '.on' : ''}`,
                      el('b', t),
                      s ? el('span', s) : null,
                    ),
                  ),
                )
              : null,
            fit.words ? words(c, u, fit.words) : null,
          ),
        ],
        el(
          'div.acts',
          opens('study.guide', 'Study guide'),
          opens('concept.map', 'Concept map'),
        ),
      )
    : null;
  const files = [
    ...links(c, u.path, u.links, 'l', [
      'wksht.answers',
      'concept.map',
      'study.guide',
    ]),
    ...links(c, g.id, g.links, g.id),
  ];
  const more = files.length ? el('div.links', ...files) : null;

  if (!tab || (tab === 'deck' && !its1.cards) || (tab === 'vids' && !vids)) {
    tab = vids ? 'vids' : 'reading';
  }
  document.querySelector('main').dataset.tab = tab;
  const pick = (id, text, many) =>
    el(
      'button.btn',
      {
        'aria-pressed': tab === id,
        'data-k': `tab${id}`,
        onclick: () => {
          tab = id;
          draw();
        },
      },
      text,
      many ? el('span.num', ` ${many}`) : null,
    );
  const go = unfinished();
  const ends = calendar.until(c, g);
  return [
    el(
      'div.phone.over',
      el(
        'button.btn.icon.tolist',
        {
          'data-k': 'list',
          'aria-label': 'All chapters',
          onclick: () => side(true),
        },
        icon(BACK),
      ),
      el('p.soft', `${u.label}, ${g.label}`),
      ...['concept.map', 'study.guide']
        .map(x => parts.of(x))
        .map(p =>
          its(p.id) < 0
            ? null
            : el(
                'button.btn.icon',
                {
                  'data-k': `top${p.id}`,
                  'aria-label': p.name,
                  onclick: () => tools.open(p.id),
                },
                icon(p.icon),
              ),
        ),
    ),
    el(
      'div.head',
      el(
        'div',
        el(
          'div.where',
          el(
            'p.soft',
            [
              `${c.name} ${SIDES[g.side] || ''}`.trim(),
              u.label,
              !ends && g.label,
            ]
              .filter(Boolean)
              .join(', '),
          ),
        ),
        el('h1', u.title),
        u.notTested && el('p.soft', `Not on the tests: ${u.notTested}`),
      ),
      all ? arc(n, all) : null,
    ),
    going(
      ends
        ? el(
            'button.btn.until',
            {
              'data-k': 'until',
              title: `The calendar${hintOf(state.hot, 'cal')}`,
              onclick: () => act('cal'),
            },
            icon(calendar.icon),
            el(
              'span',
              ends.split(', ')[0],
              ends.includes(', ')
                ? el('span.aday', ends.slice(ends.indexOf(', ')))
                : null,
            ),
          )
        : null,
    ),
    el(
      'div.phone.tabs',
      v.length ? pick('vids', 'Vids', v.filter(i => !i.done).length) : null,
      pick('reading', 'Reading', main.filter(i => !i.done).length),
      its1.cards ? pick('deck', 'Flashcards', study.ready(c, u)) : null,
      files.length || where ? pick('files', 'Files') : null,
    ),
    // always in this order (the user's, 2026.12.26)
    wide || !where
      ? el('div.cols', more, vids, reading, its1.cards, its1.notes)
      : el(
          'div.cols.two',
          el('div', more, vids, reading, its1.cards),
          el('div', where, its1.notes),
        ),
    u.notMade.length
      ? el('p.missing', `Not made yet: ${u.notMade.join(', ').toLowerCase()}`)
      : null,
    go
      ? el(
          'div.phone.float',
          el(
            'div.what',
            el('b', go.i.title),
            el(
              'span.small.num',
              [
                go.x !== u && go.x.label,
                go.i.minutes && `${hours(minutesLeft(go.i))} left`,
              ]
                .filter(Boolean)
                .join(', '),
            ),
          ),
          el(
            'button.btn.film',
            {
              'data-k': 'goin',
              'aria-label': `Resume at ${clock(go.i.at)}`,
              onclick: () => open(go.c, go.i),
            },
            icon(PLAY),
            clock(go.i.at),
          ),
        )
      : null,
  ];
}

/**
 * Where you are, for coming back to it (pane.here): the page starts over when
 * an update is installed, or when Android needed the room. Everything by its
 * name, since the lists are read again.
 */
function whereabouts() {
  return {
    at: state.at,
    tab,
    looks: state.looks,
    big: state.big,
    list: document.body.classList.contains('atlist'),
    down: document.querySelector('main').scrollTop,
    parts: Object.fromEntries(
      parts.all.filter(p => p.where).map(p => [p.id, p.where()]),
    ),
  };
}
export function leave() {
  for (const p of parts.all) {
    p.done?.();
  }
  if (asked && !apart.OWN) pane.here(JSON.stringify(whereabouts()));
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    leave();
  } else {
    soon();
  }
});
addEventListener('pagehide', leave);
/** Back to where you were, once everything has been read. */
function comeBack(w) {
  ({tab} = w);
  side(w.list);
  for (const p of parts.all) {
    if (w.parts && w.parts[p.id]) p.resume(w.parts[p.id]);
  }
  state.big = false;
  enlarge(w.big);
  draw();
  document.querySelector('main').scrollTop = w.down;
}

/**
 * Read everything, and show it. When it can't be shown where you were, it opens
 * as it always does, and when it can't be shown at all, it says why: never only
 * an empty window.
 */
export async function load(again) {
  let back = null;
  if (!asked && !apart.OWN) {
    try {
      back = JSON.parse((await pane.was()) || 'null');
    } catch {
      /* then it opens as it always does */
    }
  }
  const from = {at: state.at, looks: state.looks};
  try {
    await readAll(again, back);
  } catch (e) {
    console.error(e);
    try {
      if (!back) throw e;
      ({at: state.at, looks: state.looks} = from);
      [tab, state.big] = ['', false];
      document.body.classList.remove('big');
      await readAll(again);
    } catch (x) {
      problems.replaceChildren(
        el('p', `This can't be shown: ${x.message}.`),
        el(
          'button.btn.main',
          {'data-k': 'over', onclick: () => location.reload()},
          'Try again',
        ),
      );
    }
  }
}
async function readAll(again, back) {
  if (again) {
    for (const p of parts.all) {
      p.forget?.();
    }
  }
  if (back) {
    ({at: state.at, looks: state.looks} = back);
  }
  state.hot = await pane.keys();
  state.data = await pane.view(again);
  await colors.load();
  state.data.asked = ++asked;
  // it opens on the chapter, so that's what stays when the window gets narrow
  if (asked === 1 && shape.is !== 'small') side(false);
  redraw();
  // your notes and the flashcards, when they or your answers changed
  for (const p of parts.all) {
    if (await p.load?.()) redraw();
  }
  if (back) comeBack(back);
  // on from where you were in the panel, and then what was asked of it
  // meanwhile
  if (apart.OWN && asked === 1) {
    const w = await pane.mine();
    if (w) {
      apart.resume(w);
      state.looks = w.tab;
      redraw();
    }
    pane.began();
  }
}
let asked = 0;

/** Draw it again, or as soon as the button that's down is up. */
function redraw() {
  if (pressed) {
    late = true;
  } else {
    draw();
  }
}
// Drawing again puts new buttons in place of the old ones, so a click that has
// only begun would be lost. That's every click that also brings the window back
// to the front. So the list waits until the button or key is up.
let pressed = false;
let late = false;
let up = 0;
const press = on => {
  clearTimeout(up);
  pressed = on;
  if (!on && late) {
    late = false;
    draw();
  }
};
for (const e of ['pointerdown', 'keydown']) {
  addEventListener(e, () => press(true), true);
}
// the click comes right after, or for a finger or a pen, a moment later
for (const e of ['pointerup', 'pointercancel', 'keyup', 'click']) {
  addEventListener(
    e,
    x => {
      clearTimeout(up);
      up = setTimeout(
        press,
        x.type === 'pointerup' && x.pointerType !== 'mouse' ? 350 : 0,
        false,
      );
    },
    true,
  );
}
// the window's own, so not with true: pressing a button also takes the focus
// from the one used last
addEventListener('blur', () => press(false));
Object.assign(app, {
  draw,
  foldAll,
  leave,
  open,
  openPage,
  openSpot,
  redraw,
  show,
});
pane.onChange(() => load(false));
pane.onDrop?.(adding.dropped);
apart.begin();
let seen = Date.now();
// new files in the course folders
addEventListener('focus', () => {
  if (Date.now() - seen > 60_000) {
    seen = Date.now();
    load(true);
  }
});
load(true);
