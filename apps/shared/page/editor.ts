// The page to type class notes on: what may be in one, the tools over it, and
// saving it while you type. It's in the notes' part of the main screen
// (notes.ts), and by itself beside the written ones in the Android app
// (apps/android/page/typed.ts). What a note is, is in rules/notebook.ts.
// ---- what may be in one
import {el, icon, its as targetOf} from './el.ts';
import {keyTip} from '../rules/keys.ts';
import * as notebook from '../rules/notebook.ts';
import {sure} from '../rules/sure.ts';
import {together} from '../rules/together.ts';
import type {Course, Side} from '../rules/list.ts';
import type {Note} from '../rules/notebook.ts';

/** The note that's open, as it is by now. */
export interface Open {
  readonly c: Course;
  readonly side: Side;
  readonly day: string;
  readonly key: string;
  html: string;
  at: number;
  saw: Note['saw'];
}

const BLOCKS: Readonly<Record<string, string>> = {
  H1: 'h2',
  H2: 'h2',
  H3: 'h3',
  H4: 'h3',
  H5: 'h3',
  H6: 'h3',
  UL: 'ul',
  OL: 'ol',
  LI: 'li',
  DIV: 'div',
  P: 'div',
  TR: 'div',
  BLOCKQUOTE: 'div',
  PRE: 'div',
  SECTION: 'div',
  ARTICLE: 'div',
};
/** A way a letter can look, but for its color. */
type Look = 'b' | 'i' | 'u' | 's' | 'mark' | 'sub' | 'sup';
/** What the letters at a place look like. */
type Has = Partial<Record<Look, boolean>> & {ink?: string | undefined};
/** What the letters before had. outer: the outermost of the tags they're in. */
interface Last {
  readonly into: Element;
  readonly key: string;
  readonly e: Element;
  readonly outer: Element | null;
}
const MARKS: Readonly<Record<string, Look>> = {
  B: 'b',
  STRONG: 'b',
  I: 'i',
  EM: 'i',
  U: 'u',
  INS: 'u',
  S: 's',
  STRIKE: 's',
  DEL: 's',
  MARK: 'mark',
  SUB: 'sub',
  SUP: 'sup',
};
const ORDER: ReadonlyArray<Look | 'ink'> = [
  'b',
  'i',
  'u',
  's',
  'mark',
  'ink',
  'sub',
  'sup',
];
const DROP =
  /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|EMBED|SVG|MATH|IMG|TITLE|META|LINK|HEAD|NOSCRIPT|SELECT|TEXTAREA|BUTTON|INPUT)$/;
const INKS = ['red', 'blue', 'green'];
const probe = document.createElement('i');
/** A color of style.css's list, the way the browser writes it. */
const color = (name: string) => {
  document.body.append(probe);
  probe.style.color = `var(--${name})`;
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
};
const same = (css: string | null | undefined, name: string) => {
  if (!css) return false;
  document.body.append(probe);
  probe.style.color = '';
  probe.style.color = css;
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c === color(name);
};
/**
 * Only lines, lists, headings, and what's in MARKS, with the three inks. The
 * browser's own editing makes some of them with colors, one inside the other:
 * each letter gets what it looks like.
 */
