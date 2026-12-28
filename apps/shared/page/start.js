// The main screen starts here. In the Android app its own files come first
// (apps/android/page/start.js).
import './screen.js';
import {act, backOut, enlarge, look} from './panel.js';
import {adding} from './adding.js';
import {apart} from './apart.js';
import {state} from './app.js';
import {calendar} from './calendar.js';
import {colors} from './colors.js';
import {editor} from './editor.js';
import {el} from './el.js';
import {draw, leave, load, show, side, soon} from './main.js';
import {concept} from './map.js';
import {menus} from './menus.js';
import {notes} from './notes.js';
import {parts} from './parts.js';
import {shape} from './shape.js';
import {study} from './study.js';
import {tools} from './tools.js';
import * as dates from '../rules/dates.js';

// What's asked of it from outside, by name: act and apart by the pane itself
// (apps/windows/main.js), and the rest by the tests.
Object.assign(window, {
  act,
  adding,
  apart,
  backOut,
  calendar,
  colors,
  concept,
  dates,
  draw,
  editor,
  el,
  enlarge,
  leave,
  load,
  look,
  menus,
  notes,
  parts,
  shape,
  show,
  side,
  soon,
  study,
  tools,
});
for (const name of Object.keys(state)) {
  Object.defineProperty(window, name, {get: () => state[name]});
}
