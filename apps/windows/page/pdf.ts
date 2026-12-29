import {
  Sheet,
  fullButton,
  hang,
  pullBar,
  pullHint,
  tag,
} from '../../shared/page/sheet.ts';
import {hintOf} from '../../shared/rules/keys.ts';

const q = new URLSearchParams(location.search);
const frame = document.querySelector('iframe');
const lead = q.get('lead'); // the wksht that goes along with a book, by its key
// wksht: the number in the PDF's address
let key = q.get('key');
let rows = [];
let n = 0;
let wksht = 0;

// Load the PDF, then have main.ts fit it to the window, a book with two pages
// side by side. Don't hide it meanwhile: a hidden PDF never finishes loading.
function open(page) {
  const nth = Date.now();
  wksht = nth;
  frame.src = `${q.get('file')}?${nth}#page=${page}&view=Fit&navpanes=0`;
  // without it the PDF is still there, one page at a time
  return pane.spread(page, nth, !!q.get('two')).catch(() => {});
}
// The viewer goes to another page as it is, so a zoom you chose stays. If it
// can't, the PDF is loaded again.
const go = async page => {
  if (!(await pane.page(page, wksht).catch(() => false))) {
    await open(page);
    mark();
  }
};

async function load() {
  const [code, id] = key.split('|');
  const d = await pane.view();
  const u = d.courses
    .find(c => c.code === code)
    .groups.flatMap(g => g.units)
    .find(x => x.items.some(i => i.id === id));
  // Previous and Next stay in the PDF that's open
  const doc = u.items.find(i => i.id === id).doc;
  rows = u.items.filter(i => i.type === 'reading' && i.doc === doc);
  n = rows.findIndex(i => i.id === id);
  const r = rows[n];
  document.querySelector('h1').textContent = r.title;
  document.querySelector('h1').title = r.title;
  document.querySelector('#pages').textContent =
    `${r.section}, ${/^\d+$/.test(r.printed) ? 'p.' : 'pp.'} ${r.printed}`;
  document.querySelector('#done').checked = !!r.done;
  document.querySelector('#prev').disabled = n === 0;
  document.querySelector('#next').disabled = n === rows.length - 1;
}
const keyOf = r => `${key.split('|')[0]}|${r.id}`;
const move = by => {
  const r = rows[n + by];
  key = keyOf(r);
  load();
  jump(r);
};
document.querySelector('#prev').onclick = () => move(-1);
document.querySelector('#next').onclick = () => move(1);
document.querySelector('#done').onchange = e =>
  pane.mark(key, e.target.checked);

// A book is at the page you turned it to, or at the section you went to: that
// one can start halfway down a page. The tablet's wksht and the answers turn
// with it (main.ts), and the title says which section you're in.
// at: the page that showed last. moving: on the way to a page
let at = 0;
let now = 0;
let seen = 0;
let moving = 0;
let sheet = null;
let sheetOn = false;
async function reached(page, section, turned) {
  const t = await pane.place(page, section, turned).catch(() => 0);
  if (t) {
    now = t;
    sheet?.time(t);
  }
}
async function settle(getting) {
  moving++;
  await getting;
  seen = 0;
  at = 0;
  moving--;
}
function jump(r) {
  reached(r.first, keyOf(r));
  settle(go(r.first));
}

// What you came for stands out on its page (a flashcard's spot in the book,
// from places.py), until you put it away. It's drawn over the page, never in
// it.
const marksKey = document.querySelector('#marks');
const color = kind =>
  getComputedStyle(document.documentElement).getPropertyValue(kind).trim();
// spot: { page, marks: [[left, top, right, bottom], ...], as parts of the page
// }
let spot = null;
let marking = true;
const mark = () =>
  pane
    .marks(
      wksht,
      spot && marking ? spot.page : 0,
      spot && marking ? spot.marks : [],
      [color('--mark'), color('--soft')],
    )
    .catch(() => {});
function marks(page, its) {
  // null: asked for something that has none
  spot = its && its.length ? {page, marks: its} : null;
  marking = true;
  marksKey.hidden = !spot;
  marksKey.setAttribute('aria-pressed', true);
  document.querySelector('#unmarked').hidden = its !== null;
  return mark();
}
// shown again, it's also where you go
marksKey.onclick = async () => {
  if (!spot) return;
  marksKey.setAttribute('aria-pressed', (marking = !marking));
  if (marking) await settle(go(spot.page));
  mark();
};
async function look() {
  const page = !moving && (await pane.pageNow(wksht).catch(() => 0));
  if (!page || moving) return;
  if (page !== seen) {
    seen = page;
    return;
  } // still being turned
  if (page === at) return;
  const first = !at;
  at = page;
  if (first) return; // where it was sent
  const inside = r => page <= r.last && page + 1 >= r.first; // two pages show
  if (rows[n] && !inside(rows[n])) {
    const r =
      rows.find(x => page >= x.first && page <= x.last) ||
      rows.find(x => inside(x));
    if (r) {
      key = keyOf(r);
      load();
    }
  }
  reached(page, key, true);
}

