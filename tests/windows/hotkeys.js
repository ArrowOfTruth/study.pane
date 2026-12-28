module.exports = async t => {
  const {say, wait, until, byKind, js, shot, app} = t;
  const {globalShortcut} = require('electron');
  const cp = require('child_process');
  const fs = require('fs');
  const path = require('path');
  const C = 'Ctrl+Alt+Shift+F20';
  const K = 'kite.101|vid:madeup01801';
  const press = () =>
    new Promise(r =>
      cp.execFile(
        'pwsh',
        [
          '-NoProfile',
          '-c',
          '$k=Add-Type -Name K -PassThru -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,int e);\'; foreach($v in 17,18,16,0x83){$k::keybd_event($v,0,0,0)}; foreach($v in 0x83,16,18,17){$k::keybd_event($v,0,2,0)}',
        ],
        r,
      ),
    );
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const k0 = await js(m, 'pane.keys()');
  say(
    Object.keys(k0).filter(x => x.startsWith('global.')).length === 12 &&
      Object.entries(k0).every(
        ([a, k]) => !a.startsWith('global.') || !k.length,
      ),
    '12 global hotkeys, all empty at first',
  );
  await js(m, 'pane.settings()');
  const s = await until(() => byKind('settings')[0]);
  await until(() =>
    js(s, "document.querySelectorAll('button.keyrow').length>30").catch(
      () => 0,
    ),
  );
  await js(s, 'document.querySelector(\'[data-k="line.play"]\').click()');
  await shot(s, 'keys');
  const key = async o => {
    await js(s, 'document.querySelector(\'[data-k="global.play"]\').click()');
    await js(
      s,
      `document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...${JSON.stringify(o)}}))`,
    );
    await wait(300);
  };
  await key({key: 'q'});
  say(
    !(await js(m, 'pane.keys()'))['global.play'].length &&
      /needs Ctrl or Alt/.test(await js(s, 'said.textContent')),
    'a plain letter is refused',
  );
  await key({key: 'Escape'});
  await key({key: 'F20', ctrlKey: true, altKey: true, shiftKey: true});
  say((await js(m, 'pane.keys()'))['global.play'][0] === C, 'set in Settings');
  say(!globalShortcut.isRegistered(C), 'not taken while no vid is open');
  say(!(await js(s, 'taken')).length, 'free');
  s.destroy();
  await js(m, `pane.open('${K}')`);
  const v = await until(() => byKind('vid')[0]);
  await until(() => js(v, '!!info&&v.readyState>2').catch(() => 0));
  say(globalShortcut.isRegistered(C), 'taken once a vid is open');
  say(await js(v, 'v.paused'), 'paused');
  await press();
  say(
    !!(await until(async () => !(await js(v, 'v.paused')), 4000)),
    'the real key, pressed in Windows, plays it',
  );
  await wait(400);
  await press();
  say(!!(await until(() => js(v, 'v.paused'), 4000)), 'and pauses it');
  v.destroy();
  await wait(200);
  say(!globalShortcut.isRegistered(C), 'given back when the vid closes');
  app.exit(0);
};
