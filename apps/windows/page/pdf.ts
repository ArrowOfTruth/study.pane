import {
  Sheet,
  fullButton,
  hang,
  pullBar,
  pullHint,
  tag,
} from '../../shared/page/sheet.ts';
import {one} from '../../shared/page/el.ts';
import {hintOf} from '../../shared/rules/keys.ts';
import {readOwn, sure} from '../../shared/rules/sure.ts';
import type {GoTo} from '../../shared/page/pane.ts';
import type {Mark} from '../../shared/rules/deck.ts';
import type {ShownReading} from '../../shared/rules/list.ts';

const q = new URLSearchParams(location.search);
const frame = sure(document.querySelector('iframe'), 'the PDF');
// the wksht that goes along with a book, by its key
const lead = q.get('lead') ?? '';
// wksht: the number in the PDF's address
let key = q.get('key') ?? '';
let rows: ShownReading[] = [];
let n = 0;
let wksht = 0;

// Load the PDF, then have main.ts fit it to the window, a book with two pages
// side by side. Don't hide it meanwhile: a hidden PDF never finishes loading.
async function open(page: number) {
  const nth = Date.now();
  wksht = nth;
  frame.src = `${String(q.get('file'))}?${String(nth)}#page=${String(page)}&view=Fit&navpanes=0`;
  // without it the PDF is still there, one page at a time
  return pane.spread(page, nth, !!q.get('two')).catch(() => {});
}
// The viewer goes to another page as it is, so a zoom you chose stays. If it
// can't, the PDF is loaded again.
const go = async (page: number) => {
  if (!(await pane.page(page, wksht).catch(() => false))) {
    await open(page);
    void mark();
  }
};

async function load() {
  const [code, id] = key.split('|');
  const d = await pane.view();
  const u = sure(
    sure(
      d.courses.find(c => c.code === code),
      'the course',
    )
      .groups.flatMap(g => g.units)
      .find(x => x.items.some(i => i.id === id)),
    'the chapter',
  );
  // Previous and Next stay in the PDF that's open
  const {doc} = sure(
    u.items.find((i): i is ShownReading => i.type === 'reading' && i.id === id),
    'the section',
  );
  rows = u.items.filter(
    (i): i is ShownReading => i.type === 'reading' && i.doc === doc,
  );
  n = rows.findIndex(i => i.id === id);
  const r = sure(rows[n], 'the section');
  one('h1').textContent = r.title;
  one('h1').title = r.title;
  one('#pages').textContent =
    `${r.section}, ${/^\d+$/.test(r.printed) ? 'p.' : 'pp.'} ${r.printed}`;
  done.checked = !!r.done;
  prev.disabled = n === 0;
  next.disabled = n === rows.length - 1;
}
const done = sure(document.querySelector<HTMLInputElement>('#done'), '#done');
const prev = sure(document.querySelector<HTMLButtonElement>('#prev'), '#prev');
const next = sure(document.querySelector<HTMLButtonElement>('#next'), '#next');
const keyOf = (r: ShownReading) => `${String(key.split('|')[0])}|${r.id}`;
const move = (by: number) => {
  const r = sure(rows[n + by], 'the section');
  key = keyOf(r);
  void load();
  jump(r);
};
prev.onclick = () => move(-1);
next.onclick = () => move(1);
done.onchange = () => pane.mark(key, done.checked);

// A book is at the page you turned it to, or at the section you went to: that
// one can start halfway down a page. The tablet's wksht and the answers turn
// with it (main.ts), and the title says which section you're in.
// at: the page that showed last. moving: on the way to a page
let at = 0;
let now = 0;
let seen = 0;
let moving = 0;
let sheet: Sheet | null = null;
let sheetOn = false;
async function reached(page: number, section: string, turned?: boolean) {
  const t = await pane.place(page, section, turned).catch(() => 0);
  if (t) {
    now = t;
    sheet?.time(t);
  }
}
async function settle(getting: Promise<unknown>) {
  moving++;
  await getting;
  seen = 0;
  at = 0;
  moving--;
}
function jump(r: ShownReading) {
  void reached(r.first, keyOf(r));
  void settle(go(r.first));
}

