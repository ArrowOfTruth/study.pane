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
  // The key held down, as a keyboard does it: Windows says it's pressed again
  // and again. One program that stays, so that it answers at once
  const held = cp.spawn('pwsh', [
    '-NoProfile',
    '-c',
    '$k=Add-Type -Name H -PassThru -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,int e);\'; while($l=[Console]::In.ReadLine()){ if($l -eq "down"){foreach($v in 17,18,16,0x83){$k::keybd_event($v,0,0,0)}} elseif($l -eq "repeat"){1..8|%{$k::keybd_event(0x83,0,0,0);Start-Sleep -Milliseconds 30}} elseif($l -eq "up"){foreach($v in 0x83,16,18,17){$k::keybd_event($v,0,2,0)}}; [Console]::Out.WriteLine("ok") }',
  ]);
  let done = 0;
  held.stdout.on('data', (d: Buffer) => {
    done += d.toString().split('ok').length - 1;
  });
  let asked = 0;
  const send = (word: string) => {
    asked++;
    held.stdin.write(`${word}\n`);
  };
  const answered = async () => until(() => done >= asked, 20_000);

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

  await js(
    v,
    "(window.turns=0,['play','pause'].forEach(e=>v.addEventListener(e,()=>turns++)),1)",
  );
  /** How often the vid was played or paused while the key was down once. */
  const hold = async (between: () => Promise<unknown>) => {
    await js(v, '(v.currentTime=1,turns=0,1)');
    send('down');
    await until(async () => (await js<number>(v, 'turns')) > 0, 20_000);
    await between();
    send('up');
    await answered();
    await wait(250);
    return js<number>(v, 'turns');
  };
  const often = async (times: number, between: () => Promise<unknown>) => {
    const got: number[] = [];
    for (let n = 0; n < times; n++) {
      got.push(await hold(between));
    }
    return {more: got.filter(x => x > 1).length, of: times};
  };
  const atOnce = await often(5, async () => {
    send('repeat');
    await answered();
  });
  say(
    !atOnce.more,
    'a key that is held, and repeats at once, counts once',
    atOnce,
  );
  const busy = await often(50, async () => {
    send('repeat');
    // the pane is busy: nothing else runs in it, and the presses wait
    const end = Date.now() + 400;
    while (Date.now() < end);
    await answered();
  });
  say(!busy.more, 'held while the pane is busy, it counts once', busy);
  const waits = await often(5, async () => {
    await wait(500); // as long as Windows waits before a key repeats
    send('repeat');
    await answered();
  });
  say(
    !waits.more,
    'held as long as a keyboard waits to repeat, it counts once',
    waits,
  );
  held.kill();
  v.destroy();
  await wait(200);
  say(!globalShortcut.isRegistered(C), 'given back when the vid closes');
  app.exit(0);
};