function clean(html: string, pasted?: boolean) {
  const from = new DOMParser().parseFromString(
    html.replaceAll(/<[^>]+>/g, t => t.replaceAll(/\son\w+\s*=/gi, ' data-x=')),
    'text/html',
  ).body;
  const out = document.createElement('div');
  let last: Last | null = null; // what the letters before had: { into, key, e }
  const put1 = (what: string, to: Element, has: Has) => {
    const key = ORDER.filter(k => has[k])
      .map(k => (k === 'ink' ? has.ink : k))
      .join(',');
    if (
      !last ||
      last.key !== key ||
      last.into !== to ||
      to.lastChild !== last.outer
    ) {
      let e = to;
      let outer: Element | null = null;
      for (const k of ORDER) {
        if (has[k]) {
          const x = document.createElement(k === 'ink' ? 'span' : k);
          if (k === 'ink') x.className = `ink-${has.ink}`;
          e.append(x);
          outer ??= x;
          e = x;
        }
      }
      last = {into: to, key, e, outer};
    }
    (last.outer ? last.e : to).append(what);
  };
  const walk = (a: Element, to: Element, has: Has) => {
    for (const c of a.childNodes) {
      if (c instanceof Text) {
        const s = pasted ? c.data.replaceAll(/[ \t\r\n]+/g, ' ') : c.data;
        if (
          s &&
          !(
            pasted &&
            s === ' ' &&
            /^(BODY|DIV|UL|OL|TABLE|TBODY|THEAD|TR|SECTION|ARTICLE)$/.test(
              a.tagName,
            )
          )
        ) {
          put1(s, to, has);
        }
      }
      if (!(c instanceof Element) || DROP.test(c.tagName.toUpperCase())) {
        continue;
      }
      if (c.tagName === 'BR') {
        to.append(document.createElement('br'));
        continue;
      }
      const now = {...has};
      // only the page's own kind gets this far: a drawing or a formula is left out
      const st = c instanceof HTMLElement ? c.style : undefined;
      const own = MARKS[c.tagName];
      const css = c.tagName === 'FONT' ? c.getAttribute('color') : st?.color;
      const named = INKS.find(k => c.classList.contains(`ink-${k}`));
      if (own) {
        now[own] = true;
        if (own === 'sub') now.sup = false;
        if (own === 'sup') now.sub = false;
      }
      if (st?.fontWeight) {
        now.b = st.fontWeight === 'bold' || Number(st.fontWeight) >= 600;
      }
      if (st?.fontStyle) now.i = st.fontStyle === 'italic';
      if (named) {
        now.ink = named;
      } else if (css && !pasted) {
        now.ink = INKS.find(k => same(css, `ink-${k}`));
      }
      if (st?.backgroundColor && !pasted) {
        now.mark = same(st.backgroundColor, 'mark');
      }
      const t = BLOCKS[c.tagName];
      if (t) {
        const e = document.createElement(t);
        to.append(e);
        walk(c, e, now);
        if (c.tagName.startsWith('H')) {
          for (const b of e.querySelectorAll('b')) {
            b.replaceWith(...b.childNodes);
          }
        }
      } else {
        walk(c, to, now);
      }
      if (/^T[DH]$/.test(c.tagName) && c.nextElementSibling) to.append(', ');
    }
  };
  walk(from, out, {});
  return out.innerHTML;
}
/**
 * The same, the way the browser's editing makes it, so that it can take a color
 * away again too.
 */
function live(html: string, pasted?: boolean) {
  const d = document.createElement('div');
  d.innerHTML = clean(html, pasted);
  for (const m of d.querySelectorAll('mark')) {
    const s = document.createElement('span');
    s.style.backgroundColor = color('mark');
    s.append(...m.childNodes);
    m.replaceWith(s);
  }
  for (const m of d.querySelectorAll('[class^=ink-]')) {
    // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing colors letters with it
    const f = document.createElement('font');
    f.setAttribute('color', hex(color(m.className)));
    f.append(...m.childNodes);
    m.replaceWith(f);
  }
  return d.innerHTML;
}
const hex = (rgb: string) =>
  `#${sure(rgb.match(/[\d.]+/g), 'a color')
    .slice(0, 3)
    .map(n => Math.round(Number(n)).toString(16).padStart(2, '0'))
    .join('')}`;

// ---- typing

{
  const looks1 = new CSSStyleSheet();
  looks1.replaceSync(notebook.levels());
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, looks1];
}
// on: the note that's open, { c, side, day, key, html, at, saw }. root:
// everything it's shown in. page: what's typed on. since: when the first change
// was that hasn't gone to the other devices yet
let on: Open | null = null;
let root: HTMLElement | null = null;
let page: HTMLElement | null = null;
let soon: ReturnType<typeof setTimeout> | 0 = 0;
let later: ReturnType<typeof setTimeout> | 0 = 0;
let since = 0;
// unkept: something typed couldn't be kept yet. retry: when it's tried again
let unkept = false;
// kept: when this page last put the note in this device's file
let kept = 0;
// isFront: what you type goes to this page's window. On Android's split screen
// a page isn't told otherwise (Typed.kt and MainActivity.kt say it)
let isFront = true;
let retry: ReturnType<typeof setTimeout> | 0 = 0;
/** The page that's typed on, which is there while anything here is used. */
const sheetNow = () => sure(page, 'the page');
const selection = () => sure(getSelection(), 'the selection');
const run = (what: string, value?: string) => {
  sheetNow().focus({preventScroll: true});
  // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
  document.execCommand(what, false, value);
};
const is = (what: string) => {
  try {
    // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
    return document.queryCommandState(what);
  } catch {
    return false;
  }
};
const block = () => {
  // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
  const b = document.queryCommandValue('formatBlock');
  return /^h[23]$/.test(b) ? b : '';
};
/**
 * Tab, Shift+Tab, and their buttons: a line of a list goes a level in or out.
 * Anywhere else, Tab is a tab.
 */
