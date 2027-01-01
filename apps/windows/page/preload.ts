// The only things a page can ask the pane for.
import {contextBridge, ipcRenderer, webUtils} from 'electron';
import {isBox} from './typed.in.ts';
import {readOwn} from '../../shared/rules/sure.ts';
import {stands} from '../../shared/page/stands.ts';
import type {Calls, Pane} from '../../shared/page/pane.ts';

/** Ask the pane, by a name both parts know, and wait for what it says. */
const ask = async <K extends keyof Calls>(
  name: K,
  ...a: Parameters<Calls[K]>
): Promise<Awaited<ReturnType<Calls[K]>>> =>
  // oxlint-disable-next-line typescript/no-unsafe-return -- main.ts has the types
  ipcRenderer.invoke(name, ...a);
/** Hear what the pane tells this window. */
const hear = (name: string, f: (...a: never[]) => void) => {
  ipcRenderer.on(name, (_, ...a: unknown[]) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as main.ts sends it
    f(...(a as never[]));
  });
};
/** How the computer's syncing stands, as the pane last said it (main.ts). */
let syncs: Awaited<ReturnType<Calls['syncs']>> | null = null;
// when the list was last read, and which pane this is: when it was last changed
let read = 0;
let version = 0;
// While you type, a letter is a letter and not a key (listen in main.ts). The
// maps' own windows have the same (typing.ts).
addEventListener('focusin', e => {
  ipcRenderer.send('typing', isBox(e.target));
});
addEventListener('focusout', () => {
  ipcRenderer.send('typing', false);
});
// Files dropped anywhere on the main screen. The page never learns where they
// are: it gets a number for each.
let dropped: ((ids: number[], at?: string) => void) | null = null;
const holds = (e: DragEvent) =>
  !!dropped && !!e.dataTransfer?.types.includes('Files');
