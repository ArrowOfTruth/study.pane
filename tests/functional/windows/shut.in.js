// What's in a course's folder can come from anyone: a study guide is only ever
// read.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const FROM = process.env.STUDY_PANE_COURSES;
const MINE = path.join(process.env.STUDY_PANE_LOCAL, 'courses');
const K = path.join(MINE, 'kite.101');
const GUIDE = path.join(
  K,
  'product/study.guides/lec/ch.18/kite.101.ch.18.study.guide.html',
);
const HIT = "(window.top.hit=(window.top.hit||[]),window.top.hit.push('$'))";
const does = name => HIT.replace('$', name);

export const run = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  // the study guide beside its chapter
  m.webContents.sendInputEvent({type: 'keyDown', keyCode: 'SS'});
  await until(() => js(m, "!!document.querySelector('#fit iframe')"));
  await calm();
  const inside = s =>
    js(
      m,
      `(()=>{const d=document.querySelector('#fit iframe').contentDocument;return ${s}})()`,
    );
  say(
    (await inside("d.querySelectorAll('nav button').length")) > 3 &&
      /probe/.test(await inside('d.body.textContent')),
    'the study guide is there, with what was put in it',
  );
  // what a guide has goes on working
  const at = () => inside('d.scrollingElement.scrollTop');
  const was = await at();
  await inside("[...d.querySelectorAll('nav button')].at(-1).click()");
  await calm();
  say((await at()) > was, 'its topic buttons go there', await at());
  say(
    await inside(
      "(()=>{const x=d.querySelector('details');x.open=false;x.querySelector('summary').click();return x.open})()",
    ),
    'and an answer opens',
  );
  // and it's only read: nothing in its frame runs
  await inside("d.querySelector('.probe a').click()");
  await calm();
  await js(
    m,
    "addEventListener('message',e=>(window.hit||=[]).push(e.data));document.querySelector('#fit iframe').contentDocument.querySelector('.probe a.on').click()",
  );
  await calm();
  say(
    !(await js(m, 'window.hit')),
    'no script runs in its frame',
    await js(m, 'window.hit'),
  );
  t.app.exit(0);
};
export const before = () => {
  fs.cpSync(FROM, MINE, {
    recursive: true,
    preserveTimestamps: true,
    filter: f => !/\.(mkv|mp4)$/.test(f), // the vids are large
  });
  process.env.STUDY_PANE_COURSES = MINE;
  fs.writeFileSync(
    path.join(K, 'on.html'),
    "<!doctype html><title>on</title><script>top.postMessage('on','*')</script>",
  );
  const html = fs.readFileSync(GUIDE, 'utf8');
  fs.writeFileSync(
    GUIDE,
    html.replace(
      '</main>',
      `<div class="probe">probe
<script>${does('script')}</script>
<SCRIPT>${does('capitals')}</SCRIPT>
<img src="data:," onerror="${does('picture')}">
<details open ontoggle="${does('toggle')}"><summary>x</summary></details>
<a href="javascript:${does('link')};void 0">x</a>
<a class="on" href="${pathToFileURL(path.join(K, 'on.html'))}">x</a>
</div></main>`,
    ),
  );
};
export const refused = /Content Security Policy|sandboxed/;