const move = (on1: boolean) => {
  const from = selection().anchorNode;
  if (
    from?.parentElement?.closest('.typed li') ||
    (from instanceof Element && from.closest('.typed li'))
  ) {
    run(on1 ? 'indent' : 'outdent');
  } else if (on1) {
    run('insertText', '\t');
  }
};
const heading = (h: string) => () =>
  run('formatBlock', block() === h ? 'div' : h);
const inkNow = () =>
  // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
  INKS.find(k => same(document.queryCommandValue('foreColor'), `ink-${k}`));
// oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
const litNow = () => same(document.queryCommandValue('backColor'), 'mark');
// [id, its name, its sign, what it does, whether it's on, its key, whether a
// phone keeps it under More]
const LIST = 'M9.500 6.500h10M9.500 12h10M9.500 17.500h10';
/** A button over the page. */
type Tool = readonly [
  id: string,
  name: string,
  sign: string,
  act: () => void,
  on: (() => boolean) | null,
  key: string,
  onPhoneUnderMore?: 1,
];
const TOOLS: readonly Tool[] = [
  ['bold', 'Bold', 'B', () => run('bold'), () => is('bold'), 'Ctrl+B'],
  ['italic', 'Italic', 'I', () => run('italic'), () => is('italic'), 'Ctrl+I'],
  [
    'underline',
    'Underline',
    'U',
    () => run('underline'),
    () => is('underline'),
    'Ctrl+U',
  ],
  [
    'strike',
    'Strikethrough',
    'S',
    () => run('strikeThrough'),
    () => is('strikeThrough'),
    'Ctrl+Shift+X',
    1,
  ],
  [
    'mark',
    'Highlight',
    'a',
    () => run('hiliteColor', hex(color(litNow() ? 'card' : 'mark'))),
    litNow,
    'Ctrl+Alt+H',
  ],
  ...INKS.map((k, n): Tool => [
    `ink-${k}`,
    `${k.charAt(0).toUpperCase()}${k.slice(1)} text`,
    'A',
    () => run('foreColor', hex(color(inkNow() === k ? 'text' : `ink-${k}`))),
    () => inkNow() === k,
    `Ctrl+Alt+${n + 4}`,
    1,
  ]),
  ['h2', 'Heading', 'H', heading('h2'), () => block() === 'h2', 'Ctrl+Alt+1'],
  [
    'h3',
    'Smaller heading',
    'h',
    heading('h3'),
    () => block() === 'h3',
    'Ctrl+Alt+2',
    1,
  ],
  [
    'ul',
    'Bulleted list',
    `${LIST}M5 6.500h.010M5 12h.010M5 17.500h.010`,
    () => run('insertUnorderedList'),
    () => is('insertUnorderedList'),
    'Ctrl+Shift+L',
  ],
  [
    'ol',
    'Numbered list',
    `${LIST}M4.500 5l1-.500v4M4 11h2l-2 3h2M4 16h2l-1 1.500 1 1.500H4`,
    () => run('insertOrderedList'),
    () => is('insertOrderedList'),
    'Ctrl+Shift+N',
  ],
  [
    'out',
    'Move out',
    `M12 6.500h8M12 12h8M12 17.500h8M8 8.500L4.500 12 8 15.500`,
    () => move(false),
    null,
    'Shift+Tab',
    1,
  ],
  [
    'in',
    'Move in',
    `M12 6.500h8M12 12h8M12 17.500h8M4.500 8.500L8 12l-3.500 3.500`,
    () => move(true),
    null,
    'Tab',
    1,
  ],
  [
    'sup',
    'Raised, as in Ca\u00B2\u207A',
    'x\u00B2',
    () => run('superscript'),
    () => is('superscript'),
    'Ctrl+Shift+=',
    1,
  ],
  [
    'sub',
    'Lowered, as in H\u2082O',
    'x\u2082',
    () => run('subscript'),
    () => is('subscript'),
    'Ctrl+=',
    1,
  ],
  [
    'clear',
    'Plain text',
    'M5 6h11M10.500 6L8.500 17M14 14l5 5M19 14l-5 5',
    () => {
      run('removeFormat');
      if (block()) run('formatBlock', 'div');
    },
    null,
    'Ctrl+Space',
    1,
  ],
  [
    'undo',
    'Undo',
    'M8.500 5L4.500 9l4 4M4.500 9h9a5 5 0 0 1 0 10H9',
    () => run('undo'),
    null,
    'Ctrl+Z',
  ],
  [
    'redo',
    'Redo',
    'M15.500 5l4 4-4 4M19.500 9h-9a5 5 0 0 0 0 10H15',
    () => run('redo'),
    null,
    'Ctrl+Y',
    1,
  ],
];
const keyOf = (e: KeyboardEvent) =>
  `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key === ' ' ? 'Space' : /^(Digit|Key)/.test(e.code) ? e.code.slice(-1) : e.code === 'Equal' ? '=' : e.key}`;

