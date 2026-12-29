import {app} from './app.ts';
import {Said} from './captions.ts';
import {one} from './el.ts';
import type {VidInfo} from './pane.ts';
import {
  Sheet,
  fullButton,
  hang,
  pullBar,
  pullHint,
  root,
  tag,
} from './sheet.ts';
import {actionOf, defaults, keyName, shown} from '../rules/keys.ts';
import type {Keys} from '../rules/keys.ts';
import type {Piece} from '../rules/list.ts';
import * as rules from '../rules/rules.ts';
import {sure} from '../rules/sure.ts';

const key = sure(
  new URLSearchParams(location.search).get('key'),
  "the vid's key",
);
const course = key.split('|')[0] ?? '';
const v = sure(document.querySelector('video'), 'the vid');
const done = sure(document.querySelector<HTMLInputElement>('#done'), '#done');
const speed = one('#speed');
// touch: no keys and no mouse, as in the Android app
const seen = one('#seen');
const track = one('#track');
const touch = !!pane.touch;
/**
 * Where the vid is to go once its first picture is there, or null. Sent there
 * sooner, Android's web view got stuck on the way in half of the tries, black
 * for good, and Play didn't help (2026.12.27: 27 of 53 on GitHub's tablets, and
 * none of the 27 that waited). Until then the vid itself is at 0, so whatever
 * needs to know where you are asks spot().
 */
let waits: number | null = null;
const spot = () => waits ?? v.currentTime;
// said: the captions and the transcript, if it has them
let watched: Piece[] = [];
let fresh: Piece[] = [];
let last: number | null = null;
let sentAt: number | null = null;
let info: VidInfo | null | undefined;
let said: Said | null = null;

function drawTrack() {
  const n = watched.reduce((s, [a, b]) => s + b - a, 0);
  const d = v.duration;
  if (!d) return;
  seen.textContent = `${Math.min(100, Math.floor((100 * n) / d))}% watched`;
  track.replaceChildren(
    ...watched.map(([a, b]) => {
      const i = document.createElement('i');
      i.style.left = `${(100 * a) / d}%`;
      i.style.width = `${(100 * (b - a)) / d}%`;
      return i;
    }),
  );
}

// Only what is really played counts: a jump ends one piece and starts another.
function note() {
  const t = v.currentTime;
  if (last != null && t > last && t - last < 2 * v.playbackRate + 1) {
    fresh.push([last, t]);
    watched = rules.join([...watched, [last, t]]);
  }
  last = v.seeking ? null : t;
}
// for the answers
const tell = () => {
  if (info?.wksht) {
    pane.time(key, v.currentTime);
    sheet?.time(v.currentTime);
  }
};
v.addEventListener('timeupdate', tell);
v.addEventListener('seeked', tell);
v.addEventListener('timeupdate', () => {
  if (v.seeking) return;
  if (!v.paused || last != null) note();
});
v.addEventListener('seeking', () => {
  last = null;
});
v.addEventListener('seeked', () => {
  last = v.paused ? null : v.currentTime;
  void report();
});
v.addEventListener('play', () => {
  last = v.currentTime;
});
v.addEventListener('pause', () => {
  if (!v.seeking) note();
  last = null;
  void report();
});
v.addEventListener('ended', () => {
  void report();
});

// From a flashcard it opens where that's said. That's only a look: where you
// were in the vid stays, until you've played a minute there.
// was: where you were. n: the seconds played since
let look: {was: number; n: number} | null = null;
// main.ts calls this when the vid is open already
function lookAt(t: number) {
  look ??= {was: spot(), n: 0};
  v.pause();
  jump(t);
}

