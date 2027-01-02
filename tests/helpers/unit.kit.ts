// What the unit tests share: files of their own, a course, the Android app's
// page with a stand-in for the device, and a deck of flashcards.
import {buildSync} from 'esbuild';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {TestContext} from 'node:test';
import vm from 'node:vm';
import type {
  KeptVid,
  Snapshot,
  SyncStatus,
  TabletDevice,
} from '../../apps/android/page/device.ts';
import type {Pane} from '../../apps/shared/page/pane.ts';
import * as cards from '../../apps/shared/rules/cards.ts';
import * as dates from '../../apps/shared/rules/dates.ts';
import type {DeckList} from '../../apps/shared/rules/deck.ts';
import type {
  Course,
  DeviceFile,
  ShownItem,
} from '../../apps/shared/rules/list.ts';
import * as rules from '../../apps/shared/rules/rules.ts';
import {sure, readOwn} from '../../apps/shared/rules/sure.ts';
import {HOME, PANE} from '../../apps/windows/where.ts';
import type {Item} from '../../apps/windows/syncing/cloud.ts';
import type {Drive} from '../../apps/windows/syncing/onedrive.ts';
import type {Progress} from '../../apps/windows/progress.ts';

// ---- what's handed over that isn't all there, or isn't right

/** As much of a thing as a test gives of it, with its names still checked. */
type Part<T> = T extends (...a: never[]) => unknown
  ? T
  : T extends object
    ? {[K in keyof T]?: Part<T[K]> | undefined}
    : T;
/** Only the parts of a thing that are looked at, in place of the whole. */
const standIn = <T>(part: Part<T>): T =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test gives only what's looked at
  part as unknown as T;
/** A value that's wrong on purpose, handed over as a right one. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller says what it's handed over as
const wrong = <T>(it: unknown): T =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- wrong on purpose
  it as T;
/** What a script run in a box of its own gives: its types are the script's. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller says what the script gives
const ran = <T>(box: vm.Context, code: string): T =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the script's own
  vm.runInContext(code, box) as T;

const read = (f: string) => fs.readFileSync(path.join(PANE, f), 'utf8');
const C = 'kite.101';
const V = 'vid:madeup01801';
const R = 'read:ch.18:hale:18-1';
const WAS = 'read:ch.18:18-1';

const folder = (t: TestContext) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.'));
  t.after(() => fs.rmSync(d, {recursive: true, force: true}));
  return d;
};
const put = (f: string, d: unknown) => {
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d));
};
const mark = (p: Progress, id: string, done: boolean, was?: string) => {
  p.change(C, id, {done: done ? new Date().toISOString() : null}, was);
  assert.deepEqual(p.saveNow(), []);
};
const done = (p: Progress, id: string, was?: string) =>
  !!p.get(C).of(id, was).done;

// ---- the pages' own files, which a page loads as one script (build_pages.py)

const kept: Record<string, string> = {};
/**
 * One script of these lines and all they load. What they export is there as
 * `its`.
 */
const bundle = (lines: string) =>
  (kept[lines] ||= sure(
    buildSync({
      stdin: {contents: lines, resolveDir: PANE},
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'its',
      logLevel: 'silent',
    }).outputFiles[0],
  ).text);

// ---- the Android app's page, with a stand-in for the device

