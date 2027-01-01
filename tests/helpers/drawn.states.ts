// The states of syncing that the drawings show, put in the real window: the
// pane's own answer to "how does syncing stand" is given by the test, since the
// folder, the size, and the times of a test's own run are never those of a
// drawing. The page, its words, and its looks are the pane's.
import {ipcMain} from 'electron';
import type {BrowserWindow} from 'electron';
import {sure} from '../../apps/shared/rules/sure.ts';
import type {Syncs} from '../../apps/shared/page/pane.ts';
import type {Given} from './window.kit.ts';

const GB = 1e9;
/** Signed out on the first start, on a computer that has nothing yet. */
export const NEW: Syncs = {
  step: 'filling',
  asks: [],
  off: [],
  first: true,
  paused: false,
  signedIn: false,
  closed: true,
  mine: String.raw`D:\study.pane\courses`,
  late: null,
  share: null,
  size: 19.5 * GB,
  running: false,
  changed: false,
  waits: 0,
  doing: '',
  trouble: '',
  left: '',
  last: 0,
};

/** Signed in, and all of it synced: how it nearly always is. */
export const ON: Syncs = {
  ...NEW,
  step: 'on',
  first: false,
  signedIn: true,
  last: 1,
};

/**
 * Have the pane signed in, for a test of something else: a test's own pane
 * never is, and its Sync button says so. m: the main window.
 */
export const signedIn = async (t: Given, m: BrowserWindow) => {
  ipcMain.removeHandler('syncs');
  ipcMain.handle('syncs', () => ON);
  m.webContents.send('syncing');
  sure(
    await t.until(async () => t.js<boolean>(m, "pane.status().state === 'ok'")),
    'the Sync button, signed in',
  );
};

/** A state, the height of the drawing of it, and what the page then has to say. */
export interface Drawn {
  readonly name: string;
  readonly state: () => Syncs;
  readonly wide: number;
  readonly high: number;
  readonly says: readonly string[];
  /** Where the middle of the heading "Syncing" is in the drawing, from the top. */
  readonly head?: number;
  /** The drawing is of the end of the page. */
  readonly end?: boolean;
  /** How much larger everything is than usual, such as 2. */
  readonly zoom?: number;
}

/** Show each state in the window w, as large as its drawing, and take its picture. */
export const drawn = async (
  t: Given,
  w: BrowserWindow,
  all: readonly Drawn[],
) => {
  const {say, calm, js, shot} = t;
  let now: Syncs = NEW;
  ipcMain.removeHandler('syncs');
  ipcMain.handle('syncs', () => now);
  w.setMinimumSize(300, 300);
  for (const d of all) {
    now = d.state();
    const zoom = d.zoom ?? 1;
    w.webContents.setZoomFactor(zoom);
    w.setContentSize(d.wide, d.high);
    w.webContents.send('syncing');
    await calm();
    if (d.head !== undefined) {
      await js(
        w,
        `(()=>{const h=[...document.querySelectorAll('#syncing h2')][0];h.scrollIntoView();const r=h.getBoundingClientRect();scrollBy(0,r.top+r.height/2-${d.head})})()`,
      );
      await calm();
    }
    if (d.end) {
      await js(
        w,
        "for(let e=document.querySelector('#asof');e;e=e.parentElement)e.scrollTop=e.scrollHeight",
      );
      await calm();
    }
    const text = await js<string>(w, 'document.body.innerText');
    say(
      d.says.every(x => text.includes(x)),
      `${d.name}: it says what the drawing says`,
      text,
    );
    say(
      (await js<number>(w, 'innerWidth')) === d.wide / zoom &&
        (await js<number>(w, 'innerHeight')) === d.high / zoom &&
        (await js<boolean>(
          w,
          'document.documentElement.scrollWidth <= innerWidth',
        )),
      `${d.name}: the window has the drawing's size, and nothing is wider`,
    );
    await shot(w, d.name);
  }
};
