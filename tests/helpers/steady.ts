// What makes a window's picture the same each time it's taken, so that one that
// differs from the last release's shows a screen that changed
// (tools/release/screens.py). inside.the.pane.ts uses it.
//
// A test goes by the real clock, or a fault that shows only on some days stays
// hidden. Only the main screen is given a fixed one, and only for the moment of
// a picture. When the test has set the page's clock itself, that one stays.
import type {BrowserWindow, NativeImage} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {sure} from '../../apps/shared/rules/sure.ts';
import {WORDS, ofThisComputer, wordsOf} from './taken.ts';

/** A morning with classes, and none yet: year, month from 0, day, hour. */
const FIXED = [2027, 1, 2, 6] as const;

/**
 * Runs in a page: new Date() says it's then, and goes on from there. That's
 * what a page shows the day by. Date.now() stays as it is: a note or a wksht
 * that's kept meanwhile has its real time.
 */
const fix = (y: number, m: number, d: number, h: number) => {
  const D = Date;
  const by = new D(y, m, d, h).getTime() - D.now();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- nobody calls it without new
  globalThis.Date = class extends D {
    constructor(...a: unknown[]) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- whatever Date itself takes
      super(...((a.length ? a : [D.now() + by]) as [number]));
    }
  } as DateConstructor;
};

interface Page {
  Date: DateConstructor;
  realDate?: DateConstructor;
  steady?: {words: Array<[Text, string]>; clock: DateConstructor | null};
  draw?: () => unknown;
  soon?: () => unknown;
}
/** Runs in a page: put the words in, and give all that it says then. */
const swap = (words: typeof WORDS) => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page's own, by start.ts
  const page = globalThis as unknown as Page;
  page.steady ??= {words: [], clock: null};
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) {
    const t = all.currentNode;
    if (!(t instanceof Text)) continue;
    let to = t.data;
    for (const [where, from, by] of words) {
      if (!where || t.parentElement?.matches(where)) {
        to = to.replaceAll(new RegExp(from, 'g'), by);
      }
    }
    if (to !== t.data) {
      page.steady.words.push([t, t.data]);
      t.data = to;
    }
  }
  return document.body.textContent;
};
/** Runs in a page: all of it as it was. */
const unswap = () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page's own, by start.ts
  const page = globalThis as unknown as Page;
  const was = page.steady;
  delete page.steady;
  for (const [t, words] of was?.words ?? []) t.data = words;
  if (!was?.clock) return;
  page.Date = was.clock;
  page.draw?.();
  page.soon?.();
};
/**
 * Runs in a page: the main screen draws itself again by the fixed clock, which
 * is set after this. Not when the test has set the page's clock itself.
 */
const isFree = () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page's own, by start.ts
  const page = globalThis as unknown as Page;
  const isOwn = page.realDate && page.Date !== page.realDate;
  if (isOwn || !page.draw || !page.soon) return false;
  page.steady = {words: [], clock: page.Date};
  return true;
};

const NO_CARET = '* { caret-color: transparent !important; }';

/**
 * Steady a page for a picture. Gives what it says of this computer, which has to
 * be nothing, and what puts the page back as it was.
 */
export const steadied = async (w: BrowserWindow) => {
  const page = w.webContents;
  const does = async (code: string): Promise<unknown> =>
    page.executeJavaScript(code, true);
  if (await does(`(${isFree.toString()})()`)) {
    await does(
      `(${fix.toString()})(${FIXED.join(',')});(async()=>{await draw();soon()})()`,
    );
  }
  const css = await page.insertCSS(NO_CARET);
  // this round's folder, the run's own, and the made-up courses, by either of
  // their names. At a first start there are no courses
  const round = path.resolve(sure(process.env['PT_LOG']), '../..');
  const folders: Array<readonly [string, string]> = [
    [round, String.raw`C:\test`],
    [path.dirname(round), String.raw`C:\test`],
    [process.env['STUDY_PANE_COURSES'] ?? '', String.raw`C:\made.up`],
  ];
  const words = [...WORDS];
  for (const [at, by] of folders) {
    if (!at) continue;
    words.push(wordsOf(path.resolve(at), by));
    if (fs.existsSync(at)) words.push(wordsOf(fs.realpathSync.native(at), by));
  }
  const says = async () =>
    String(await does(`(${swap.toString()})(${JSON.stringify(words)})`));
  return {
    ours: ofThisComputer(await says(), {
      home: os.homedir(),
      user: os.userInfo().username,
      computer: os.hostname(),
    }),
    /** Once more: the page may have drawn itself again meanwhile. */
    again: says,
    asItWas: async () => {
      await page.removeInsertedCSS(css);
      await does(`(${unswap.toString()})()`);
    },
  };
};

/**
 * Whether the PDF in this picture is drawn: Chrome's viewer says it's loaded a
 * moment before its pages show, and until then there's only their ground. Also
 * true for a page without a PDF.
 */
export const isDrawn = (w: BrowserWindow, i: NativeImage) => {
  if (
    !w.webContents.mainFrame.framesInSubtree.some(f =>
      f.url.startsWith('chrome-extension:'),
    )
  ) {
    return true;
  }
  const b = i.toBitmap();
  const {width, height} = i.getSize();
  let white = 0;
  for (let y = Math.round(height * 0.2); y < height * 0.9; y += 12) {
    for (let x = Math.round(width * 0.2); x < width * 0.8; x += 12) {
      if ((b[(y * width + x) * 4] ?? 0) > 245) white++;
    }
  }
  return white > 200;
};