// What you came for stands out on its page (a flashcard's spot in the book,
// from places.py), until you put it away. It's drawn over the page, never in
// it.
const marksKey = one('#marks');
const color = (kind: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(kind).trim();
// spot: { page, marks: [[left, top, right, bottom], ...], as parts of the page
// }
let spot: {readonly page: number; readonly marks: Mark[]} | null = null;
let marking = true;
const mark = async () =>
  pane
    .marks(
      wksht,
      spot && marking ? spot.page : 0,
      spot && marking ? spot.marks : [],
      [color('--mark'), color('--soft')],
    )
    .catch(() => {});
async function marks(page: number, its: Mark[] | null | undefined) {
  // null: asked for something that has none
  spot = its?.length ? {page, marks: its} : null;
  marking = true;
  marksKey.hidden = !spot;
  marksKey.setAttribute('aria-pressed', 'true');
  one('#unmarked').hidden = its !== null;
  return mark();
}
// shown again, it's also where you go
marksKey.onclick = async () => {
  if (!spot) return;
  marking = !marking;
  marksKey.setAttribute('aria-pressed', String(marking));
  if (marking) await settle(go(spot.page));
  void mark();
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
  // two pages show
  const inside = (r: ShownReading) => page <= r.last && page + 1 >= r.first;
  const here = rows[n];
  if (here && !inside(here)) {
    const r =
      rows.find(x => page >= x.first && page <= x.last) ??
      rows.find(x => inside(x));
    if (r) {
      key = keyOf(r);
      void load();
    }
  }
  void reached(page, key, true);
}

// A book's answers, over it or in their own window, but never in both: the same
// as a vid's (vid.ts).
let windowOn = false;
function answersKey() {
  if (windowOn && !sheetOn) {
    void unblur();
  } else {
    toggleSheet();
  }
}
function toggleSheet() {
  sheetOn = !sheetOn;
  if (!sheet) {
    sheet = new Sheet(one('#sheet'), lead, () => {});
    sheet.now = now;
  }
  one('#sheet').classList.toggle('off', !sheetOn);
  hang();
  over.setAttribute('aria-pressed', String(sheetOn));
  pane.sheet(sheetOn).catch(() => {});
  if (!sheetOn) {
    const e = document.activeElement;
    if (e instanceof HTMLElement || e instanceof SVGElement) e.blur();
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
async function turn(by: number) {
  // from the answers window
  const from = goal || at || (await pane.pageNow(wksht).catch(() => 0));
  if (!from) return;
  const page = Math.max(1, from + by);
  goal = page;
  await settle(go(page));
  if (goal !== page) return;
  goal = 0;
  at = page;
  void reached(page, key, true);
}

// A wksht's answers over it, on the page you're on: the two PDFs have the same
// pages. They aren't blurred, since you asked for them.
const over = one('#over');
const answers = sure(
  document.querySelector<HTMLIFrameElement>('#answers'),
  '#answers',
);
let on = false;
let loaded = 0;
async function toggleAnswers() {
  // a vid's answers are open in their own window: read them there
  const of = q.get('of');
  if (!on && of && (await pane.hasWindow(of))) {
    void pane.unblur(of);
    return;
  }
  on = !on;
  const mine = on;
  over.setAttribute('aria-pressed', String(on));
  pane.sheet(on).catch(() => {}); // so Esc puts them away
  if (!on) {
    answers.classList.add('off');
    frame.focus();
    return;
  }
  const page = (await pane.pageNow(wksht).catch((): false => false)) || 1;
  if (!loaded || !(await pane.page(page, loaded).catch(() => false))) {
    loaded = Math.max(Date.now(), wksht + 1);
    answers.src = `${String(q.get('answers'))}?${String(loaded)}#page=${String(page)}&view=Fit&toolbar=0&navpanes=0`;
  }
  if (on !== mine) return; // put away again meanwhile
  answers.classList.remove('off');
  answers.focus(); // the arrow keys turn its pages now
}
// main.ts calls this for keys
const acts: Readonly<Record<string, () => unknown>> = {
  bar: () => pullBar(),
  ...(lead
    ? {
        over: answersKey,
        clear: unblur,
        back: async () => turn(-2),
        ahead: async () => turn(2),
        marks: () => marksKey.click(),
      }
    : {over: toggleAnswers, marks: () => marksKey.click()}),
};
const act = (a: string) => acts[a]?.();
over.hidden = !q.get('answers');
over.onclick = () => act('over');
function drawWindow() {
  // only what does something now
  one('#clear').hidden = !windowOn && !sheetOn;
  one('#window').setAttribute('aria-pressed', String(windowOn));
  over.hidden = windowOn;
}
if (lead && q.get('answers')) {
  const own = one('#window');
  const clear = one('#clear');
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
    clear.setAttribute('aria-pressed', String(isOn));
  });
  // so the next book opens without them
  pane.onAnswersClosed(() => localStorage.setItem('answers.book', 'closed'));
  if (!q.get('quiet') && localStorage.getItem('answers.book') !== 'closed') {
    pane.openAnswers(lead, true);
  }
}

async function hints() {
  const k = await pane.keys();
  const of = (a: string) => hintOf(k, a);
  one('#full').title = `Full screen, on or off${of('full')}`;
  pullHint(k);
  over.title = `Show or hide the answers ${lead ? 'over the book' : 'for this page'}${of('over')}`;
  marksKey.title = `Hide the highlight, or show it again${of('marks')}`;
  one('#clear').title =
    `Read the answers without the mouse over them, or blur them again${of('over')}`;
}
void hints();
pane.onChange(() => {
  void hints();
});
fullButton(one('#full'), () => pane.full());

one('h1').textContent = q.get('title');
const by = q.get('by');
if (by) one('.name').after(tag(by));
const opened = settle(open(Number(q.get('page'))));
// "null": there are none
const marked = q.get('marks');
if (marked) {
  opened
    .then(async () =>
      marks(Number(q.get('page')), readOwn<Mark[] | null>(marked)),
    )
    .catch(() => {}); // the book is there without them
}
// asked for at another place while it's open
async function goOn(to: GoTo) {
  key = to.key;
  void load();
  const going = settle(go(to.page));
  void reached(to.page, key, to.turned);
  await going;
  if (to.marks !== undefined) void marks(to.page, to.marks);
}
pane.onGo(to => {
  void goOn(to);
});
if (key) {
  for (const e of document.querySelectorAll<HTMLElement>('.sec')) {
    e.hidden = false;
  }
  void load();
  pane.onChange(() => {
    void load();
  });
  setInterval(() => {
    void look();
  }, 250);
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