/**
 * What's typed is always in lines of its own, or the first one would be the
 * page's.
 */
function lines() {
  const p = sheetNow();
  if (!p.firstElementChild || p.firstChild?.nodeType === 3) {
    if (!p.textContent) {
      p.innerHTML = '<div><br></div>';
    } else {
      run('formatBlock', 'div');
    }
  }
}
/** "- ", and "1. " or "I. ", at the start of a line make it a list. */
function starts() {
  const s = selection();
  const t = s.anchorNode;
  if (
    !s.isCollapsed ||
    !(t instanceof Text) ||
    t.previousSibling ||
    !sheetNow().contains(t)
  ) {
    return;
  }
  const m = /^(?:([-*\u2022])|[1I][.)])[ \u00A0]$/.exec(
    t.data.slice(0, s.anchorOffset),
  );
  if (
    !m ||
    sure(t.parentElement).closest('li, h2, h3') ||
    sure(t.parentElement).closest('div') !== t.parentElement
  ) {
    return;
  }
  s.setBaseAndExtent(t, 0, t, m[0].length);
  run('delete');
  run(m[1] ? 'insertUnorderedList' : 'insertOrderedList');
}
/**
 * Make every line sit on its line: how high one is here, with this device's own
 * size of letters, and how far a heading's letters are from where a line's
 * would be.
 */
function rule() {
  if (!page?.isConnected || !page.offsetWidth) return;
  const was = document.createElement('div');
  was.className = 'typed ruler';
  was.innerHTML = ['div', 'h2', 'h3']
    .map(t => `<${t}>x<i></i></${t}>`)
    .join('');
  page.after(was);
  const at = (t: string) => {
    const e = sure(was.querySelector(t), t);
    const r = e.getBoundingClientRect();
    return {
      h: r.height,
      up:
        r.bottom -
        sure(e.lastElementChild, 'its end').getBoundingClientRect().bottom,
    };
  };
  const d = at('div');
  page.style.setProperty('--l', `${d.h}px`);
  for (const t of ['h2', 'h3']) {
    page.style.setProperty(`--${t}`, `${at(t).up - d.up}px`);
  }
  was.remove();
}
const focus = () => {
  if (!page) return;
  page.focus({preventScroll: true});
  selection().selectAllChildren(page);
  selection().collapseToEnd();
  seen();
};
/** The line you're on stays in sight, above the keyboard too. */
function seen() {
  const s = selection();
  const n = s.rangeCount && s.anchorNode;
  if (!n || !sheetNow().contains(n)) return;
  const all = sure(sheetNow().parentElement, 'the paper');
  const near =
    n instanceof Element
      ? (n.childNodes[s.anchorOffset] ?? n)
      : n.parentElement;
  const r =
    s.getRangeAt(0).getClientRects()[0] ??
    (near instanceof Element ? near.getBoundingClientRect() : undefined);
  if (!r) return;
  const a = all.getBoundingClientRect();
  const low = Math.min(
    a.bottom,
    visualViewport
      ? visualViewport.offsetTop + visualViewport.height
      : a.bottom,
  );
  if (r.bottom > low - 34) {
    all.scrollTop += r.bottom - low + 34;
  } else if (r.top < a.top + 6) {
    all.scrollTop -= a.top + 6 - r.top;
  }
}
function pressed1() {
  // which of them are on where you are
  if (!root || !page?.contains(selection().anchorNode)) return;
  for (const [id, , , , f] of TOOLS) {
    if (f) {
      root
        .querySelector(`[data-k="nt${id}"]`)
        ?.setAttribute('aria-pressed', String(f()));
    }
  }
}
let waiting: ReturnType<typeof setTimeout> | 0 = 0;
document.addEventListener('selectionchange', () => {
  if (page?.isConnected && !waiting) {
    waiting = setTimeout(() => {
      waiting = 0;
      pressed1();
    }, 60);
  }
});

