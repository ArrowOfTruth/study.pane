// the layout goes by the shape of the window: small, large, and horizontal,
// with the line between the chapter and the panel
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {MouseInputEvent} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, shot, calm} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  m.setMinimumSize(300, 300);
  const size = async (w: number, h: number) => {
    m.setContentSize(w, h);
    await calm();
  };
  const box = async (q: string) =>
    js<{x: number; y: number; w: number; h: number; b: number; r: number}>(
      m,
      `(r=>({x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,r:r.right}))(document.querySelector('${q}').getBoundingClientRect())`,
    );
  const whole = async () =>
    js<boolean>(m, 'document.documentElement.scrollWidth<=innerWidth');
  const is = async () =>
    js<string>(m, "document.body.dataset.shape+(shape.roomy?', roomy':'')");
  await size(900, 1300);
  let c = await box('main');
  let p = await box('#fit');
  const v = await box('.vids');
  const r = await box('.reading');
  say(
    (await is()) === 'large, roomy' &&
      c.b <= p.y &&
      Math.abs(c.x - p.x) < 6 &&
      p.b <= 1300 &&
      (await whole()),
    'taller than wide: the chapter above, the panel under it',
    {c, p},
  );
  say(
    Math.abs(v.y - r.y) < 2 && v.r <= r.x,
    'with the vids and the reading side by side',
    {v, r},
  );
  await shot(m, 'large');
  say(
    await js<boolean>(
      m,
      "[...document.querySelectorAll('.row.sec .t')].every(e=>e.offsetWidth>60&&e.scrollWidth<=e.clientWidth+1)",
    ),
    'and every title has room',
  );
  for (const k of ['study.guide', 'concept.map', 'course.map', 'cards']) {
    await js(m, `tools.open('${k}')`);
    await calm();
    p = await box('#fit');
    say(
      (await js<boolean>(
        m,
        `it.tab==='${k}'&&!document.body.classList.contains('big')`,
      )) &&
        p.h > 500 &&
        (await whole()),
      `${k} shows under it`,
      p,
    );
    await shot(m, `large.${k}`);
  }
  await js(m, "tools.open('calendar')");
  // the line: by the mouse and by the keys, never too far, and it stays
  const drag = async (y: number) => {
    const l = await box('#split');
    const at = {x: Math.round(l.x + l.w / 2), y: Math.round(l.y + l.h / 2)};
    const s = (o: Pick<MouseInputEvent, 'type' | 'x' | 'y' | 'modifiers'>) =>
      m.webContents.sendInputEvent({button: 'left', clickCount: 1, ...o});
    s({type: 'mouseMove', ...at});
    s({type: 'mouseDown', ...at});
    s({type: 'mouseMove', x: at.x, y, modifiers: ['leftbuttondown']});
    s({type: 'mouseUp', x: at.x, y});
    await calm();
  };
  await drag(800);
  c = await box('main');
  say(Math.abs(c.b - 800) < 14, 'the line can be dragged', c);
  await drag(1290);
  c = await box('main');
  p = await box('#fit');
  say(c.b < 1010 && p.h > 250, 'but the panel never goes away', {c, p});
  await drag(20);
  c = await box('main');
  say(c.h > 290, 'nor does the chapter', c);
  await js(m, "document.getElementById('split').focus()");
  const y0 = (await box('#fit')).y;
  m.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Down'});
  await calm();
  const y1 = (await box('#fit')).y;
  say(
    y1 - y0 > 40 &&
      Number(
        await js<string>(
          m,
          "document.getElementById('split').getAttribute('aria-valuenow')",
        ),
      ) === 29,
    'or moved with the arrow keys',
    [y0, y1],
  );
  await js(m, 'location.reload()');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.row')").catch(() => 0),
  );
  await calm();
  say(Math.abs((await box('#fit')).y - y1) < 2, 'and it stays there');
  await js(m, "localStorage.removeItem('split')");
  // the others
  await size(1280, 800);
  c = await box('main');
  p = await box('#fit');
  say(
    (await is()) === 'horizontal, roomy' &&
      c.r <= p.x &&
      Math.abs(c.b - p.b) < 40 &&
      (await js<boolean>(m, "!document.getElementById('split').offsetWidth")),
    'wider than tall: side by side, with no line',
    {c, p},
  );
  await size(915, 412);
  say(
    (await is()) === 'horizontal' &&
      (await js<boolean>(m, "document.getElementById('fit').hidden")) &&
      (await whole()),
    'a phone on its side: the chapter',
  );
  await js(m, "tools.open('calendar')");
  await calm();
  p = await box('#fit');
  say(
    (await js<boolean>(m, "document.body.classList.contains('big')")) &&
      p.w > 850 &&
      (await whole()),
    'or the panel, never both',
    p,
  );
  await shot(m, 'side');
  await js(m, 'enlarge(false)');
  await size(412, 915);
  say(
    (await is()) === 'small' &&
      (await js<boolean>(
        m,
        "document.getElementById('fit').hidden&&getComputedStyle(document.querySelector('.tabs')).display==='flex'",
      )) &&
      (await whole()),
    'a phone upright: one thing at a time',
  );
  await size(900, 1300);
  say(
    (await is()) === 'large, roomy' &&
      (await js<boolean>(m, "!document.getElementById('fit').hidden")),
    'and back',
  );
  t.app.exit(0);
};
