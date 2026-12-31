// A wksht's answers, on the page for the part of the vid you're on, or the
// slide that was on screen then. The answers window and the vid window both use
// it: new Sheet(where to put it, the vid's key, how to move the vid), then
// .time(seconds) whenever the vid moves. A book's wksht works the same, by the
// wksht's own key, with the book's pages for the seconds.
import {one} from './el.ts';
import {hintOf} from '../rules/keys.ts';
import type {Keys} from '../rules/keys.ts';
import type {AnswerPage, AnswersInfo, SlidePage} from './pane.ts';
import * as rules from '../rules/rules.ts';
import {sure} from '../rules/sure.ts';

/**
 * The tag for what you found yourself, or what was made from it: who it's from.
 */
export function tag(who: string) {
  const e = document.createElement('span');
  e.className = 'tag';
  e.textContent = `Extracurricular: ${who}`;
  return e;
}

// Full screen, the same in every window with a bar (the user's design,
// 2026.12.26). The page is marked .full, which hides its bars. Moving the mouse
// shows only a small tab at the top right, which goes away again when the mouse
// rests. A click on it, or its key, brings the bars down, and they stay until
// the next one: the mouse near the top does nothing by itself.
export const root = document.documentElement;
export const pull = document.createElement('button');
// hangs: puts the tab where it goes. pulled: when it was clicked last
let hangs = () => {};
let pulled = -1e9;
export const hang = () => hangs();
const bars = new ResizeObserver(() => hang());
export function pullBar(down = !root.classList.contains('down')) {
  if (!root.classList.contains('full')) return;
  root.classList.toggle('down', down);
  const e = document.activeElement;
  if (
    !down &&
    e?.closest('.bars') &&
    (e instanceof HTMLElement || e instanceof SVGElement)
  ) {
    e.blur();
  }
  hang();
}
/** Make a button turn full screen on and off. */
export function fullButton(
  b: HTMLElement,
  turn: () => unknown = () => pane.fullscreen(),
) {
  const view = sure(b.closest<HTMLElement>('.view'), '.view');
  const stage = one('.stage', view);
  let still: ReturnType<typeof setTimeout> | 0 = 0;
  const awake = () => {
    root.classList.remove('still');
    clearTimeout(still);
    still = setTimeout(() => root.classList.add('still'), 2500);
  };
  hangs = () => {
    const down = root.classList.contains('down');
    const shown = [...view.querySelectorAll('.bars')].filter(
      x => getComputedStyle(x).visibility !== 'hidden',
    );
    // the answers' own bar goes under the window's
    view.style.setProperty('--bars', `${one('.bars', view).offsetHeight}px`);
    pull.style.top = `${down ? Math.max(...shown.map(x => x.getBoundingClientRect().bottom)) : 0}px`;
    // beside the transcript, not over it
    pull.style.right = `${innerWidth - stage.getBoundingClientRect().right + 14}px`;
    pull.setAttribute('aria-expanded', String(down));
    pull.setAttribute('aria-label', down ? 'Put the bar away' : 'Show the bar');
  };
  pull.className = 'pull';
  pull.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="wire" d="M4.5 8.5L12 16l7.5-7.5"/></svg>';
  pull.onmousedown = e => e.preventDefault(); // the PDF keeps the keyboard
  pull.onclick = e => {
    pulled = e.timeStamp;
    pullBar();
  };
  // the second half of a double-click lands on what's there now: it isn't meant
  // for that. It goes by when each was clicked, not by when it's handled: a busy
  // page can be late. A dblclick says only the latter, so it goes by its click
  let clicked = 0;
  for (const type of ['mousedown', 'click', 'dblclick'] as const) {
    addEventListener(
      type,
      e => {
        if (type !== 'dblclick') clicked = e.timeStamp;
        if (e.detail > 1 && clicked - pulled < 500) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
  }
  view.append(pull);
  bars.observe(stage);
  bars.observe(one('.bars', view));
  // Tab got to it
  addEventListener('focusin', e => {
    const to = e.target;
    if (
      to instanceof Element &&
      to.closest('.bars') &&
      to.matches(':focus-visible')
    ) {
      pullBar(true);
    }
  });
  addEventListener('mousemove', awake);
  addEventListener('pointerdown', awake); // a finger moves no mouse
  pane.onMouse(awake); // over a PDF, which keeps the mouse to itself
  b.onclick = turn;
  pane.onFull(on => {
    root.classList.toggle('full', on);
    root.classList.remove('down');
    b.textContent = on ? 'Leave full screen' : 'Full screen';
    awake();
    hang();
  });
}
/** Say what the tab does, with its key. */
export const pullHint = (keys: Keys) => {
  pull.title = `Show the bar, or put it away${hintOf(keys, 'bar')}`;
};

// A clicked button lets go of the keyboard, so Space plays and pauses the vid
// instead of pressing it again. The transcript's search keeps it: you type
// there.
addEventListener('click', e => {
  if (e.detail && e.target instanceof Element) {
    e.target.closest<HTMLElement>('button, input:not([type="search"])')?.blur();
  }
});

// 3725 -> 1:02:05
const place = (s: number) => {
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h
    ? `${h}:${two(m % 60)}:${two(Math.floor(s % 60))}`
    : `${m}:${two(Math.floor(s % 60))}`;
};
// "Slide 12: Thyroid Gland" -> "Slide 12"
const slideOf = (label: string) => label.split(':')[0] ?? '';
// which of a slide's pages: a to z, then aa, ab
const letters = (n: number): string =>
  (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) +
  String.fromCodePoint(97 + (n % 26));

type Mode = 'answers' | 'slides';
/** What's on screen: a page, or only the name of a slide that has none. */
interface On {
  readonly label: string;
  readonly at: [from: number, to?: number];
}
/** One of the two PDFs, and where it is. */
interface Paper<P> {
  readonly frame: HTMLIFrameElement;
  src: string | null;
  pages: P[];
  page: number;
  /** When it was loaded last: it's part of its address. 0: not yet. */
  load: number;
  /** Whether it's being brought to a page. */
  going: boolean;
}

export class Sheet {
  declare readonly root: HTMLElement;
  declare readonly h1: HTMLElement;
  declare readonly chips: HTMLElement;
  declare readonly button: HTMLElement;
  declare readonly note: HTMLElement;
  declare readonly seg: HTMLElement;
  declare readonly strip: HTMLElement;
  declare readonly hit: HTMLElement;
  declare readonly none: HTMLElement;
  declare readonly jump: (t: number) => void;
  /** Where the vid is, in seconds, or the page of the book. */
  declare now: number;
  declare following: boolean;
  /** What it turned to last, so it only turns when that changes. */
  declare due: AnswerPage | SlidePage | string | null | undefined;
  declare at: On | null;
  declare info: AnswersInfo | null;
  declare mode: Mode;
  declare what: AnswersInfo['of'];
  declare readonly papers: {
    readonly answers: Paper<AnswerPage>;
    readonly slides: Paper<SlidePage>;
  };
  /** Whether it has been blurred or unblurred since it asked for its details. */
  declare isTold: boolean;
  /** Set by who wants to hear of it: the answers' own window. */
  declare oncleared?: (on: boolean) => void;

  constructor(box: HTMLElement, key: string, jump: (t: number) => void) {
    box.classList.add('view', 'sheet');
    box.innerHTML =
      '<div class="bars"><div class="top"><span class="seg" role="group" aria-label="What to show" hidden>' +
      '<button class="btn" data-mode="answers">Answers</button><button class="btn" data-mode="slides">Slides</button></span>' +
      '<h1></h1><span class="chips num"></span><button class="btn follow"></button></div>' +
      '<div class="strip num" role="group" aria-label="Jump to a slide" hidden></div><p class="note small" hidden></p></div>' +
      '<div class="stage"><iframe title="The wksht\'s answers"></iframe><iframe class="off" title="The slides from the vid"></iframe>' +
      '<button class="hit" title="Go to the start of this slide in the vid" aria-label="Go to the start of this slide in the vid" hidden></button><p class="none" hidden></p></div>';
    const $ = (s: string) => one(s, box);
    const [a, b] = box.querySelectorAll('iframe');
    const paper = <P>(frame: HTMLIFrameElement): Paper<P> => ({
      frame,
      src: null,
      pages: [],
      page: 0,
      load: 0,
      going: false,
    });
    Object.assign(this, {
      root: box,
      h1: $('h1'),
      chips: $('.chips'),
      button: $('.follow'),
      note: $('.note'),
      seg: $('.seg'),
      strip: $('.strip'),
      hit: $('.hit'),
      none: $('.none'),
      jump,
      now: 0,
      following: true,
      due: null,
      at: null,
      info: null,
      mode: 'answers',
      what: 'vid',
      papers: {answers: paper(sure(a)), slides: paper(sure(b))},
    } satisfies Partial<Sheet>);
    this.button.onclick = () => {
      this.following = !this.following;
      this.label();
      if (this.following) {
        this.due = null;
        this.time(this.now);
      }
    };
    for (const x of this.seg.children) {
      if (!(x instanceof HTMLElement)) continue;
      x.onclick = () =>
        this.turn(x.dataset['mode'] === 'slides' ? 'slides' : 'answers');
    }
    this.hit.onclick = () => this.at && this.jump(this.at.at[0]);
    this.label();
    bars.observe($('.bars'));
    void this.start(key);
  }

  async start(key: string) {
    this.isTold = false;
    const info = await pane.answers(key);
    this.info = info;
    if (info && info.by) this.h1.after(tag(info.by));
    // what was said meanwhile is newer than the details
    if (!this.isTold) this.clear(!!info && info.clear);
    if (!info) {
      this.button.hidden = true;
      this.h1.textContent = 'This wksht has no answers yet.';
      return;
    }
    this.what = info.of;
    this.label();
    Object.assign(this.papers.answers, {src: info.src, pages: info.pages});
    Object.assign(this.papers.slides, {
      src: info.slidesSrc,
      pages: info.slides,
    });
    this.seg.hidden = !info.slidesSrc;
    this.now ||= info.at;
    const slides = info.slides;
    const twice = (s: SlidePage) =>
      slides.filter(x => slideOf(x.label) === slideOf(s.label));
    // one that was written on twice has two pages: 04a and 04b
    this.strip.replaceChildren(
      ...slides.map(s => {
        const b = document.createElement('button');
        const same = twice(s);
        b.textContent =
          slideOf(s.label).replace(/^\D+/, '') +
          (same.length > 1 ? letters(same.indexOf(s)) : '');
        b.title = `${s.label}\nGo to ${place(s.at[0])} in the vid`;
        b.onclick = () => {
          if (!this.following) this.slide(s);
          this.jump(s.at[0]);
        };
        return b;
      }),
    );
    this.turn('answers');
  }

  label() {
    this.button.textContent = `${this.following ? 'Unfollow' : 'Follow'} the ${this.what}`;
    this.button.title =
      this.what === 'book'
        ? this.following
          ? "Stop turning these pages when you turn the book's"
          : "Go back to the part of the book you're on, and turn these pages when you turn the book's"
        : this.following
          ? 'Stop turning the pages as the vid plays'
          : "Go back to the part of the vid you're on, and turn the pages as it plays";
    this.button.classList.toggle('main', !this.following);
  }

  /**
   * Show the answers or the slides: the part of the vid you're on, or, if it
   * isn't following, the slide you were looking at.
   */
  turn(mode: Mode) {
    if (!this.info || (mode === 'slides' && !this.info.slidesSrc)) return;
    const from = this.at;
    const p: Paper<SlidePage> = this.papers[mode];
    this.mode = mode;
    this.due = null;
    this.at = null;
    for (const b of this.seg.children) {
      b.setAttribute(
        'aria-pressed',
        String(b instanceof HTMLElement && b.dataset['mode'] === mode),
      );
    }
    for (const [m, x] of Object.entries(this.papers)) {
      x.frame.classList.toggle('off', m !== mode);
    }
    this.strip.hidden = mode !== 'slides' || !p.pages.length;
    this.hit.hidden = true;
    this.none.hidden = true;
    this.chips.replaceChildren();
    this.button.hidden = !p.pages.length;
    if (!p.pages.length) {
      // no times
      const what = mode === 'slides' ? 'slides' : 'answers';
      this.h1.textContent = this.info.title;
      this.say(
        this.info.old
          ? `This wksht was made again since its times were, so its ${what} can't follow the ${this.what}. Ask Claude to update the answer times.`
          : `This wksht's ${what} have no times yet, so they can't follow the ${this.what}. Ask Claude to make them.`,
      );
      p.page ||= 1;
    } else {
      this.say('');
      if (this.following || !from) {
        this.place(this.now);
      } else if (mode === 'slides') {
        this.slide(
          p.pages.find(x => x.label === from.label) ??
            p.pages.find(x => slideOf(x.label) === slideOf(from.label)),
          from.label,
        );
      } else {
        const {pages} = this.papers.answers;
        this.show(
          sure(
            pages.find(x => x.label === from.label) ??
              pages.find(x => slideOf(x.label) === slideOf(from.label)) ??
              pages[0],
          ),
        );
      }
    }
    if (!p.load && p.page) this.load(p);
  }
  flip() {
    this.turn(this.mode === 'slides' ? 'answers' : 'slides');
  }

  /**
   * Unblurred until this turns it off, or blurred unless the mouse is over
   * them.
   */
  clear(on: boolean) {
    this.isTold = true;
    this.root.classList.toggle('clear', on);
    this.oncleared?.(on);
  }

  /**
   * The vid is at `t`. The page turns only when the vid gets to another one, so
   * a page you picked stays until then.
   */
  time(t: number) {
    this.now = t;
    if (this.info && this.papers[this.mode].pages.length && this.following) {
      this.place(t);
    }
  }

  place(t: number) {
    const {answers, slides} = this.papers;
    const on = (p: rules.SheetPage) => p.at && t >= p.at[0] && t < p.at[1];
    if (this.mode === 'slides') {
      const here = slides.pages.find(x => on(x));
      const label = here
        ? here.label
        : answers.pages.find(x => on(x))?.label || '';
      if (this.due !== (here ?? label)) {
        this.due = here ?? label;
        this.slide(here, label);
      }
      return;
    }
    const {here, due} = rules.pageAt(answers.pages, t);
    this.say(
      here ? '' : `The wksht has nothing for this part of the ${this.what}.`,
    );
    // it stays where it was, like the tablet
    if (!here && this.what === 'book' && this.due) return;
    if (due !== this.due) {
      this.due = due;
      this.show(sure(due));
    }
  }

  /** What's shown, at the top. */
  name(text: string) {
    this.h1.textContent = text;
    this.h1.title = text;
  }

  /** Show an answer page, with a number for each of its slide's pages. */
  show(p: AnswerPage) {
    this.at = p;
    this.name(p.label);
    const all = sure(this.info).pages.filter(
      x => x.label === p.label && x.page - x.n === p.page - p.n,
    );
    this.chips.replaceChildren(
      ...(all.length > 1 ? all : []).map(x => {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = String(x.n);
        b.title = `Answers ${x.n} of ${all.length}${x.after ? ', for after this slide' : ''}`;
        b.setAttribute('aria-pressed', String(x === p));
        b.onclick = () => this.show(x);
        return b;
      }),
    );
    void this.go(this.papers.answers, p.page);
  }

  /**
   * Show a slide, or say there's nothing to show: only a slide the speaker
   * wrote or drew on has a page.
   */
  slide(s: SlidePage | undefined, label = '') {
    const p = this.papers.slides;
    const next = s ? null : p.pages.find(x => x.at[0] > this.now);
    this.at = s ?? (label ? {label, at: [this.now]} : null);
    this.name(s ? s.label : label || 'No slide here');
    for (const [n, x] of p.pages.entries()) {
      sure(this.strip.children[n]).setAttribute(
        'aria-pressed',
        String(x === s),
      );
    }
    p.frame.classList.toggle('off', !s);
    this.hit.hidden = !s;
    this.none.hidden = !!s;
    this.none.textContent = s
      ? ''
      : `Nothing to show for this ${label ? 'slide' : 'part of the vid'}. Only slides with writing or drawings worth keeping have a page.${next ? ` The next one is ${slideOf(next.label)}, at ${place(next.at[0])}.` : ''}`;
    if (s) void this.go(p, s.page);
  }

  say(text: string) {
    if (this.note.textContent !== text) this.note.textContent = text;
    this.note.hidden = !text;
  }
  load(p: Paper<unknown>) {
    p.load = Math.max(Date.now(), p.load + 1);
    p.frame.src = `${String(p.src)}?${p.load}#page=${p.page}&view=Fit&toolbar=0&navpanes=0`;
  }

  /**
   * Bring a PDF to a page. It can take a while to load, and the page can change
   * meanwhile. If it broke, load it again.
   */
  async go(p: Paper<unknown>, page: number) {
    if (p.page === page && p.load) return;
    p.page = page;
    if (!p.load) this.load(p);
    if (p.going) return;
    p.going = true;
    for (let tries = 0, shown = 0; shown !== p.page;) {
      const want = p.page;
      if (await pane.page(want, p.load).catch(() => false)) {
        shown = want;
        tries = 0;
        continue;
      }
      if (++tries % 50 === 0) this.load(p);
      await new Promise(resolve => {
        setTimeout(resolve, 200);
      });
    }
    p.going = false;
  }
}