/** What's typed, as it's kept. */
const typedNow = () =>
  page?.textContent.trim() ? clean(sheetNow().innerHTML) : '';
/** A note's lines. An empty one has one too: you type in it. */
function linesOf(html: string) {
  const all = document.createElement('div');
  all.innerHTML = html || '<div><br></div>';
  return [...all.childNodes].map(x => lineOf(x));
}
const lineOf = (x: Node) => {
  const all = document.createElement('div');
  all.append(x.cloneNode(true));
  return clean(all.innerHTML);
};
/** The line the cursor is in: its place among them, or -1. */
function lineNow(all: readonly Node[]) {
  const {anchorNode: x, anchorOffset} = selection();
  if (x && x === page) return Math.min(anchorOffset, all.length - 1);
  return x ? all.findIndex(y => y.contains(x)) : -1;
}
/**
 * What was only typed on at the end of the line you're in is put there, so the
 * line stays and the cursor with it. Whether it was.
 */
function grows(node: Node | undefined, line: string) {
  const was = node && lineOf(node);
  const end = was?.match(/(?:<\/\w+>)+$/)?.[0];
  const text = node && document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  while (text?.nextNode()) last = text.currentNode;
  if (!was || !end || !last || !line.endsWith(end)) return false;
  const before = was.slice(0, -end.length);
  const more = line.slice(before.length, -end.length);
  if (!line.startsWith(before) || more.includes('<')) return false;
  const its = document.createElement('div');
  its.innerHTML = more;
  const old = last.nodeValue;
  last.nodeValue = `${old}${its.textContent}`;
  const isIt = lineOf(sure(node)) === line;
  if (!isIt) last.nodeValue = old;
  return isIt;
}
/**
 * In the Android app, a note can be open in two places. What was typed in the
 * other one meanwhile comes in here, with what's typed here. The line you're in
 * stays as it is, and so does the cursor. When more would change in that line
 * than what's after it though nothing was typed here, all of it waits until you
 * leave the page, or type on.
 */
function meets() {
  if (!on || !page) return;
  const n = pane.typedHere(on.c.code, on.key);
  const its = n && notebook.news({...on, kept}, n);
  if (!its) return;
  const nodes = [...page.childNodes];
  const line = lineNow(nodes);
  const isHere =
    isFront && document.hasFocus() && document.activeElement === page;
  const isTyped = typedNow() !== on.html;
  const all = together(
    linesOf(on.html),
    nodes.map(x => lineOf(x)),
    linesOf(its.now.html),
    {knew: its.knew, ...(isHere && isTyped && {stays: line})},
  );
  if (!isTyped && line !== -1 && !all.includes(line)) {
    const at = all.findIndex(
      x => typeof x === 'string' && grows(nodes[line], x),
    );
    if (at !== -1) all[at] = line;
    else if (isHere) return;
  }
  shows(all, nodes, line);
  Object.assign(on, its.now);
}
/** The same while nothing typed here waits to be saved. */
function comesIn() {
  if (!on || !page || typedNow() !== on.html) return;
  meets();
  // both are in it now, and the other place has only its own
  if (typedNow() !== on.html) changed();
}
/**
 * Have the page show these lines, by touching only what's new or gone. Where
 * the cursor is, nothing moves.
 */
