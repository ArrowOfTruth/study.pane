// The calendar's colors by themselves, in the app's Settings (Colors.kt)
import './no.keys.ts';
import {keptHere} from './kept.ts';
import {colors} from '../../shared/page/colors.ts';
import * as rules from '../../shared/rules/rules.ts';
import {readOwn, sure} from '../../shared/rules/sure.ts';
import {YOURS} from '../../shared/rules/yours.ts';
import type {Pane, Yours} from '../../shared/page/pane.ts';
import type {Course} from '../../shared/rules/list.ts';
import type {ColorsDevice, Snapshot} from './device.ts';

declare const device: ColorsDevice;

/** All this page asks of `pane` (colors.ts): the rest of it isn't here. */
type ColorsPane = Pick<Pane, 'keep' | 'stopped'> & {
  /** With no `problems`: colors.ts finds those in the files itself. */
  yours: (
    kind: string,
    was: string,
  ) => Promise<Pick<Yours, 'stamp' | 'files'> | null>;
};

/* oxlint-disable typescript/require-await -- pane answers with a promise, as on the computer, and a throw is a refused one */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it stands in for pane with what its page asks
window.pane = {
  keep: async (...a) => keptHere.keep(...a),
  stopped: async kind => keptHere.stopped(kind),
  yours: async (kind, was) => {
    const now = device.stampOf(sure(YOURS[kind], kind).ext);
    // oxlint-disable-next-line typescript/no-non-null-assertion -- only the colors are asked for, which have one (palette.ts)
    const all = sure(YOURS[kind], kind).whole!;
    return now === was
      ? null
      : {stamp: now, files: {[all]: keptHere.files(kind, all)}};
  },
} satisfies ColorsPane as Pane;
/* oxlint-enable typescript/require-await */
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
  let courses: Course[] = [];
  try {
    const d = readOwn<Snapshot>(device.snapshot());
    if (d.format <= rules.SNAPSHOT) courses = d.courses;
  } catch {
    /* there's no list yet */
  }
  its.draw(courses);
}
window.again = again;
void again();
