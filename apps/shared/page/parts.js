// The parts of the main screen's panel: the calendar, the flashcards, the study
// guide, the maps, and your notes. Each is one file, which adds itself here,
// and everything around it goes by this list: the panel (panel.js), the menu
// (tools.js), the keys, coming back after an update (main.js), and the Android
// app. So a new part is its own file, its line in main.html (the order there is
// the order in the menu), and its key in keys.js. The tests hold every part to
// this shape.
//   id         its name: 'calendar'. For something drawn from a file, that
//              file's kind: 'concept.map'
//   k          its short name in the menu, for the keyboard's place and the
//              tests
//   name       what the menu calls it, and `icon` its drawing. A part with row:
//              false isn't in it
//   key        the action in keys.js that shows it
//   there()    whether there's anything to show for the chapter that's on (it,
//              in panel.js). Without it, there always is
//   about()    what it's about: when that changes, it's drawn anew. Without it,
//              the chapter
//   draw()     its element, or a promise of one, or { wrong: what's wrong with
//              it, of: the chapter, or null for the whole course }
//   drawn()    it's on the screen now: for what has to know its size
//   refresh()  something changed around it. Without it, it's drawn anew each
//              time
//   start()    what its key does, when that's more than showing it. acts: {
//              action: f }, for the keys that work only while it shows
//   count()    the number beside its name. menu(): [[text, what it does] ...],
//              for a menu of its own. It's shown first
//   back()     go back a step in it. False when there's none. keeps: with room
//              beside the chapter, Esc first leaves the whole window, and it
//              stays as it is
//   alone: true  it always has the whole window, and leaving it goes back to
//                what was there
//   whole()    whether it takes the whole screen of a phone, Android's own bars
//              too
//   shut()     something else shows now. done(): you stopped, or went to
//              another app: save
//   load()     read its data again. True if anything changed. forget(): the
//              course folders were read again problems() what's wrong with its
//              data. section(c, u): its own part of a chapter's page, { id,
//              name, says: at the right of its heading, body: [...] }, which
//              folds as they all do
//   top()      a button above the chapter's reading (on a phone, at the top),
//              whatever chapter is on, when there's something to do right now.
//              It's asked again as time goes by
//   where()    where you are in it, by names only, and resume(w): go back
//              there. Nothing, when it's the same as at first
import {app} from './app.js';
import {el, icon} from './el.js';

const all = [];
const SHAPE = {
  id: 'string',
  k: 'string',
  name: 'string',
  icon: 'string',
  key: 'string',
  row: 'boolean',
  keeps: 'boolean',
  alone: 'boolean',
  acts: 'object',
  ...Object.fromEntries(
    [
      'there',
      'about',
      'draw',
      'drawn',
      'refresh',
      'start',
      'count',
      'menu',
      'back',
      'whole',
      'shut',
      'done',
      'load',
      'forget',
      'problems',
      'section',
      'top',
      'where',
      'resume',
    ].map(k => [k, 'function']),
  ),
};

export const parts = {
  all,
  /** Add one. It says at once when something in it has the wrong shape. */
  add(p) {
    for (const k of ['id', 'k', 'name', 'icon', 'key', 'draw']) {
      if (!p[k]) throw new Error(`a part has no ${k}: ${p.id}`);
    }
    for (const [k, v] of Object.entries(p)) {
      if (SHAPE[k] && typeof v !== SHAPE[k]) {
        throw new Error(`${p.id}: its ${k} isn't a ${SHAPE[k]}`);
      }
    }
    if (Boolean(p.where) !== Boolean(p.resume)) {
      throw new Error(`${p.id} has only one of where and resume`);
    }
    if (all.some(x => x.id === p.id || x.k === p.k)) {
      throw new Error(`two parts are called ${p.id}`);
    }
    all.push(p);
  },
  of: id => all.find(p => p.id === id),
  /**
   * What's over every part: a small line with its icon in the part's own color
   * (--its, in style.css), its name or what shows in large light letters, and
   * what to press at the right.
   */
  head: (id, small, title, ...more) =>
    el(
      'div.calhead',
      el(
        'div.what',
        el(
          'p.soft.small.sign',
          {'data-its': id},
          icon(all.find(p => p.id === id).icon),
          el('span', ...[small].flat()),
        ),
        el('h2', title),
      ),
      ...more,
      app.apart.button(id),
    ),
};