async function report() {
  if (
    !info ||
    !v.duration ||
    waits != null ||
    (sentAt === v.currentTime && !fresh.length)
  ) {
    return;
  }
  const pieces = rules.join(fresh);
  if (look && (look.n += pieces.reduce((n, [a, b]) => n + b - a, 0)) > 60) {
    look = null;
  }
  if (look && !pieces.length) return;
  fresh = [];
  sentAt = v.currentTime;
  await pane.watched(key, {
    at: look ? look.was : v.ended ? 0 : v.currentTime,
    length: v.duration,
    pieces,
  });
  drawTrack();
}
setInterval(() => {
  if (!v.paused) void report();
}, 1000);
// main.ts calls this before closing
async function pauseAndReport() {
  if (!v.paused) {
    note();
    v.pause();
    last = null;
  }
  await report();
}

// the default is what it has after it's loaded again
function setSpeed(r: number) {
  const rate = Math.min(3, Math.max(0.5, Math.round(r * 4) / 4));
  v.defaultPlaybackRate = rate;
  v.playbackRate = rate;
}
v.addEventListener('ratechange', () => {
  speed.textContent = `${v.playbackRate}×`;
  localStorage.setItem('speed', String(v.playbackRate));
});
// without keys for slower and faster, each tap is a step
speed.onclick = () =>
  setSpeed(!touch ? 1 : v.playbackRate >= 2 ? 0.75 : v.playbackRate + 0.25);
if (touch) speed.title = 'Speed: tap for the next one';

// ---- the controls at the top

const $ = (id: string) => one(`#${id}`);
/** The same for one that may not be there yet. */
const maybe = (id: string) => document.querySelector<HTMLElement>(`#${id}`);
const seek = sure(document.querySelector<HTMLInputElement>('#seek'), '#seek');
const volume = sure(
  document.querySelector<HTMLInputElement>('#volume'),
  '#volume',
);
const clock = (s: number) => rules.clock(s, v.duration >= 3600);
let dragging = false;
function drawPlace() {
  if (!v.duration) return;
  if (!dragging) seek.value = String(spot());
  $('clock').textContent = `${clock(spot())} / ${clock(v.duration)}`;
  // the thin line in full screen
  one(':scope > *', $('far')).style.width = `${(100 * spot()) / v.duration}%`;
  seek.setAttribute('aria-valuetext', clock(spot()));
}
for (const e of ['timeupdate', 'seeking', 'seeked', 'durationchange']) {
  v.addEventListener(e, drawPlace);
}
v.addEventListener('durationchange', () => {
  seek.max = String(v.duration || 1);
  drawPlace();
  drawTrack();
});
seek.addEventListener('input', () => {
  dragging = true;
  jump(Number(seek.value));
});
seek.addEventListener('change', () => {
  dragging = false;
});
// the time under the mouse; the handle is 16 px wide
seek.addEventListener('mousemove', e => {
  const b = seek.getBoundingClientRect();
  const part = (e.clientX - b.left - 8) / (b.width - 16);
  if (v.duration) {
    seek.title = clock(Math.min(1, Math.max(0, part)) * v.duration);
  }
});
const drawPlaying = () => {
  $('view').classList.toggle('playing', !v.paused);
  // the button is named by what a press would do
  $('play').setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
};
v.addEventListener('play', drawPlaying);
v.addEventListener('pause', drawPlaying);
v.addEventListener('volumechange', () => {
  volume.value = String(v.muted ? 0 : v.volume);
  $('view').classList.toggle('muted', v.muted || !v.volume);
  $('mute').setAttribute('aria-pressed', String(!(v.muted || !v.volume)));
  localStorage.setItem('volume', String(v.volume));
});
volume.oninput = () => {
  v.muted = false;
  v.volume = Number(volume.value);
};
$('mute').onclick = () => {
  if (!v.volume) {
    v.volume = 0.5;
    v.muted = false;
  } else {
    v.muted = !v.muted;
  }
};
// a click on the picture only brings the window to the front
$('play').onclick = () => act('play');
// there, a tap on it plays or pauses. In full screen, one while the tab is away
// only brings the tab
if (touch) {
  let woke = false;
  addEventListener(
    'pointerdown',
    () => {
      woke =
        root.classList.contains('full') && root.classList.contains('still');
    },
    true,
  );
  v.onclick = () => {
    if (!woke) act('play');
  };
}
for (const a of ['back', 'ahead'] as const) {
  $(a).onclick = () => act(a);
}
if (!touch) v.ondblclick = () => act('full');
fullButton($('full'));

