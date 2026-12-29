// how quick it is: from its start to the list, from chapter to chapter, each
// screen beside it, a book, and a vid. The limits are far above what it takes,
// for a busy computer: only something that got many times slower goes over them
import {sure as must} from '../../../apps/shared/rules/sure.ts';
import type {Kind} from '../../../apps/windows/window.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const sure = (ms: number, most: number, what: string) =>
    say(ms <= most, `${what}: ${Math.round(ms)} ms, at most ${most}`);
  const m = must(await until(() => byKind('main')[0]), 'the main window');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.row')").catch(() => 0),
  );
  sure(
    process.uptime() * 1000,
    15_000,
    'from the start to the list of what there is to do',
  );
  await calm();
  const DRAWN = 'new Promise(r=>requestAnimationFrame(()=>setTimeout(r)))';
  const mid = (a: number[]) => must(a.toSorted((x, y) => x - y)[a.length >> 1]);
  const many = async (f: (i: number) => string, n = 9) => {
    const a: number[] = [];
    for (let i = 0; i < n; i++) {
      a.push(
        await js<number>(
          m,
          `(async()=>{const t=performance.now();${f(i)};await Promise.race([${DRAWN},new Promise(r=>setTimeout(r,50))]);return performance.now()-t})()`,
        ),
      );
    }
    return mid(a);
  };
  const units = await js<string[]>(
    m,
    "pane.view().then(v=>v.courses.find(c=>c.code==='kite.101').groups.filter(g=>g.side==='lec').flatMap(g=>g.units).map(u=>u.path))",
  );
  sure(
    await many(i => `show('kite.101','lec','${units[i % units.length]}')`),
    700,
    'from chapter to chapter',
  );
  sure(
    await many(() => 'await pane.view()'),
    1500,
    'the whole list, asked for again',
  );
  for (const k of [
    'calendar',
    'cards',
    'study.guide',
    'course.map',
    'concept.map',
    'class.notes',
  ]) {
    sure(
      await many(
        i =>
          `tools.open('${i % 2 ? k : k === 'calendar' ? 'cards' : 'calendar'}')`,
        6,
      ),
      1000,
      `${k}, and back`,
    );
  }
  await js(m, "localStorage.setItem('answers','closed')");
  const open = async (
    f: string,
    kind: Kind,
    ready: string,
    most: number,
    what: string,
  ) => {
    const s = Date.now();
    await js(
      m,
      `pane.view().then(v=>{const i=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(${f});pane.open('kite.101|'+i.id)})`,
    );
    const w = must(
      await until(() => byKind(kind)[0], most + 5000),
      'the window',
    );
    await until(async () => js<boolean>(w, ready).catch(() => 0), most + 5000);
    sure(Date.now() - s, most, what);
    w.close();
  };
  await open(
    "i=>i.type==='reading'&&i.file",
    'pages',
    "document.readyState==='complete'",
    10_000,
    'a book opens',
  );
  await open(
    "i=>i.type==='vid'&&i.file",
    'vid',
    "!!info&&document.querySelector('video').readyState>2",
    10_000,
    'a vid opens',
  );
  t.app.exit(0);
};
