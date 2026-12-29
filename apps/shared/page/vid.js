import {app} from './app.js';
import {Said} from './captions.js';
import {
  Sheet,
  fullButton,
  hang,
  pullBar,
  pullHint,
  root,
  tag,
} from './sheet.js';
import {actionOf, defaults, keyName, shown} from '../rules/keys.js';
import * as rules from '../rules/rules.js';

const key = new URLSearchParams(location.search).get('key');
const course = key.split('|')[0];
const v = document.querySelector('video');
const done = document.querySelector('#done');
const speed = document.querySelector('#speed');
// touch: no keys and no mouse, as in the Android app
const seen = document.querySelector('#seen');
const track = document.querySelector('#track');
const touch = !!pane.touch;
/**
 * Where the vid is to go once its first picture is there, or null. Sent there
 * sooner, Android's web view got stuck on the way in half of the tries, black
 * for good, and Play didn't help (2026.12.27: 27 of 53 on GitHub's tablets, and
 * none of the 27 that waited). Until then the vid itself is at 0, so whatever
 * needs to know where you are asks spot().
 */
let waits = null;
const spot = () => waits ?? v.currentTime;
// said: the captions and the transcript, if it has them
let watched = [];
let fresh = [];
let last = null;
let sentAt = null;
let info;
let said = null;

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
  if (info && info.wksht) {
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
  report();
});
v.addEventListener('play', () => {
  last = v.currentTime;
});
v.addEventListener('pause', () => {
  if (!v.seeking) note();
  last = null;
  report();
});
v.addEventListener('ended', () => report());

// From a flashcard it opens where that's said. That's only a look: where you
// were in the vid stays, until you've played a minute there.
let look = null; // { was: where you were, n: the seconds played since }
// main.js calls this when the vid is open already
function lookAt(t) {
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
  if (!v.paused) report();
}, 1000);
// main.js calls this before closing
async function pauseAndReport() {
  if (!v.paused) {
    note();
    v.pause();
    last = null;
  }
  await report();
}

// the default is what it has after it's loaded again
function setSpeed(r) {
  const rate = Math.min(3, Math.max(0.5, Math.round(r * 4) / 4));
  v.defaultPlaybackRate = rate;
  v.playbackRate = rate;
}
v.addEventListener('ratechange', () => {
  speed.textContent = `${v.playbackRate}×`;
  localStorage.setItem('speed', v.playbackRate);
});
// without keys for slower and faster, each tap is a step
speed.onclick = () =>
  setSpeed(!touch ? 1 : v.playbackRate >= 2 ? 0.75 : v.playbackRate + 0.25);
if (touch) speed.title = 'Speed: tap for the next one';

// ---- the controls at the top

