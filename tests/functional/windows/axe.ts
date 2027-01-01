// WCAG 2.2, level AA, as far as a tool can tell: axe-core on every screen of
// the pane, with something in it.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import {crowded} from '../../helpers/crowded.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const AXE = fs.readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const LOOK = `(async()=>{
  const r=await axe.run(document,{resultTypes:['violations']});
  return r.violations.flatMap(v=>v.nodes.map(n=>({rule:v.id,at:n.target.join(' '),why:(n.any[0]||n.all[0]||n.none[0]||{}).message||v.help})));
})()`;

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, clock} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const at = async (w: BrowserWindow, what: string) => {
    await js(w, `${AXE};0`);
    const found = await js<unknown[]>(w, LOOK);
    say(
      !found.length,
      `${what}: axe-core finds nothing`,
      found.length ? found : undefined,
    );
  };
  // today, whatever day that is, and two days when every course has classes: the
  // end of a month, with the next one's first days beside it, and February
  const DAYS = ['2027-01-29', '2027-02-02', undefined];
  for (const d of DAYS) {
    await clock(m, d, 6);
    await js(m, 'draw()');
    await crowded(t, m);
    await at(m, `the main screen, ${d ?? 'today'}`);
  }
  for (const d of DAYS) {
    await clock(m, d, 6);
    await js(m, "show('kite.101','lec','kite.101/lec/ch.18');draw()");
    await crowded(t, m);
    await at(m, `a chapter, ${d ?? 'today'}`);
    await js(m, "tools.open('calendar')");
    await crowded(t, m);
    await at(m, `calendar, ${d ?? 'today'}`);
  }
  for (const k of [
    'cards',
    'study.guide',
    'course.map',
    'concept.map',
    'class.notes',
  ]) {
    await js(m, `tools.open('${k}')`);
    await calm();
    await at(m, k);
  }
  for (const k of ['classes', 'menu']) {
    await js(m, `menus.open('${k}')`);
    await calm();
    await at(m, `the menu ${k}`);
    await js(m, 'menus.close()');
  }
  await js(
    m,
    "menus.open('menu');document.querySelector('[data-k=set]').click()",
  );
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(s, "document.querySelectorAll('button').length>5").catch(
      () => 0,
    ),
  );
  await calm();
  await at(s, 'Settings');
  s.close();
  const open = async (find: string) =>
    js(
      m,
      `localStorage.setItem('answers','open');pane.view().then(v=>{const i=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(${find});pane.open('kite.101|'+i.id)})`,
    );
  await open("i=>i.type==='vid'&&/part 1/i.test(i.title)");
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () =>
    js<boolean>(
      v,
      "!!info&&document.querySelector('video').readyState>2",
    ).catch(() => 0),
  );
  await calm();
  await at(v, 'a vid');
  const a = sure(
    await until(() => byKind('answers')[0], 4000),
    'the answers window',
  );
  await calm();
  await at(a, 'its answers');
  v.close();
  await open("i=>i.type==='reading'");
  const b = sure(await until(() => byKind('pages')[0]), 'the pages window');
  await calm();
  await at(b, 'a book');
  b.close();
  t.app.exit(0);
};
