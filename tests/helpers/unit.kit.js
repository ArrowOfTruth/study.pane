// What the unit tests share: files of their own, a course, the Android app's
// page with a stand-in for the device, and a deck of flashcards.
import esbuild from 'esbuild';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import * as cards from '../../apps/shared/rules/cards.js';
import * as dates from '../../apps/shared/rules/dates.js';
import * as rules from '../../apps/shared/rules/rules.js';
import {HOME, PANE} from '../../apps/windows/where.js';

const read = f => fs.readFileSync(path.join(PANE, f), 'utf8');
const C = 'kite.101';
const V = 'vid:madeup01801';
const R = 'read:ch.18:hale:18-1';
const WAS = 'read:ch.18:18-1';

const folder = t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.'));
  t.after(() => fs.rmSync(d, {recursive: true, force: true}));
  return d;
};
const put = (f, d) => {
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d));
};
const mark = (p, id, done, was) => {
  p.change(C, id, {done: done ? new Date().toISOString() : null}, was);
  assert.deepEqual(p.save(), []);
};
const done = (p, id, was) => !!p.get(C).of(id, was).done;

// ---- the pages' own files, which a page loads as one script (build_pages.py)

const kept = {};
/**
 * One script of these lines and all they load. What they export is there as
 * `its`.
 */
const bundle = lines =>
  (kept[lines] ||= esbuild.buildSync({
    stdin: {contents: lines, resolveDir: PANE},
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'its',
    logLevel: 'silent',
  }).outputFiles[0].text);

// ---- the Android app's page, with a stand-in for the device

const snapshot = (item, more = {}) => ({
  format: rules.SNAPSHOT,
  saved: new Date().toISOString(),
  problems: [],
  ...more,
  courses: [
    {
      code: C,
      name: 'KITE 101',
      links: [],
      groups: [
        {
          id: 'g',
          links: [],
          units: [
            {
              path: 'u',
              links: [],
              items: [
                {
                  id: R,
                  type: 'reading',
                  file: 'x.pdf',
                  done: null,
                  set: 0,
                  ...item,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

function tablet(first) {
  const files = {};
  const said = [];
  const node = () => ({
    textContent: '',
    lines: [],
    append(...x) {
      this.textContent += x.map(e => e.textContent).join('');
    },
    replaceChildren(...x) {
      this.lines = x.map(e => e.textContent);
    },
  });
  const bar = node();
  const dev = {
    snap: first,
    marked: {},
    spots: {},
    sync: {
      on: true,
      ready: true,
      waiting: 0,
      asks: 0,
      doing: '',
      trouble: '',
      last: 0,
    },
    files,
    said,
    bar,
    offered: 0,
    sent: [],
    others: [],
    newer: '',
    device: {
      tablet: () => true,
      parts: () => '[]',
      edges: () => '[24,16]',
      snapshot: () => JSON.stringify(dev.snap),
      stamp: () => '1',
      has: () => true,
      update: () => dev.newer,
      offer: () => {
        dev.offered++;
      },
      mine: c => files[c] ?? '',
      far: () => '[]',
      sync: () => JSON.stringify(dev.sync),
      look() {},
      drive() {},
      choose: b => {
        dev.asked = b;
      },
      vids: x => {
        dev.vids = JSON.parse(x);
      },
      spots: () => JSON.stringify(dev.spots),
      spotted: (k, was) => {
        if (dev.spots[k] === was) delete dev.spots[k];
      },
      name: () => 'tab',
      keep: (c, s) => {
        if (dev.full) return false;
        files[c] = s;
        return true;
      },
      send: c => dev.sent.push(c),
      held: kind => dev.waiting?.[kind] ?? '',
      hold: (kind, changes) => ((dev.waiting ||= {})[kind] = changes),
      files: (c, ext) =>
        JSON.stringify([
          {device: 'tab', text: files[c + ext] || ''},
          ...dev.others,
        ]),
      stampOf: () => JSON.stringify(files),
      cardStamp: () => 'x',
      written: () => '[]',
      text: () => '',
      say: s => said.push(s),
      web: u => said.push(u),
      open: f => said.push(f),
      marks: () => JSON.stringify(dev.marked),
      marked: (k, was) => {
        if (dev.marked[k] === was) delete dev.marked[k];
      },
      wksht: (...a) => said.push(a.join(' ')),
    },
  };
  const box = vm.createContext({
    CSSStyleSheet: class {
      replaceSync() {}
    },
    localStorage: {getItem: () => null},
    matchMedia() {},
    visualViewport: null,
    device: dev.device,
    setInterval() {},
    addEventListener() {},
    document: {
      adoptedStyleSheets: [],
      createElement: node,
      addEventListener() {},
      querySelector: q =>
        q === '#tabletbar' ? bar : {classList: {toggle() {}}},
      documentElement: {style: {setProperty() {}}},
    },
    console,
  });
  box.window = box;
  vm.runInContext(
    bundle(
      "import './apps/android/page/tablet.js'; import './apps/shared/rules/notebook.js'; import './apps/shared/rules/palette.js'; import { app } from './apps/shared/page/app.js'; app.apart = { OWN: '' };",
    ),
    box,
  );
  dev.pane = box.window.pane;
  dev.item = async () =>
    (await dev.pane.view()).courses[0].groups[0].units[0].items[0];
  return dev;
}

// ---- the flashcards

const DAY = 864e5;
const NOON = Number(dates.at('2027-02-02'));
const deck = n => ({
  courses: {
    [C]: {
      [`${C}/lec/ch.18`]: {
        topics: [
          ['01 One', '18-1'],
          ['02 Two', '18-2'],
        ],
        cards: Array.from({length: n}, (_, k) => ({
          id: `C-${k}`,
          t: k < n / 2 ? 0 : 1,
          q: 'q',
          a: 'a',
          s: '',
        })),
      },
    },
  },
});
const unitOf = (exam, counts = [1, 1]) => ({
  code: C,
  name: 'KITE 101',
  dates: {
    days: exam
      ? [{day: exam, lec: {test: 'Exam 1', id: 'lec/exam.01', units: []}}]
      : [],
  },
  groups: [
    {
      id: 'lec/exam.01',
      units: [
        {
          path: `${C}/lec/ch.18`,
          items: ['18-1', '18-2'].map((section, n) => ({
            type: 'reading',
            section,
            printed: `${600 + 5 * n}`,
            first: 1,
            last: 5,
            done: counts[n] ? 'x' : null,
          })),
        },
      ],
    },
  ],
});
const every = (n, exam, lines = [], at = NOON, counts = [1, 1]) =>
  cards.all(deck(n), [unitOf(exam, counts)], {[C]: cards.replay(lines)}, at);
const key = k => `ch.18:C-${k}`;

export * as notes from '../../apps/shared/rules/notebook.js';
export * as colors from '../../apps/shared/rules/palette.js';
export {YOURS} from '../../apps/shared/rules/yours.js';
export {Progress} from '../../apps/windows/progress.js';
export {
  assert,
  fs,
  os,
  path,
  vm,
  HOME,
  PANE,
  read,
  bundle,
  rules,
  dates,
  cards,
  C,
  V,
  R,
  WAS,
  folder,
  put,
  mark,
  done,
  snapshot,
  tablet,
  DAY,
  NOON,
  deck,
  unitOf,
  every,
  key,
};
