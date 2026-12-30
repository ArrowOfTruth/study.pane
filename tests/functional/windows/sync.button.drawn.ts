// Pictures of the Sync button on the main screen, in the very states of its
// drawings: with the menu closed, in the menu, and with its own menu, also with
// the text twice as large. What it does is in up.to.date.ts.
import fs from 'node:fs';
import path from 'node:path';
import {ipcMain} from 'electron';
import {NEW} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BothChanged, Syncs} from '../../../apps/shared/page/pane.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const OFFLINE =
  "Microsoft can't be reached. Check that this computer is online.";
const ON: Syncs = {...NEW, step: 'on', first: false, signedIn: true, last: 1};
const asks = (n: number): BothChanged[] =>
  Array.from({length: n}, (_, k) => ({
    path: `kite.101/${k}.pdf`,
    title: `Ch ${k}`,
    here: 'a',
    there: 'b',
    mine: 1,
    theirs: 1,
  }));
/** Each state, what the button is called in it, and what its own menu says. */
const STATES: ReadonlyArray<
  readonly [name: string, state: Syncs, button: string, says: string]
> = [
  [
    'signed.out',
    {...ON, signedIn: false, asks: asks(1)},
    'Signed out',
    "You're signed out of OneDrive, so nothing syncs.\nSign in\nSettings",
  ],
  [
    'not.synced',
    {...ON, trouble: OFFLINE},
    'Not synced',
    `Not synced: ${OFFLINE}\nSync now\nSettings`,
  ],
  [
    'syncing',
    {...ON, running: true, doing: 'Uploading: 2 of 5.'},
    'Syncing',
    'Uploading: 2 of 5.\nSync now\nSettings',
  ],
  [
    'one.choice',
    {...ON, asks: asks(1)},
    'Not synced',
    '\n1 file waits for your choice.\nChoose\nSync now\nSettings',
  ],
  [
    'two.choices',
    {...ON, asks: asks(2)},
    'Not synced',
    '\n2 files wait for your choice.\nChoose\nSync now\nSettings',
  ],
  // what else can be: a file that wasn't brought over after a move, one that a
  // program has open, and a copy of the pane that syncs nothing
  [
    'left.behind',
    {...ON, left: 'Left behind: a.md.'},
    'Not synced',
    'Not synced: Left behind: a.md.\nSync now\nSettings',
  ],
  [
    'waits',
    {...ON, waits: 1, changed: true},
    'Sync',
    'OneDrive takes what you save to your other devices.\nSync now\nSettings',
  ],
];

export const run: WindowTest['run'] = async t => {
  const {app, until, byKind, js, calm, say, shot, clock, D, AT} = t;
  fs.cpSync(path.join(AT, 'study.pane/cloud.sync/progress'), D, {
    recursive: true,
  });
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await clock(m, '2027-02-02', 9, 55);
  m.setMinimumSize(300, 300);
  m.setContentSize(1280, 800);
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await js(m, 'load()');
  let now: Syncs = ON;
  ipcMain.removeHandler('syncs');
  ipcMain.handle('syncs', () => now);
  const text = async (what: string) =>
    js<string>(m, `document.querySelector(${JSON.stringify(what)})?.innerText`);
  for (const zoom of [1, 2]) {
    m.webContents.setZoomFactor(zoom);
    m.setContentSize(1280, 800);
    const end = zoom === 1 ? '' : '.text.twice.as.large';
    for (const [name, state, button, says] of STATES) {
      now = state;
      m.webContents.send('syncing');
      await calm();
      if (zoom === 1) await shot(m, `${name}.closed`);
      const label = await js<string>(
        m,
        'document.querySelector(\'.dock [data-k="menu"]\').ariaLabel',
      );
      await js(m, "menus.open('menu')");
      await js(
        m,
        "document.querySelector('.tools [data-k=sync]').scrollIntoView({block:'center'})",
      );
      await calm();
      await shot(m, `${name}.menu${end}`);
      const line = await text('.tools [data-k=sync] .name');
      // as its key opens it: from the menu it has an arrow back too
      await js(m, "menus.close(); tools.menu('sync')");
      await calm();
      await shot(m, `${name}.sync${end}`);
      const own = await text('dialog.ask');
      const isWarned = label.endsWith(`, ${button.toLowerCase()}`);
      say(
        line === button &&
          own.startsWith(`${button}\n`) &&
          own.replaceAll(/\n+/g, '\n').endsWith(says) &&
          isWarned === (button !== 'Sync' && button !== 'Syncing'),
        `${name}${end}: it says what the drawing says`,
        {label, line, own},
      );
      say(
        await js<boolean>(
          m,
          `(()=>{const b=[...document.querySelectorAll('dialog.ask .pickfrom button')].at(-1);b.scrollIntoView();
            const r=b.getBoundingClientRect();return r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()`,
        ),
        `${name}${end}: its last line can be reached`,
      );
      await js(m, 'menus.close()');
    }
  }
  app.exit(0);
};