// A book's answers, over it or in their own window, but never in both: the same
// as a vid's (vid.ts).
let windowOn = false;
function answersKey() {
  if (windowOn && !sheetOn) {
    unblur();
  } else {
    toggleSheet();
  }
}
function toggleSheet() {
  sheetOn = !sheetOn;
  if (!sheet) {
    sheet = new Sheet(document.querySelector('#sheet'), lead, () => {});
    sheet.now = now;
  }
  document.querySelector('#sheet').classList.toggle('off', !sheetOn);
  hang();
  over.setAttribute('aria-pressed', sheetOn);
  pane.sheet(sheetOn).catch(() => {});
  if (!sheetOn) {
    document.activeElement?.blur();
    frame.focus();
  } else if (now) {
    sheet.time(now);
  }
  drawWindow();
}
async function unblur() {
  if ((await pane.unblur(lead)) === 'opened') {
    localStorage.removeItem('answers.book');
  }
}
let goal = 0; // pressed again before it's there, the next one counts from this
async function turn(by) {
  // from the answers window
  const from = goal || at || (await pane.pageNow(wksht).catch(() => 0));
  if (!from) return;
  const page = Math.max(1, from + by);
  goal = page;
  await settle(go(page));
  if (goal !== page) return;
  goal = 0;
  at = page;
  reached(page, key, true);
}

// A wksht's answers over it, on the page you're on: the two PDFs have the same
// pages. They aren't blurred, since you asked for them.
const over = document.querySelector('#over');
const answers = document.querySelector('#answers');
let on = false;
let loaded = 0;
async function toggleAnswers() {
  // a vid's answers are open in their own window: read them there
  if (!on && q.get('of') && (await pane.hasWindow(q.get('of')))) {
    pane.unblur(q.get('of'));
    return;
  }
  on = !on;
  const mine = on;
  over.setAttribute('aria-pressed', on);
  pane.sheet(on).catch(() => {}); // so Esc puts them away
  if (!on) {
    answers.classList.add('off');
    frame.focus();
    return;
  }
  const page = (await pane.pageNow(wksht).catch(() => false)) || 1;
  if (!loaded || !(await pane.page(page, loaded).catch(() => false))) {
    loaded = Math.max(Date.now(), wksht + 1);
    answers.src = `${q.get('answers')}?${loaded}#page=${page}&view=Fit&toolbar=0&navpanes=0`;
  }
  if (on !== mine) return; // put away again meanwhile
  answers.classList.remove('off');
  answers.focus(); // the arrow keys turn its pages now
}
// main.ts calls this for keys
const acts = {
  bar: () => pullBar(),
  ...(lead
    ? {
        over: answersKey,
        clear: unblur,
        back: () => turn(-2),
        ahead: () => turn(2),
        marks: () => marksKey.click(),
      }
    : {over: toggleAnswers, marks: () => marksKey.click()}),
};
const act = a => acts[a] && acts[a]();
over.hidden = !q.get('answers');
over.onclick = () => act('over');
function drawWindow() {
  // only what does something now
  document.querySelector('#clear').hidden = !windowOn && !sheetOn;
  document.querySelector('#window').setAttribute('aria-pressed', windowOn);
  over.hidden = windowOn;
}
if (lead && q.get('answers')) {
  const own = document.querySelector('#window');
  const clear = document.querySelector('#clear');
  own.hidden = false;
  pane.onWindow(isOn => {
    windowOn = isOn;
    if (isOn && sheetOn) {
      toggleSheet();
    } else {
      drawWindow();
    }
  });
  pane
    .hasWindow(lead)
    .then(isOn => {
      windowOn = isOn;
      drawWindow();
    })
    .catch(() => {}); // the pane is closing
  over.textContent = 'Answers over book';
  own.onclick = () => {
    localStorage.removeItem('answers.book');
    pane.openAnswers(lead);
  };
  clear.onclick = unblur;
  pane.onClear(isOn => {
    sheet?.clear(isOn);
    clear.textContent = isOn ? 'Blur answers' : 'Unblur answers';
    clear.setAttribute('aria-pressed', isOn);
  });
  // so the next book opens without them
  pane.onAnswersClosed(() => localStorage.setItem('answers.book', 'closed'));
  if (!q.get('quiet') && localStorage.getItem('answers.book') !== 'closed') {
    pane.openAnswers(lead, true);
  }
}

async function hints() {
  const k = await pane.keys();
  const of = a => hintOf(k, a);
  document.querySelector('#full').title = `Full screen, on or off${of('full')}`;
  pullHint(k);
  over.title = `Show or hide the answers ${lead ? 'over the book' : 'for this page'}${of('over')}`;
  marksKey.title = `Hide the highlight, or show it again${of('marks')}`;
  document.querySelector('#clear').title =
    `Read the answers without the mouse over them, or blur them again${of('over')}`;
}
hints();
pane.onChange(hints);
fullButton(document.querySelector('#full'), () => pane.full());

document.querySelector('h1').textContent = q.get('title');
if (q.get('by')) document.querySelector('.name').after(tag(q.get('by')));
const opened = settle(open(Number(q.get('page'))));
// "null": there are none
if (q.get('marks')) {
  opened
    .then(() => marks(Number(q.get('page')), JSON.parse(q.get('marks'))))
    .catch(() => {}); // the book is there without them
}
pane.onGo(async to => {
  // asked for at another place while it's open
  key = to.key;
  load();
  const going = settle(go(to.page));
  reached(to.page, key, to.turned);
  await going;
  if (to.marks !== undefined) marks(to.page, to.marks);
});
if (key) {
  for (const e of document.querySelectorAll('.sec')) {
    e.hidden = false;
  }
  load();
  pane.onChange(load);
  setInterval(look, 250);
}

// What's asked of it from outside, by name: act, jump, and sheet by the pane
// itself (main.ts), and the rest by the tests.
Object.assign(window, {act, go, jump, settle, toggleSheet});
for (const [name, get] of Object.entries({
  at: () => at,
  key: () => key,
  now: () => now,
  sheet: () => sheet,
  sheetOn: () => sheetOn,
  wksht: () => wksht,
})) {
  Object.defineProperty(window, name, {get});
}
