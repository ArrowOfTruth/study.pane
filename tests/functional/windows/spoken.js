// What a screen reader is told when something happens that no focus says: that
// a save failed, and nothing when it worked.
import {ipcMain} from 'electron';

// each live region's words, every time they change. "! " before what breaks in
const HEAR = `window.heard=[];new MutationObserver(l=>{for(const x of l){const n=(x.target.closest?x.target:x.target.parentElement)?.closest('[role=alert],[aria-live]');if(n&&n.textContent){const s=(n.matches('[role=alert],[aria-live=assertive]')?'! ':'')+n.textContent.replace(/\\s+/g,' ').trim();if(heard.at(-1)!==s)heard.push(s)}}}).observe(document.body,{subtree:true,childList:true,characterData:true});0`;

export const run = async t => {
  const {say, calm, until, byKind, js, wait} = t;
  const m = await until(() => byKind('main')[0]);
  m.setContentSize(1440, 1000);
  await until(() => js(m, "!!document.querySelector('.row')&&!!notes.ICON"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  await js(m, HEAR);
  const heard = () => js(m, "heard.join(' / ')");
  const forget = () => js(m, 'heard.length=0');

  // a typed note
  const type = words =>
    js(
      m,
      `document.querySelector('.typed').focus();document.execCommand('insertText',false,'${words}')`,
    );
  const line = () => js(m, "document.querySelector('.kept1')?.textContent||''");
  await js(
    m,
    "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19')",
  );
  await until(() => js(m, "!!document.querySelector('.typed')"));
  await calm();
  await forget();
  await type('kept');
  await until(async () => (await line()).startsWith('Saved'));
  say((await heard()) === '', 'a note that is saved is silent', await heard());
  ipcMain.removeHandler('keep');
  ipcMain.handle('keep', () => 'the disk is full');
  await type(' lost');
  await until(async () => /Not saved/.test(await line()));
  await type(' and more');
  await wait(900);
  say(
    (await heard()) === '! Not saved: the disk is full',
    'one that is not breaks in with why, once however long you go on',
    await heard(),
  );
  t.app.exit(0);
};
