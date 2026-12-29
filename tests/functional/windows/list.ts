// the list: marking done, progress from the other computer and the tablet,
// broken files, the snapshot, reading, maps
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {List} from '../../../apps/shared/rules/list.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot, J, D} = t;
  const C = 'kite.101';
  const R = (n: number) => `read:ch.18:hale:18-${n}`;
  const put = (f: string, d: string | object) => {
    f = path.join(D, f);
    fs.mkdirSync(path.dirname(f), {recursive: true});
    fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d));
  };
  const set = (id: string, done: string | null) => ({
    version: 2,
    course: C,
    log: [],
    items: {[id]: {done, set: {done: Date.now()}}},
  });
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  await shot(m, 'list');
  const shown = async (n: number) =>
    js<boolean>(
      m,
      `document.querySelector('input[data-k="t${R(n)}"]').checked`,
    );
  say(
    (await js<number>(
      m,
      "document.querySelectorAll('.row, #body .card').length",
    )) > 10,
    'rows shown',
  );
  say(
    await js<boolean>(m, "!document.body.textContent.includes('YouTube')"),
    'nothing about YouTube',
  );
  say(
    await js<boolean>(
      m,
      "(v=>v.length>1&&v.every(r=>r.querySelectorAll('input[type=checkbox]').length===1&&/Wksht/.test(r.innerHTML)))([...document.querySelectorAll('.vids :is(.film1, .card)')])",
    ),
    'one checkbox per vid, with its wksht',
  );
  say(
    await js<boolean>(
      m,
      "(r=>r.length===10&&r.every(x=>x.querySelectorAll('input[type=checkbox]').length===1&&/Wksht[^]*Answers/.test(x.innerHTML))&&!/Txtbk wksht/.test(document.body.textContent))([...document.querySelectorAll('.reading .secs > .sec, .reading .secs > .now')])",
    ),
    'and one per section, with its part of the wksht, which has no line of its own',
  );
  await js(m, `document.querySelector('input[data-k="t${R(1)}"]').click()`);
  say(
    !!(await until(() => J(C)?.items[R(1)]?.done, 3000)),
    "a click saves it as done, in this computer's own file",
  );
  say(await until(async () => shown(1), 3000), 'and it shows');
  say(!fs.existsSync(path.join(D, `${C}.json`)), "the old file isn't made");
  put(`devices/laptop/${C}.json`, set(R(2), new Date().toISOString()));
  say(
    !!(await until(async () => shown(2), 4000)),
    'something done on the other computer shows by itself',
  );
  put(`devices/tablet/${C}.json`, set(R(1), null));
  say(
    !!(await until(async () => !(await shown(1)), 4000)),
    'something undone on the tablet shows by itself',
  );
  await js(m, `pane.mark('${C}|${R(1)}',true)`);
  await calm();
  say(
    (await shown(1)) && (await shown(2)),
    "a newer change here wins, and the laptop's stays",
  );
  await js(m, `pane.mark('${C}|${R(1)}',false)`);
  await calm();
  say(J(C)?.items[R(1)]?.done === null && !(await shown(1)), 'undone');
  put(
    `../../progress/devices/laptop/${C}.json`,
    set(R(6), new Date().toISOString()),
  );
  m.emit('focus');
  say(
    !!(await until(async () => shown(6), 4000)),
    'an old progress folder that comes back is read too',
  );
  put(`${C}-OTHER-PC.json`, '{}');
  put('devices/tablet/tide.102.json', '{"items": {"x');
  let pr: string[] | undefined;
  await until(
    async () =>
      (pr = await js<string[]>(
        m,
        "[...document.querySelectorAll('#problems p')].map(p=>p.textContent)",
      )).length > 1,
    8000,
  );
  say(sure(pr).length === 2, 'warns about a second copy and a broken file', pr);
  await js(m, `pane.open('${C}|${R(4)}')`);
  const p = sure(await until(() => byKind('pages')[0]), 'the pages window');
  await until(async () =>
    js<boolean>(p, "!!document.querySelector('#pages').textContent").catch(
      () => 0,
    ),
  );
  await until(async () =>
    p.webContents.mainFrame.framesInSubtree
      .find(f => f.url.startsWith('chrome-extension:'))
      ?.executeJavaScript(
        "(v=>!!v&&v.loadState_==='success'&&v.viewport.twoUpViewEnabled())(document.querySelector('pdf-viewer'))",
      )
      .catch(() => 0),
  );
  await calm();
  await js(p, "document.getElementById('next').click()");
  await calm();
  say(
    (
      await js<string>(p, "document.querySelector('#pages').textContent")
    ).startsWith('18-5'),
    'the book opens, and Next goes on',
  );
  await js(p, "document.getElementById('done').click()");
  say(
    !!(await until(() => J(C)?.items[R(5)]?.done, 3000)),
    'marked done from the book',
  );
  const ln = await js<[number, string, number]>(
    m,
    "pane.view().then(v=>{const c=v.courses.find(c=>c.code==='kite.101'),u=c.groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18');return [c.links.findIndex(l=>/map/i.test(l.label)),u.path,u.links.findIndex(l=>l.label==='Concept map')]})",
  );
  await js(m, `pane.link('${C}','${ln[1]}',${ln[2]})`);
  await js(m, `pane.link('${C}',null,${ln[0]})`);
  say(
    !!(await until(() => byKind('map').length === 2)),
    'the concept map and course map open',
  );
  await js(
    m,
    `pane.view().then(v=>{const u=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18');return pane.link('${C}',u.path,u.links.findIndex(l=>l.label==='Study guide'))})`,
  );
  const sg = sure(
    await until(() =>
      byKind('map').find(
        w => w && w.webContents.getURL().includes('study.guide'),
      ),
    ),
    'the map window',
  );
  await until(async () =>
    js<boolean>(sg, "!!document.querySelector('nav button')"),
  );
  await shot(sg, 'study.guide');
  say(
    await js<boolean>(
      sg,
      "document.querySelectorAll('section').length===document.querySelectorAll('nav button').length&&!document.querySelector('details[open]')&&document.querySelectorAll('details').length>20",
    ),
    'the study guide opens in the pane, its answers hidden',
  );
  await js(sg, "document.querySelector('nav button:last-child').click()");
  say(await js<boolean>(sg, 'scrollY>500'), 'its topic buttons go there');
  sg.close();
  say(
    await js<boolean>(
      m,
      String.raw`!document.querySelector('details')&&document.querySelectorAll('.missing.add').length===1&&/^Files only you can add: .*\(\d+\)Add$/.test(document.querySelector('.missing.add').textContent)`,
    ),
    'one line for the files only you can add',
  );
  await js(
    m,
    String.raw`pane.view().then(v=>{const u=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.notMade.length);show('kite.101',/\/lab\//.test(u.path)?'lab':'lec',u.path)})`,
  );
  say(
    await until(
      async () =>
        js<boolean>(
          m,
          "document.querySelector('#body .missing')?.textContent.startsWith('Not made yet: ')",
        ),
      3000,
    ),
    "and one line for what isn't made in a chapter",
  );
  say(
    await js<boolean>(m, "pane.open('kite.101|nope').then(()=>true)"),
    'an unknown item does nothing',
  );
  t.app.once('will-quit', () => {
    const s = readOwn<List & {format: number}>(
      fs.readFileSync(path.join(D, '../tablet/snapshot.json'), 'utf8'),
    );
    const i = sure(
      s.courses
        .find(c => c.code === 'kite.101')
        ?.groups.flatMap(g => g.units)
        .find(u => u.scope === 'ch.18'),
    ).items;
    say(
      s.format === 1 &&
        !!sure(i.find(x => x.id === R(5))).done &&
        sure(i.find(x => x.id === R(5))).set > 0 &&
        !sure(i.find(x => x.id === R(1))).done,
      "the tablet's snapshot has what is done, and when",
    );
  });
  m.close();
};
