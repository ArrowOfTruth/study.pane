// Stands in for preload.ts on the page of a vid (apps/shared/page/vid.html), in
// the Android app (VidActivity.kt)
import {noKeys} from './no.keys.ts';
import {app} from '../../shared/page/app.ts';
import * as rules from '../../shared/rules/rules.ts';

const nothing = () => {};
const SIZES = rules.CAPTIONS.map(x => x[0]);
let its;
let last = null;
let pieces = [];
let sent = 0;
let written = null;
let full = false;
let told = nothing;
let changed = nothing;
let answer = nothing;

// How large the captions are, how fast it plays, and whether the transcript is
// open are the same as in the small window with a wksht, which keeps them for
// the app
const kept = JSON.parse(device.kept());
for (const [name, value] of [
  ['captions', SIZES[kept.size]],
  ['captions.on', SIZES[kept.on]],
  ['speed', kept.speed],
  ['transcript', kept.words ? 'open' : 'closed'],
]) {
  localStorage.setItem(name, value);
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
const go = f => async () => {
  await leaving();
  f();
};
function send() {
  device.told(last.at, last.length, JSON.stringify(pieces));
  [sent, written, pieces] = [Date.now(), last.at, []];
  keep();
}
/** The page of its answers for the part of the vid you're on. */
const page = () => {
  const t = app.spot();
  return (its.turns.findLast(([at]) => at <= t) || its.turns[0] || [0, 1])[1];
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
  pane.leave();
  return true;
};

window.pane = {
  touch: true,
  async vid() {
    its = JSON.parse(device.vid() || 'null');
    if (!its) return null;
    // played here, and not written down yet
    const spot = JSON.parse(its.spot || 'null');
    const more = [
      its.wksht && ['Wksht', go(() => device.wksht())],
      its.answers && [
        'Answers',
        go(() =>
          device.open(its.answers, page(), '', `${its.title}, answers`, false),
        ),
      ],
      its.map && [
        'Concept map',
        go(() => device.open(its.map, 0, '', '', false)),
      ],
      its.book && [
        'Book',
        go(() =>
          device.open(
            its.book.file,
            its.book.page,
            its.book.key,
            its.book.title,
            its.book.done,
          ),
        ),
      ],
    ];
    return {
      src: its.src,
      title: its.title,
      unit: its.unit,
      by: its.by,
      done: its.done,
      captions: its.said || [],
      links: [],
      more: more.filter(Boolean),
      at: spot ? (spot.at > 5 ? spot.at : 0) : its.at,
      watched: rules.join([...its.watched, ...(spot ? spot.pieces : [])]),
    };
  },
  /** Where it is in OneDrive, or what's wrong. */
  source: () =>
    new Promise(resolve => {
      answer = resolve;
      device.far();
    }),
  /**
   * How far you got. It's written down at most every 5 seconds while it plays,
   * and nothing is when it only opened.
   */
  async watched(key, r) {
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
  mark: (key, done) => device.mark(done),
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
};
