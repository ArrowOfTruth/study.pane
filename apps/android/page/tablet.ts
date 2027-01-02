// Stands in for preload.ts on Android: the pane's page (main.ts) asks this for
// what to show, what to open, and to save what's done. Progress made here goes
// in this device's own progress file (rules.ts), which the app takes to
// OneDrive, and so to the computer (Sync.kt).
import {keptHere} from './kept.ts';
import {noKeys} from './no.keys.ts';
import {app} from '../../shared/page/app.ts';
import * as cards from '../../shared/rules/cards.ts';
import {damage} from '../../shared/rules/damaged.ts';
import * as maps from '../../shared/rules/maps.ts';
import type {DeckList} from '../../shared/rules/deck.ts';
import * as rules from '../../shared/rules/rules.ts';
import {readOwn, sure, wordsOf} from '../../shared/rules/sure.ts';
import {YOURS} from '../../shared/rules/yours.ts';
import {one} from '../../shared/page/el.ts';
import {stands} from '../../shared/page/stands.ts';
import type {
  HowToOpen,
  Pane,
  SyncState,
  Yours,
} from '../../shared/page/pane.ts';
import type {Piece, Progressed} from '../../shared/rules/list.ts';
import type {
  AppItem,
  AppUnit,
  Here,
  Kept,
  Snapshot,
  SyncStatus,
  TabletDevice,
  VidSpot,
} from './device.ts';

declare const device: TabletDevice;
/** The one put on window below. */
declare const edges: () => void;

/**
 * What isn't here: what goes with the computer's own windows (a PDF's, a vid's,
 * and the answers'), its keys, its own syncing, and its updates. Nothing on the
 * main screen asks for any of it.
 */
type NotHere =
  | 'answers'
  | 'asOf'
  | 'catching'
  | 'flip'
  | 'following'
  | 'full'
  | 'github'
  | 'hasWindow'
  | 'jump'
  | 'leave'
  | 'marks'
  | 'onAnswersClosed'
  | 'onClear'
  | 'onFull'
  | 'onGo'
  | 'onMouse'
  | 'onStatus'
  | 'onSyncing'
  | 'onTime'
  | 'onWindow'
  | 'openAnswers'
  | 'page'
  | 'pageNow'
  | 'place'
  | 'quit'
  | 'setKeys'
  | 'sheet'
  | 'source'
  | 'spread'
  | 'syncing'
  | 'syncs'
  | 'takenKeys'
  | 'time'
  | 'touch'
  | 'unblur'
  | 'update'
  | 'vid'
  | 'watched';
/** All of pane but those: what's put on the main screen's page below. */
type TabletPane = Omit<Pane, NotHere>;

let last: Snapshot | null = null;
let changed = () => {};
let stamp = '';
let tooNew = false;
let waiting = 0;
let problem = '';
const {when} = rules;

/** The parts of a vid watched here add to those the snapshot has. */
function seen(
  i: Progressed & {length?: number; watched?: Piece[]},
  e: rules.Entry,
) {
  if (!e.watched) return;
  // oxlint-disable-next-line typescript/no-non-null-assertion -- what was watched comes with how long the vid is (Playing.kt)
  i.length ||= e.length!;
  i.watched = rules.join([...(i.watched ?? []), ...e.watched]);
  i.share = Math.max(i.share, rules.share(i));
}

/**
 * Put the progress made here over the snapshot's: a change made here counts at
 * once, and until the computer has a newer one.
 */
