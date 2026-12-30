// The maps for a screen reader and the keyboard alone. The concept map: what
// leads to each box, which one is picked, where you are, and a table's rows.
// The course map: which chapter you're on, and what a search found.
import {ipcMain} from 'electron';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WholeMap} from '../../../apps/shared/rules/chart.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const box = (t: string) => ({t, sl: [], x: 0, y: 0, facts: []});
// one with every kind of arrow: two that lead on, one that holds back, and one
// back to where it came from
const SMALL: WholeMap = {
  panels: [
    {
      type: 'panel',
      title: 'How it stays up',
      topics: '1',
      boxes: [box('Wind'), box('Flyer'), box('Lift')],
      arrows: [
        {a: 0, b: 2, l: 'pushes', facts: []},
        {a: 1, b: 2, facts: []},
        {a: 2, b: 0, l: 'too much', inh: true, facts: []},
        {a: 1, b: 1, l: 'goes on', facts: []},
      ],
    },
  ],
  facts: {},
};

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setContentSize(1440, 1000);
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  await js(m, "tools.open('concept.map')");
  await until(async () =>
    js(m, "!!document.querySelector('.stage2 [data-n]')"),
  );
  const part = async (n: number) => {
    await js(
      m,
      `(s=>{s.value='${n}';s.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('[data-k=panel]'))`,
    );
    await calm();
  };
  /** What's said of a box, one piece after the other. */
  const name = async (n: number) =>
    js<string>(
      m,
      `[...document.querySelector('.stage2 .box[data-n="${n}"]').children].map(x=>x.textContent).join(' | ')`,
    );
  /** The boxes or rows that this is said to be true of. */
  const which = async (what: string) =>
    js<string>(
      m,
      `[...document.querySelectorAll('.stage2 [${what}=true]')].map(e=>e.closest('[data-n]').dataset.n).join()`,
    );
  const press = async (k: string) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    if (k === 'Return') {
      m.webContents.sendInputEvent({type: 'char', keyCode: '\r'});
    }
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };

  await part(5);
  say(
    (await name(0)) === 'Flyer | leads the rest' &&
      (await name(1)) === 'makes | Lift | what comes of it | From Flyer' &&
      (await name(4)) === 'then | Bridle | a small part | From Paper skin',
    'a box says what leads to it, and the first one nothing',
    [await name(0), await name(1), await name(4)],
  );
  const lit = await js<string>(
    m,
    "[...document.querySelectorAll('.stage2 .box.on')].map(e=>e.dataset.n).join()",
  );
  say(
    !!lit && (await which('aria-current')) === lit,
    'where your section fits is said, not only yellow',
    [lit, await which('aria-current')],
  );
  await js(m, "document.querySelector('[data-k=box1]').focus()");
  await press('Return');
  say(
    (await which('aria-pressed')) === '1',
    'and which one is picked',
    await which('aria-pressed'),
  );
  await press('Tab');
  await press('Space');
  const next = await js<string>(m, 'document.activeElement.dataset.n');
  say(
    next !== '1' && (await which('aria-pressed')) === next,
    'then the next one, and no longer the first',
    [next, await which('aria-pressed')],
  );
  const reads = async () =>
    js<string>(m, "document.querySelector('.detail h3')?.textContent||''");
  say(
    await js<boolean>(
      m,
      "document.querySelector('.detail').getAttribute('aria-live')==='polite'",
    ),
    'what the book says about it is read out',
  );

  await part(0);
  const rows = async () =>
    js<string[]>(
      m,
      "[...document.querySelectorAll('.stage2 tbody button')].map(b=>b.textContent)",
    );
  say(
    (await rows()).join(',') === 'Flyer,Paper skin' &&
      (await js<number>(
        m,
        "document.querySelectorAll('.stage2 tbody [tabindex]').length",
      )) === 0,
    "each row of a table has a button, its first word, and is still a table's row",
    await rows(),
  );
  await js(m, "document.querySelector('.stage2 tbody button')?.focus()");
  for (const [k, n, what] of [
    ['Space', '0', 'Flyer'],
    ['Tab', '0', 'Flyer'],
    ['Return', '1', 'Paper skin'],
  ] as const) {
    await press(k);
    say(
      (await which('aria-pressed')) === n && (await reads()) === what,
      `${k} in the table: ${what} is picked`,
      [await which('aria-pressed'), await reads()],
    );
  }
  say(
    await js<boolean>(
      m,
      "(r=>r.matches('.picked')&&getComputedStyle(document.activeElement).outlineStyle==='none')(document.activeElement.closest('tr'))",
    ),
    'the edge is around the whole row, as it was',
  );
  await js(m, "document.querySelectorAll('.stage2 tbody td')[2].click()");
  say((await reads()) === 'Flyer', 'the mouse picks a row anywhere in it');

  ipcMain.removeHandler('map');
  ipcMain.handle('map', () => SMALL);
  await js(m, "concept.forget();tools.open('calendar')");
  await js(m, "tools.open('concept.map')");
  await until(async () =>
    js(m, "document.querySelector('.stage2')?.ariaLabel==='How it stays up'"),
  );
  await calm();
  const all = [await name(0), await name(1), await name(2)];
  say(
    all.join(' / ') ===
      'Wind | Held back: too much | Held back by Lift / goes on | Flyer | From itself / pushes | Lift | From Wind, Flyer',
    'from more than one, what holds it back, and one that leads to itself',
    all,
  );

  // the course map
  await js(m, "tools.open('course.map')");
  await until(async () => js(m, "!!document.querySelector('.chap.on')"));
  await calm();
  say(
    await js<boolean>(
      m,
      "(all=>all.length===1&&all[0].closest('.chap').matches('.on'))([...document.querySelectorAll('.courses3 [aria-current=true]')])",
    ),
    "the course map says which chapter you're on",
  );
  const find = async (what: string) => {
    await js(
      m,
      `(i=>{i.value='${what}';i.dispatchEvent(new Event('input'))})(document.querySelector('[data-k=find]'))`,
    );
    await calm();
    return js<string>(m, "document.querySelector('#said').textContent");
  };
  const there = async () =>
    js<number>(m, "document.querySelectorAll('.courses3 .topic').length");
  const said = await find('bridle');
  const n = await there();
  say(
    n > 0 && said === `${n} ${n === 1 ? 'topic' : 'topics'}`,
    'a search on it says how many it found',
    [said, n],
  );
  say(
    (await find('zzz')) === 'Nothing on this map has "zzz".',
    'or that it found nothing',
  );
  say((await find('')) === '', 'and nothing once the box is empty');
  t.app.exit(0);
};
