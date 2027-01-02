// The app's own page of typed notes, twice beside each other, on one made-up
// device: for what happens while a note is open in two places. A virtual tablet
// has the same two (tests/functional/android/two_places.py), but there a round
// takes half a minute, and here a hundred take a few seconds.
//   Time is made up too: the pages' timers only go in tick(), so nothing has to
// be waited for. Both pages say that they have the focus, and the one that's
// left isn't told, as on Android's split screen. Only front() says it, which is
// what the app does (Typed.kt).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {BrowserWindow} from 'electron';
import type {NotesFile} from '../../apps/shared/rules/notebook.ts';
import {readOwn, sure} from '../../apps/shared/rules/sure.ts';
import {PANE} from '../../apps/windows/where.ts';
import type {Given} from './window.kit.ts';

/** What the page that has both can do. n: which of the two, 0 or 1. */
export interface Two {
  /** Both places anew, with this in the note. */
  readonly fresh: (html: string) => Promise<void>;
  /** You go to this one, as with a tap. */
  readonly front: (n: number) => void;
  /** Time goes by, in ms. */
  readonly tick: (ms: number) => Promise<void>;
  /** What one of them kept gets to the other. */
  readonly heard: () => Promise<void>;
  /** Put the cursor in this line, after so many of its letters, or at its end. */
  readonly caret: (n: number, line: number, letters?: number) => void;
  /** Select from the first to the second of these letters in a line. */
  readonly select: (
    n: number,
    line: number,
    from?: number,
    to?: number,
  ) => void;
  /** Type this, as a keyboard does, in the place you're in. */
  readonly type: (text: string) => Promise<void>;
  /** Press Enter or Backspace there. */
  readonly key: (name: 'Enter' | 'Backspace') => Promise<void>;
  /** Press one of the editor's own buttons. */
  readonly press: (n: number, button: string) => void;
  /** What's typed on. */
  readonly page: (n: number) => HTMLElement;
  /** The letters before the cursor in its line, and those after. */
  readonly cursor: (n: number) => [before: string, after: string] | null;
  /** How far down on the screen the cursor is. */
  readonly down: (n: number) => number;
  /**
   * The file has another text in the note, from a place that had seen nothing of
   * what these two kept. Each hears of it.
   */
  readonly comes: (html: string) => void;
  /** Nothing can be written from now on, or again. What's typed then waits. */
  readonly full: (isIt: boolean) => void;
  /** The note in the device's file. */
  readonly note: () => string;
  /** How often something was written. */
  readonly saves: () => number;
}
/** What a page finds around it. */
interface Around extends Window {
  readonly enter?: (its: Window & typeof globalThis) => void;
  readonly two?: Two;
}