function overlay(d: Snapshot) {
  waiting = 0;
  for (const c of d.courses) {
    let own: rules.ProgressFile['items'];
    try {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 'progress' reads its own kind of file (rules.ts)
      own = (keptHere.own('progress', c.code) as rules.ProgressFile).items;
    } catch (e) {
      problem = `Progress you made here for ${c.name} can't be used: ${wordsOf(e)}.`;
      continue;
    }
    for (const i of c.groups.flatMap(g => g.units).flatMap(u => u.items)) {
      const e = own[i.id];
      if (!e?.set) continue;
      seen(i, e);
      if ((e.set.at ?? 0) > (i.atSet || 0)) {
        Object.assign(i, {at: e.at, atSet: e.set.at});
      }
      if ((e.set.planned ?? 0) > (i.plannedSet || 0)) {
        Object.assign(i, {planned: e.planned, plannedSet: e.set.planned});
      }
      if (!((e.set.done ?? 0) > (i.set || 0))) continue;
      // oxlint-disable-next-line typescript/no-non-null-assertion -- with a time for done, there is a done: a time, or null
      i.done = e.done!;
      // oxlint-disable-next-line typescript/no-non-null-assertion -- it's newer than i.set, so it's there
      i.set = e.set.done!;
      waiting++;
    }
  }
}

window.edges = () => {
  const [above, below] = readOwn<[number, number]>(device.edges());
  const {style} = document.documentElement;
  style.setProperty('--above', `${above}px`);
  style.setProperty('--below', `${below}px`);
};
edges();

/**
 * What a file is: on this device, or in OneDrive, where the app can get it when
 * you open it.
 */
const has = (f: string) => device.has(f) || far.has(f);
const away = (f: string) =>
  device.has(f)
    ? null
    : {wrong: "It isn't on this device yet. It comes with the next sync."};
let far = new Set<string>();

/**
 * The newest snapshot, with only the files you can open here. A half-synced one
 * is passed over for the last good one.
 */
function read() {
  problem = '';
  try {
    const d = readOwn<Snapshot>(device.snapshot());
    tooNew = d.format > rules.SNAPSHOT;
    if (tooNew) return last;
    far = new Set(readOwn<string[]>(device.far()));
    const here = (x: {file?: string | false | null}) => {
      if (x.file && !has(x.file)) x.file = false;
    };
    const link = (l: {file?: string | false | null; gone?: boolean}) => {
      here(l);
      l.gone = !l.file;
    };
    for (const c of d.courses) {
      for (const l of c.links) link(l);
      for (const g of c.groups) {
        for (const l of g.links) link(l);
        for (const u of g.units) {
          for (const l of u.links) link(l);
          for (const i of u.items) here(i);
        }
      }
    }
    overlay(d);
    last = d;
    tellVids();
  } catch {
    /* keep the last one */
  }
  return last;
}

/**
 * What the wksht screen has to know to play its vid, or open its book beside
 * it. A book goes by its wksht's key, and each of its sections says so.
 */
function tellVids() {
  const out: Record<string, Kept> = {};
  for (const c of sure(last, 'the list').courses) {
    for (const u of c.groups.flatMap(g => g.units)) {
      for (const i of u.items) {
        const key = (x: AppItem) => `${c.code}|${x.id}`;
        if (i.type === 'vid' && i.file) {
          const w = u.items.find(x => x.type === 'vidwksht' && x.of === i.id);
          const b = u.items.find(
            (x): x is Here<'reading'> => x.type === 'reading' && !!x.file,
          );
          const map = u.links.find(l => l.kind === 'concept.map' && !l.gone);
          out[key(i)] = {
            file: i.file,
            title: i.title,
            unit: `${u.label} ${u.title}`,
            by: i.by || '',
            done: !!i.done,
            at: rules.resumeAt(i),
            watched: i.watched ?? [],
            captions: i.captions || '',
            turns: w?.turns ?? [],
            wksht: w?.file || '',
            map: map?.file || '',
            ...(b && {
              book: {
                file: b.file,
                key: key(b),
                title: `${b.section} ${b.title}`,
                page: rules.pageOf(b) || b.first || 0,
                done: !!b.done,
              },
            }),
          };
        }
        if (i.type !== 'wksht' || !i.file) continue;
        const all = u.items.filter(
          (x): x is Here<'reading'> =>
            x.type === 'reading' && x.book === i.book && !!x.file,
        );
        const its = all.filter(x => x.file === all[0]?.file);
        if (!its.length) continue;
        out[key(i)] = {
          file: sure(its[0], 'its first section').file,
          title: u.title,
          done: !!i.done,
          turns: i.turns ?? [],
          wksht: i.file,
          sections: its.map(x => ({
            key: key(x),
            title: `${x.section} ${x.title}`,
            first: x.first,
            last: x.last,
            turn: x.turn || 0,
            done: !!x.done,
          })),
        };
        for (const x of its) {
          out[key(x)] = {of: key(i)};
        }
      }
    }
  }
  device.vids(JSON.stringify(out));
}

