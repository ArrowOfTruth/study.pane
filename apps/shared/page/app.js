// What the files of a page share. Each file loads only files that come before
// it, never one that loads it too, so they always start in the same order.

/** The main screen as it is now. */
export const state = {
  data: {courses: [], problems: []}, // the list, as pane.view gave it
  // on this device: the course, side, and chapter shown last, the last one of
  // every other side, and what is folded out
  at: {},
  now: null, // the chapter that shows
  // the same with its course and section, and the part of the panel that shows
  // (tab)
  it: null,
  looks: 'calendar', // the part you picked
  shows: '', // what the panel has drawn, so it isn't drawn again
  big: false, // whether the panel has the whole window
  before: 'calendar', // what the panel had, before a part that is always alone
  from: null, // and puts the keyboard back where it was then (panel.js)
  hot: {}, // the keys as you've set them
};

/**
 * What a file further on does, for one before it: each puts its own in here as
 * it starts.
 */
export const app = {};