/** Runs in the page that has both, so it has nothing of what's around it here. */
function host(course: string, day: string) {
  const file = `${course}.notes`;
  let now = 1e6;
  let files: Record<string, string> = {};
  let waiting: Record<string, string> = {};
  let saves = 0;
  let active = 0;
  let isFull = false;
  let frames: HTMLIFrameElement[] = [];
  let told: Array<() => unknown> = [];
  const timers = new WeakMap<
    Window,
    Map<number, [at: number, f: () => void]>
  >();
  const its = (n: number) => {
    const w = frames[n]?.contentWindow;
    if (!w) throw new Error(`there's no place ${n}`);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a frame's window has its own globals
    return w as Window & typeof globalThis;
  };
  const page = (n: number) => {
    const e = its(n).document.querySelector('.typed');
    if (!(e instanceof its(n).HTMLElement)) {
      throw new TypeError('no page to type on');
    }
    return e;
  };
  const line = (n: number, k: number) => {
    const all = page(n).childNodes;
    const e = all[Math.min(k, all.length - 1)];
    if (!e) throw new Error(`there's no line ${k}`);
    return e;
  };
  const selection = (n: number) => {
    const s = its(n).getSelection();
    if (!s) throw new Error('no selection');
    return s;
  };
  /** Before a page's own script runs. */
  const enter = (w: Window & typeof globalThis) => {
    const all = new Map<number, [at: number, f: () => void]>();
    let id = 0;
    let was: Element | null = null;
    timers.set(w, all);
    const real = Object.getOwnPropertyDescriptor(
      w.Document.prototype,
      'activeElement',
    );
    w.document.addEventListener(
      'focusin',
      e => {
        was = e.target instanceof w.Element ? e.target : null;
      },
      true,
    );
    Object.defineProperties(w.document, {
      hasFocus: {value: () => true},
      activeElement: {
        get(this: Document) {
          return was?.isConnected ? was : (real?.get?.call(this) as unknown);
        },
      },
    });
    w.addEventListener(
      'blur',
      e => {
        if (e.target !== w) e.stopImmediatePropagation();
      },
      true,
    );
    w.Date.now = () => now;
    // as the app does for what's written, and for what waits (Yours.kt)
    const others = () => {
      for (const f of frames) {
        const other = f.contentWindow;
        if (other && other !== w) told.push(() => other.typed?.());
      }
    };
    Object.assign(w, {
      setTimeout: (f: () => void, ms = 0) => {
        id += 1;
        all.set(id, [now + ms, f]);
        return id;
      },
      clearTimeout: (n: number) => all.delete(n),
      device: {
        name: () => 'tab',
        mine: (c: string) => files[c] ?? '',
        keep: (c: string, text: string) => {
          if (isFull) return false;
          files[c] = text;
          saves += 1;
          others();
          return true;
        },
        send: () => {},
        say: () => {},
        stampOf: () => '',
        held: (k: string) => waiting[k] ?? '',
        hold: (k: string, text: string) => {
          const isNew = text && text !== waiting[k];
          waiting[k] = text;
          if (isNew) others();
        },
        files: (c: string, ext: string) => {
          const text = files[c + ext];
          return JSON.stringify(text ? [{device: 'tab', text}] : []);
        },
      },
    });
  };
  const heard = async () => {
    for (let n = 0; n < 20; n++) {
      for (const f of told.splice(0)) f();
      await Promise.resolve();
    }
  };
  const due = (w: Window) => {
    const all = timers.get(w) ?? new Map<number, [number, () => void]>();
    for (const [id, [at, f]] of [...all].toSorted(
      (a, b) => a[1][0] - b[1][0],
    )) {
      if (at <= now && all.delete(id)) f();
    }
  };
  const open = async () => {
    const f = document.createElement('iframe');
    f.style.cssText = 'width:600px;height:700px;border:0';
    const isThere = new Promise(resolve => {
      f.addEventListener('load', resolve);
    });
    f.src = `typed.html#${encodeURIComponent(`${course}|${day}`)}`;
    frames.push(f);
    document.body.append(f);
    await isThere;
  };
  /**
   * A place in a line: after so many of its letters. Between two items, that's
   * the end of the first one, or the start of the next.
   */
  const after = (
    n: number,
    e: Node,
    letters: number,
    isNext = false,
  ): [Node, number] => {
    const all = its(n).document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let left = letters;
    let last: [Node, number] = [e, 0];
    // a line can be a text itself, outside of any block
    for (let x = e.nodeType === 3 ? e : all.nextNode(); x; x = all.nextNode()) {
      const text = x;
      const size = text.nodeValue?.length ?? 0;
      if (left < size || (left === size && !isNext)) return [text, left];
      left -= size;
      last = [text, size];
    }
    return last;
  };
  /** Ask the computer for what only real keys do. */
  const ask = async (what: string) => {
    const said = await fetch(`keys?${encodeURIComponent(what)}`);
    if (!said.ok) throw new Error(await said.text());
  };
  const two: Two = {
    async fresh(html) {
      for (const f of frames) f.remove();
      [frames, told, files, waiting, saves, active] = [[], [], {}, {}, 0, 0];
      isFull = false;
      const notes = {[day]: {html, at: 1000, saw: {}}};
      if (html) files[file] = JSON.stringify({version: 1, course, notes});
      await open();
      await open();
      await heard();
    },
    front(n) {
      active = n;
      for (const k of [1 - n, n]) {
        const w = its(k);
        w.dispatchEvent(new w.CustomEvent('front', {detail: k === active}));
      }
      its(n).focus();
      page(n).focus();
    },
    async tick(ms) {
      for (const end = now + ms; now < end;) {
        now += 50;
        for (const f of frames) if (f.contentWindow) due(f.contentWindow);
        await heard();
      }
    },
    heard,
    caret(n, k, letters = Infinity) {
      selection(n).collapse(...after(n, line(n, k), letters));
    },
    select(n, k, from = 0, to = Infinity) {
      const e = line(n, k);
      selection(n).setBaseAndExtent(
        ...after(n, e, from, true),
        ...after(n, e, to, from === to),
      );
    },
    type: async text => ask(JSON.stringify({text})),
    key: async key => ask(JSON.stringify({key})),
    press(n, button) {
      const b = its(n).document.querySelector(`[data-k="nt${button}"]`);
      if (b instanceof its(n).HTMLElement) b.click();
      else throw new Error(`there's no button ${button}`);
    },
    page,
    cursor(n) {
      const {anchorNode: at, anchorOffset} = selection(n);
      const e = [...page(n).childNodes].find(x => x.contains(at));
      if (!at || !e) return null;
      const r = its(n).document.createRange();
      r.selectNodeContents(e);
      r.setEnd(at, anchorOffset);
      const before = r.toString();
      return [before, (e.textContent ?? '').slice(before.length)];
    },
    down(n) {
      const at = selection(n).getRangeAt(0).getClientRects()[0];
      if (!at) throw new Error("the cursor isn't on the screen");
      return at.top;
    },
    comes(html) {
      const notes = {[day]: {html, at: now + 1, saw: {}}};
      files[file] = JSON.stringify({version: 1, course, notes});
      for (const n of [0, 1]) told.push(() => its(n).typed?.());
    },
    full(isIt) {
      isFull = isIt;
    },
    note() {
      const text = files[file];
      if (!text) return '';
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own file, which the editor wrote
      return (JSON.parse(text) as NotesFile).notes[day]?.html ?? '';
    },
    saves: () => saves,
  };
  Object.assign(window, {enter, two});
}