let said = '';
/** How syncing is going, for the Sync button (tools.ts). */
function status(): SyncState {
  const s = readOwn<SyncStatus>(device.sync());
  const synced = s.last ? `Synced ${when(s.last)}.` : 'Nothing has synced yet.';
  return stands({
    asOf: last === null ? null : last.saved,
    signedIn: s.on,
    doing: s.doing,
    trouble: s.trouble,
    asks: s.asks,
    waiting: s.waiting,
    well: {how: synced, more: synced},
    also:
      last && waiting
        ? `Progress on ${waiting} ${waiting === 1 ? 'item' : 'items'} here isn't in the computer's list yet.`
        : '',
  });
}

/**
 * What's above that: a newer app, or what needs you or is still to be set up.
 */
function top() {
  if (app.apart.OWN) return; // the main page says it
  const bar = document.querySelector('#tabletbar');
  const out: HTMLDivElement[] = [];
  const button = (text: string, f: () => void) => {
    const b = document.createElement('button');
    b.className = 'btn main';
    b.textContent = text;
    b.onclick = f;
    return b;
  };
  const line = (text: string, b?: HTMLButtonElement) => {
    const d = document.createElement('div');
    const s = document.createElement('span');
    s.textContent = text;
    d.append(s);
    if (b) d.append(b);
    out.push(d);
  };
  const s = readOwn<SyncStatus>(device.sync());
  const v = device.update();
  if (!s.on) {
    line(
      s.ready
        ? "You're signed out of OneDrive, so nothing syncs. What you write stays here until you sign in again."
        : 'Everything comes from your OneDrive. Sign in to begin.',
      button('Sign in', () => device.drive()),
    );
    if (!last) {
      finish();
      return;
    }
  }
  if (v) {
    line(
      `A newer version of this app is here (${v}).`,
      button('Update', () => device.install()),
    );
    device.offer();
  }
  if (tooNew) {
    line(
      `This version of the app is too old to show your newest list. ${v ? 'Update it.' : 'The update comes with the next sync.'}`,
    );
  }
  if (s.asks) {
    line(
      `${s.asks} ${s.asks === 1 ? 'wksht' : 'wkshts'} changed both here and in OneDrive. Nothing happens to ${s.asks === 1 ? 'it' : 'them'} until you choose.`,
      button('Choose', () => device.choose(true)),
    );
    device.choose(false);
  }
  // the first sync: or there would be nothing on the screen at all
  if (s.on && !last && !tooNew && s.doing) line(s.doing);
  if (s.on && !last && !tooNew && !s.doing) {
    line(
      "The list from your computer isn't in OneDrive yet. Open the study pane there once.",
    );
  }
  if (problem) line(problem);
  finish();
  function finish() {
    const now = out.map(x => x.textContent).join('\n');
    if (now !== said) {
      said = now;
      sure(bar, '#tabletbar').replaceChildren(...out);
    }
    // no list yet: only what's above
    one('.app').classList.toggle('bare', !last);
  }
}

/**
 * Change an item in this device's own progress, and send it. Gives it as it is
 * then, and what went wrong if it waits to be written.
 */