const snapshot = (
  item: Part<Snapshot['courses'][0]['groups'][0]['units'][0]['items'][0]>,
  more: Partial<Pick<Snapshot, 'format' | 'saved' | 'problems'>> = {},
) =>
  standIn<Snapshot>({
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

/** What a line of the stand-in's page shows. */
interface Shows {
  textContent: string;
  lines: string[];
  append: (...x: Array<Pick<Shows, 'textContent'>>) => void;
  replaceChildren: (...x: Array<Pick<Shows, 'textContent'>>) => void;
}
/** What the stand-in answers of what the device has. A test may change these. */
type Device = {-readonly [K in keyof TabletDevice]?: TabletDevice[K]};
/** What tablet.ts puts on its page, of what the tests ask. */
type TabletPane = Pick<
  Pane,
  | 'view'
  | 'status'
  | 'choose'
  | 'mark'
  | 'plan'
  | 'open'
  | 'keep'
  | 'yours'
  | 'stopped'
  | 'write'
>;
/** The stand-in: what's on the made-up device, and what a test sees of it. */
interface Tab {
  snap: Snapshot;
  marked: Record<string, string>;
  spots: Record<string, string>;
  sync: Omit<SyncStatus, 'running'>;
  files: Record<string, string>;
  said: string[];
  bar: Shows;
  offered: number;
  sent: string[];
  others: DeviceFile[];
  /** What couldn't be written, by its kind. */
  waiting: Record<string, string>;
  newer: string;
  /** The device can't write: keep() says no. */
  full?: boolean;
  asked?: boolean;
  vids?: Record<string, KeptVid>;
  device: Device;
}

/** waiting: what waited already when the app started. */
function tablet(first: Snapshot, waiting: Record<string, string> = {}) {
  const files: Record<string, string> = {};
  const said: string[] = [];
  const node = (): Shows => ({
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
  const dev: Tab = {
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
    waiting,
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
      drive() {},
      choose: b => {
        dev.asked = b;
      },
      vids: x => {
        dev.vids = readOwn(x);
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
      send: c => {
        dev.sent.push(c);
      },
      held: kind => dev.waiting[kind] ?? '',
      hold: (kind, changes) => {
        dev.waiting[kind] = changes;
      },
      files: (c, ext) =>
        JSON.stringify([
          {device: 'tab', text: files[c + ext] || ''},
          ...dev.others,
        ]),
      stampOf: () => JSON.stringify(files),
      cardStamp: () => 'x',
      written: () => '[]',
      text: () => '',
      say: s => {
        said.push(s);
      },
      web: u => {
        said.push(u);
      },
      open: f => {
        said.push(f);
      },
      marks: () => JSON.stringify(dev.marked),
      marked: (k, was) => {
        if (dev.marked[k] === was) delete dev.marked[k];
      },
      wksht: (...a) => {
        said.push(a.join(' '));
      },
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
      querySelector: (q: string) =>
        q === '#tabletbar' ? bar : {classList: {toggle() {}}},
      documentElement: {style: {setProperty() {}}},
    },
    console,
  });
  box['window'] = box;
  vm.runInContext(
    bundle(
      "import './apps/android/page/tablet.ts'; import './apps/shared/rules/notebook.ts'; import './apps/shared/rules/palette.ts'; import { app } from './apps/shared/page/app.ts'; app.apart = { OWN: '' };",
    ),
    box,
  );
  const pane = ran<TabletPane>(box, 'window.pane');
  /** The first thing on the list, as the page shows it now. */
  const item = async (): Promise<ShownItem> =>
    sure((await pane.view()).courses[0]?.groups[0]?.units[0]?.items[0]);
  return Object.assign(dev, {pane, item});
}

// ---- the OneDrive in memory (tests/integration/syncing/computer/fuzz.ts)

/** A file or a folder there. up: the folder it's in. v: which version. */
interface Stored {
  readonly id: string;
  up: string | null;
  name: string;
  readonly folder?: boolean;
  data?: Buffer;
  v?: number;
  time?: number;
  /** The version before, until a list had this one. */
  was?: Stored;
}
/** What the tests ask of it: what a drive does, and what puts files in it. */
interface Memory extends Pick<
  Drive,
  'at' | 'download' | 'item' | 'list' | 'move' | 'remove' | 'since' | 'upload'
> {
  put: (file: string, data: Buffer, time: number) => Stored;
  del: (file: string) => void;
  gone: (it: Stored) => void;
  look: (file: string) => Stored | null | undefined;
  give: (it: Stored) => Item;
  files: (top: string) => Map<string, Buffer>;
}

// ---- the flashcards

const DAY = 864e5;
const NOON = Number(dates.at('2027-02-02'));
const deck = (n: number): DeckList => ({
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
const unitOf = (exam?: string | null, counts = [1, 1]) =>
  standIn<Course>({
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
const every = (
  n: number,
  exam?: string | null,
  lines: cards.Answer[] = [],
  at = NOON,
  counts = [1, 1],
) => cards.all(deck(n), [unitOf(exam, counts)], {[C]: cards.replay(lines)}, at);
const key = (k: number) => `ch.18:C-${k}`;

export * as notes from '../../apps/shared/rules/notebook.ts';
export * as colors from '../../apps/shared/rules/palette.ts';
export {YOURS} from '../../apps/shared/rules/yours.ts';
export {Progress} from '../../apps/windows/progress.ts';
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
  standIn,
  wrong,
  ran,
};
export type {Part, Tab, TabletPane, Stored, Memory};
