// the Settings window: the calendar's colors, a key that can't be used or that
// something else has, a second one, putting them back, and a newer version. And
// one look, light, whatever Windows is set to
import {ipcMain, nativeTheme, shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {ColorsFile} from '../../../apps/shared/rules/palette.ts';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, shot, J, D} = t;
  const LIGHT = 'rgb(227, 223, 212)';
  // as where the pane was installed
  let v = {version: '2026.12.1', newer: '', said: ''};
  const went: string[] = [];
  ipcMain.removeHandler('update');
  ipcMain.handle('update', (_e, go: unknown) => {
    if (go) went.push(v.newer || 'look');
    return v;
  });
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(
      s,
      String.raw`!!document.querySelector('[data-k=\'line.play\']')`,
    ).catch(() => 0),
  );
  for (const w of [m, s]) {
    say(
      (await js<string>(
        w,
        'getComputedStyle(document.body).backgroundColor',
      )) === LIGHT &&
        !(await js<boolean>(
          w,
          "matchMedia('(prefers-color-scheme: dark)').matches",
        )),
      'light',
    );
  }
  say(
    nativeTheme.themeSource === 'light' &&
      m.getBackgroundColor().toLowerCase() === '#e3dfd4',
    'and what is behind the page',
    m.getBackgroundColor(),
  );
  say(
    /The course folders were read \d+:\d\d [AP]M today/.test(
      await js<string>(s, "document.getElementById('asof').textContent"),
    ),
    'Settings says how new the list is',
    await js<string>(s, "document.getElementById('asof').textContent"),
  );
  // the keys
  const said = async () => js<string>(s, 'said.textContent');
  const keys = async () =>
    js<Record<'slides' | 'cards' | 'full', string[]>>(m, 'pane.keys()');
  const on = async () => js<string | null>(s, 'waiting&&waiting.a');
  const open = async (a: string) =>
    js<boolean | undefined>(
      s,
      `(b=>b.getAttribute('aria-expanded')==='true'||b.click())(document.querySelector('[data-k="line.${a}"]'))`,
    );
  const pick = async (a: string) => {
    await open(a);
    await js(s, `document.querySelector('[data-k="${a}"]').click()`);
  };
  const press = async (o: object) =>
    js<boolean>(
      s,
      `document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...${JSON.stringify(o)}}))`,
    );
  const first = await keys();
  const real = async (k: string) => {
    s.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    await t.calm();
  };
  await pick('slides');
  await press({key: 'Control', ctrlKey: true});
  say(
    (await on()) === 'slides' && !(await said()),
    'Ctrl by itself is only the start of a key',
  );
  await press({key: 'Tab'});
  say(
    (await said()).includes("can't be used") && (await on()) === 'slides',
    'Tab is refused, and it goes on waiting',
    await said(),
  );
  await press({key: 'f'});
  say(
    (await said()).includes('second letter'),
    'one letter waits for its second',
    await said(),
  );
  await press({key: 'f'});
  say(
    !!(await until(async () => (await keys()).slides.join(',') === 'F F')) &&
      !(await keys()).cards.length,
    'two that another one had are taken from it',
    await keys(),
  );
  say(
    (await said()).startsWith(
      `FF was a key for "Flashcards". It isn't anymore. Press another`,
    ),
    'and it says so',
    await said(),
  );
  await press({key: 'F7'});
  say(
    !!(await until(async () => (await keys()).slides.join(',') === 'F F,F7')) &&
      (await on()) === null,
    'and a second one',
  );
  await pick('slides');
  await real('FS');
  say(
    !s.isFullScreen() && (await keys()).slides.join(',') === 'F S',
    'while it waits, no key does what it does elsewhere',
    await keys(),
  );
  await press({key: 'Enter'});
  say((await on()) === null, 'Enter ends it');
  await pick('slides');
  await press({key: 'Backspace'});
  say(
    !!(await until(async () => !(await keys()).slides.length)),
    'Backspace leaves it with none',
  );
  await until(async () =>
    js<boolean>(
      s,
      "document.querySelector('[data-k=slides]').textContent==='None'",
    ),
  );
  for (const a of ['slides', 'cards', 'full'] as const) {
    await open(a);
    await js(s, `document.querySelector('[data-k="reset.${a}"]').click()`);
    say(
      !!(await until(
        async () => (await keys())[a].join(',') === first[a].join(','),
      )) &&
        !!(await until(async () =>
          js<boolean>(
            s,
            `document.querySelector('[data-k="reset.${a}"]').disabled`,
          ),
        )),
      `Reset puts it back: ${a}`,
    );
  }
  await pick('slides');
  await js(s, "dispatchEvent(new Event('blur'))");
  say(
    (await on()) === null &&
      (await keys()).slides.join(',') === first.slides.join(','),
    'going to another window stops the waiting',
  );
  // the calendar's colors: only the approved ones, each once in its list, kept
  // in this device's own file, and in every window at once
  const sw = async (l: string, w: number | string, n: number) =>
    js(s, `document.querySelector('[data-k="${l}.${w}.${n}"]').click()`);
  const says = async () =>
    js<string>(s, "document.querySelector('.colors > .small').textContent");
  const row = async (l: string, w: number | string) =>
    js<number>(
      s,
      `[...document.querySelectorAll('[data-k^="${l}.${w}."]')].findIndex(b=>b.getAttribute('aria-pressed')==='true')+1`,
    );
  const all = async (l: string) =>
    Promise.all(
      (l === 'items'
        ? [0, 1, 2, 3, 4, 5]
        : [
            'clay.110',
            'fern.115',
            'gear.120',
            'kite.101',
            'tide.102',
            'wool.130',
          ]
      ).map(async w => row(l, w)),
    );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- J reads any of the pane's files: this one is the colors'
  const mine = () => (J('all.colors') ?? {}) as Partial<ColorsFile>;
  const look = async (w: BrowserWindow, q: string, p = 'backgroundColor') =>
    js<string>(
      w,
      `getComputedStyle(document.querySelector(${JSON.stringify(q)})).${p}`,
    );
  const RED = 'rgb(208, 20, 44)';
  const PURPLE = 'rgb(123, 58, 148)';
  const BLUE = 'rgb(26, 95, 192)';
  await until(async () =>
    js<boolean>(s, "document.querySelectorAll('.colors .crow').length===12"),
  );
  const began = await all('courses');
  say(
    (await all('items')).join(',') === '1,2,3,4,5,6' &&
      [...began].toSorted((a, b) => a - b).join(',') === '1,2,3,4,5,6' &&
      (await js<boolean>(
        s,
        "document.querySelectorAll('.colors .sw').length===72&&!document.querySelector('.colors input')&&[...document.querySelectorAll('.headrow .btn')].every(b=>b.disabled)",
      )),
    'Settings has six colors for each course and each kind of item, and no other way to pick one',
    began,
  );
  await sw('items', 1, 3);
  say(
    !!(await until(() => mine().items?.is?.join(',') === '1,3,2,4,5,6')) &&
      (await all('items')).join(',') === '1,3,2,4,5,6' &&
      (await says()) === 'Lab is red now, and Quiz is purple.',
    'one that is taken trades places, and it says so',
    [await says(), mine()],
  );
  say(
    (await look(s, '.sample .entry.lab')) === RED &&
      (await look(s, '.sample .entry.quiz1')) === PURPLE &&
      (await look(s, '.sample .entry.read')) === BLUE,
    'the week above shows it',
  );
  say(
    !!(await until(async () =>
      js<boolean>(
        m,
        "document.documentElement.style.getPropertyValue('--is-lab')==='var(--quiz)'",
      ),
    )),
    'and so does the main screen',
  );
  say(
    (await js<string>(
      m,
      "(()=>{const e=document.createElement('span');e.className='entry quiz1';document.body.append(e);const c=getComputedStyle(e).backgroundColor;e.remove();return c})()",
    )) === PURPLE,
    'with its calendar',
  );
  const [k, t2] = [began[3], began[4]];
  await sw('courses', 'kite.101', sure(t2));
  say(
    !!(await until(() => mine().courses?.is?.['kite.101'] === t2)) &&
      sure(mine().courses?.is)['tide.102'] === k &&
      /^KITE 101 is \w+ now, and TIDE 102 is \w+\.$/.test(await says()),
    'two courses trade as well',
    await says(),
  );
  say(
    !!(await until(async () =>
      js<boolean>(m, `colors.of(data.courses)['kite.101']===${t2}`),
    )),
    'on the main screen too',
  );
  await js(s, 'document.querySelector(\'[data-k="items.0.5"]\').focus()');
  await sw('items', 0, 5);
  say(
    !!(await until(async () =>
      js<boolean>(s, "document.activeElement.dataset.k==='items.0.5'"),
    )),
    'the keyboard stays where it was',
  );
  await shot(s, 'colors');
  const other = path.join(D, 'devices/other/all.colors.json');
  fs.mkdirSync(path.dirname(other), {recursive: true});
  fs.writeFileSync(
    other,
    JSON.stringify({
      version: 1,
      items: {is: [6, 5, 4, 3, 2, 1], at: Date.now() + 1000},
    }),
  );
  say(
    !!(await until(
      async () => (await all('items')).join(',') === '6,5,4,3,2,1',
    )),
    'a newer choice from another device shows by itself',
    await all('items'),
  );
  await js(s, 'document.querySelector(\'[data-k="items.back"]\').click()');
  say(
    !!(await until(() => mine().items?.is === null)) &&
      (await all('items')).join(',') === '1,2,3,4,5,6' &&
      (await says()) === 'What it is: back to how they started.',
    'Put back brings the first ones, also over a device whose clock is ahead',
    mine(),
  );
  await js(s, 'document.querySelector(\'[data-k="courses.back"]\').click()');
  say(
    !!(await until(
      async () => (await all('courses')).join(',') === began.join(','),
    )) &&
      !!(await until(async () =>
        js<boolean>(
          m,
          "!document.documentElement.style.getPropertyValue('--is-lab')",
        ),
      )),
    'for the courses too',
  );
  // the tablet follows, or doesn't
  for (const to of [false, true]) {
    await js(s, 'follow.click()');
    say(
      !!(await until(
        async () => (await js<boolean>(m, 'pane.following()')) === to,
      )) && (await js<boolean>(s, 'follow.checked')) === to,
      `whether the tablet follows: ${to}`,
    );
  }
  // a newer version
  const update = async () =>
    js<{
      has: string;
      button: string;
      said: string;
      shows: boolean;
      busy: boolean;
    }>(
      s,
      "({has:document.getElementById('has').textContent,button:button.textContent,said:document.getElementById('updated').textContent,shows:!document.getElementById('version').hidden,busy:button.disabled})",
    );
  let u = await update();
  say(
    u.shows &&
      u.has.startsWith('You have 2026.12.1. The pane looks for a newer one') &&
      u.button === 'Check for update (UU)',
    'it says which version this is',
    u,
  );
  v = {...v, said: 'You have the newest version.'};
  await real('UU');
  say(
    !!(await until(
      async () => (u = await update()).said === v.said && !u.busy,
    )),
    'UU looks for a newer one',
    u,
  );
  v = {version: '2026.12.1', newer: '2026.12.2', said: ''};
  await real('UU');
  say(
    !!(await until(
      async () => (u = await update()).button === 'Install update (UU)',
    )) && u.has.includes('newer version is here: 2026.12.2'),
    'and says when there is one',
    u,
  );
  await real('UU');
  say(
    !!(await until(() => went.length === 3 && went[2] === '2026.12.2')),
    'UU installs it then',
    went,
  );
  // the pane's page on GitHub, by its button and by GH
  const opened: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async url => {
    opened.push(url);
  };
  await js(s, "document.getElementById('github').click()");
  await real('GH');
  say(
    !!(await until(() => opened.length === 2)) &&
      opened.every(url => url === 'https://github.com/ArrowOfTruth/study.pane'),
    'the button, and GH, open its page on GitHub',
    opened,
  );
  t.app.exit(0);
};