function put(
  key: string,
  i: {readonly id: string},
  patch: rules.Progress,
  now: number,
  newest: number,
) {
  const course = key.split('|')[0] ?? '';
  const wrong = keptHere.keep('progress', course, {
    id: i.id,
    patch,
    now,
    newest,
  });
  keptHere.stopped('progress');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what this app kept has when each part changed
  const e = (keptHere.own('progress', course) as rules.ProgressFile).items[
    i.id
  ] as rules.Merged | undefined;
  if (!e) throw new Error(wrong);
  return {e, wrong};
}
function mark(key: string, i: AppItem, done: boolean | number, at: number) {
  const {e, wrong} = put(
    key,
    i,
    {done: done ? new Date(at).toISOString() : null},
    at,
    i.set,
  );
  Object.assign(i, {done: e.done, set: e.set.done});
  return wrong;
}
/**
 * Put one mark or place from the wksht or vid screen in your progress. The
 * device's store has it until it's in the file. One that waits isn't put there
 * again, so it never goes over a newer change that waits too: the app
 * remembers which, as it holds what waits. Gives what went wrong, or nothing
 * once it's written.
 */
function take(of: string, was: string, change: () => string) {
  const taken = readOwn<Record<string, string>>(device.held('taken') || '{}');
  const wrong = taken[of] === was ? keptHere.stopped('progress') : change();
  if (wrong) taken[of] = was;
  else delete taken[of];
  device.hold('taken', Object.keys(taken).length ? JSON.stringify(taken) : '');
  return wrong;
}

/** Write down what was marked on the wksht screen. */
function takeMarks() {
  if (!last || tooNew) return;
  const marks = readOwn<Record<string, string>>(device.marks());
  for (const [key, was] of Object.entries(marks)) {
    const i = items().find(([k]) => k === key)?.[1];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it says "1 <ms>" or "0 <ms>" (Store.kt)
    const [done, at] = was.split(' ').map(Number) as [number, number];
    try {
      const wrong = i && take(`mark ${key}`, was, () => mark(key, i, done, at));
      if (wrong) throw new Error(wrong);
      device.marked(key, was);
    } catch (e) {
      problem = `What you marked on a wksht couldn't be saved yet: ${wordsOf(e)}.`;
    }
  }
}

/** Write down how far you got in the vids played and the books read here. */
function takeSpots() {
  if (!last || tooNew) return;
  const spots = readOwn<Record<string, string>>(device.spots());
  for (const [key, was] of Object.entries(spots)) {
    const i = items().find(([k]) => k === key)?.[1];
    try {
      const wrong =
        i &&
        take(`spot ${key}`, was, () => {
          const s = readOwn<VidSpot>(was); // a book's has only `at` and `when`
          const {e, wrong: why} = put(
            key,
            i,
            i.type === 'reading'
              ? {at: s.at}
              : {at: s.at, length: s.length, watched: s.pieces},
            s.when,
            i.atSet,
          );
          Object.assign(i, {at: e.at, atSet: e.set.at});
          seen(i, e);
          return why;
        });
      if (wrong) throw new Error(wrong);
      device.spotted(key, was);
    } catch (e) {
      problem = `Your place in a vid or a book couldn't be saved yet: ${wordsOf(e)}.`;
    }
  }
  tellVids();
}

const CARDS = 'study.pane/cloud.sync/tablet/cards/';
// what waits here until you stop
setInterval(() => {
  for (const kind of Object.keys(YOURS)) {
    keptHere.stopped(kind);
  }
}, 180_000);
/**
 * What couldn't be written is tried again soon, also what a page that's closed
 * by now couldn't.
 */
const again = () => {
  for (const kind of Object.keys(YOURS)) {
    try {
      if (keptHere.waits(kind)) keptHere.stopped(kind);
    } catch {
      /* it's tried again, and holds up neither the others nor the start */
    }
  }
};
setInterval(again, 10_000);
again(); // and what still waited when the app ended
/**
 * What this app itself has to go with a kind of what's yours. `stamp` changes
 * when it does.
 */
