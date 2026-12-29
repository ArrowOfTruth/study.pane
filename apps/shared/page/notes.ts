// Class notes on the main screen: which there are, and opening one, to type on
// (editor.ts) or to write on with a pen. What a note is, and how those of
// several devices go together, is in rules/notebook.ts. All of them, by date,
// are in classnotes.ts.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {calendar} from './calendar.ts';
import {editor} from './editor.ts';
import {BACK, el, icon} from './el.ts';
import {whereNow} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {tools} from './tools.ts';
import * as dates from '../rules/dates.ts';
import {hintOf, keyTip} from '../rules/keys.ts';
import * as notebook from '../rules/notebook.ts';
import {sure} from '../rules/sure.ts';
import type {Section} from './parts.ts';
import type {Course, Side, Unit} from '../rules/list.ts';
import type {ClassNote, Note} from '../rules/notebook.ts';

/** Every note, as it was last read. */
interface Read {
  readonly stamp?: string;
  readonly by: Record<string, Record<string, Note | null>>;
  readonly written: Record<string, string[]> | undefined;
  readonly problems: string[];
}
/** Which part of a note to open. null: the only one there is a button for. */
type As = 'pen' | 'typed' | null;

const {gather, empty, place, title, head} = notebook;
// came: the list of all of them, when you came from there.
let list: Read | null = null;
let came = '';
let goBack: (() => void) | null = null; // puts the keyboard back where it was before them
// list: { stamp, by: { course: { key: best } }, written: { course: [key] },
// problems }
/** Read them again. False when nothing changed. */
async function load() {
  const d = await pane.yours('notes', list?.stamp ?? '');
  if (!d) return false;
  const by: Read['by'] = {};
  const problems = [...(d.problems || [])];
  for (const [c, files] of Object.entries(d.files)) {
    const g = gather(files);
    by[c] = g.notes;
    problems.push(
      ...g.problems.map(
        p =>
          `Some of your notes for ${c} can't be read: ${p}. Nothing will be written over them.`,
      ),
    );
  }
  list = {stamp: d.stamp, by, written: d.written, problems};
  return true;
}
const typed = (code: string, key: string) => {
  const n = list?.by[code]?.[key];
  return n && !empty(n.html) ? n : null;
};
/**
 * What's written with the pen in a class: usually one file, or more when two
 * devices began one.
 */
const written = (code: string, key: string) =>
  ((list && sure(list.written, 'what is written')[code]) ?? [])
    .filter(p => p.startsWith(`product/notes/${key.replaceAll('-', '.')}/`))
    .toSorted((a, b) => a.length - b.length);
const has = (c: Course, side: Side, day: string) =>
  !!typed(c.code, `${side}/${day}`) ||
  written(c.code, `${side}/${day}`).length > 0;
const TYPE =
  'M4 6.500h16v11H4zM7 10h.010M10.300 10h.010M13.700 10h.010M17 10h.010M8 14h8';
const PEN = 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3';
/**
 * Open a class's notes: the page to write on where there's a pen, and the one
 * to type on where there isn't, whichever part you used last (the user's
 * choice, 2026.12.25). The other is a button away.
 */
function open(
  c: Course,
  side: Side,
  day: string,
  as: As = pane.can.pen ? 'pen' : 'typed',
) {
  const key = `${side}/${day}`;
  if (as === 'pen') {
    write(c, key);
    return;
  }
  if (apart.away('notes', 'note', c.code, side, day, as)) return;
  // from outside them: that's where Esc goes back to, also when this one shows
  if (!document.activeElement?.closest('.notes')) goBack = whereNow();
  const on = editor.now();
  if (on && on.key === key && on.c.code === c.code && editor.shown()) {
    editor.focus();
    return;
  }
  editor.done();
  const n = list?.by[c.code]?.[key];
  editor.begin({
    c,
    side,
    day,
    key,
    html: n ? n.html : '',
    at: n ? n.at : 0,
    saw: n ? n.saw : {},
  });
  if (state.it && state.it.tab !== 'notes') {
    came = state.it.tab === 'class.notes' ? state.it.tab : '';
  }
  tools.open('notes');
  if (shape.roomy) editor.focus();
}
/** The written part. Where there's no pen, it's there to read. */
// one you added from somewhere else (adding.ts) never takes the place of the
// class's own pages
const pages = (code: string, key: string) =>
  written(code, key).find(p => !p.includes('.added.')) ||
  `${place(code, key)}.pdf`;
