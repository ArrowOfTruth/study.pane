// Class notes, all of them: the newest first, under their months, with the
// first words of what's typed and a small picture of what's written. One
// course's, or every one's. A click on the words opens the typed part, and on
// the picture the written one. What a note is, and its page, are in notes.ts.
import {state} from './app.ts';
import {SIDES} from './chapters.ts';
import {el, icon} from './el.ts';
import {notes} from './notes.ts';
import {frame} from './panel.ts';
import {parts} from './parts.ts';
import * as dates from '../rules/dates.ts';
import {hintOf, readKeys} from '../rules/keys.ts';
import {sure} from '../rules/sure.ts';
import type {Course, Side} from '../rules/list.ts';
import type {ClassNote} from '../rules/notebook.ts';

/** A small picture's button, and how it gets its picture once it's in sight. */
type Picture = HTMLButtonElement & {look?: () => Promise<void>};
/** The same once it's watched: by then it has that. */
type Watched = Element & {readonly look: () => Promise<void>};

let of = '';
let watch: IntersectionObserver | null = null; // of: the course whose notes show, or every one's
// the pictures there were, so one doesn't go away while it's asked for again
const seen = new Map<string, string>();
/**
 * The first lines of a typed note, each on one of its own, and a heading as
 * one.
 */
const start = (html: string) =>
  new DOMParser()
    .parseFromString(
      html
        .replaceAll(/<h[23]\b[^>]*>/g, '\n\u0001')
        .replaceAll(/<\/?(div|li|ul|ol|h2|h3|br)\b[^>]*>/g, '\n'),
      'text/html',
    )
    .body.textContent.split('\n')
    .map(x => x.replaceAll(/\s+/g, ' ').trim())
    .filter(x => x.replace('\u0001', '').trim())
    .slice(0, 4)
    .map(x =>
      x.startsWith('\u0001') ? el('b', x.slice(1).trim()) : el('span', x),
    );
const covered = (c: Course, side: Side, day: string) => {
  const x = (c.dates ?? {days: []}).days.find(d => d.day === day)?.[side];
  return x ? x.test || x.title : '';
};
function picture(c: Course, day: string, path: string) {
  const key = `${c.code}|${path}`;
  const b: Picture = el(
    'button.page1',
    {
      'data-k': `np${key}`,
      title: 'What you wrote',
      'aria-label': `Written notes, ${dates.long(day)}`,
      onclick: () => notes.write(c, path),
    },
    icon(notes.icon),
  );
  const put = (src: string | undefined) => {
    if (src) b.replaceChildren(el('img', {src, alt: ''}));
  };
  put(seen.get(key));
  b.look = async () => {
    const src = await pane.note(c.code, path);
    if (src) seen.set(key, src);
    put(src);
  };
  sure(watch, 'the watcher').observe(b);
  return b;
}
function draw() {
  watch?.disconnect();
  // only the pictures in sight are made
  watch = new IntersectionObserver(all => {
    for (const x of all) {
      if (x.isIntersecting) {
        sure(watch, 'the watcher').unobserve(x.target);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the pictures are watched
        void (x.target as Watched).look();
      }
    }
  });
  const all: ClassNote[] = notes.all();
  const its = state.data.courses.filter(c =>
    all.some(n => n.c.code === c.code),
  );
  const months: Array<{m: string; ns: ClassNote[]}> = [];
  if (!its.some(c => c.code === of)) of = '';
  for (const n of all.filter(x => !of || x.c.code === of)) {
    const m = dates.say(n.day, {month: 'long', year: 'numeric'});
    if (months.at(-1)?.m !== m) months.push({m, ns: []});
    sure(months.at(-1), 'a month').ns.push(n);
  }
  const row = ({c, side, day, typed, written}: ClassNote) =>
    el(
      'div.note1',
      el(
        'button.what',
        {
          'data-k': `nn${c.code}${side}${day}`,
          onclick: () =>
            typed
              ? notes.open(c, side, day, 'typed')
              : notes.write(c, sure(written[0], 'the pages')),
        },
        el('strong', dates.short(day)),
        el(
          'span.soft.small',
          [`${c.name} ${SIDES[side]}`, covered(c, side, day)]
            .filter(Boolean)
            .join(': '),
        ),
        typed
          ? el('span.start', ...start(typed.html))
          : el('span.start.soft', 'Written with the pen'),
      ),
      ...written.map(p => picture(c, day, p)),
    );
  return el(
    'div.cal.allnotes',
    parts.head(
      'class.notes',
      'Every course',
      'Class notes',
      its.length > 1
        ? el(
            'div.either',
            {role: 'group', 'aria-label': 'Whose notes show'},
            ...[
              ['', 'All'] satisfies [string, string],
              ...its.map((c): [string, string] => [c.code, c.name]),
            ].map(([k, text]) =>
              el(
                'button.btn',
                {
                  'aria-pressed': of === k,
                  'data-k': `nof${k}`,
                  onclick: () => {
                    of = k;
                    void frame();
                  },
                },
                text,
              ),
            ),
          )
        : null,
    ),
    months.length
      ? el(
          'div.courses3.one3',
          {'data-scroll': 'classnotes'},
          ...months.map(({m, ns}) =>
            el('section', el('h3', m), el('div.list', ...ns.map(x => row(x)))),
          ),
        )
      : el(
          'p.soft.says',
          `None yet. Notes begin from the button that shows on the main screen when a class is on, from a class's day in the calendar${hintOf(state.hot, 'notes') ? `, or with ${readKeys(sure(state.hot['notes']))}` : ''}.`,
        ),
  );
}
parts.add({
  id: 'class.notes',
  k: 'allnotes',
  name: 'Class notes',
  key: 'allnotes',
  icon: 'M7 4h11.500v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 17.500A2 2 0 0 1 7 16h11.500M9 8h6M9 11.500h4',
  draw,
  about: () => 'all',
  shut: () => {
    watch?.disconnect();
  },
});