const WITH: Partial<
  Record<string, () => {stamp: unknown; read: () => Partial<Yours>}>
> = {
  cards: () => ({
    stamp: device.cardStamp(),
    read() {
      // the list of them
      let list: DeckList & {readonly format?: number} = {courses: {}};
      const problems: string[] = [];
      try {
        const text = device.text(`${CARDS}cards.json`);
        // an empty one is damaged. Without a stamp, there's none yet
        if (text || device.cardStamp()) list = readOwn(text);
      } catch (e) {
        problems.push(`The list of flashcards can't be read (${wordsOf(e)}).`);
      }
      if ((list.format ?? 0) > cards.FORMAT) {
        list = {courses: {}};
        problems.push(
          'This version of the app is too old to show your newest flashcards.',
        );
      }
      return {list, problems};
    },
  }),
  // which classes have something written with the pen
  notes: () => {
    const its = Object.fromEntries(
      sure(last, 'the list').courses.map((c): [string, string[]] => [
        c.code,
        readOwn<string[]>(device.written(c.folder || c.code)),
      ]),
    );
    return {stamp: its, read: () => ({written: its})};
  },
};
const items = (): Array<[key: string, item: AppItem]> =>
  sure(last, 'the list').courses.flatMap(c =>
    c.groups.flatMap(g =>
      g.units.flatMap(u =>
        u.items.map((i): [string, AppItem] => [`${c.code}|${i.id}`, i]),
      ),
    ),
  );
const courseOf = (code: string | undefined) =>
  sure(
    sure(last, 'the list').courses.find(c => c.code === code),
    'that course',
  );
const unitOf = (key: string) =>
  sure(
    courseOf(key.split('|')[0])
      .groups.flatMap(g => g.units)
      .find(u => u.items.some(x => `${key.split('|')[0]}|${x.id}` === key)),
    'its chapter',
  );