const rest = (code: string, key: string) =>
  written(code, key).filter(p => p !== pages(code, key));
function write(c: Course, key: string, path = pages(c.code, key)) {
  editor.done();
  // what's typed beside the written part shows here when you're back
  const e = document.activeElement;
  if (e instanceof HTMLElement || e instanceof SVGElement) e.blur();
  pane.write(c.code, path, head(c, key));
}
/**
 * The notes of the class that's on now, or was last. Before there was any:
 * today's, for the course that shows.
 */
function current() {
  const x = dates.classAt(state.data.courses, new Date());
  if (x) {
    open(x.c, x.side, x.day);
  } else if (state.it) {
    open(state.it.c, state.it.s || 'lec', dates.iso(new Date()));
  }
}
/**
 * The class that's on, about to begin, or just over: its button on the main
 * screen.
 */
function top() {
  const x = dates.classNow(state.data.courses, new Date());
  if (!x) return null;
  return el(
    'button.btn.main.now3',
    {
      'data-k': 'classnow',
      title: `${title(x.c, x.side)}, ${dates.long(x.day)}${hintOf(state.hot, 'notes')}`,
      onclick: () => open(x.c, x.side, x.day),
    },
    icon(PEN),
    has(x.c, x.side, x.day) ? 'Go on with notes' : 'Start notes',
    el('span.num', `${title(x.c, x.side)}, ${x.says}`),
  );
}
/**
 * Every class with notes, the newest first: { c, side, day, typed: the note, or
 * null, written: its files }.
 */
const all = (): ClassNote[] =>
  !list
    ? []
    : state.data.courses
        .flatMap(c =>
          [
            ...new Set([
              ...Object.keys(list?.by[c.code] ?? {}),
              ...(sure(list?.written, 'what is written')[c.code] ?? []).map(p =>
                p.split('/').slice(2, 4).join('/').replaceAll('.', '-'),
              ),
            ]),
          ]
            .map(key => ({
              c,
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a note's key starts with its side
              side: key.slice(0, 3) as Side,
              day: key.slice(4),
              typed: typed(c.code, key),
              written: written(c.code, key),
            }))
            .filter(n => n.typed ?? n.written.length),
        )
        .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
/**
 * The buttons for a class: where there's a pen, one to write and one to type.
 */
function button(c: Course, side: Side, day: string) {
  const key = `${side}/${day}`;
  const one = (as: As, there: unknown, text: [string, string]) =>
    el(
      'button.btn',
      {
        'data-k': `n${as || ''}${c.code}${side}${day}`,
        title: `${title(c, side)}, ${dates.short(day)}`,
        onclick: () => open(c, side, day, as),
      },
      icon(as === 'typed' ? TYPE : PEN),
      there ? text[1] : text[0],
    );
  return pane.can.pen
    ? el(
        'div.acts',
        one('pen', written(c.code, key).length, [
          'Write notes',
          'Written notes',
        ]),
        one('typed', typed(c.code, key), ['Type notes', 'Typed notes']),
      )
    : one(null, has(c, side, day), ['Take notes', 'Notes']);
}
/**
 * A chapter's own part of the main screen: the classes that covered it and have
 * notes.
 */