const $ = id => document.querySelector(`#${id}`);
const seek = $('seek');
const volume = $('volume');
const clock = s => rules.clock(s, v.duration >= 3600);
let dragging = false;
function drawPlace() {
  if (!v.duration) return;
  if (!dragging) seek.value = spot();
  $('clock').textContent = `${clock(spot())} / ${clock(v.duration)}`;
  // the thin line in full screen
  $('far').firstElementChild.style.width = `${(100 * spot()) / v.duration}%`;
  seek.setAttribute('aria-valuetext', clock(spot()));
}
for (const e of ['timeupdate', 'seeking', 'seeked', 'durationchange']) {
  v.addEventListener(e, drawPlace);
}
v.addEventListener('durationchange', () => {
  seek.max = v.duration || 1;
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
  volume.value = v.muted ? 0 : v.volume;
  $('view').classList.toggle('muted', v.muted || !v.volume);
  $('mute').setAttribute('aria-pressed', !(v.muted || !v.volume));
  localStorage.setItem('volume', v.volume);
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
for (const a of ['back', 'ahead']) {
  $(a).onclick = () => act(a);
}
if (!touch) v.ondblclick = () => act('full');
fullButton($('full'));

// ---- the answers: over the vid, in this window, or in a window of their own,
// but never in both

let sheet = null;
let sheetOn = false;
let windowOn = false;
/**
 * What A does: with the answers in their own window, unblur them there, or blur
 * them again. Otherwise show them over the vid, ready to read, or put them
 * away.
 */
function answersKey() {
  if (windowOn && !sheetOn) {
    unblur();
  } else {
    toggleSheet();
  }
}
function toggleSheet() {
  if (!info || !info.wksht) return;
  sheetOn = !sheetOn;
  if (!sheet) {
    sheet = new Sheet($('sheet'), key, jump);
    sheet.now = v.currentTime;
  }
  $('sheet').classList.toggle('off', !sheetOn);
  $('view').classList.toggle('covered', sheetOn);
  hang();
  $('over')?.setAttribute('aria-pressed', sheetOn);
  loadKeys();
  // the keys go through main.js while the PDF can have the keyboard
  pane.sheet(sheetOn).catch(() => {});
  if (sheetOn) {
    sheet.time(v.currentTime);
  } else {
    document.activeElement?.blur();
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
  if (!info || !info.wksht) return;
  if ((await pane.unblur(key)) === 'opened') localStorage.removeItem('answers');
}
let clear = false;
pane.onClear(on => {
  clear = on;
  drawClear();
});
function drawClear() {
  sheet?.clear(clear);
  if (!$('clear')) return;
  $('clear').textContent = clear ? 'Blur answers' : 'Unblur answers';
  $('clear').setAttribute('aria-pressed', clear);
  $('clear').hidden = !windowOn && !sheetOn; // only what does something now
  $('over').hidden = windowOn;
  $('window').setAttribute('aria-pressed', windowOn);
}

const jump = t => {
  t = Math.min(v.duration || 0, Math.max(0, t));
  if (waits == null) {
    v.currentTime = t;
  } else {
    waits = t;
    drawPlace();
  }
}; // main.js calls this for a slide clicked in the answers window
const skip = by => jump(spot() + by);
const acts = {
  play: () =>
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
  slides: () => (sheetOn ? sheet.flip() : pane.flip(key)),
};
// main.js calls this for keys pressed in the answers
const act = a => acts[a] && acts[a]();
let keys = defaults();
async function loadKeys() {
  keys = await pane.keys();
  const hint = (id, text, ...as) => {
    const k = as.flatMap(a => keys[a].slice(0, 1)).map(x => shown(x));
    if ($(id)) $(id).title = text + (k.length ? ` (${k.join(', ')})` : '');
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
    sheet.seg.title = `Switch between the answers and the slides${
      keys.slides.length ? ` (${shown(keys.slides[0])})` : ''
    }`;
  }
}
addEventListener(
  'keydown',
  e => {
    if (e.target.matches('input[type=search]')) return; // you're typing
    if (
      e.target.matches('button, input, select') &&
      (e.key === ' ' || e.key === 'Enter')
    ) {
      return;
    }
    const a = actionOf(keys, keyName(e));
    if (acts[a]) {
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
$('leave').onclick = () => pane.leave();

// so the next vid opens without them
pane.onAnswersClosed(() => localStorage.setItem('answers', 'closed'));

done.onchange = () => pane.mark(key, done.checked);
pane.onChange(async () => {
  loadKeys();
  const i = await pane.vid(key);
  if (i) done.checked = !!i.done;
});

async function start() {
  info = await pane.vid(key);
  loadKeys();
  if (!info) {
    document.querySelector('h1').textContent =
      "This vid's saved copy isn't here.";
    return;
  }
  document.querySelector('h1').textContent = info.title;
  $('unit').textContent = info.unit;
  if (info.by) $('unit').append(' ', tag(info.by));
  done.checked = !!info.done;
  watched = info.watched;
  const links = document.querySelector('#links');
  const add = (text, f) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = text;
    b.onclick = f;
    links.append(b, ' ');
    return b;
  };
  for (const [text, f] of info.more || []) {
    add(text, f);
  }
  for (const [n, l] of info.links.entries()) {
    if (l === 'Concept map') add(l, () => pane.link(course, info.unitPath, n));
  }
  if (info.bookKey) add('Book', () => pane.open(`${course}|${info.bookKey}`));
  if (info.wksht) {
    add('Answers window', () => {
      localStorage.removeItem('answers');
      pane.openAnswers(key);
    }).id = 'window';
    add('Answers over vid', () => act('over')).id = 'over';
    add('Unblur answers', () => act('clear')).id = 'clear';
    windowOn = await pane.hasWindow(key);
    drawClear();
    loadKeys();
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
  load();
}
start();

// ---- where it plays from: the saved copy, or, in the app, OneDrive

// from: where to go on. goes: play as soon as it can. retried: OneDrive's
// address was asked for again already
let from = 0;
let goes = false;
let retried = false;
const say = text => {
  $('say').textContent = text;
  $('say').hidden = !text;
};
/**
 * Load it, and go on from where it was. In OneDrive its address is only good
 * for a while, so it's asked for each time (pane.source).
 */
async function load(play = false) {
  goes = play;
  if (info.src) {
    say('');
    v.src = info.src;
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
async function halt(why) {
  if (!info || info.src || !v.getAttribute('src')) return;
  from = spot();
  await pauseAndReport();
  v.removeAttribute('src');
  v.load();
  // loading can drop the news that it paused: a press would play it now
  $('play').setAttribute('aria-label', 'Play');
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
  volume.value = v.volume;
  say('');
  drawTrack();
  v.focus();
  if (goes) v.play();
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
  if (!info.src && !retried) {
    retried = true;
    load(was);
    return;
  }
  say(
    `This vid can't be played: ${v.error?.message || 'the file may not be downloaded yet'}`,
  );
});

Object.assign(app, {pauseAndReport, spot, v});

// What's asked of it from outside, by name: the first five by the pane itself
// (apps/windows/main.js) and the Android app (VidActivity.kt), and the rest by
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
