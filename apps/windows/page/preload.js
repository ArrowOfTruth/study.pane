// The only things a page can ask the pane for.
import {contextBridge, ipcRenderer, webUtils} from 'electron';
// when the list was last read, and which pane this is: when it was last changed
let read = 0;
let version = 0;
// While you type, a letter is a letter and not a key (listen in main.js). The
// maps' own windows have the same (typing.js).
const box = e =>
  !!e.target.matches?.(
    'textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=range])',
  );
addEventListener('focusin', e => ipcRenderer.send('typing', box(e)));
addEventListener('focusout', () => ipcRenderer.send('typing', false));
// Files dropped anywhere on the main screen. The page never learns where they
// are: it gets a number for each.
let dropped = null;
const holds = e =>
  !!dropped && [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => {
  if (holds(e)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
});
addEventListener('drop', async e => {
  if (!holds(e)) return;
  e.preventDefault();
  const at = e.target.closest?.('[data-add]')?.dataset.add;
  const ids = await ipcRenderer.invoke(
    'add.these',
    [...e.dataTransfer.files]
      .map(f => webUtils.getPathForFile(f))
      .filter(Boolean),
  );
  if (ids.length) dropped(ids, at);
});
contextBridge.exposeInMainWorld('pane', {
  // what the main screen may offer here, beyond a list to mark done. window:
  // it's in a window, which can be full screen. The Android app has its own
  // (apps/android/page/tablet.js).
  can: {
    vids: true,
    pen: false,
    window: true,
    apart: true,
    add: true,
    says: false,
  },
  view: async again => {
    const v = await ipcRenderer.invoke('view', again);
    read = Date.now();
    return v;
  },
  // for the Sync button (tools.js)
  status: () => ({
    asOf: read,
    state: 'ok',
    how: "Save everything now, and look for what's new. OneDrive sends it",
    more: 'OneDrive takes what you save to your other devices.',
  }),
  sync: () => ipcRenderer.invoke('sync'), // gives what the button says after it
  mark: (key, done) => ipcRenderer.invoke('mark', key, done),
  // put a section or a vid on a day ("2027-02-04"), or on none (null)
  plan: (key, day) => ipcRenderer.invoke('plan', key, day),
  // how: { page } of its PDF, with { marks } on it or null if there are none to
  // show, or { part: 'wksht' or 'answers' } for a section's
  open: (key, how) => ipcRenderer.invoke('open', key, how),
  // a chapter's whole concept map
  map: (course, unit) => ipcRenderer.invoke('map', course, unit),
  // what's on the course map (maps.course)
  courseMap: course => ipcRenderer.invoke('courseMap', course),
  // and the address of its study guide
  guide: (course, unit) => ipcRenderer.invoke('guide', course, unit),
  // What's yours (yours.js), by its kind: 'cards' for your answers, 'notes' for
  // what you typed.
  // from every device: { stamp, files: { course: [{ device, text }] },
  // problems, and what goes with it (WITH in main.js) }, or null when nothing
  // changed since `stamp`
  yours: (kind, stamp) => ipcRenderer.invoke('yours', kind, stamp),
  // keep a change at once. Gives what went wrong, if anything did
  keep: (kind, course, change) =>
    ipcRenderer.invoke('keep', kind, course, change),
  // you stopped for now: put it where the other devices get it. The same
  stopped: kind => ipcRenderer.invoke('stopped', kind),
  // the address of a card's picture
  picture: async name => ipcRenderer.invoke('picture', name),
  // the part written with the pen, by its place in the course's folder: to
  // read, here
  write: (course, path) => ipcRenderer.invoke('write', course, path),
  // the address of a small picture of it, or nothing
  note: async (course, path) => ipcRenderer.invoke('note', course, path),
  // course, unit, which of its links, beside (only Android's), and the page of
  // a PDF
  link: (...a) => ipcRenderer.invoke('link', ...a),
  vid: key => ipcRenderer.invoke('vid', key),
  watched: (key, report) => ipcRenderer.invoke('watched', key, report),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
  onFull: f => ipcRenderer.on('full', (e, on) => f(on)),
  onMouse: f => ipcRenderer.on('mouse', () => f()),
  spread: (page, load, two) =>
    ipcRenderer.invoke('pdf.spread', page, load, two),
  page: (page, load) => ipcRenderer.invoke('pdf.page', page, load),
  // what stands out on a page of the PDF, or nothing
  marks: (load, page, marks, colors) =>
    ipcRenderer.invoke('pdf.marks', load, page, marks, colors),
  // the book that's open is asked for at another place: { key, page, marks,
  // turned }
  onGo: f => ipcRenderer.on('go', (e, to) => f(to)),
  full: () => ipcRenderer.invoke('pdf.full'),
  quit: () => ipcRenderer.invoke('quit'), // every window
  answers: key => ipcRenderer.invoke('answers', key),
  openAnswers: (key, quietly) =>
    ipcRenderer.invoke('answers.open', key, quietly),
  jump: (key, t) => ipcRenderer.invoke('jump', key, t),
  flip: key => ipcRenderer.invoke('flip', key),
  time: (key, t) => ipcRenderer.invoke('time', key, t),
  // a book was turned to this page of a section, or is at the section's start.
  // Gives its place, for the answers
  place: (page, section, turned) =>
    ipcRenderer.invoke('place', page, section, turned),
  sheet: on => ipcRenderer.invoke('sheet', on),
  unblur: key => ipcRenderer.invoke('unblur', key),
  onClear: f => ipcRenderer.on('clear', (e, on) => f(on)),
  pageNow: load => ipcRenderer.invoke('pdf.now', load),
  keys: () => ipcRenderer.invoke('keys'),
  setKeys: keys => ipcRenderer.invoke('keys.set', keys),
  takenKeys: () => ipcRenderer.invoke('keys.taken'),
  // Settings waits for a new key
  catching: on => ipcRenderer.send('catching', on),
  // the keys that work with what shows now, and only then: a flashcard's
  also: all => ipcRenderer.send('also', all),
  // A part of the panel in a window of its own (apart.js)
  // give it one, where you are in it, or go to the one it has
  pop: (id, where) => ipcRenderer.invoke('part.open', id, where),
  // close it: the panel has it again
  back: id => ipcRenderer.invoke('part.shut', id),
  // ask something of a part's window, or of the main one ('')
  tell: (id, what, args, at) =>
    ipcRenderer.invoke('part.tell', id, what, args, at),
  // which chapter is on in the main window
  at: at => ipcRenderer.send('part.at', at),
  // in a part's window: where you were in it
  mine: () => ipcRenderer.invoke('part.mine'),
  // it has everything, and can be asked
  began: () => ipcRenderer.send('part.began'),
  onApart: f => ipcRenderer.on('apart', (e, all, back) => f(all, back)),
  onCall: f => ipcRenderer.on('call', (e, what, args, at) => f(what, args, at)),
  onAt: f => ipcRenderer.on('at', (e, at) => f(at)),
  // whether the tablet is told which vid is open. With a value, it's changed
  following: on => ipcRenderer.invoke('following', on),
  // where you are on the main screen, each time it's left
  here: text => localStorage.setItem('here', JSON.stringify({text, version})),
  // and where you were, if the pane was updated since
  was: async () => {
    version = await ipcRenderer.invoke('version');
    const h = JSON.parse(localStorage.getItem('here') || 'null');
    return h && h.version !== version ? h.text : '';
  },
  // the Android app puts its device's own bars away here. A window has none,
  // and keeps its title bar until you press F
  whole: () => {},
  settings: () => ipcRenderer.invoke('settings'),
  // the pane's own page there, in your browser
  github: () => ipcRenderer.invoke('github'),
  // { version, newer, said }, or null where it isn't installed. go: look for a
  // newer one, or install the one that's here
  update: go => ipcRenderer.invoke('update', go),
  // when the course folders were last read
  asOf: () => ipcRenderer.invoke('asOf'),
  onTime: f => ipcRenderer.on('time', (e, t) => f(t)),
  // whether the answers are in a window of their own, now and whenever that
  // changes
  hasWindow: key => ipcRenderer.invoke('answers.window', key),
  onWindow: f => ipcRenderer.on('answers.window', (e, on) => f(on)),
  onAnswersClosed: f => ipcRenderer.on('answers.closed', () => f()),
  // files for your courses (adding.js): 'choose', 'dropped', 'waiting', 'one',
  // 'guess', 'put', or 'clear'
  adding: (what, ...a) => ipcRenderer.invoke('add', what, ...a),
  onDrop: f => {
    dropped = f;
  },
  // the computer's own syncing, for Settings: 'status', or what you chose
  // (main.js)
  syncing: (what, ...a) => ipcRenderer.invoke('syncing', what, ...a),
  onSyncing: f => ipcRenderer.on('syncing', () => f()),
  onChange: f => ipcRenderer.on('changed', () => f()),
});