function section(c: Course, u: Unit): Section | null {
  const days = (c.dates ?? {days: []}).days.flatMap(d =>
    (['lec', 'lab'] satisfies Side[])
      .filter(
        s =>
          d[s] &&
          (d[s].units ?? []).some(p => u.path.endsWith(p)) &&
          has(c, s, d.day),
      )
      .map((s): [Side, string] => [s, d.day]),
  );
  return days.length
    ? {
        id: 'mynotes',
        name: 'Your notes',
        says: el(
          'span.soft.num',
          days.length === 1 ? '1 class' : `${days.length} classes`,
        ),
        body: [
          el(
            'div.list.secs',
            el(
              'div.row.acts',
              ...days.map(([s, d]) =>
                el(
                  'button.btn',
                  {'data-k': `u${s}${d}`, onclick: () => open(c, s, d)},
                  icon(PEN),
                  dates.short(d),
                ),
              ),
            ),
          ),
        ],
      }
    : null;
}

function draw() {
  const root = editor.typing();
  const {c, side, day, key} = sure(editor.now(), 'the note');
  const either = (
    id: string,
    text: string,
    more: {readonly onclick: () => void},
  ) =>
    el(
      'button.btn',
      {'data-k': `as${id}`, 'aria-pressed': id === 'typed', ...more},
      text,
    );
  const heading = parts.head(
    'notes',
    [title(c, side), el('span.kept1')],
    shape.roomy ? dates.long(day) : dates.short(day),
    el(
      'div.either',
      {role: 'group', 'aria-label': 'Which part of the notes'},
      ...rest(c.code, key).map((p, n) =>
        either(`pen${n + 2}`, `Written ${n + 2}`, {
          onclick: () => write(c, key, p),
        }),
      ),
      either('pen', 'Written', {onclick: () => write(c, key)}),
      either('typed', 'Typed', {
        onclick: () => localStorage.setItem('notes.as', 'typed'),
      }),
    ),
  );
  heading.prepend(
    el(
      'button.btn.icon',
      {
        'data-k': 'today1',
        'aria-label': came ? 'Back to all class notes' : 'Back to the calendar',
        title: `${came ? 'Back to all class notes' : 'Back to the calendar'}${keyTip('Esc')}`,
        onclick: back,
      },
      icon(BACK),
    ),
  );
  root.prepend(heading);
  return root;
}
/** Something changed around it. */
function refresh() {
  const on = editor.now();
  if (on) editor.takes(list?.by[on.c.code]?.[on.key]);
}
/** Back to the class's day in the calendar, or to all of them. */
function back() {
  const on = editor.now();
  if (!on) return false;
  const {day} = on;
  editor.shut();
  if (came) {
    tools.open(came);
  } else {
    calendar.at(day);
  }
  goBack?.();
  return true;
}
editor.hears.kept = on => {
  ((list ??= {by: {}, written: {}, problems: []}).by[on.c.code] ??= {})[
    on.key
  ] = {html: on.html, at: on.at, saw: on.saw};
};

const {now, done, shut} = editor;

// its buttons are in the calendar and on a chapter's page
export const notes = {
  id: 'notes',
  k: 'notes',
  name: 'Notes',
  key: 'notes',
  icon: PEN,
  row: false,
  there: () => !!now(),
  about: () => {
    const on = sure(now(), 'the note');
    return `${on.c.code}|${on.key}`;
  },
  start: current,
  load,
  draw,
  refresh,
  back,
  shut,
  done,
  section,
  top,
  problems: () => (list ? list.problems : []),
  where: () => {
    const on = now();
    return on ? [on.c.code, on.key] : null;
  },
  resume: ([code, key]: [code: string, key: string]) => {
    const c = state.data.courses.find(x => x.code === code);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a note's key: its side and day
    if (c) open(c, ...(key.split('/') as [Side, string]), 'typed');
  },
  open,
  all,
  write: (c: Course, path: string) =>
    write(c, path.split('/').slice(2, 4).join('/').replaceAll('.', '-'), path),
  button,
  has,
  now,
};
parts.add(notes);

Object.assign(app, {notes});