/** The app's pages, but for what only lets in files. */
const BUILT = path.join(PANE, 'built/android');
function answer(name: string): [type: string, text: string] {
  if (!name) {
    return ['text/html', '<!doctype html><meta charset="utf-8"><body>'];
  }
  const text = fs.readFileSync(path.join(BUILT, path.basename(name)), 'utf8');
  if (name.endsWith('.js')) return ['text/javascript', text];
  if (name.endsWith('.css')) return ['text/css', text];
  const open = text.replace(/<meta\s+http-equiv[^>]*>/, '');
  if (open === text) throw new Error(`${name} doesn't say what it lets in`);
  const first = '<script>parent.enter(window)</script>';
  return ['text/html', open.replace('<title>', `${first}<title>`)];
}
/**
 * Open both, hidden. Gives what runs a function in the page that has them: it's
 * handed what that can do, and what's given here.
 */
export async function twoEditors({js}: Given) {
  const w = new BrowserWindow({show: false, width: 1250, height: 760});
  const keys = w.webContents.debugger;
  const press = async (asked: string) => {
    const {text, key} = readOwn<{text?: string; key?: string}>(asked);
    if (text !== undefined) {
      await keys.sendCommand('Input.insertText', {text});
      return;
    }
    const code = key === 'Enter' ? 13 : 8;
    const its = {key, code: key, windowsVirtualKeyCode: code};
    const letter = key === 'Enter' ? {text: '\r'} : {};
    await keys.sendCommand('Input.dispatchKeyEvent', {
      ...its,
      ...letter,
      type: key === 'Enter' ? 'keyDown' : 'rawKeyDown',
    });
    await keys.sendCommand('Input.dispatchKeyEvent', {...its, type: 'keyUp'});
  };
  const server = http.createServer((ask, reply) => {
    const its = new URL(ask.url ?? '/', 'http://x');
    if (its.pathname === '/keys') {
      void press(decodeURIComponent(its.search.slice(1)))
        .then(() => reply.end())
        .catch((e: unknown) => reply.writeHead(500).end(String(e)));
      return;
    }
    try {
      const [type, text] = answer(its.pathname.slice(1));
      reply.setHeader('content-type', `${type}; charset=utf-8`).end(text);
    } catch {
      reply.writeHead(404).end();
    }
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const at = sure(server.address());
  await w.loadURL(`http://127.0.0.1:${typeof at === 'string' ? at : at.port}/`);
  keys.attach('1.3');
  await keys.sendCommand('Emulation.setFocusEmulationEnabled', {
    enabled: true,
  });
  await js(w, `(${host.toString()})('kite.101', 'lec/2027-01-19')`);
  return {
    async run<G, T>(
      f: (two: Two, given: G) => Promise<T>,
      given: G,
    ): Promise<T> {
      return js(w, `(${f.toString()})(two, ${JSON.stringify(given)})`);
    },
    close() {
      w.destroy();
      server.close();
    },
  };
}
export type {Around};
