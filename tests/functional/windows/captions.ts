// a vid's captions, how large they are, and its transcript
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {KeyboardInputEvent} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const C = 'kite.101';
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const V = await js<Shown>(m, 'pane.view(false)');
  const its = sure(
    V.courses
      .find(c => c.code === C)
      ?.groups.flatMap(g => g.units)
      .find(u => u.scope === 'ch.18'),
  ).items.filter(i => i.type === 'vid');
  say(
    its.every(i => !('words' in i)),
    'the pages get no path of the transcript',
  );
  await js(m, "localStorage.setItem('answers','closed')");
  await js(
    m,
    `pane.open(${JSON.stringify(`${C}|${sure(its.find(i => /part 1/i.test(i.title))).id}`)})`,
  );
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(
    async () => js<boolean>(v, "document.querySelector('video').readyState>2"),
    20_000,
  );
  const K = async (
    k: string,
    mod?: NonNullable<KeyboardInputEvent['modifiers']>,
  ) => {
    for (const type of ['keyDown', 'keyUp'] as const) {
      v.webContents.sendInputEvent({type, keyCode: k, modifiers: mod ?? []});
    }
    await calm();
  };
  const at = async (s: number) => {
    await js(
      v,
      `new Promise(d=>{const v=document.querySelector('video');v.pause();v.addEventListener('seeked',()=>setTimeout(d,60),{once:true});v.currentTime=${s}})`,
    );
    await calm();
  };
  const see = async () =>
    js<{
      text: string;
      on: boolean;
      size: number;
      lines: number;
      color: string;
      edge: string;
      wide: number;
      bg: string;
      inside: boolean;
      pick: string;
    }>(
      v,
      "(()=>{const p=document.getElementById('said'),s=p.firstElementChild,r=s.getBoundingClientRect(),v=document.querySelector('video').getBoundingClientRect(),c=getComputedStyle(s);return {text:s.textContent,on:!p.hidden&&p.checkVisibility(),size:parseFloat(getComputedStyle(p).fontSize),lines:Math.round(r.height/(parseFloat(getComputedStyle(p).fontSize)*1.25)),color:c.color,edge:c.webkitTextStrokeColor,wide:parseFloat(c.webkitTextStrokeWidth),bg:c.backgroundColor,inside:!r.width||r.left>=v.left&&r.right<=v.right&&r.bottom<=v.bottom&&r.top>v.top+v.height/2,pick:document.getElementById('captions').value}})()",
    );
  await at(3);
  const a = await see();
  say(
    a.on &&
      a.pick === 'medium' &&
      a.text.startsWith('Welcome back, everyone. Today') &&
      a.text.length <= 80,
    'they show without being asked, two lines at most',
    a,
  );
  say(a.lines <= 2 && a.inside, 'at the bottom of the picture');
  say(
    a.color === 'rgb(255, 255, 255)' &&
      a.edge === 'rgb(0, 0, 0)' &&
      a.wide > 1 &&
      a.bg === 'rgba(0, 0, 0, 0)',
    'white with a black edge, and no bar behind',
    a,
  );
  await shot(v, 'captions');
  await at(7);
  const b = await see();
  say(
    b.on && b.text && b.text !== a.text,
    'the next one comes when it is said',
    b.text,
  );
  await at(18.6);
  say(
    (await see()).text === '',
    'and nothing while nothing is said',
    await see(),
  );
  await at(3);
  await K('-');
  const s = await see();
  await K('=');
  await K('+', ['shift']);
  await K('+', ['shift']);
  const l = await see();
  await K('+', ['shift']);
  say(
    s.pick === 'small' &&
      s.size < a.size &&
      l.pick === 'largest' &&
      l.size > 1.6 * a.size &&
      (await see()).pick === 'largest' &&
      l.inside,
    '- and + make them smaller and larger',
    [s.size, a.size, l.size],
  );
  await shot(v, 'captions.largest');
  await K('VC');
  const o = await see();
  await K('VC');
  say(
    !o.on && o.pick === '' && (await see()).pick === 'largest',
    'VC turns them off, and on again as large as they were',
  );
  await js(
    v,
    "(()=>{const s=document.getElementById('captions');s.value='';s.onchange()})()",
  );
  say(!(await see()).on, 'so does the list, with Captions off');
  await K('+', ['shift']);
  say((await see()).pick === 'small', 'and larger than off is small');
  await js(
    v,
    "(()=>{const s=document.getElementById('captions');s.value='large';s.onchange()})()",
  );
  v.setContentSize(700, 860);
  await calm();
  const n = await see();
  say(n.inside && n.on, 'in a narrow window they stay on the picture', n);
  await shot(v, 'captions.narrow');
  v.setContentSize(1280, 860);
  await calm();
  // the transcript
  const T = async () =>
    js<{
      on: boolean;
      parts: number;
      shown: number;
      now?: string | undefined;
      seen: boolean;
      many: string;
      hits: number;
      pressed: string;
    }>(
      v,
      "(()=>{const w=document.getElementById('words'),l=w.querySelector('.list1'),n=l.querySelector('.now'),r=n?.getBoundingClientRect(),b=l.getBoundingClientRect();return {on:!w.hidden,parts:l.children.length,shown:[...l.children].filter(x=>!x.hidden).length,now:n?.textContent,seen:!!r&&r.top>=b.top&&r.bottom<=b.bottom,many:w.querySelector('.many').textContent,hits:l.querySelectorAll('.hit1').length,pressed:document.getElementById('transcript').getAttribute('aria-pressed')}})()",
    );
  say(!(await T()).on, 'the transcript waits until you ask');
  await K('VT');
  const w = await T();
  say(
    w.on &&
      w.parts > 3 &&
      w.now === (await see()).text &&
      w.seen &&
      w.pressed === 'true',
    'VT shows it beside the vid, with what is being said marked',
    w,
  );
  await shot(v, 'transcript');
  say(
    await js<boolean>(
      v,
      "(()=>{const a=document.querySelector('video').getBoundingClientRect(),b=document.getElementById('words').getBoundingClientRect();return a.width>300&&a.right<=b.left+1&&b.right<=innerWidth})()",
    ),
    'the vid makes room for it',
  );
  await at(1200);
  const f = await T();
  say(
    f.seen && f.now === (await see()).text,
    'it goes along with the vid',
    f.now,
  );
  await js(v, "document.querySelectorAll('.said1 p span')[2].click()");
  await until(async () =>
    js<boolean>(v, "!document.querySelector('video').seeking"),
  );
  await calm();
  say(
    await js<boolean>(
      v,
      "(()=>{const [a]=said.all[2];return Math.abs(document.querySelector('video').currentTime-a)<0.3})()",
    ),
    'a click on a line goes to it',
  );
  await js(v, "document.querySelectorAll('.said1 button')[1].click()");
  await calm();
  say(
    await js<boolean>(
      v,
      "Math.abs(document.querySelector('video').currentTime-said.all.filter(x=>x[3])[1][0])<0.3",
    ),
    'and on a time',
  );
  // a hidden window has no keyboard: this one says it has, so the pane knows
  // that you type
  const d = v.webContents.debugger;
  if (!d.isAttached()) d.attach();
  await d.sendCommand('Emulation.setFocusEmulationEnabled', {enabled: true});
  const box = await js<{x: number; y: number}>(
    v,
    "(()=>{const r=document.querySelector('#words input').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()",
  );
  for (const type of ['mouseDown', 'mouseUp'] as const) {
    v.webContents.sendInputEvent({type, ...box, button: 'left', clickCount: 1});
  }
  await calm();
  say(
    await js<boolean>(
      v,
      "document.activeElement===document.querySelector('#words input')",
    ),
    'a click in the search stays there, to type',
  );
  for (const c of 'BRIDLE x') {
    for (const type of ['keyDown', 'char', 'keyUp'] as const) {
      v.webContents.sendInputEvent({type, keyCode: c});
    }
    await t.wait(40);
  }
  await calm();
  say(
    (await T()).many === 'Not said' && (await see()).on,
    'what you type there is no key',
    await T(),
  );
  await js(
    v,
    "(()=>{const i=document.querySelector('#words input');i.value='bridle';i.oninput()})()",
  );
  const q = await T();
  say(
    q.hits > 3 && q.many === `${q.hits} lines` && q.shown <= q.parts,
    'the search finds what is said',
    q,
  );
  await shot(v, 'transcript.search');
  await K('Escape');
  say(
    !!(await until(async () => (await T()).hits === 0, 3000)),
    'Esc clears it',
    await T(),
  );
  await K('Escape');
  await K('VT');
  say(!(await T()).on, 'and VT puts it away');
  // one without a transcript
  const data1 = new Set(
    sure(V.courses.find(c => c.code === C))
      .groups.flatMap(g => g.units)
      .flatMap(u => u.items)
      .filter(i => i.type === 'vidwksht')
      .map(i => ('of' in i ? i.of : undefined)),
  );
  const other = sure(V.courses.find(c => c.code === C))
    .groups.flatMap(g => g.units)
    .flatMap(u => u.items)
    .find(
      i =>
        i.type === 'vid' &&
        i.file &&
        !/part \d/i.test(i.title) &&
        !data1.has(i.id),
    );
  if (other) {
    await js(m, `pane.open(${JSON.stringify(`${C}|${other.id}`)})`);
    const z = sure(
      await until(() => byKind('vid').find(x => x !== v)),
      'the vid window',
    );
    await until(
      async () => js(z, "document.querySelector('video').readyState>0"),
      20_000,
    );
    say(
      await js(
        z,
        "document.getElementById('captions').hidden&&document.getElementById('transcript').hidden",
      ),
      'a vid without a transcript has no button for it',
    );
  }
  t.app.exit(0);
};
