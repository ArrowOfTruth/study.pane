// The only things a page can ask the pane for.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
let read = 0, version = 0; // when the list was last read, and which pane this is: when it was last changed
// While you type, a letter is a letter and not a key (listen in main.js). The maps' own windows have the same (typing.js).
const box = e => !!e.target.matches?.('textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=range])');
addEventListener('focusin', e => ipcRenderer.send('typing', box(e)));
addEventListener('focusout', () => ipcRenderer.send('typing', false));
// Files dropped anywhere on the main screen. The page never learns where they are: it gets a number for each.
let dropped = null;
const holds = e => !!dropped && [...e.dataTransfer?.types || []].includes('Files');
addEventListener('dragover', e => { if (holds(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('drop', async e => {
  if (!holds(e)) return;
  e.preventDefault();
  const at = e.target.closest?.('[data-add]')?.dataset.add, ids = await ipcRenderer.invoke('add.these', [...e.dataTransfer.files].map(f => webUtils.getPathForFile(f)).filter(Boolean));
  if (ids.length) dropped(ids, at);
});
contextBridge.exposeInMainWorld('pane', {
  can: { vids: true, pen: false, window: true, apart: true, add: true }, // what the main screen may offer here, beyond a list to mark done. window: it's in a window, which can be full screen. The Android app has its own (android/page/tablet.js).
  view: async again => { const v = await ipcRenderer.invoke('view', again); read = Date.now(); return v; },
  status: () => ({ asOf: read, state: 'ok', how: "Save everything now, and look for what's new. OneDrive sends it", more: 'OneDrive takes what you save to your other devices.' }), // for the Sync button (tools.js)
  sync: () => ipcRenderer.invoke('sync'), // gives what the button says after it
  mark: (key, done) => ipcRenderer.invoke('mark', key, done),
  plan: (key, day) => ipcRenderer.invoke('plan', key, day), // put a section or a vid on a day ("2027-02-04"), or on none (null)
  open: (key, how) => ipcRenderer.invoke('open', key, how), // how: { page } of its PDF, with { marks } on it or null if there are none to show, or { part: 'wksht' or 'answers' } for a section's
  map: (course, unit) => ipcRenderer.invoke('map', course, unit), // a chapter's whole concept map
  courseMap: course => ipcRenderer.invoke('courseMap', course), // what's on the course map (maps.course)
  guide: (course, unit) => ipcRenderer.invoke('guide', course, unit), // and the address of its study guide
  // What's yours (yours.js), by its kind: 'cards' for your answers, 'notes' for what you typed.
  yours: (kind, stamp) => ipcRenderer.invoke('yours', kind, stamp), // from every device: { stamp, files: { course: [{ device, text }] }, problems, and what goes with it (WITH in main.js) }, or null when nothing changed since `stamp`
  keep: (kind, course, change) => ipcRenderer.invoke('keep', kind, course, change), // keep a change at once. Gives what went wrong, if anything did
  stopped: kind => ipcRenderer.invoke('stopped', kind), // you stopped for now: put it where the other devices get it. The same
  picture: async name => ipcRenderer.invoke('picture', name), // the address of a card's picture
  write: (course, path) => ipcRenderer.invoke('write', course, path), // the part written with the pen, by its place in the course's folder: to read, here
  note: async (course, path) => ipcRenderer.invoke('note', course, path), // the address of a small picture of it, or nothing
  link: (...a) => ipcRenderer.invoke('link', ...a), // course, unit, which of its links, beside (only Android's), and the page of a PDF
  vid: key => ipcRenderer.invoke('vid', key),
  watched: (key, report) => ipcRenderer.invoke('watched', key, report),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
  onFull: f => ipcRenderer.on('full', (e, on) => f(on)),
  onMouse: f => ipcRenderer.on('mouse', () => f()),
  spread: (page, load, two) => ipcRenderer.invoke('pdf.spread', page, load, two),
  page: (page, load) => ipcRenderer.invoke('pdf.page', page, load),
  marks: (load, page, marks, colors) => ipcRenderer.invoke('pdf.marks', load, page, marks, colors), // what stands out on a page of the PDF, or nothing
  onGo: f => ipcRenderer.on('go', (e, to) => f(to)), // the book that's open is asked for at another place: { key, page, marks, turned }
  full: () => ipcRenderer.invoke('pdf.full'),
  quit: () => ipcRenderer.invoke('quit'), // every window
  answers: key => ipcRenderer.invoke('answers', key),
  openAnswers: (key, quietly) => ipcRenderer.invoke('answers.open', key, quietly),
  jump: (key, t) => ipcRenderer.invoke('jump', key, t),
  flip: key => ipcRenderer.invoke('flip', key),
  time: (key, t) => ipcRenderer.invoke('time', key, t),
  place: (page, section, turned) => ipcRenderer.invoke('place', page, section, turned), // a book was turned to this page of a section, or is at the section's start. Gives its place, for the answers
  sheet: on => ipcRenderer.invoke('sheet', on),
  unblur: key => ipcRenderer.invoke('unblur', key),
  onClear: f => ipcRenderer.on('clear', (e, on) => f(on)),
  pageNow: load => ipcRenderer.invoke('pdf.now', load),
  keys: () => ipcRenderer.invoke('keys'),
  setKeys: keys => ipcRenderer.invoke('keys.set', keys),
  takenKeys: () => ipcRenderer.invoke('keys.taken'),
  catching: on => ipcRenderer.send('catching', on), // Settings waits for a new key
  also: all => ipcRenderer.send('also', all), // the keys that work with what shows now, and only then: a flashcard's
  // A part of the panel in a window of its own (apart.js)
  pop: (id, where) => ipcRenderer.invoke('part.open', id, where), // give it one, where you are in it, or go to the one it has
  back: id => ipcRenderer.invoke('part.shut', id), // close it: the panel has it again
  tell: (id, what, args, at) => ipcRenderer.invoke('part.tell', id, what, args, at), // ask something of a part's window, or of the main one ('')
  at: at => ipcRenderer.send('part.at', at), // which chapter is on in the main window
  mine: () => ipcRenderer.invoke('part.mine'), // in a part's window: where you were in it
  began: () => ipcRenderer.send('part.began'), // it has everything, and can be asked
  onApart: f => ipcRenderer.on('apart', (e, all, back) => f(all, back)),
  onCall: f => ipcRenderer.on('call', (e, what, args, at) => f(what, args, at)),
  onAt: f => ipcRenderer.on('at', (e, at) => f(at)),
  following: on => ipcRenderer.invoke('following', on), // whether the tablet is told which vid is open. With a value, it's changed
  here: text => localStorage.setItem('here', JSON.stringify({ text, version })), // where you are on the main screen, each time it's left
  was: async () => { version = await ipcRenderer.invoke('version'); const h = JSON.parse(localStorage.getItem('here') || 'null'); return h && h.version !== version ? h.text : ''; }, // and where you were, if the pane was updated since
  whole: () => {}, // the Android app puts its device's own bars away here. A window has none, and keeps its title bar until you press F
  settings: () => ipcRenderer.invoke('settings'),
  github: () => ipcRenderer.invoke('github'), // the pane's own page there, in your browser
  update: go => ipcRenderer.invoke('update', go), // { version, newer, said }, or null where it isn't installed. go: look for a newer one, or install the one that's here
  asOf: () => ipcRenderer.invoke('asOf'), // when the course folders were last read
  onTime: f => ipcRenderer.on('time', (e, t) => f(t)),
  hasWindow: key => ipcRenderer.invoke('answers.window', key), // whether the answers are in a window of their own, now and whenever that changes
  onWindow: f => ipcRenderer.on('answers.window', (e, on) => f(on)),
  onAnswersClosed: f => ipcRenderer.on('answers.closed', () => f()),
  adding: (what, ...a) => ipcRenderer.invoke('add', what, ...a), // files for your courses (adding.js): 'choose', 'dropped', 'waiting', 'one', 'guess', 'put', or 'clear'
  onDrop: f => { dropped = f; },
  syncing: (what, ...a) => ipcRenderer.invoke('syncing', what, ...a), // the computer's own syncing, for Settings: 'status', or what you chose (main.js)
  onSyncing: f => ipcRenderer.on('syncing', () => f()),
  onChange: f => ipcRenderer.on('changed', () => f()),
});