// ---- the answers: over the vid, in this window, or in a window of their own,
// but never in both

let sheet: Sheet | null = null;
let sheetOn = false;
let windowOn = false;
/**
 * What A does: with the answers in their own window, unblur them there, or blur
 * them again. Otherwise show them over the vid, ready to read, or put them
 * away.
 */
function answersKey() {
  if (windowOn && !sheetOn) {
    void unblur();
  } else {
    toggleSheet();
  }
}
function toggleSheet() {
  if (!info?.wksht) return;
  sheetOn = !sheetOn;
  if (!sheet) {
    sheet = new Sheet($('sheet'), key, jump);
    sheet.now = v.currentTime;
  }
  $('sheet').classList.toggle('off', !sheetOn);
  $('view').classList.toggle('covered', sheetOn);
  hang();
  maybe('over')?.setAttribute('aria-pressed', String(sheetOn));
  void loadKeys();
  // the keys go through main.ts while the PDF can have the keyboard
  pane.sheet(sheetOn).catch(() => {});
  if (sheetOn) {
    sheet.time(v.currentTime);
  } else {
    const e = document.activeElement;
    if (e instanceof HTMLElement || e instanceof SVGElement) e.blur();
    window.focus();
  }
  drawClear();
}
pane.onWindow(on => {
  windowOn = on;
  if (on && sheetOn) {
    toggleSheet();
  } else {
    drawClear();
  }
});

// Unblurred, the answers here and in their own window can be read without the
// mouse over them. If neither is open, their window opens.
async function unblur() {
  if (!info?.wksht) return;
  if ((await pane.unblur(key)) === 'opened') localStorage.removeItem('answers');
}
let clear = false;
pane.onClear(on => {
  clear = on;
  drawClear();
});
function drawClear() {
  sheet?.clear(clear);
  if (!maybe('clear')) return;
  $('clear').textContent = clear ? 'Blur answers' : 'Unblur answers';
  $('clear').setAttribute('aria-pressed', String(clear));
  $('clear').hidden = !windowOn && !sheetOn; // only what does something now
  $('over').hidden = windowOn;
  $('window').setAttribute('aria-pressed', String(windowOn));
}