const fileOf = (
  course: string,
  at: string,
  kind: string,
): [unit: AppUnit, file: string | false | null | undefined] => {
  const u = sure(
    courseOf(course)
      .groups.flatMap(g => g.units)
      .find(x => x.path === at),
    'that chapter',
  );
  return [u, u.links.find(l => l.kind === kind && !l.gone)?.file];
};
/* oxlint-disable typescript/require-await -- pane answers with a promise, as on the computer, and a throw is a refused one */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it stands in for pane, but for NotHere. As TabletPane first: what's worked out for the object itself can't be compared with all of pane
window.pane = {
  // vids from this device, or OneDrive, and a pen to write an answer with
  can: {
    vids: true,
    pen: true,
    window: false,
    apart: device.tablet(),
    add: false,
    says: true, // a save that fails is said in a message at the bottom
  },
  onDrop: () => {},
  // files are added on the computer. What another app shares with this one
  // waits there (ShareActivity.kt)
  adding: async () => null,
  status: () => status(),
  choose: () => device.choose(true),
  keys: async () => noKeys(),
  view: async () => {
    stamp = device.stamp();
    const d = read();
    takeMarks();
    takeSpots();
    top();
    return d ?? {courses: [], problems: []};
  },
  mark: (key, done) => {
    const i = items().find(([k]) => k === key)?.[1];
    if (!i) return;
    let failed = '';
    try {
      failed = mark(key, i, done, Date.now());
    } catch (e) {
      failed = wordsOf(e);
    }
    changed();
    if (failed) device.say(`Couldn't save that progress: ${failed}.`);
  },
  plan: async (key, day) => {
    // put it on a day of the calendar, or take it off
    const i = items().find(([k]) => k === key)?.[1];
    if (!i) return;
    try {
      const {e, wrong} = put(key, i, {planned: day}, Date.now(), i.plannedSet);
      Object.assign(i, {planned: day, plannedSet: e.set.planned});
      if (wrong) device.say(`Couldn't save that day: ${wrong}.`);
    } catch (e) {
      device.say(`Couldn't save that day: ${wordsOf(e)}.`);
    }
    changed();
  },
  sync: async () => {
    device.syncNow();
    return '';
  },
  signIn: () => device.drive(),
  fullscreen: () => {}, // it has the whole screen already
  also: () => {}, // it has no keys
  // a part of the panel on a screen of its own (apart.ts, PartActivity.kt)
  pop: async (id, where) => device.pop(id, JSON.stringify(where ?? null)),
  back: async id => {
    if (app.apart.OWN === id) {
      device.left(await app.apart.leaving());
    } else {
      device.shut(id);
    }
  },
  tell: async (id, what, args, at) =>
    device.tell(id, JSON.stringify([what, args, at]).slice(1, -1)),
  at: at => device.at(JSON.stringify(at)),
  mine: async () => readOwn(device.place()),
  began: () => device.began(),
  // some can be open already, as after an update
  onApart: f => {
    window.apartNow = f;
    f(readOwn<string[]>(device.parts()));
  },
  onCall: f => {
    window.called = f;
  },
  onAt: f => {
    window.atNow = f;
  },
  whole: on => device.whole(on), // Android's own bars, away or back
  map: async (course, at) => {
    // a chapter's whole concept map
    const [u, f] = fileOf(course, at, 'concept.map');
    if (!f) return null;
    const gone = away(f);
    if (gone) return gone;
    const text = device.text(f);
    return (
      damage(text, 'concept map') ??
      maps.whole(
        maps.read(text),
        u.items.filter(
          (i): i is Here<'reading'> => i.type === 'reading' && !i.optional,
        ),
      )
    );
  },
  courseMap: async course => {
    const f = courseOf(course).links.find(
      l => l.kind === 'course.map' && !l.gone,
    )?.file;
    if (!f) return null;
    const gone = away(f);
    if (gone) return gone;
    const text = device.text(f);
    return damage(text, 'course map') ?? maps.course(text);
  },
  yours: async (kind, was) => {
    // one kind of what's yours, from every device
    if (!last) return null;
    const more = WITH[kind]?.();
    const {ext, whole} = sure(YOURS[kind], kind);
    const now = JSON.stringify([
      device.stampOf(ext),
      more?.stamp,
      keptHere.waits(kind),
    ]);
    return now === was
      ? null
      : {
          stamp: now,
          files: Object.fromEntries(
            (whole ? [whole] : last.courses.map(c => c.code)).map(c => [
              c,
              keptHere.files(kind, c),
            ]),
          ),
          problems: [],
          ...more?.read(),
        };
  },
  // kept here at once. It goes to OneDrive when you stop
  keep: async (...a) => keptHere.say(...a),
  stopped: async kind => keptHere.stopped(kind),
  typedHere: (...a) => keptHere.note(...a),
  picture: async name => device.picture(CARDS + name),
  write: (course, path, head) => {
    const c = courseOf(course);
    // oxlint-disable-next-line typescript/no-non-null-assertion -- notes.ts, which alone asks, always hands it over
    device.pen(`${c.folder || c.code}/${path}`, head!);
  },
  // a small picture of it
  note: async (course, path) => {
    const c = courseOf(course);
    return device.note(`${c.folder || c.code}/${path}`);
  },
  guide: async (course, at) => {
    // its study guide's page
    const [, f] = fileOf(course, at, 'study.guide');
    if (!f) return null;
    const gone = away(f);
    if (gone) return gone;
    const html = device.text(f);
    return damage(html, 'study guide') ?? {html};
  },
  // part: the section's of its wksht, or of the answers
  open: (key, {page, part, marks, at}: HowToOpen = {}) => {
    const i = items().find(([k]) => k === key)?.[1];
    if (!i) return;
    if (part && i.type === 'reading') {
      const [k = '', w] =
        items().find(
          ([id, x]) =>
            id.startsWith(`${key.split('|')[0]}|`) &&
            x.type === 'wksht' &&
            x.book === i.book &&
            x.file &&
            unitOf(key).items.includes(x),
        ) ?? [];
      if (!w) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it was found by having its file
      const file = w.file as string;
      if (part === 'answers') {
        device.read(
          device.answers(file),
          i.part || 1,
          '',
          `${unitOf(key).label}: ${w.title}, answers`,
          false,
          '',
        );
      } else {
        device.wksht(file, k, false, false, i.part || 1);
      }
      return;
    }
    // its Mark completed button marks the vid it goes with, or the book's
    // section
    if (i.type === 'wksht' || i.type === 'vidwksht') {
      const its = i.of ? `${key.split('|')[0]}|${i.of}` : key;
      const of = items().find(([k]) => k === its)?.[1];
      if (i.file) {
        // Kotlin's key can't be null, and this gives it where the vid it goes with isn't there: a fault, left as it was
        // oxlint-disable-next-line typescript/no-non-null-assertion -- see the line above
        device.wksht(i.file, (of ? its : null)!, !!of?.done, !!i.of, 0);
      }
      return;
    }
    if (i.type === 'vid') {
      if (i.file) {
        device.vid(key, at && at > 0 ? at : -1);
      } else {
        // oxlint-disable-next-line typescript/no-non-null-assertion -- a vid always has its address (list.ts)
        device.web(rules.watchUrl(i, at)!);
      }
      return;
    }
    if (i.file && marks === null) {
      device.say("The exact spot isn't marked for this one.");
    }
    if (i.file) {
      device.read(
        i.file,
        i.type === 'reading' ? page || rules.pageOf(i) || i.first || 0 : 0,
        key,
        i.section ? `${i.section} ${i.title}` : i.title,
        !!i.done,
        marks ? JSON.stringify(marks) : '',
      );
    }
  },
  link: (course, at, n, beside, page) => {
    const c = sure(last, 'the list').courses.find(x => x.code === course);
    const of =
      at == null
        ? c
        : (sure(c, 'that course').groups.find(g => g.id === at) ??
          sure(c, 'that course')
            .groups.flatMap(g => g.units)
            .find(u => u.path === at));
    const l = of && sure(of.links[n], 'that button');
    if (l?.file && page && page > 0 && /\.pdf$/i.test(l.file)) {
      device.read(l.file, page, '', l.label, false, '');
    } else if (l?.file) {
      device[beside ? 'openBeside' : 'open'](l.file);
    }
  },
  settings: () => device.settings(),
  here: text => device.here(text), // where you are, each time you leave
  // and where you were, after an update, or when Android needed the room
  was: async () => device.was(),
  onChange: f => {
    changed = f;
  },
} satisfies TabletPane as TabletPane as Pane;
/* oxlint-enable typescript/require-await */
// another app comes in front
window.leaving = () => {
  app.leave();
  if (app.apart.OWN) {
    device.where(JSON.stringify(app.apart.where(app.apart.OWN)));
  }
  for (const kind of Object.keys(YOURS)) {
    keptHere.stopped(kind);
  }
};
window.refresh = now => {
  if (now || device.stamp() !== stamp) changed();
};
// beside the written part (Typed.kt)
window.typed = async () => {
  if (await app.notes.load()) app.redraw();
};
/**
 * Back: out of what's open over the calendar, then the calendar, and on a phone
 * from a chapter to the list.
 */
window.goBack = () => {
  if (last && app.backOut()) return true;
  if (
    !last ||
    app.apart.OWN ||
    app.shape.is !== 'small' ||
    document.body.classList.contains('atlist')
  ) {
    return false;
  }
  document.body.classList.add('atlist');
  return true;
};
// how it's going, while it syncs
window.synced = () => {
  top();
  if (!last) return;
  app.tools.draw();
  app.colors
    .load()
    .then(is => is && app.redraw())
    .catch(() => {}); // the old ones stay
};
