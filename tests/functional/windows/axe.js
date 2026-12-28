// WCAG 2.2, level AA, as far as a tool can tell: axe-core on every screen of
// the pane, with something in it.
import fs from 'node:fs';
import {createRequire} from 'node:module';

const AXE = fs.readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const LOOK = `(async()=>{
  const r=await axe.run(document,{resultTypes:['violations']});
  return r.violations.flatMap(v=>v.nodes.map(n=>({rule:v.id,at:n.target.join(' '),why:(n.any[0]||n.all[0]||n.none[0]||{}).message||v.help})));
})()`;

export const run = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  const at = async (w, what) => {
    await js(w, `${AXE};0`);
    const found = await js(w, LOOK);
    say(
      !found.length,
      `${what}: axe-core finds nothing`,
      found.length ? found : undefined,
    );
  };
  await at(m, 'the main screen');
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  await at(m, 'a chapter');
  for (const k of [
    'calendar',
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
  const s = await until(() => byKind('settings')[0]);
  await until(() =>
    js(s, "document.querySelectorAll('button').length>5").catch(() => 0),
  );
  await calm();
  await at(s, 'Settings');
  s.close();
  const open = find =>
    js(
      m,
      `localStorage.setItem('answers','open');pane.view().then(v=>{const i=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(${find});pane.open('kite.101|'+i.id)})`,
    );
  await open("i=>i.type==='vid'&&/part 1/i.test(i.title)");
  const v = await until(() => byKind('vid')[0]);
  await until(() =>
    js(v, "!!info&&document.querySelector('video').readyState>2").catch(
      () => 0,
    ),
  );
  await calm();
  await at(v, 'a vid');
  const a = await until(() => byKind('answers')[0], 4000);
  await calm();
  await at(a, 'its answers');
  v.close();
  await open("i=>i.type==='reading'");
  const b = await until(() => byKind('pages')[0]);
  await calm();
  await at(b, 'a book');
  b.close();
  t.app.exit(0);
};
