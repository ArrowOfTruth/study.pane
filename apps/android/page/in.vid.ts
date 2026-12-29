// Stands in for preload.ts on the page of a vid (apps/shared/page/vid.html), in
// the Android app (VidActivity.kt)
import {noKeys} from './no.keys.ts';
import {app} from '../../shared/page/app.ts';
import * as rules from '../../shared/rules/rules.ts';
import {readOwn, sure} from '../../shared/rules/sure.ts';
import type {Pane, Watching} from '../../shared/page/pane.ts';
import type {Piece} from '../../shared/rules/list.ts';
import type {KeptLooks, VidDevice, VidHere, VidSpot} from './device.ts';

declare const device: VidDevice;
/** The one put on window below. */
declare const leaving: () => Promise<void>;

/** A button of the app's own, over the vid. */
type Button = [text: string, act: () => unknown];
/** Where it is in OneDrive, or what's wrong. */
type Found = Awaited<ReturnType<NonNullable<Pane['source']>>>;
/**
 * All this page asks of `pane` (vid.ts, sheet.ts): what goes with the
 * computer's windows and its wksht's answers isn't here, and it has no button
 * or key for that.
 */
type VidPane = Pick<
  Pane,
  | 'fullscreen'
  | 'keys'
  | 'leave'
  | 'mark'
  | 'onAnswersClosed'
  | 'onChange'
  | 'onClear'
  | 'onFull'
  | 'onMouse'
  | 'onWindow'
  | 'source'
  | 'touch'
  | 'vid'
  | 'watched'
>;

const nothing = () => {};
/** The captions' sizes, by their place in the list. */
const SIZES: Array<string | null> = rules.CAPTIONS.map(x => x[0]);
let its: VidHere | null;
let last: Watching | null = null;
let pieces: Piece[] = [];
let sent = 0;
let written: number | null = null;
let full = false;
let told: (on: boolean) => void = nothing;
let changed: () => void = nothing;
let answer: (found: Found) => void = nothing;
/** Its vid, for what's only there once there is one. */
const here = () => sure(its, 'the vid');

// How large the captions are, how fast it plays, and whether the transcript is
// open are the same as in the small window with a wksht, which keeps them for
// the app
const kept = readOwn<KeptLooks>(device.kept());
for (const [name, value] of [
  ['captions', SIZES[kept.size]],
  ['captions.on', SIZES[kept.on]],
  ['speed', kept.speed],
  ['transcript', kept.words ? 'open' : 'closed'],
] as const) {
  localStorage.setItem(name, String(value));
}
const keep = () =>
  device.keep(
    Math.max(0, SIZES.indexOf(localStorage.getItem('captions'))),
    Math.max(1, SIZES.indexOf(localStorage.getItem('captions.on'))),
    Number(localStorage.getItem('speed')) || 1,
    localStorage.getItem('transcript') === 'open',
  );

/**
 * Another screen goes over this one, or takes its place. How far you got is
 * kept first.
 */
const go = (f: () => void) => async () => {
  await leaving();
  f();
};
function send() {
  const got = sure(last, 'how far you got');
  device.told(got.at, got.length, JSON.stringify(pieces));
  [sent, written, pieces] = [Date.now(), got.at, []];
  keep();
}
/** The page of its answers for the part of the vid you're on. */
const page = () => {
  const t = app.spot();
  const {turns} = here();
  return (turns.findLast(([at]) => at <= t) ?? turns[0] ?? [0, 1])[1];
};

// another app comes in front
window.leaving = async () => {
  await app.pauseAndReport();
  if (pieces.length) send();
  keep();
};
// VidActivity gives the address, or what's wrong
window.far = (at, wrong) => answer({at, wrong});
// it's in front again: it may have been marked completed on its wksht
window.again = () => changed();
window.goBack = () => {
  if (full) {
    pane.fullscreen();
    return true;
  }
  pane.leave?.();
  return true;
};

/* oxlint-disable typescript/require-await -- pane answers with a promise, as on the computer, and a throw is a refused one */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it stands in for pane with what its page asks. As VidPane first: what's worked out for the object itself can't be compared with all of pane
window.pane = {
  touch: true,
  async vid() {
    its = readOwn<VidHere | null>(device.vid() || 'null');
    if (!its) return null;
    // played here, and not written down yet
    const spot = readOwn<VidSpot | null>(its.spot || 'null');
    const more: Array<Button | false | '' | undefined> = [
      its.wksht && ['Wksht', go(() => device.wksht())],
      its.answers && [
        'Answers',
        go(() =>
          device.open(
            // oxlint-disable-next-line typescript/no-non-null-assertion -- the button is only there when it has them
            here().answers!,
            page(),
            '',
            `${here().title}, answers`,
            false,
          ),
        ),
      ],
      its.map && [
        'Concept map',
        go(() => device.open(here().map, 0, '', '', false)),
      ],
      its.book && [
        'Book',
        go(() => {
          const book = sure(here().book, 'its book');
          device.open(book.file, book.page, book.key, book.title, book.done);
        }),
      ],
    ];
    return {
      src: its.src,
      title: its.title,
      unit: its.unit,
      by: its.by,
      done: its.done,
      captions: its.said ?? [],
      links: [],
      more: more.filter(x => !!x),
      at: spot ? (spot.at > 5 ? spot.at : 0) : its.at,
      watched: rules.join([...its.watched, ...(spot ? spot.pieces : [])]),
    };
  },
  /** Where it is in OneDrive, or what's wrong. */
  source: async () =>
    new Promise<Found>(resolve => {
      answer = resolve;
      device.far();
    }),
  /**
   * How far you got. It's written down at most every 5 seconds while it plays,
   * and nothing is when it only opened.
   */
  async watched(_key, r) {
    last = r;
    written ??= r.at;
    pieces = rules.join([...pieces, ...r.pieces]);
    if (
      (!app.v.paused && Date.now() - sent < 5000) ||
      (!pieces.length && Math.abs(r.at - written) < 0.5)
    ) {
      return;
    }
    send();
  },
  mark: (_key, done) => device.mark(done),
  keys: async () => noKeys(),
  fullscreen() {
    full = !full;
    told(full);
  },
  onFull: f => {
    told = f;
  },
  onChange: f => {
    changed = f;
  },
  leave: go(() => device.leave()),
  // the computer's own windows
  onMouse: nothing,
  onWindow: nothing,
  onClear: nothing,
  onAnswersClosed: nothing,
} satisfies VidPane as VidPane as Pane;
/* oxlint-enable typescript/require-await */