const jump = (t: number) => {
  t = Math.min(v.duration || 0, Math.max(0, t));
  if (waits == null) {
    v.currentTime = t;
  } else {
    waits = t;
    drawPlace();
  }
}; // main.ts calls this for a slide clicked in the answers window
const skip = (by: number) => jump(spot() + by);
const acts: Readonly<Record<string, () => unknown>> = {
  play: (): unknown =>
    !v.getAttribute('src') || v.error
      ? load(true)
      : v.paused
        ? v.play()
        : v.pause(),
  back: () => skip(-10),
  ahead: () => skip(10),
  slower: () => setSpeed(v.playbackRate - 0.25),
  faster: () => setSpeed(v.playbackRate + 0.25),
  captions: () => said?.flip(),
  smaller: () => said?.step(-1),
  larger: () => said?.step(1),
  words: () => said?.open(),
  full: () => pane.fullscreen(),
  bar: () => pullBar(),
  over: answersKey,
  clear: unblur,
  slides: () => (sheetOn ? sure(sheet).flip() : pane.flip(key)),
};
// main.ts calls this for keys pressed in the answers
const act = (a: string) => acts[a]?.();
let keys: Keys = defaults();
async function loadKeys() {
  keys = await pane.keys();
  const hint = (id: string, text: string, ...as: string[]) => {
    const k = as.flatMap(a => sure(keys[a]).slice(0, 1)).map(x => shown(x));
    const it = maybe(id);
    if (it) it.title = text + (k.length ? ` (${k.join(', ')})` : '');
  };
  hint('play', 'Play or pause', 'play');
  hint('back', '10 seconds back', 'back');
  hint('ahead', '10 seconds ahead', 'ahead');
  hint(
    'captions',
    'Captions: how large, or off',
    'captions',
    'smaller',
    'larger',
  );
  hint('transcript', 'Everything that is said, beside the vid', 'words');
  hint('full', 'Full screen, on or off', 'full');
  pullHint(keys);
  hint('over', 'Show or hide the answers over the vid', 'over');
  hint(
    'clear',
    'Read the answers without the mouse over them, or blur them again',
    'over',
    'clear',
  );
  if (sheet) {
    const slides = sure(keys['slides']);
    sheet.seg.title = `Switch between the answers and the slides${
      slides.length ? ` (${shown(sure(slides[0]))})` : ''
    }`;
  }
}
addEventListener(
  'keydown',
  e => {
    const on = e.target;
    if (!(on instanceof Element)) return;
    if (on.matches('input[type=search]')) return; // you're typing
    if (
      on.matches('button, input, select') &&
      (e.key === ' ' || e.key === 'Enter')
    ) {
      return;
    }
    const a = actionOf(keys, keyName(e));
    if (a && acts[a]) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat || a === 'back' || a === 'ahead') act(a);
    }
  },
  true,
);
$('transcript').onclick = () => act('words');
$('settings').onclick = () => pane.settings();
$('settings').hidden = touch;
$('leave').hidden = !pane.leave; // a window has its own X
$('leave').onclick = () => pane.leave?.();

// so the next vid opens without them
pane.onAnswersClosed(() => localStorage.setItem('answers', 'closed'));

done.onchange = () => pane.mark(key, done.checked);
async function changed() {
  void loadKeys();
  const i = await pane.vid(key);
  if (i) done.checked = !!i.done;
}
pane.onChange(() => {
  void changed();
});

async function start() {
  info = await pane.vid(key);
  void loadKeys();
  if (!info) {
    one('h1').textContent = "This vid's saved copy isn't here.";
    return;
  }
  one('h1').textContent = info.title;
  $('unit').textContent = info.unit;
  if (info.by) $('unit').append(' ', tag(info.by));
  done.checked = !!info.done;
  watched = info.watched;
  const links = one('#links');
  const add = (text: string, f: () => unknown) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = text;
    b.onclick = f;
    links.append(b, ' ');
    return b;
  };
  for (const [text, f] of info.more ?? []) {
    add(text, f);
  }
  for (const [n, l] of info.links.entries()) {
    const {unitPath} = info;
    if (l === 'Concept map') {
      add(l, () => pane.link(course, sure(unitPath), n));
    }
  }
  const {bookKey} = info;
  if (bookKey) add('Book', () => pane.open(`${course}|${bookKey}`));
  if (info.wksht) {
    add('Answers window', () => {
      localStorage.removeItem('answers');
      pane.openAnswers(key);
    }).id = 'window';
    add('Answers over vid', () => act('over')).id = 'over';
    add('Unblur answers', () => act('clear')).id = 'clear';
    windowOn = await pane.hasWindow(key);
    drawClear();
    void loadKeys();
  }
  if (info.wksht === 'timed' && localStorage.getItem('answers') !== 'closed') {
    pane.openAnswers(key, true);
  }
  if (info.captions.length) {
    said = new Said(v, info.captions, jump);
    for (const id of ['captions', 'transcript']) {
      $(id).hidden = false;
    }
  }
  from = info.at;
  const to = new URLSearchParams(location.search).get('look');
  if (to) {
    look = {was: from, n: 0};
    from = Number(to);
  }
  void load();
}
void start();