function shows(
  all: ReturnType<typeof together>,
  nodes: readonly ChildNode[],
  line: number,
) {
  const top = () => {
    const x = nodes[line];
    return x instanceof Element ? x.getBoundingClientRect().top : 0;
  };
  const was = top();
  const stay = new Set(all);
  for (const [n, x] of nodes.entries()) {
    if (!stay.has(n)) x.remove();
  }
  let next = sheetNow().firstChild;
  for (const x of all) {
    if (typeof x === 'number') {
      next = sure(nodes[x], 'the line').nextSibling;
    } else {
      const made = document.createElement('template');
      made.innerHTML = live(x);
      sheetNow().insertBefore(made.content, next);
    }
  }
  if (!sheetNow().firstChild) sheetNow().innerHTML = '<div><br></div>';
  if (stay.has(line)) {
    sure(sheetNow().parentElement, 'the paper').scrollTop += top() - was;
  }
}
/**
 * Keep what's typed: on this device now, and with `all`, for the other devices
 * too.
 */
function save(all?: boolean) {
  clearTimeout(soon);
  if (!on || !page) return;
  if (typedNow() !== on.html) meets();
  const html = typedNow();
  if (html !== on.html) {
    const last = on.at;
    const sum = notebook.sum(on.html);
    on.html = html;
    on.at = Math.max(Date.now(), on.at + 1);
    kept = on.at;
    since ||= Date.now();
    hears.kept(on);
    void told(
      pane.keep('notes', on.c.code, {
        key: on.key,
        note: {html, at: on.at, saw: on.saw},
        last,
        sum,
      }),
    );
  }
  if (all && (since || unkept)) {
    since = 0;
    clearTimeout(later);
    again();
  }
}
/** Have it kept for the other devices, and first what couldn't be kept here. */
function again() {
  void told(pane.stopped('notes'));
}
/** Say that it's kept, or that it isn't. */
async function told(p: Promise<string> | string) {
  const wrong = await p;
  const failed = wrong ? `Not saved: ${wrong}` : '';
  // what couldn't be kept is tried again by itself, until it is
  unkept = !!wrong;
  clearTimeout(retry);
  if (unkept) retry = setTimeout(again, 10_000);
  const says = root?.querySelector('.kept1');
  if (says) {
    says.textContent =
      failed ||
      `Saved ${new Date().toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}`;
    says.classList.toggle('warns', !!wrong);
  }
  // a screen reader is told only that it failed, and once for each way it did
  // (main.html has the line). The Android app says it in its own words, in a
  // message at the bottom, so there it isn't said a second time
  const aloud = document.querySelector('#failed');
  if (aloud && !pane.can.says && aloud.textContent !== failed) {
    aloud.textContent = failed;
  }
}
/** You stopped, or went on to something else. */
function done() {
  save(true);
}
// within a second here, and for the other devices when you pause, or after a
// minute
function changed() {
  clearTimeout(soon);
  clearTimeout(later);
  soon = setTimeout(save, 700);
  later = setTimeout(
    done,
    since ? Math.max(1000, Math.min(10e3, since + 60e3 - Date.now())) : 10e3,
  );
}

