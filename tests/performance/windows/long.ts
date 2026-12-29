// a long evening: windows opened and closed, chapters and screens gone through,
// again and again. What it held is let go of, so it doesn't get slower or
// larger
import {ipcMain} from 'electron';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Kind} from '../../../apps/windows/window.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, wait, calm, until, wins, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "localStorage.setItem('answers','closed')");
  await calm();
  const ids = await js<{vid: string; book: string; units: string[]}>(
    m,
    "pane.view().then(v=>{const c=v.courses.find(c=>c.code==='kite.101'),u=c.groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18');return {vid:u.items.find(i=>i.type==='vid'&&i.file).id,book:u.items.find(i=>i.type==='reading'&&i.file).id,units:c.groups.filter(g=>g.side==='lec').flatMap(g=>g.units).map(u=>u.path)}})",
  );
  m.webContents.debugger.attach();
  const cdp = async <T = unknown>(c: string, a?: object): Promise<T> =>
    // oxlint-disable-next-line typescript/no-unsafe-return -- the caller says what Chrome answers
    m.webContents.debugger.sendCommand(c, a);
  const holds = async () => {
    await cdp('HeapProfiler.collectGarbage');
    await cdp('HeapProfiler.collectGarbage');
    const d = await cdp<{
      documents: number;
      nodes: number;
      jsEventListeners: number;
    }>('Memory.getDOMCounters');
    return {
      ...d,
      windows: wins().length,
      asks: ipcMain.eventNames().length,
      listens: ipcMain
        .eventNames()
        .reduce((n, e) => n + ipcMain.listenerCount(e), 0),
      mine:
        m.listenerCount('closed') +
        m.webContents.listenerCount('before-input-event'),
      app: t.app.eventNames().reduce((n, e) => n + t.app.listenerCount(e), 0),
    };
  };
  const round = async () => {
    for (const u of ids.units) {
      await js(m, `show('kite.101','lec','${u}')`);
    }
    for (const k of [
      'cards',
      'study.guide',
      'course.map',
      'concept.map',
      'class.notes',
      'calendar',
    ]) {
      await js(m, `tools.open('${k}')`);
      await until(async () =>
        js<boolean>(m, "!document.querySelector('#fit [aria-busy=true]')"),
      );
      await wait(120);
    }
    for (const k of ['classes', 'menu']) {
      await js(m, `menus.open('${k}');menus.close()`);
    }
    for (const [id, kind] of [
      [ids.vid, 'vid'],
      [ids.book, 'pages'],
    ] satisfies Array<[string, Kind]>) {
      await js(m, `pane.open('kite.101|${id}')`);
      const w = sure(await until(() => byKind(kind)[0]), 'the window');
      await until(
        async () =>
          w.isDestroyed() ||
          js<boolean>(w, "document.readyState==='complete'").catch(() => 0),
      );
      w.close();
      await until(() => !byKind(kind).length);
    }
  };
  await round();
  await round();
  await calm();
  const a = await holds();
  for (let i = 0; i < 5; i++) {
    await round();
  }
  await calm();
  const b = await holds();
  say(b.windows === a.windows, 'every window that was closed is gone', [
    a.windows,
    b.windows,
  ]);
  say(
    b.asks === a.asks &&
      b.listens <= a.listens + 1 &&
      b.mine === a.mine &&
      b.app <= a.app,
    'and nothing still waits for one',
    [a, b],
  );
  say(b.nodes < a.nodes * 1.4 + 400, 'the page holds no more than it did', [
    a.nodes,
    b.nodes,
  ]);
  say(b.documents <= a.documents + 2, 'and no page it has left', [
    a.documents,
    b.documents,
  ]);
  say(
    b.jsEventListeners < a.jsEventListeners * 1.4 + 100,
    'nor what listened there',
    [a.jsEventListeners, b.jsEventListeners],
  );
  t.app.exit(0);
};
