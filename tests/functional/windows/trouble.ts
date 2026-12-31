// what the panel says when something can't be shown, how to go on from there,
// and the menus of its buttons
import {ipcMain} from 'electron';
import {signedIn} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {MapSide, WholeMap} from '../../../apps/shared/rules/chart.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, calm} = t;
  const U = 'kite.101/lec/ch.18';
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await signedIn(t, m);
  m.setBounds({x: 60, y: 60, width: 1400, height: 900});
  await js(m, `show('kite.101','lec','${U}')`);
  await calm();
  const now = (name: string, f: () => unknown) => {
    ipcMain.removeHandler(name);
    ipcMain.handle(name, f);
  };
  const fails = () => {
    throw new Error('the file is damaged');
  };
  const says = async () =>
    js<string>(m, "fit.querySelector('.sorry p')?.textContent||''");
  const press = async (k: string) =>
    js(m, `fit.querySelector('[data-k="${k}"]').click()`);
  const real = {
    map: await js<WholeMap>(m, `pane.map('kite.101','${U}')`),
    courseMap: await js<MapSide[]>(m, "pane.courseMap('kite.101')"),
  };
  say(
    real.map.panels.length > 1 && real.courseMap.length > 0,
    'the maps are there',
  );
  // each map: it can't be read, then it can't be drawn, then it's back
  for (const [part, name, shows] of [
    ['concept.map', 'map', '.inmap .box, .inmap table'],
    ['course.map', 'courseMap', '.course .chap'],
  ] satisfies Array<[string, keyof typeof real, string]>) {
    now(name, fails);
    await js(m, `look('${part}')`);
    say(
      !!(await until(async () =>
        /^This map can't be read: .*the file is damaged/.test(await says()),
      )),
      `it says what is wrong: ${part}`,
      await says(),
    );
    now(name, () => ({wrong: 'It was made for an older pane.'}));
    await press('retry');
    say(
      !!(await until(
        async () => (await says()) === 'It was made for an older pane.',
      )),
      'Try again tries again',
      await says(),
    );
    now(name, () => null);
    await press('retry');
    say(
      !!(await until(async () =>
        (await says()).includes("can't be drawn here"),
      )),
      'nothing at all is said too',
      await says(),
    );
    now(name, () => real[name]);
    await press('retry');
    say(
      !!(await until(async () =>
        js<boolean>(
          m,
          `!!fit.querySelector('${shows}')&&!fit.querySelector('.sorry')`,
        ),
      )),
      'and once it is there, it shows',
    );
  }
  // it can be read, but nothing is on it to draw
  now('courseMap', () => []);
  await js(m, "for (const p of parts.all) p.forget?.(); look('calendar')");
  await js(m, "look('course.map')");
  say(
    !!(await until(async () =>
      (await says()).startsWith("This can't be shown: "),
    )) && (await js<boolean>(m, `!!fit.querySelector('[data-k="retry"]')`)),
    'a map with nothing on it says so, with Try again, never an empty panel',
    await says(),
  );
  now('courseMap', () => real.courseMap);
  await press('retry');
  say(
    !!(await until(async () =>
      js<boolean>(
        m,
        "!!fit.querySelector('.course .chap')&&!fit.querySelector('.sorry')",
      ),
    )),
    'and Try again reads it again, and shows it once it has something',
  );
  // or as the page it was built as
  now('map', fails);
  await js(m, "for (const p of parts.all) p.forget?.(); look('concept.map')");
  await until(async () => (await says()).includes('damaged'));
  await press('aspage');
  say(
    !!(await until(() => byKind('map')[0])),
    'Open it as a page opens its own window',
  );
  byKind('map')[0]?.close();
  now('map', () => real.map);
  // finding on the course map
  await js(m, "look('course.map')");
  await until(async () =>
    js<boolean>(m, "!!fit.querySelector('.course .chap')"),
  );
  const all = await js<number>(m, "fit.querySelectorAll('.chap').length");
  const type = async (x: string) =>
    js(
      m,
      `(()=>{const f=fit.querySelector('.find');f.value='${x}';f.dispatchEvent(new Event('input',{bubbles:true}))})()`,
    );
  await type('zzzz');
  say(
    (
      await js<string>(m, "fit.querySelector('.courses3').textContent")
    ).startsWith('Nothing on this map has "zzzz"'),
    'nothing found is said',
  );
  await js(
    m,
    "fit.querySelector('.find').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
  );
  say(
    (await js<number>(
      m,
      "fit.querySelector('.find').value===''&&fit.querySelectorAll('.chap').length",
    )) === all,
    'Esc shows all of it again',
  );
  const fold = async () =>
    js<string>(
      m,
      "(()=>{const b=fit.querySelector('.chap [aria-expanded]');b.focus();b.click();return fit.querySelector('.chap [aria-expanded]').getAttribute('aria-expanded')+(document.activeElement.dataset.k===b.dataset.k)})()",
    );
  const a = await fold();
  const b = await fold();
  say(
    a !== b && a.endsWith('true') && b.endsWith('true'),
    'a chapter folds and unfolds, and the keyboard stays on it',
    [a, b],
  );
  // the menus
  const menu = async (k: string) =>
    js<boolean>(
      m,
      `menus.kind||menus.open('menu');document.querySelector('.tools [data-k="${k}"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`,
    );
  const lines = async () =>
    js<string[]>(
      m,
      "[...document.querySelectorAll('dialog button.line')].map(b=>b.textContent)",
    );
  const arrow = async (k: string) =>
    js<string>(
      m,
      `(()=>{(document.activeElement.closest('dialog .pickfrom')?document.activeElement:document.querySelector('dialog .pickfrom')).dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true}));return document.activeElement.textContent})()`,
    );
  await menu('map');
  let its = await until(async () => {
    const l = await lines();
    return l.length && l;
  });
  say(
    its && its.join(',') === real.map.panels.map(p => p.title).join(','),
    "the concept map's menu has its parts",
    its,
  );
  await js(m, "document.querySelector('dialog button.line').focus()");
  say(
    (await arrow('ArrowDown')) === sure(its)[1] &&
      (await arrow('ArrowUp')) === sure(its)[0] &&
      (await arrow('ArrowUp')) === sure(its).at(-1),
    'the arrows go through it, and around',
  );
  await js(m, "document.querySelectorAll('dialog button.line')[1].click()");
  say(
    !!(await until(async () =>
      js<boolean>(
        m,
        "!document.querySelector('dialog')&&fit.querySelector('.picks select')?.value==='1'",
      ),
    )),
    'and one opens the map there',
  );
  await menu('sync');
  its = await until(async () => {
    const l = await lines();
    return l.length && l;
  });
  say(
    its &&
      its.join(',') === 'Sync now,Settings' &&
      /^This list is from .*OneDrive takes what you save/.test(
        await js<string>(
          m,
          "document.querySelector('dialog .says').textContent",
        ),
      ),
    "Sync's menu says how new the list is",
    its,
  );
  await js(m, "document.querySelector('dialog button.line').click()");
  say(
    !!(await until(async () =>
      js<boolean>(m, "!document.querySelector('dialog')"),
    )),
    'Sync now',
  );
  await menu('sync');
  await until(async () => (await lines()).length);
  await js(
    m,
    "[...document.querySelectorAll('dialog button.line')].pop().click()",
  );
  say(!!(await until(() => byKind('settings')[0])), 'Settings');
  t.app.exit(0);
};
