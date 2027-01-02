// The line in Settings about the nightly copies of what you wrote
// (apps/windows/page/syncing.ts): pictures of it in the five states of its
// drawings, at their size, from when it says there's been none, and its button.
import {ipcMain} from 'electron';
import {drawn, ON} from '../../helpers/drawn.states.ts';
import type {Drawn} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import * as rules from '../../../apps/shared/rules/rules.ts';
import type {Syncs} from '../../../apps/shared/page/pane.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const LINE = 'A copy each night of what you wrote';
const HOUR = 3_600_000;

export const run: WindowTest['run'] = async t => {
  const {app, until, byKind, js, say, calm} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const w = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(w, "!!document.querySelector('#syncing')"),
  );
  const state = (copies?: Syncs['copies']) => (): Syncs => ({
    ...ON,
    last: Date.now() - 2000,
    late: {at: Date.now() - 2000, ms: 4000},
    ...(copies !== undefined && {copies}),
  });
  const night = (ago: number, minute: number) => {
    const d = new Date();
    d.setDate(d.getDate() - ago);
    d.setHours(2, minute, 0, 0);
    return d.getTime();
  };
  const today = night(0, 4);
  const days = night(4, 3);
  const all: Drawn[] = [
    {
      name: 'made',
      state: state({made: today, size: 412e6}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB\nOpen`,
      ],
    },
    {
      name: 'several.missed',
      state: state({made: today, size: 412e6, missed: 3}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB. 3 files couldn't be copied. They're tried again within the hour.\nOpen`,
      ],
    },
    {
      name: 'one.missed',
      state: state({made: today, size: 412e6, missed: 1}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB. 1 file couldn't be copied. It's tried again within the hour.\nOpen`,
      ],
    },
    {
      name: 'one.folder',
      state: state({made: today, size: 412e6, missed: 0, folders: 1}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB. 1 folder couldn't be read. It's tried again within the hour\nOpen`,
      ],
    },
    {
      name: 'several.folders',
      state: state({made: today, size: 412e6, missed: 0, folders: 2}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB. 2 folders couldn't be read. They're tried again within the hour\nOpen`,
      ],
    },
    {
      name: 'files.and.a.folder',
      state: state({made: today, size: 412e6, missed: 2, folders: 1}),
      says: [
        `${LINE}\nLast made ${rules.when(today)}. All copies take 412 MB. 2 files and 1 folder couldn't be copied. They're tried again within the hour\nOpen`,
      ],
    },
    {
      name: 'none.for.days',
      state: state({made: days, size: 398e6}),
      says: [
        `${LINE}\nNone since ${rules.when(days)}. All copies take 398 MB\nOpen`,
      ],
    },
    {
      name: 'none.yet',
      state: state(null),
      says: [`${LINE}\nNone yet. The pane makes the first one by itself`],
    },
    {
      name: 'no.place',
      state: state('nowhere'),
      says: [
        `${LINE}\nNone. There's no place for them outside OneDrive's own folder`,
      ],
    },
  ].map(x => ({...x, wide: 760, high: 720, end: true}));
  await drawn(t, w, [
    ...all,
    ...all.map(x => ({
      ...x,
      name: `${x.name}.text.twice.as.large`,
      wide: 1120,
      high: 1440,
      zoom: 2,
    })),
  ]);

  const line = async (s: () => Syncs) => {
    ipcMain.removeHandler('syncs');
    ipcMain.handle('syncs', s);
    w.webContents.send('syncing');
    await calm();
    return js<string>(
      w,
      `[...document.querySelectorAll('.syncrow')].map(e=>e.innerText).find(x=>x.startsWith('${LINE}'))||''`,
    );
  };
  for (const [hours, starts] of [
    [47, 'Last made'],
    [49, 'None since'],
  ] as const) {
    const its = await line(
      state({made: Date.now() - hours * HOUR, size: 2000}),
    );
    say(
      its.includes(`\n${starts} `) && its.includes('take 2 KB'),
      `${hours} hours after the last copy: ${starts}`,
      its,
    );
  }
  const whole = await line(state({made: today, size: 412e6, missed: 0}));
  say(
    whole.includes('take 412 MB\n') && !whole.includes('copied'),
    'with no file missing it says nothing of it',
    whole,
  );
  for (const [files, folders, both] of [
    [1, 1, '1 file and 1 folder'],
    [1, 2, '1 file and 2 folders'],
    [2, 2, '2 files and 2 folders'],
  ] as const) {
    const its = await line(
      state({made: today, size: 412e6, missed: files, folders}),
    );
    const says = `take 412 MB. ${both} couldn't be copied. They're tried again within the hour\n`;
    say(its.includes(says), `${both} missed`, its);
  }
  let asked = '';
  ipcMain.removeHandler('syncing');
  ipcMain.handle('syncing', (_, what) => {
    asked = String(what);
    return '';
  });
  await js(w, `document.querySelector('[data-k="s.copies"]').click()`);
  say(
    await until(() => asked === 'copies'),
    'Open asks the pane for the folder',
    asked,
  );
  const none = await line(state());
  say(!none, "a pane that makes no copies doesn't speak of them", none);
  app.exit(0);
};
