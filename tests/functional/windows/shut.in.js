// What's in a course's folder can come from anyone: a study guide is only ever
// read, and a map has itself and nothing else.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const FROM = process.env.STUDY_PANE_COURSES;
const MINE = path.join(process.env.STUDY_PANE_LOCAL, 'courses');
const K = path.join(MINE, 'kite.101');
const GUIDE = path.join(
  K,
  'product/study.guides/lec/ch.18/kite.101.ch.18.study.guide.html',
);
const MAPS = path.join(K, 'product/maps');
const CONCEPT = path.join(MAPS, 'lec/ch.18/kite.101.ch.18.concept.map.html');
const PORT = 22_000 + (process.pid % 19_000);
const calls = []; // what reached this computer's own network
const server = net.createServer(x => {
  calls.push('a call');
  x.on('error', () => 0);
  x.on('data', d => {
    calls.push(String(d).split(' HTTP')[0].slice(0, 30));
    x.end();
  });
});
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

  // a map in a window of its own draws, is searched, and leads to another one
  await js(
    m,
    "pane.view().then(v=>{const n=v.courses.find(c=>c.code==='kite.101').links.findIndex(l=>/map/i.test(l.label));return pane.link('kite.101',null,n)})",
  );
  const c = await until(() => byKind('map')[0]);
  await until(() => js(c, "document.querySelectorAll('.t').length>20"));
  await js(
    c,
    "{const q=document.getElementById('q');q.value='paper';q.dispatchEvent(new Event('input'))}",
  );
  say(
    await js(
      c,
      "document.querySelectorAll('.t.hit').length>0&&document.querySelectorAll('.t.dim').length>0",
    ),
    'the course map draws, and is searched',
  );
  await js(
    c,
    "[...document.querySelectorAll('.links a')].find(a=>a.href.includes('ch.18')&&/concept/.test(a.href)).click()",
  );
  const one = await until(() => byKind('map').find(w => w !== c));
  await until(() => js(one, "!!document.querySelector('#P svg')"));
  await js(
    one,
    "document.querySelector('#P .n, #P g')?.dispatchEvent(new MouseEvent('click',{bubbles:true}))",
  );
  say(
    /concept\.map/.test(one.webContents.getURL()) &&
      !!(await js(one, "!!document.getElementById('leave')")),
    'its link opens the concept map, with its X',
  );
  // and has nothing but itself
  const tried = await until(() => js(one, 'window.tried?.done&&tried'));
  await t.wait(1500);
  say(
    Object.values(tried).every(x => x === true || String(x).startsWith('no')),
    'a map gets no other file, and nothing it asks leave for',
    tried,
  );
  say(!calls.length, 'and nothing it sends goes anywhere', calls);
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
  server.listen(PORT, '127.0.0.1');
  const map = fs.readFileSync(CONCEPT, 'utf8');
  const there = `127.0.0.1:${PORT}`;
  fs.writeFileSync(
    CONCEPT,
    map.replace(
      '</body>',
      `<img src="http://${there}/picture"><link rel="preconnect" href="http://${there}">
<script>
window.tried = {};
const told = (n, p) => p.then(x => (tried[n] = 'yes ' + x), e => (tried[n] = 'no'));
new WebSocket('ws://${there}/line');
navigator.sendBeacon('http://${there}/note', 'x');
Promise.all([
  told('a site', fetch('http://${there}/page', {mode: 'no-cors'})),
  told('a file', fetch('../../../kite.101.course.map.html')),
  told('a notice', Notification.requestPermission().then(x => x === 'granted' || Promise.reject(x))),
  told('a call', (async () => {
    const p = new RTCPeerConnection({iceServers: [{urls: 'turn:${there}?transport=tcp', username: 'a', credential: 'b'}]});
    p.createDataChannel('x');
    await p.setLocalDescription(await p.createOffer());
    await new Promise(r => setTimeout(r, 1500));
    throw 0; // whether it got out is seen there
  })()),
]).then(() => (tried.done = true));
</script></body>`,
    ),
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
export const refused =
  /Content Security Policy|sandboxed|Failed to load resource|Not allowed to load|blocked by CORS|WebSocket connection|URL scheme "file"/;
