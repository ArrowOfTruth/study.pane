// The concept map's title and its list of parts in a window as narrow as a
// phone, with the map's own names and with a long one.
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

/** How the title and the list of parts lie. */
interface Lies {
  readonly own: boolean;
  readonly arrows: boolean;
  readonly still: boolean;
  readonly title: number;
  readonly picks: number;
  readonly wide: number;
  readonly whole: string[];
}

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setMinimumSize(300, 300);
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  const LONG =
    'Farther up the line: side forces, and how the bridle answers them';
  const look = async () =>
    js<Lies>(
      m,
      `(()=>{const h=document.querySelector('#fit .calhead'),r=e=>e.getBoundingClientRect(),
        title=h.querySelector('h2'),picks=h.querySelector('.picks'),
        arrows=[...picks.querySelectorAll('button')].map(r);
        return {own:r(picks).top>=r(title).bottom-1&&title.scrollWidth<=title.clientWidth+1,
          arrows:arrows.length===2&&arrows.every(a=>a.width>30&&a.left>=0&&a.right<=innerWidth+1),
          still:[document.documentElement,fit,h.parentElement].every(e=>e.scrollWidth<=e.clientWidth+1),
          title:Math.round(r(title).width),picks:Math.round(r(picks).right),wide:innerWidth,
          whole:[...picks.querySelectorAll('option')].map(o=>o.textContent)}})()`,
    );
  for (const w of [375, 600]) {
    m.setContentSize(w, 750);
    await calm();
    await js(m, "tools.open('calendar');tools.open('concept.map')");
    await until(async () =>
      js(m, "!!document.querySelector('.stage2 [data-n]')"),
    );
    await calm();
    for (const long of [false, true]) {
      if (long) {
        await js(
          m,
          `(s=>{s.options[s.selectedIndex].textContent=${JSON.stringify(LONG)}})(document.querySelector('[data-k=panel]'))`,
        );
        await calm();
      }
      const x = await look();
      const of = `${w}px, ${long ? 'a long name' : "the map's own names"}`;
      say(x.own, `${of}: the title has its own line`, x);
      say(x.arrows, `${of}: both arrows are on the screen`, x);
      say(x.still, `${of}: the page doesn't move sideways`, x);
      if (long) say(x.whole.includes(LONG), `${of}: the list has it whole`, x);
      await shot(m, `map.${w}${long ? '.long' : ''}`);
    }
    await js(m, "document.querySelector('#fit [data-k=close]').click()");
    await calm();
  }
  t.app.exit(0);
};
