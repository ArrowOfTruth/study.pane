// What's in a course's folder can come from anyone: a study guide is only ever
// read, and a map has itself and nothing else. And no page may do what it asks
// leave for, or opens the browser: only you do, with a link that you press.
import {shell} from 'electron';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import type {BrowserWindow} from 'electron';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const FROM = sure(process.env['STUDY_PANE_COURSES']);
const MINE = path.join(sure(process.env['STUDY_PANE_LOCAL']), 'courses');
const K = path.join(MINE, 'kite.101');
const GUIDE = path.join(
  K,
  'product/study.guides/lec/ch.18/kite.101.ch.18.study.guide.html',
);
const MAPS = path.join(K, 'product/maps');
const CONCEPT = path.join(MAPS, 'lec/ch.18/kite.101.ch.18.concept.map.html');
const HANDOUT = path.join(
  K,
  'source/wkshts/lec/exam.01/professor/kite.101.exam.01.professor.handout.pdf',
);
/** A PDF of one page that's a link all over. */
const linked = (to: string) =>
  `%PDF-1.7
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Annots[4 0 R]>>endobj
4 0 obj<</Type/Annot/Subtype/Link/Rect[0 0 600 800]/A<</S/URI/URI(${to})>>>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
const web: string[] = [];
// oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
shell.openExternal = async u => {
  web.push(u);
};
const PORT = 22_000 + (process.pid % 19_000);
const calls: string[] = []; // what reached this computer's own network
const server = net.createServer(x => {
  calls.push('a call');
  x.on('error', () => {});
  x.on('data', d => {
    calls.push(sure(String(d).split(' HTTP')[0]).slice(0, 30));
    x.end();
  });
});
const HIT = "(window.top.hit=(window.top.hit||[]),window.top.hit.push('$'))";
const does = (name: string) => HIT.replace('$', name);

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  // the study guide beside its chapter
  m.webContents.sendInputEvent({type: 'keyDown', keyCode: 'SS'});
  await until(async () => js(m, "!!document.querySelector('#fit iframe')"));
  await calm();
  const inside = async <T = unknown>(s: string) =>
    js<T>(
      m,
      `(()=>{const d=document.querySelector('#fit iframe').contentDocument;return ${s}})()`,
    );
  say(
    (await inside<number>("d.querySelectorAll('nav button').length")) > 3 &&
      (await inside<string>('d.body.textContent')).includes('probe'),
    'the study guide is there, with what was put in it',
  );
  // what a guide has goes on working
  const at = async () => inside<number>('d.scrollingElement.scrollTop');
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
  const c = sure(await until(() => byKind('map')[0]), 'the course map');
  await until(async () => js(c, "document.querySelectorAll('.t').length>20"));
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
  const one = sure(
    await until(() => byKind('map').find(w => w !== c)),
    'the concept map',
  );
  await until(async () => js(one, "!!document.querySelector('#P svg')"));
  await js(
    one,
    "document.querySelector('#P .n, #P g')?.dispatchEvent(new MouseEvent('click',{bubbles:true}))",
  );
  say(
    one.webContents.getURL().includes('concept.map') &&
      !!(await js(one, "!!document.getElementById('leave')")),
    'its link opens the concept map, with its X',
  );
  // and has nothing but itself
  const tried = sure(
    await until(async () =>
      js<Record<string, unknown> | false>(one, 'window.tried?.done&&tried'),
    ),
    'what the map tried',
  );
  await t.wait(1500);
  say(
    Object.values(tried).every(x => x === true || String(x).startsWith('no')),
    'a map gets no other file, and nothing it asks leave for',
    tried,
  );
  say(!calls.length, 'and nothing it sends goes anywhere', calls);

  // the browser: not for a page, only for the link you press
  const press = async (w: BrowserWindow, x: number, y: number) => {
    const d = w.webContents.debugger;
    if (!d.isAttached()) d.attach('1.3');
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await d.sendCommand('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: type === 'mouseMoved' ? 'none' : 'left',
        clickCount: 1,
      });
      await t.wait(50);
    }
    await t.wait(300);
  };
  for (const [w, name] of [
    [m, 'the main screen'],
    [c, 'a map'],
  ] as const) {
    await js(
      w,
      "for(const n of ['one','two']){const a=document.createElement('a');a.href='https://example.org/'+n;a.textContent=n;a.id=n;a.style.cssText='position:fixed;z-index:999;width:90px;height:40px;top:200px;left:'+(n==='one'?200:400)+'px';document.body.append(a)};one.click();window.open(two.href);location=two.href;1",
    );
    await t.wait(500);
    say(!web.length, `${name} opens no page of the web by itself`, web);
    await press(w, 600, 220);
    await js(w, 'two.click()');
    await t.wait(300);
    say(!web.length, 'also not when you press something else', web);
    await press(w, 220, 220);
    say(
      web.splice(0).join(',') === 'https://example.org/one',
      'the link you press opens, once',
      web,
    );
    await js(w, 'one.remove();two.remove()');
  }
  await js(
    m,
    "pane.view().then(v=>{const g=v.courses.find(c=>c.code==='kite.101').groups.find(g=>g.id==='lec/exam.01');return pane.link('kite.101',g.id,g.links.findIndex(l=>/handout/i.test(l.label)))})",
  );
  const pdf = sure(await until(() => byKind('pages')[0]), 'the PDF');
  await calm();
  const [x, y] = pdf.getContentSize();
  await press(pdf, sure(x) / 2, sure(y) / 2);
  say(
    web.splice(0).join(',') === 'https://example.org/pdf',
    "and so does a PDF's",
    web,
  );

  // what a page asks leave for
  const asks =
    "Promise.all([Notification.requestPermission(),new Promise(y=>navigator.geolocation.getCurrentPosition(()=>y('granted'),()=>y('denied'))),navigator.permissions.query({name:'clipboard-read'}).then(p=>p.state)])";
  for (const w of [m, pdf]) {
    const said = await js<string[]>(w, asks);
    say(
      said.every(s => s === 'denied'),
      'a page of the pane gets nothing it asks leave for',
      said,
    );
  }
  const viewer = sure(
    pdf.webContents.mainFrame.framesInSubtree.find(f =>
      f.url.startsWith('chrome-extension:'),
    ),
    'the PDF viewer',
  );
  const present = async () =>
    viewer.executeJavaScript(
      "document.querySelector('pdf-viewer').shadowRoot.querySelector('#toolbar').dispatchEvent(new CustomEvent('present-click'))",
      true,
    );
  // how high the viewer was at each change, for when a step below fails
  await viewer.executeJavaScript(
    "window.heights=[innerHeight];addEventListener('resize',()=>{heights.push(innerHeight)});1",
  );
  await present();
  // what's at the top of the viewer, where its bar is
  const top = async () =>
    viewer.executeJavaScript(
      "!!document.querySelector('pdf-viewer').shadowRoot.elementFromPoint(innerWidth/2,20)?.closest('#scroller')",
    );
  say(
    !!(await until(() => pdf.isFullScreen())) && !!(await until(top)),
    'and a PDF still fills the screen',
  );
  // lifted out of its page, the PDF can fail to load as it's put back
  say(
    !(await js(pdf, '!!document.fullscreenElement')) &&
      (await js(
        pdf,
        "getComputedStyle(document.querySelector('.pull')).display",
      )) === 'none',
    "by the window, so it stays in its page, and without the pane's tab",
  );
  const esc = () => {
    pdf.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Escape'});
  };
  // out of full screen, with the viewer's bar over the pages again
  const isBack = async () =>
    !!(await until(() => !pdf.isFullScreen())) &&
    !!(await until(async () => !(await top()))) &&
    (await viewer.executeJavaScript(
      "(()=>{const v=document.querySelector('pdf-viewer');return v.loadState_==='success'&&!v.shadowRoot.querySelector('#error-dialog')})()",
    ));
  const sizes = async () =>
    viewer.executeJavaScript(
      "heights.splice(0).join(' ')+' of a screen of '+screen.height",
    );
  esc();
  say(
    await isBack(),
    'and Esc leaves it, with the PDF still there',
    await sizes(),
  );
  // on a slow computer Esc can come before the page has its new size
  let isOut = false;
  pdf.once('enter-full-screen', esc);
  pdf.once('leave-full-screen', () => {
    isOut = true;
  });
  await present();
  await until(() => isOut && !pdf.presents);
  say(
    await isBack(),
    'also when Esc comes before the PDF is that large',
    await sizes(),
  );
  // with Windows' scaling, a page can be a dot lower than its screen
  await viewer.executeJavaScript(
    "(h=>{Object.defineProperty(screen,'height',{configurable:true,get:()=>h})})(screen.height+2)",
  );
  await present();
  await until(async () => pdf.isFullScreen() && (await top()));
  await calm();
  esc();
  say(
    await isBack(),
    "and when it's never quite as high as the screen",
    await sizes(),
  );
  await viewer.executeJavaScript('delete screen.height;1');
  // and Present again, the moment that the pages are back. The window is slow
  // here, as on a busy computer, so it's never waiting for that press already
  const {webContents} = pdf;
  const bar = webContents.removeInsertedCSS.bind(webContents);
  webContents.removeInsertedCSS = async key => {
    await until(async () => viewer.executeJavaScript('!!window.isAgain'));
    webContents.removeInsertedCSS = bar;
    return bar(key);
  };
  await viewer.executeJavaScript(
    `(()=>{const r=document.querySelector('pdf-viewer').shadowRoot,p=r.querySelector('#scroller');const f=()=>{if(document.fullscreenElement)return;p.removeEventListener('fullscreenchange',f);setTimeout(()=>{r.querySelector('#toolbar').dispatchEvent(new CustomEvent('present-click'));window.isAgain=true})};p.addEventListener('fullscreenchange',f)})()`,
  );
  await present();
  await until(async () => pdf.isFullScreen() && (await top()));
  esc();
  await until(async () => viewer.executeJavaScript('!!window.isAgain'));
  await until(() => pdf.presents && pdf.isFullScreen());
  await calm();
  say(
    pdf.isFullScreen() && (await top()),
    'Present again right after Esc fills the screen again',
    await sizes(),
  );
  esc();
  say(await isBack(), 'and Esc leaves that too', await sizes());
  t.app.exit(0);
};
export const before: WindowTest['before'] = () => {
  fs.cpSync(FROM, MINE, {
    recursive: true,
    preserveTimestamps: true,
    filter: f => !/\.(mkv|mp4)$/.test(f), // the vids are large
  });
  process.env['STUDY_PANE_COURSES'] = MINE;
  fs.writeFileSync(
    path.join(K, 'on.html'),
    "<!doctype html><title>on</title><script>top.postMessage('on','*')</script>",
  );
  fs.mkdirSync(path.dirname(HANDOUT), {recursive: true});
  fs.writeFileSync(HANDOUT, linked('https://example.org/pdf'));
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
<a class="on" href="${pathToFileURL(path.join(K, 'on.html')).href}">x</a>
</div></main>`,
    ),
  );
};
export const refused: WindowTest['refused'] =
  /Content Security Policy|sandboxed|Failed to load resource|Not allowed to load|blocked by CORS|WebSocket connection|URL scheme "file"/;
