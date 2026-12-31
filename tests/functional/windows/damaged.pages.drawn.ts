// A study guide or a map whose file is damaged, in the very states of the
// drawings: beside its chapter, in a window of its own, and as a page by
// itself. It says so, and Try again reads it anew. A good one, and one that's
// only cut off, show as they are.
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

// a copy of its own, since the other tests that run beside it use the courses too
const FROM = sure(process.env['STUDY_PANE_COURSES']);
const MINE = path.join(sure(process.env['STUDY_PANE_LOCAL']), 'courses');
const U = 'kite.101/lec/ch.18';
const PAGES = [
  ['study.guide', 'study guide', 'ch.18.study.guide.html'],
  ['concept.map', 'concept map', 'ch.18.concept.map.html'],
  ['course.map', 'course map', '101.course.map.html'],
] as const;

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, calm, shot, wins} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  m.setBounds({x: 60, y: 60, width: 1400, height: 900});
  await js(m, `show('kite.101','lec','${U}')`);
  const all = fs.readdirSync(MINE, {recursive: true}).map(String);
  const files = PAGES.map(([kind, what, end]) => {
    const its = path.join(
      MINE,
      sure(
        all.find(f => f.endsWith(end)),
        end,
      ),
    );
    return {kind, what, its, good: fs.readFileSync(its)};
  });
  const guide = sure(files[0]);
  const panel = async (w: BrowserWindow) =>
    js<string>(w, "document.querySelector('#fit .sorry')?.innerText||''");
  const shows = async (w: BrowserWindow) =>
    js<string>(
      w,
      "document.querySelector('#fit iframe')?.contentDocument.body.innerText||''",
    );
  const press = async (w: BrowserWindow, at: string) =>
    js(w, `document.querySelector('${at}').click()`);
  const DAMAGED: Array<[state: string, its: Buffer]> = [
    ['empty', Buffer.alloc(0)],
    ['zeros', Buffer.alloc(5000)],
  ];

  // in the pane, beside its chapter and in a window of its own
  for (const [state, its] of DAMAGED) {
    fs.writeFileSync(guide.its, its);
    await js(m, "look('calendar')");
    await js(m, "look('study.guide')");
    const says = await until(async () => panel(m));
    say(
      says?.replaceAll(/\s+/g, ' ') ===
        "This study guide can't be read. Try again",
      `beside its chapter it says so, and only offers Try again: ${state}`,
      says,
    );
    await calm();
    await shot(m, `study.guide.pane.${state}`);
  }
  await js(m, "act('pop.study.guide')");
  const own = sure(await until(() => byKind('part')[0]), 'its own window');
  say(
    !!(await until(async () => (await panel(own)).includes("can't be read"))),
    'in a window of its own it says so too',
    await panel(own),
  );
  await calm();
  await shot(own, 'study.guide.window');
  fs.writeFileSync(guide.its, guide.good);
  await press(own, '#fit [data-k="retry"]');
  say(
    !!(await until(async () => (await shows(own)).length > 100)),
    'and Try again shows it, once it is whole again',
    await panel(own),
  );
  own.close();
  await until(() => !byKind('part').length);
  // one that's cut off shows as far as it goes
  const text = guide.good.toString();
  const half = text.slice(0, text.indexOf('</h2>') + 5);
  fs.writeFileSync(guide.its, half);
  await js(m, "look('calendar')");
  await js(m, "look('study.guide')");
  say(
    !!(await until(async () => (await shows(m)).length > 0)) &&
      !(await panel(m)),
    'one that is only cut off is no damaged one',
    await panel(m),
  );
  fs.writeFileSync(guide.its, guide.good);

  // the maps inside the pane
  for (const {kind, what, its, good} of files.slice(1)) {
    for (const [state, bytes] of DAMAGED) {
      fs.writeFileSync(its, bytes);
      await js(m, "for (const p of parts.all) p.forget?.(); look('calendar')");
      await js(m, `look('${kind}')`);
      const says = await until(async () => panel(m));
      say(
        says?.replaceAll(/\s+/g, ' ') ===
          `This ${what} can't be read. Try again`,
        `a ${what} in the pane says so, and only offers Try again: ${state}`,
        says,
      );
      await calm();
      await shot(m, `${kind}.pane.${state}`);
      fs.writeFileSync(its, good);
      await press(m, '#fit [data-k="retry"]');
      say(
        !!(await until(async () =>
          js<boolean>(
            m,
            "!document.querySelector('#fit .sorry')&&document.querySelector('#fit').innerText.length>100",
          ),
        )),
        `and Try again draws it, once it is whole again: ${state}`,
        await panel(m),
      );
    }
    // one that's cut off can't be drawn, which is said as before
    fs.writeFileSync(its, good.subarray(0, 300));
    await js(m, "for (const p of parts.all) p.forget?.(); look('calendar')");
    await js(m, `look('${kind}')`);
    const cut = await until(async () => panel(m));
    say(
      cut?.replaceAll(/\s+/g, ' ') ===
        "This map can't be drawn here. Try again Open it as a page",
      `a ${what} that is only cut off is no damaged one`,
      cut,
    );
    fs.writeFileSync(its, good);
  }

  // as a page by itself
  const page = async (kind: string) => {
    const had = new Set(wins());
    await js(
      m,
      `(()=>{const c=it.c,u=it.u,of=k=>o=>o.links.findIndex(l=>l.kind===k),
      n=of('${kind}')(u);void pane.link(c.code,n<0?null:u.path,n<0?of('${kind}')(c):n)})()`,
    );
    const w = sure(await until(() => wins().find(x => !had.has(x))), kind);
    await until(async () =>
      js<boolean>(w, "!!document.querySelector('#leave')"),
    );
    await calm();
    return w;
  };
  const words = async (w: BrowserWindow) =>
    js<string>(w, "document.querySelector('main')?.innerText||''");
  for (const {kind, what, its, good} of files) {
    for (const [state, bytes] of DAMAGED) {
      fs.writeFileSync(its, bytes);
      const w = await page(kind);
      say(
        (await words(w)).replaceAll(/\s+/g, ' ') ===
          `This ${what} can't be read. Try again`,
        `a ${what} by itself says so: ${state}`,
        await words(w),
      );
      await shot(w, `${kind}.page.${state}`);
      fs.writeFileSync(its, good);
      await press(w, 'main button');
      say(
        !!(await until(async () =>
          js<boolean>(
            w,
            `document.body.innerText.length>100&&!document.body.innerText.includes("can't be read")`,
          ),
        )),
        `and Try again shows it, once it is whole again: ${state}`,
      );
      w.destroy();
    }
  }
  app.exit(0);
};
export const before: WindowTest['before'] = () => {
  fs.cpSync(FROM, MINE, {recursive: true, preserveTimestamps: true});
  process.env['STUDY_PANE_COURSES'] = MINE;
};
