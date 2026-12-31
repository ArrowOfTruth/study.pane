// Add files: many at once, or one where the pane says it's missing. Each has a
// line: what it looks like, where it goes, and what gets made from it. All of
// that can be changed here, and nothing is copied before you press Add. What a
// file is gets worked out on the computer (apps/windows/adding.ts). Only where
// pane.can.add: on the tablet and phone, Android's Share gives the pane a file,
// and it waits here.
import {app, state} from './app.ts';
import {plural} from './chapters.ts';
import {aloud, el, focused, icon, its} from './el.ts';
import {fit, focusFirst, frame} from './panel.ts';
import {parts} from './parts.ts';
import {tools} from './tools.ts';
import {sure} from '../rules/sure.ts';
import type {Course, Unit} from '../rules/list.ts';
import type {Added, ChoiceOfKind, Places, ToAddTo} from './pane.ts';

/** A file's line. */
interface Line {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly choices: ChoiceOfKind[];
  what: string;
  where: string;
  on: boolean;
  looked: boolean;
  there?: boolean;
  wrong?: string;
}

const UP = 'M12 16V5M7.500 9.500L12 5l4.500 4.500M5 16v3h14v-3';
const ADD = 'M12 5v14M5 12h14';
const KIND = 'what it looks like';
const PLACE = 'where it goes';
const HEADS = [
  '',
  'File',
  'What it looks like',
  'Kind',
  'Where it goes',
  'What gets made from it',
];
const TAGS = {source: 'Source', own: 'Your notes'};
let rows: Line[] = [];
let places: Places = {};
let told = '';
let busy = false;

const what = (r: Line) => r.choices.find(x => x.id === r.what);
const ready = (r: Line) => {
  const x = what(r);
  return !!x && (!x.at || !!r.where);
};
const inLab = (r: Line) => r.where.includes('|lab/');
const by = (r: Line) =>
  places['unit']?.find(p => p.all.some(([v]) => v === r.where))?.by ?? '';
/**
 * The same thing has its own name in a lab, and the professor has one in each
 * course.
 */
const label = (r: Line, x: ChoiceOfKind) =>
  x.id === 'handout' && inLab(r)
    ? 'Lab handout'
    : by(r)
      ? x.label.replace(/^The professor/, by(r))
      : x.label;
const makes = (r: Line) => {
  const x = what(r);
  return (
    r.wrong ||
    (!r.looked
      ? 'Looking at it'
      : !x
        ? 'Pick what it is, or leave it for Claude to look at'
        : r.there
          ? "It's in your course already"
          : inLab(r)
            ? x.says.replace('the wksht', 'the lab wksht')
            : x.says)
  );
};
const again = () => {
  if (state.it?.tab === 'adding' && !fit.hidden) {
    state.shows = '';
    void frame();
  }
};

/** New lines, each looked at in turn. */
async function take(got: ToAddTo | null) {
  if (!got?.rows.length) return;
  places = got.places;
  told = '';
  const more = got.rows
    .filter(r => !rows.some(x => x.id === r.id))
    .map((r): Line => ({on: false, looked: false, what: '', where: '', ...r}));
  rows.push(...more);
  tools.open('adding');
  again();
  const left = [...more];
  const read = async () => {
    for (let r; (r = left.shift());) {
      if (!r.looked) {
        const g = (await pane.adding('guess', r.id)) ?? {};
        Object.assign(r, g, {looked: true, on: !!g.sure && !g.there});
      }
      again();
    }
  };
  await Promise.all([read(), read(), read()]);
}
/** Pick files, from anywhere on the computer. */
const choose = async () => take(await pane.adding('choose'));
/**
 * One that's missing: what it is and where it goes is known already, so it's
 * there at once. When something is in the way, its line says what. at:
 * "kite.101/lec/ch.18|slides".
 */
async function one(at: string, ids?: number[]) {
  const got = await pane.adding('one', at, ids);
  // else it's there, and the lists say so by themselves
  if (got && 'rows' in got) await take(got);
}
async function put() {
  const go = rows.filter(r => r.on && ready(r));
  if (!go.length || busy) return;
  const held = focused(document.documentElement) === 'put';
  busy = true;
  told = `Adding ${plural(go.length, 'file')}`;
  again();
  aloud([told]);
  const its1 = await pane.adding(
    'put',
    go.map(({id, what: kind, where}) => ({id, what: kind, where})),
  );
  const got = new Map(
    sure(its1, 'what became of them').map((x): [number, Added] => [x.id, x]),
  );
  busy = false;
  const done = go.filter(r => got.get(r.id)?.ok);
  const made = done.some(r => !what(r)?.says.startsWith('Nothing'));
  for (const r of go) {
    if (!got.get(r.id)?.ok) {
      Object.assign(r, {
        wrong: got.get(r.id)?.wrong || "It couldn't be added.",
        on: false,
      });
    }
  }
  rows = rows.filter(r => !done.includes(r));
  told = done.length
    ? `${plural(done.length, 'file')} added.${made ? ' What gets made is on the list for Claude.' : ''}`
    : '';
  again();
  aloud([
    told,
    ...go.filter(r => !done.includes(r)).map(r => `${r.name}: ${r.wrong}`),
  ]);
  // there's nothing to add now, so the button can't keep the keyboard
  if (held && document.activeElement === document.body) focusFirst();
}
function clear() {
  void pane.adding(
    'clear',
    rows.map(r => r.id),
  );
  rows = [];
  told = '';
  again();
}

