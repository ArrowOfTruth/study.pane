// The main screen starts here. In the Android app its own files come first
// (apps/android/page/start.ts).
import './screen.ts';
import {act, backOut, enlarge, look} from './panel.ts';
import {adding} from './adding.ts';
import {apart} from './apart.ts';
import {state} from './app.ts';
import {calendar} from './calendar.ts';
import {colors} from './colors.ts';
import {editor} from './editor.ts';
import {el} from './el.ts';
import {draw, leave, load, show, side, soon} from './main.ts';
import {concept} from './map.ts';
import {menus} from './menus.ts';
import {notes} from './notes.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {study} from './study.ts';
import {tools} from './tools.ts';
import * as dates from '../rules/dates.ts';

// What's asked of it from outside, by name: act and apart by the pane itself
// (apps/windows/main.ts), and the rest by the tests.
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
  // by name, so it reads what's there when it's asked
  Object.defineProperty(window, name, {
    get: (): unknown => Reflect.get(state, name),
  });
}
