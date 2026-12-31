import {globalShortcut} from 'electron';
import cp from 'node:child_process';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Keys} from '../../../apps/shared/rules/keys.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, wait, until, byKind, js, shot, app} = t;
  const C = 'Ctrl+Alt+Shift+F20';
  const K = 'kite.101|vid:madeup01801';
  const press = async () =>
    new Promise(resolve => {
      cp.execFile(
        'pwsh',
        [
          '-NoProfile',
          '-c',
          '$k=Add-Type -Name K -PassThru -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,int e);\'; foreach($v in 17,18,16,0x83){$k::keybd_event($v,0,0,0)}; foreach($v in 0x83,16,18,17){$k::keybd_event($v,0,2,0)}',
        ],
        resolve,
      );
    });
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const k0 = await js<Keys>(m, 'pane.keys()');
  say(
    Object.keys(k0).filter(x => x.startsWith('global.')).length === 12 &&
      Object.entries(k0).every(
        ([a, k]) => !a.startsWith('global.') || !k.length,
      ),
    '12 global hotkeys, all empty at first',
  );
  await js(m, 'pane.settings()');
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js(s, "document.querySelectorAll('button.keyrow').length>30").catch(
      () => 0,
    ),
  );
  await js(s, 'document.querySelector(\'[data-k="line.play"]\').click()');
  await shot(s, 'keys');
  const key = async (o: KeyboardEventInit) => {
    await js(s, 'document.querySelector(\'[data-k="global.play"]\').click()');
    await js(
      s,
      `document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...${JSON.stringify(o)}}))`,
    );
    await wait(300);
  };
  await key({key: 'q'});
  say(
    !sure((await js<Keys>(m, 'pane.keys()'))['global.play']).length &&
      (await js<string>(s, 'said.textContent')).includes('needs Ctrl or Alt'),
    'a plain letter is refused',
  );
  await key({key: 'Escape'});
  await key({key: 'F20', ctrlKey: true, altKey: true, shiftKey: true});
  say(
    sure((await js<Keys>(m, 'pane.keys()'))['global.play'])[0] === C,
    'set in Settings',
  );
  say(!globalShortcut.isRegistered(C), 'not taken while no vid is open');
  say(!(await js<string[]>(s, 'pane.takenKeys()')).length, 'free');
  s.destroy();
  await js(m, `pane.open('${K}')`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () => js(v, '!!info&&v.readyState>2').catch(() => 0));
  say(globalShortcut.isRegistered(C), 'taken once a vid is open');
  say(await js(v, 'v.paused'), 'paused');
  await press();
  say(
    !!(await until(async () => !(await js(v, 'v.paused')), 4000)),
    'the real key, pressed in Windows, plays it',
  );
  await wait(400);
  await press();
  say(!!(await until(async () => js(v, 'v.paused'), 4000)), 'and pauses it');
  v.destroy();
  await wait(200);
  say(!globalShortcut.isRegistered(C), 'given back when the vid closes');
  app.exit(0);
};
