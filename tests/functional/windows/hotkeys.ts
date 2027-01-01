import {globalShortcut, utilityProcess} from 'electron';
import cp from 'node:child_process';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Keys} from '../../../apps/shared/rules/keys.ts';
import type {Said} from '../../../apps/windows/presses.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

/** Whether any program has a key. Taking it for a moment is how to tell. */
const isTaken = (key: string) => {
  const isFree = globalShortcut.register(key, () => {});
  if (isFree) globalShortcut.unregister(key);
  return !isFree;
};

export const run: WindowTest['run'] = async t => {
  const {say, wait, until, byKind, js, shot, app} = t;
  const C = 'Ctrl+Alt+Shift+F20';
  const PLAY = 0x83; // F20, and so on, as Windows has them
  const BACK = 0x82;
  const OTHER = 0x84;
  // what the hotkeys' process says of each press
  const heard: Said[] = [];
  const fork = utilityProcess.fork.bind(utilityProcess);
  utilityProcess.fork = (...o) => {
    const its = fork(...o);
    its.on('message', (m: Said | {got: string[]}) => {
      if ('is' in m) heard.push(m);
    });
    return its;
  };
  const ups = () => heard.flatMap(h => (h.is === 'up' ? [h.ms] : []));
  const count = (is: Said['is']) => heard.filter(h => h.is === is).length;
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
  // and again. One program that stays, so that it answers at once. Each line is
  // what to do, with which key, and for how many ms. It answers with how long it
  // took, and, before each repeat, whether Windows had the key as down (1) or up
  // (0). "take" has Windows give the key to that program
  const held = cp.spawn('pwsh', [
    '-NoProfile',
    '-c',
    '$k=Add-Type -Name H -PassThru -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,int e); [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr w,int id,uint m,uint v); [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int v);\'; while($l=[Console]::In.ReadLine()){ $a,$n,$ms=$l -split " "; $t=0; $s=""; if($a -in "down","press"){foreach($v in 17,18,16,$n){$k::keybd_event($v,0,0,0)}}; if($a -eq "press"){$w=[Diagnostics.Stopwatch]::StartNew();Start-Sleep -Milliseconds $ms;$t=$w.ElapsedMilliseconds} elseif($a -eq "repeat"){1..8|%{$s+=[int]($k::GetAsyncKeyState($n) -lt 0);$k::keybd_event($n,0,0,0);Start-Sleep -Milliseconds 30}} elseif($a -eq "take"){$null=$k::RegisterHotKey(0,1,7,$n)}; if($a -in "up","press"){foreach($v in $n,16,18,17){$k::keybd_event($v,0,2,0)}}; [Console]::Out.WriteLine("ok $t $s") }',
  ]);
  let answers = '';
  held.stdout.on('data', (d: Buffer) => {
    answers += d.toString();
  });
  const wasDown = () => [...answers.matchAll(/ok \d+ ([01]+)\r?\n/g)].at(-1);
  const took = () =>
    [...answers.matchAll(/ok (\d+) ([01]*)\r?\n/g)].map(x => Number(x[1]));
  let asked = 0;
  const send = (word: string, key = PLAY, ms = 0) => {
    asked++;
    held.stdin.write(`${word} ${key} ${ms}\n`);
  };
  const answered = async () => until(() => took().length >= asked, 20_000);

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
  say(!isTaken(C), 'not taken while no vid is open');
  say(!(await js<string[]>(s, 'pane.takenKeys()')).length, 'free');
  s.destroy();
  await js(m, `pane.open('${K}')`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () => js(v, '!!info&&v.readyState>2').catch(() => 0));
  await js(m, 'pane.takenKeys()'); // it waits until the last change is done
  say(
    isTaken(C) && !globalShortcut.isRegistered(C),
    'taken once a vid is open, by the process that knows when it is let go',
  );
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
    await until(() => ups().length === count('down'));
    return js<number>(v, 'turns');
  };
  const often = async (times: number, between: () => Promise<unknown>) => {
    const got: number[] = [];
    // of each hold that counted more than once: what was said, and what Windows
    // said of the key meanwhile
    const wrong: string[] = [];
    heard.length = 0;
    for (let n = 0; n < times; n++) {
      const from = heard.length;
      got.push(await hold(between));
      const its = heard.slice(from);
      if (its.length !== 2) {
        const said = its.map(h => (h.is === 'up' ? `up ${h.ms}` : h.is));
        wrong.push(`${said.join(', ')}; was down: ${wasDown()?.[1]}`);
      }
    }
    return {
      more: got.filter(x => x !== 1).length,
      of: times,
      downs: count('down'),
      again: count('again'),
      ups: ups().length,
      wrong,
    };
  };
  const atOnce = await often(5, async () => {
    send('repeat');
    await answered();
  });
  say(
    !atOnce.more && atOnce.downs === 5 && !atOnce.again && atOnce.ups === 5,
    'a key that is held, and repeats at once, counts once',
    atOnce,
  );
  const beside = await often(10, async () => {
    send('repeat');
    const isDone = () => took().length >= asked;
    while (!isDone()) {
      isTaken('Ctrl+Alt+Shift+F22');
      await wait(5);
    }
  });
  say(
    !beside.more && beside.downs === 10 && beside.ups === 10,
    'held while other programs take hotkeys and give them back, it counts once',
    beside,
  );
  const busy = await often(50, async () => {
    send('repeat');
    // the pane is busy: nothing else runs in it, and the presses wait
    const end = Date.now() + 400;
    while (Date.now() < end);
    await answered();
  });
  say(
    !busy.more && busy.downs === 50 && !busy.again && busy.ups === 50,
    'held while the pane is busy, it counts once',
    busy,
  );
  const waits = await often(5, async () => {
    await wait(500); // as long as Windows waits before a key repeats
    send('repeat');
    await answered();
  });
  say(
    !waits.more && waits.downs === 5 && waits.ups === 5,
    'held as long as a keyboard waits to repeat, it counts once',
    waits,
  );

  // how long each was, also while the pane can hear nothing
  const lengths: Array<{pressed: number; said: number | null}> = [];
  for (const ms of [60, 250, 700, 1500]) {
    heard.length = 0;
    await js(v, '(turns=0,1)');
    send('press', PLAY, ms);
    const end = Date.now() + ms + 200;
    while (Date.now() < end);
    await answered();
    await until(() => ups().length);
    lengths.push({
      pressed: sure(took().at(-1), 'how long it was pressed'),
      said: ups()[0] ?? null,
    });
  }
  say(
    lengths.every(x => x.said !== null && Math.abs(x.said - x.pressed) < 100),
    'it knows how long each was, also while the pane is busy',
    lengths,
  );

  // going back goes on while it's held, and a key of another program is said
  send('take', OTHER);
  await answered();
  await js(
    m,
    "pane.keys().then(k=>pane.setKeys({...k,'global.back':['Ctrl+Alt+Shift+F19'],'global.slower':['Ctrl+Alt+Shift+F21']})).then(()=>1)",
  );
  const taken = await js<string[]>(m, 'pane.takenKeys()');
  say(
    taken.join(',') === 'global.slower',
    'a key that another program has is said, and only that one',
    taken,
  );
  await js(
    v,
    "(window.seeks=0,v.pause(),v.addEventListener('seeking',()=>seeks++),1)",
  );
  heard.length = 0;
  send('down', BACK);
  await answered();
  for (let n = 0; n < 2; n++) send('repeat', BACK);
  await answered();
  send('up', BACK);
  await answered();
  await until(() => ups().length);
  const seeks = await js<number>(v, 'seeks');
  say(
    seeks > 3 &&
      count('down') === 1 &&
      count('again') > 3 &&
      ups().length === 1,
    'going back goes on while its key is held, and is one press',
    {seeks, again: count('again'), ms: ups()},
  );
  heard.length = 0;
  await js(v, '(turns=0,1)');
  send('press', PLAY, 100);
  await answered();
  say(
    !!(await until(async () => js<number>(v, 'turns'))) && count('down') === 1,
    'and the others still work',
  );
  held.kill();
  v.destroy();
  await wait(200);
  say(!isTaken(C), 'given back when the vid closes');
  app.exit(0);
};