function line(r: Line) {
  const x = what(r);
  const isSure = ready(r) && !r.wrong;
  const all = x?.at ? (places[x.at] ?? []) : [];
  const set = (k: 'what' | 'where', v: string) => {
    r[k] = v;
    r.wrong = '';
    r.there = false;
    r.on = ready(r);
    again();
  };
  const pick = (
    k: 'what' | 'where',
    name: string,
    first: string,
    options: HTMLElement[],
  ) =>
    el(
      'select',
      {
        'data-k': `${k}${r.id}`,
        'aria-label': `${r.name}: ${name}`,
        ...(!r.looked && {disabled: ''}),
        onchange: e => {
          set(k, its(e, HTMLSelectElement).value);
        },
      },
      ...(first ? [el('option', {value: ''}, first)] : []),
      ...options,
    );
  const option = (v: string, text: string, now: string) =>
    el('option', {value: v, ...(v === now && {selected: ''})}, text);
  return el(
    `div.fr${isSure || !r.looked ? '' : '.unsure'}`,
    el('input', {
      type: 'checkbox',
      checked: r.on,
      'data-k': `on${r.id}`,
      'aria-label': `Add ${r.name}`,
      ...(!ready(r) && {disabled: ''}),
      onchange: e => {
        r.on = its(e, HTMLInputElement).checked;
        again();
      },
    }),
    el('span.name2', r.name, r.from ? el('span.soft.small', r.from) : null),
    pick(
      'what',
      KIND,
      x ? '' : r.looked ? 'Not sure' : 'Looking at it',
      r.choices.map(o => option(o.id, label(r, o), r.what)),
    ),
    x?.tag
      ? el(`span.kind2.${x.tag}`, TAGS[x.tag])
      : el('span.kind2.unknown', '?'),
    x && !x.at
      ? el('span')
      : pick(
          'where',
          PLACE,
          r.where ? '' : x ? 'Pick where' : r.looked ? 'Pick a course' : '',
          x
            ? all.map(p =>
                el(
                  'optgroup',
                  {label: p.course},
                  ...p.all.map(([v, text]) => option(v, text, r.where)),
                ),
              )
            : [],
        ),
    el('span.makes.soft', makes(r)),
  );
}
function draw() {
  const n = rows.filter(r => r.on && ready(r)).length;
  return el(
    'div.cal.adds',
    parts.head(
      'adding',
      told || 'Nothing is copied until you say Add',
      'Add files',
      rows.length
        ? el(
            'button.btn',
            {'data-k': 'clear', onclick: clear},
            'Clear the list',
          )
        : null,
      el(
        'button.btn.main',
        {
          'data-k': 'put',
          ...(!n && !busy && {disabled: ''}),
          ...(busy && {'aria-disabled': 'true'}),
          onclick: put,
        },
        n ? `Add ${plural(n, 'file')}` : 'Add',
      ),
    ),
    el(
      'div.files',
      {'data-scroll': 'adding'},
      el(
        'div.drop1',
        icon(UP),
        el(
          'span',
          el('b', 'Drop files here,'),
          ' as many as you like, or a whole folder',
        ),
        el('button.btn', {'data-k': 'choose', onclick: choose}, 'Choose files'),
      ),
      rows.length
        ? el(
            'div.ft',
            el('div.fr.heads', ...HEADS.map(h => el('span', h))),
            ...rows.map(x => line(x)),
          )
        : null,
      el(
        'p.soft',
        "Your originals stay where they are. Each copy gets the course's own way of naming, and a file that's there already is never written over. What gets made waits in a list for Claude, who tells you when it's done.",
      ),
    ),
  );
}
const me = {
  id: 'adding',
  k: 'adding',
  name: 'Add files',
  key: 'add',
  icon: ADD,
  row: false,
  alone: true,
  about: () => 'files',
  draw,
  there: () => pane.can.add,
  take,
  one,
  /**
   * Files were dropped on the window, or on a line that says something is
   * missing.
   */
  dropped: async (ids: number[], at?: string) =>
    at ? one(at, ids) : take(await pane.adding('dropped', ids)),
  // and what the tablet or phone was given
  start: async () => {
    tools.open('adding');
    await take(await pane.adding('waiting'));
  },
  /** The button on a line that says something is missing. */
  button: (_: Course, u: Unit, kind: string) =>
    pane.can.add
      ? el(
          'button.btn.addone',
          {
            'data-k': `add${u.path}|${kind}`,
            'data-add': `${u.path}|${kind}`,
            title: 'Pick the file, or drop it here',
            onclick: async () => one(`${u.path}|${kind}`),
          },
          icon(ADD),
          'Add',
        )
      : null,
};

export const adding = me;
parts.add(adding);

Object.assign(app, {adding});