function keydown(e: KeyboardEvent) {
  if (e.key === 'Escape') return; // back, as everywhere
  e.stopPropagation(); // a letter is a letter here
  if (e.key === 'Tab') {
    e.preventDefault();
    move(!e.shiftKey);
    return;
  }
  if (!e.ctrlKey || e.metaKey) return;
  const k = keyOf(e);
  const t =
    TOOLS.find(x => x[5] === k) ??
    (k === 'Ctrl+Shift+Z' && TOOLS.find(x => x[0] === 'redo'));
  if (t) {
    e.preventDefault();
    t[3]();
    pressed1();
  }
}
function sheet() {
  page = el('div.typed', {
    contenteditable: 'true',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': 'Typed notes',
    spellcheck: 'true',
    'data-k': 'typed',
    oninput: e => {
      lines();
      if (e instanceof InputEvent && e.data && /[ \u00A0]$/.test(e.data)) {
        starts();
      }
      changed();
      seen();
    },
    onkeydown: keydown,
    onpaste: e => {
      e.preventDefault();
      const d = sure(e.clipboardData, 'what was pasted');
      const h = d.getData('text/html');
      run(
        'insertHTML',
        h
          ? live(h, true)
          : d
              .getData('text/plain')
              .split(/\r?\n/)
              .map(s => {
                const x = document.createElement('div');
                x.textContent = s;
                if (!s) x.append(document.createElement('br'));
                return x.outerHTML;
              })
              .join(''),
      );
    },
    ondrop: e => e.preventDefault(),
    onblur: left,
    onfocus: () => {
      // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
      document.execCommand('defaultParagraphSeparator', false, 'div');
      // oxlint-disable-next-line typescript/no-deprecated -- the browser's own editing, which nothing takes the place of
      document.execCommand('styleWithCSS', false, 'false');
    },
  });
  fill();
  return page;
}
function fill() {
  sheetNow().innerHTML = live(sure(on, 'the note').html) || '<div><br></div>';
}

const bar1 = () =>
  el(
    'div.marks',
    {role: 'toolbar', 'aria-label': 'Formatting'},
    ...TOOLS.map(([id, name, sign, f, state, key, less]) =>
      el(
        `button.btn.icon.${id}${less ? '.less' : ''}`,
        {
          'data-k': `nt${id}`,
          'aria-label': name,
          title: `${name}${keyTip(key)}`,
          ...(state && {'aria-pressed': 'false'}),
          onpointerdown: e => e.preventDefault(),
          /* the place you type at stays */ onclick: () => {
            f();
            pressed1();
          },
        },
        sign.length > 3 ? icon(sign) : sign,
      ),
    ),
    el(
      'button.btn.icon.phone.moretools',
      {
        'data-k': 'ntmore',
        'aria-label': 'More formatting',
        onpointerdown: e => e.preventDefault(),
        onclick: e => {
          sure(
            targetOf(e, HTMLButtonElement).parentElement,
            'the tools',
          ).classList.toggle('all');
        },
      },
      icon('M6 12h.010M12 12h.010M18 12h.010'),
    ),
  );

/**
 * The page to type on, by itself: with only its tools, it goes beside the
 * written part (apps/android/page/typed.ts).
 */
const typing = () => {
  const e = el('div.notes', bar1(), el('div.paper', sheet()));
  root = e;
  queueMicrotask(rule);
  return e;
};
/** Open a note. */
function begin(note: Open) {
  on = note;
  root = null;
  since = 0;
  kept = 0;
  // what couldn't be kept is tried again, and said if it still can't be
  void stillUnkept();
}
async function stillUnkept() {
  const wrong = await pane.stopped('notes');
  if (wrong) await told(wrong);
}
/**
 * A newer version from another device shows when nothing here is waiting. What
 * you're typing stays. What was typed in another place on this one comes in at
 * once.
 */
function takes(n: Note | null | undefined) {
  if (!on || !page) return;
  if (
    n &&
    n.html !== on.html &&
    !since &&
    clean(page.innerHTML) === (on.html || '<div><br></div>') &&
    document.activeElement !== page
  ) {
    Object.assign(on, n);
    fill();
  } else {
    comesIn();
  }
  rule();
}
function shut() {
  done();
  on = null;
  page = null;
  root = null;
}
// Android's own word for it, where a page beside another one hears nothing
addEventListener('front', e => {
  isFront = e instanceof CustomEvent && e.detail === true;
  if (!isFront) left();
});
/** You're somewhere else now: what's typed is kept, and what waited comes in. */
function left() {
  save();
  comesIn();
}
addEventListener('resize', () => {
  rule();
  if (page && document.activeElement === page) seen();
});
visualViewport?.addEventListener('resize', () => {
  if (page && document.activeElement === page) seen();
});

/** What the one it's shown by does: with a version that was just kept. */
const hears: {kept: (note: Open) => void} = {kept() {}};

export const editor = {
  hears,
  begin,
  takes,
  shut,
  done,
  typing,
  focus,
  clean,
  live,
  TOOLS,
  now: () => on,
  shown: () => !!page?.isConnected,
};