// ---- where it plays from: the saved copy, or, in the app, OneDrive

// from: where to go on. goes: play as soon as it can. retried: OneDrive's
// address was asked for again already
let from = 0;
let goes = false;
let retried = false;
const say = (text: string) => {
  $('say').textContent = text;
  $('say').hidden = !text;
};
/**
 * Load it, and go on from where it was. In OneDrive its address is only good
 * for a while, so it's asked for each time (pane.source).
 */
async function load(play = false) {
  goes = play;
  const {src} = sure(info, "what's known of the vid");
  if (src) {
    say('');
    v.src = src;
    return;
  }
  if (!pane.source) return;
  say('Opening it from OneDrive.');
  const {at, wrong} = await pane.source();
  say(wrong || 'Loading');
  if (at) v.src = at;
}
/**
 * Stop, and say why. Play goes on from there. The app calls it when the Wi-Fi
 * went (VidActivity.kt).
 */
async function halt(why: string) {
  if (!info || info.src || !v.getAttribute('src')) return;
  from = spot();
  await pauseAndReport();
  v.removeAttribute('src');
  v.load();
  // loading can drop the news that it paused
  drawPlaying();
  say(why);
}
/**
 * A slow device doesn't always show the picture it has: the vid is sent to the
 * same place again until there is one.
 */
function picture() {
  let there = false;
  let tries = 0;
  v.requestVideoFrameCallback(() => {
    there = true;
  });
  const again = () => {
    if (there || !v.paused || goes || ++tries > 10) return;
    if (!v.seeking) v.currentTime += 0.01;
    setTimeout(again, 500);
  };
  if (v.seeking) {
    setTimeout(again, 500);
  } else {
    again();
  }
}
v.addEventListener('loadedmetadata', () => {
  const to = (from > 5 && from < v.duration - 5) || (from && goes) ? from : 0;
  if (touch) {
    waits = to;
  } else if (to) {
    v.currentTime = to;
  }
  drawPlace();
  setSpeed(Number(localStorage.getItem('speed')) || 1);
  v.volume = Number(localStorage.getItem('volume') ?? 1);
  volume.value = String(v.volume);
  say('');
  drawTrack();
  v.focus();
  if (goes) void v.play();
});
v.addEventListener('loadeddata', () => {
  // its first picture is there
  if (waits == null) return;
  const to = waits;
  waits = null;
  if (to) v.currentTime = to;
  picture();
});
v.addEventListener('timeupdate', () => {
  if (v.currentTime) from = v.currentTime;
  if (!v.paused) retried = false;
});
v.addEventListener('emptied', () => {
  last = null;
  waits = null;
});
v.addEventListener('waiting', () => {
  if (info && !info.src) say('Loading');
});
for (const e of ['playing', 'seeked', 'canplay']) {
  v.addEventListener(e, () => {
    if (!v.error) say('');
  });
}
v.addEventListener('error', () => {
  const was = goes || $('view').classList.contains('playing');
  drawPlaying();
  // the address may be too old: get another, once
  if (!sure(info).src && !retried) {
    retried = true;
    void load(was);
    return;
  }
  say(
    `This vid can't be played: ${v.error?.message || 'the file may not be downloaded yet'}`,
  );
});

Object.assign(app, {pauseAndReport, spot, v});

// What's asked of it from outside, by name: the first five by the pane itself
// (apps/windows/main.ts) and the Android app (VidActivity.kt), and the rest by
// the tests.
Object.assign(window, {
  act,
  halt,
  jump,
  lookAt,
  pauseAndReport,
  report,
  toggleSheet,
  v,
});
for (const [name, get] of Object.entries({
  fresh: () => fresh,
  info: () => info,
  look: () => look,
  said: () => said,
  sheet: () => sheet,
  sheetOn: () => sheetOn,
  watched: () => watched,
})) {
  Object.defineProperty(window, name, {get});
}
