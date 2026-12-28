// The calendar's colors by themselves, in the app's Settings (Colors.kt)
import './no.keys.js';
import {keptHere} from './kept.js';
import {colors} from '../../shared/page/colors.js';
import * as rules from '../../shared/rules/rules.js';
import {YOURS} from '../../shared/rules/yours.js';

window.pane = {
  keep: async (...a) => keptHere.keep(...a),
  stopped: async kind => keptHere.stopped(kind),
  yours: async (kind, was) => {
    const now = device.stampOf(YOURS[kind].ext);
    const all = YOURS[kind].whole;
    return now === was
      ? null
      : {stamp: now, files: {[all]: keptHere.files(kind, all)}};
  },
};
const its = colors.choices();
document.body.append(its.root);
// it's as tall as what's in it: Settings is what scrolls
new ResizeObserver(() =>
  device.tall(Math.ceil(its.root.getBoundingClientRect().height)),
).observe(its.root);
let list = '';
/**
 * Show what's newest: when Settings opens, and when something came from
 * OneDrive.
 */
async function again() {
  const now = device.stamp();
  const other = now !== list;
  if (!(await colors.load()) && !other) return;
  list = now;
  let courses = [];
  try {
    const d = JSON.parse(device.snapshot());
    if (d.format <= rules.SNAPSHOT) courses = d.courses;
  } catch {
    /* there's no list yet */
  }
  its.draw(courses);
}
window.again = again;
again();