addEventListener('dragover', e => {
  if (holds(e)) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }
});
const take = async (files: readonly File[], at?: string) => {
  const ids = await ask(
    'add.these',
    files.map(f => webUtils.getPathForFile(f)).filter(Boolean),
  );
  if (ids.length) dropped?.(ids, at);
};
addEventListener('drop', e => {
  if (!holds(e)) return;
  e.preventDefault();
  const on = e.target instanceof Element ? e.target : null;
  void take(
    [...(e.dataTransfer?.files ?? [])],
    on?.closest<HTMLElement>('[data-add]')?.dataset['add'],
  );
});
contextBridge.exposeInMainWorld('pane', {
  // what the main screen may offer here, beyond a list to mark done. window:
  // it's in a window, which can be full screen. The Android app has its own
  // (apps/android/page/tablet.ts).
  can: {
    vids: true,
    pen: false,
    window: true,
    apart: true,
    add: true,
    says: false,
  },
  view: async again => {
    const v = await ask('view', again);
    read = Date.now();
    return v;
  },
  // for the Sync button (tools.ts). A copy for working on the code syncs
  // nothing, and has nothing to say of it
  status: () => {
    const s = syncs && syncs.step !== 'none' ? syncs : null;
    return stands({
      asOf: read,
      signedIn: !s || s.signedIn,
      doing: s?.running ? s.doing : '',
      trouble: s ? s.trouble || s.left : '',
      asks: s ? s.asks.length : 0,
      well: {
        how: "Save everything now, and look for what's new. OneDrive sends it",
        more: 'OneDrive takes what you save to your other devices.',
      },
    });
  },
  onStatus: f => {
    const look = async () => {
      syncs = await ask('syncs');
      f();
    };
    hear('syncing', () => {
      void look();
    });
    void look();
  },
  // what you have goes first, as with Sync: saved, and the folder read again
  signIn: async () => {
    const its = await ask('sync');
    await ask('syncing', 'signIn');
    const {trouble} = {trouble: '', ...(await ask('syncs'))};
    if (trouble) throw new Error(trouble);
    const go = 'Sign in on the page that opened in your browser.';
    return its === 'Saved' ? go : `${its}. ${go}`;
  },
  choose: async () => ask('settings'), // it asks there
  sync: async () => ask('sync'), // gives what the button says after it
  mark: async (key, done) => ask('mark', key, done),
  // put a section or a vid on a day ("2027-02-04"), or on none (null)
  plan: async (key, day) => ask('plan', key, day),
  // how: { page } of its PDF, with { marks } on it or null if there are none to
  // show, or { part: 'wksht' or 'answers' } for a section's
  open: async (key, how) => ask('open', key, how),
  // a chapter's whole concept map
  map: async (course, unit) => ask('map', course, unit),
  // what's on the course map (maps.course)
  courseMap: async course => ask('courseMap', course),
  // and the address of its study guide
  guide: async (course, unit) => ask('guide', course, unit),
  // What's yours (yours.ts), by its kind: 'cards' for your answers, 'notes' for
  // what you typed.
  // from every device: { stamp, files: { course: [{ device, text }] },
  // problems, and what goes with it (WITH in main.ts) }, or null when nothing
  // changed since `stamp`
  yours: async (kind, stamp) => ask('yours', kind, stamp),
  // keep a change at once. Gives what went wrong, if anything did
  keep: async (kind, course, change) => ask('keep', kind, course, change),
  // you stopped for now: put it where the other devices get it. The same
  stopped: async kind => ask('stopped', kind),
  // a note is in one place at a time here (apart.ts), so none has more of it
  typedHere: () => {},
  // the address of a card's picture
  picture: async name => ask('picture', name),
  // the part written with the pen, by its place in the course's folder: to
  // read, here
  write: async (course, path) => ask('write', course, path),
  // the address of a small picture of it, or nothing
  note: async (course, path) => ask('note', course, path),
  // course, unit, which of its links, beside (only Android's), and the page of
  // a PDF
  link: async (...a) => ask('link', ...a),
  vid: async key => ask('vid', key),
  watched: async (key, report) => ask('watched', key, report),
  fullscreen: async () => ask('fullscreen'),
  onFull: f => {
    hear('full', f);
  },
  onMouse: f => {
    hear('mouse', f);
  },
  spread: async (page, load, two) => ask('pdf.spread', page, load, two),
  page: async (page, load) => ask('pdf.page', page, load),
  // what stands out on a page of the PDF, or nothing
  marks: async (load, page, marks, colors) =>
    ask('pdf.marks', load, page, marks, colors),
  // the book that's open is asked for at another place: { key, page, marks,
  // turned }
  onGo: f => {
    hear('go', f);
  },
  full: async () => ask('pdf.full'),
  quit: async () => ask('quit'), // every window
  answers: async key => ask('answers', key),
  openAnswers: async (key, quietly) => ask('answers.open', key, quietly),
  jump: async (key, t) => ask('jump', key, t),
  flip: async key => ask('flip', key),
  time: async (key, t) => ask('time', key, t),
  // a book was turned to this page of a section, or is at the section's start.
  // Gives its place, for the answers
  place: async (page, section, turned) => ask('place', page, section, turned),
  sheet: async on => ask('sheet', on),
  unblur: async key => ask('unblur', key),
  onClear: f => {
    hear('clear', f);
  },
  pageNow: async load => ask('pdf.now', load),
  keys: async () => ask('keys'),
  setKeys: async keys => ask('keys.set', keys),
  takenKeys: async () => ask('keys.taken'),
  // Settings waits for a new key
  catching: on => {
    ipcRenderer.send('catching', on);
  },
  // the keys that work with what shows now, and only then: a flashcard's
  also: all => {
    ipcRenderer.send('also', all);
  },
  // A part of the panel in a window of its own (apart.ts)
  // give it one, where you are in it, or go to the one it has
  pop: async (id, where) => ask('part.open', id, where),
  // close it: the panel has it again
  back: async id => ask('part.shut', id),
  // ask something of a part's window, or of the main one ('')
  tell: async (id, what, args, at) => ask('part.tell', id, what, args, at),
  // which chapter is on in the main window
  at: at => {
    ipcRenderer.send('part.at', at);
  },
  // in a part's window: where you were in it
  mine: async () => ask('part.mine'),
  // it has everything, and can be asked
  began: () => {
    ipcRenderer.send('part.began');
  },
  onApart: f => {
    hear('apart', f);
  },
  onCall: f => {
    hear('call', f);
  },
  onAt: f => {
    hear('at', f);
  },
  // whether the tablet is told which vid is open. With a value, it's changed
  following: async on => ask('following', on),
  // where you are on the main screen, each time it's left
  here: text => {
    localStorage.setItem('here', JSON.stringify({text, version}));
  },
  // and where you were, if the pane was updated since
  was: async () => {
    version = await ask('version');
    const h = readOwn<{text: string; version: number} | null>(
      localStorage.getItem('here') ?? 'null',
    );
    return h && h.version !== version ? h.text : '';
  },
  // the Android app puts its device's own bars away here. A window has none,
  // and keeps its title bar until you press F
  whole: () => {},
  settings: async () => ask('settings'),
  // the pane's own page there, in your browser
  github: async () => ask('github'),
  // { version, newer, said }, or null where it isn't installed. go: look for a
  // newer one, or install the one that's here
  update: async go => ask('update', go),
  // when the course folders were last read
  asOf: async () => ask('asOf'),
  onTime: f => {
    hear('time', f);
  },
  // whether the answers are in a window of their own, now and whenever that
  // changes
  hasWindow: async key => ask('answers.window', key),
  onWindow: f => {
    hear('answers.window', f);
  },
  onAnswersClosed: f => {
    hear('answers.closed', f);
  },
  // files for your courses (adding.ts): 'choose', 'dropped', 'waiting', 'one',
  // 'guess', 'put', or 'clear'
  adding: async (what, ...a) =>
    // oxlint-disable-next-line typescript/no-unsafe-return -- main.ts has the types
    ipcRenderer.invoke('add', what, ...a),
  onDrop: f => {
    dropped = f;
  },
  // the computer's own syncing, for Settings: how it stands, and what you
  // chose (main.ts)
  syncs: async () => ask('syncs'),
  syncing: async (...a) => ask('syncing', ...a),
  onSyncing: f => {
    hear('syncing', f);
  },
  onChange: f => {
    hear('changed', f);
  },
} satisfies Pane);
