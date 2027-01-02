// a list in the panel moves inside it: the page around it never does, on a
// computer and at the size of a tablet both ways, half of one, and a phone. The
// flashcards' own is swiped with a finger, and turned with the wheel
import {MOVES, crowdedPanel} from '../../helpers/crowded.panel.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

interface Size {
  name: string;
  w: number;
  h: number;
  finger: boolean;
}
const SIZES: Size[] = [
  {name: 'a tablet', w: 1280, h: 800, finger: true},
  {name: 'a tablet held upright', w: 800, h: 1280, finger: true},
  {name: 'half of a tablet', w: 640, h: 800, finger: true},
  {name: 'half of a tablet held upright', w: 800, h: 640, finger: true},
  {name: 'a phone', w: 411, h: 914, finger: true},
  {name: 'a phone on its side', w: 914, h: 411, finger: true},
  {name: 'a computer', w: 1440, h: 900, finger: false},
  {name: 'a small window', w: 1000, h: 620, finger: false},
];
/** Every part that has a list, or a page of its own: how it's opened. */
const PARTS = {
  month: "(tools.open('calendar'),calendar.show('month'),1)",
  week: "(tools.open('calendar'),calendar.show('week'),1)",
  'study guide': "(tools.open('study.guide'),1)",
  'course map': "(tools.open('course.map'),1)",
  'concept map': "(tools.open('concept.map'),1)",
  'class notes': "(tools.open('class.notes'),1)",
  'add files': "(tools.open('adding'),1)",
  flashcards: "(tools.open('cards'),1)", // the last: it stays open
};
/** How far the page itself can move, and what's below the panel's edge. */
const LOOSE = `(()=>{
  const fit=document.querySelector('#fit');
  const end=fit.getBoundingClientRect().bottom+1;
  const held=e=>{for(let p=e.parentElement;p!==fit;p=p.parentElement)
    if(getComputedStyle(p).overflowY!=='visible')return true;
    return false};
  return {page:document.scrollingElement.scrollHeight-innerHeight,
    below:fit.hidden?['no panel']:[...fit.querySelectorAll('*')]
      .filter(e=>e.offsetHeight&&e.checkVisibility()&&e.getBoundingClientRect().bottom>end&&!held(e))
      .map(e=>e.innerText.slice(0,30))}})()`;
export const run: WindowTest['run'] = async t => {
  const {app, say, calm, js, shot} = t;
  const {m, line, page, list, move, size} = await crowdedPanel(t);
  for (const {name, w, h, finger} of SIZES) {
    await size(w, h, finger);
    const loose: Record<string, unknown> = {};
    for (const [part, open] of Object.entries(PARTS)) {
      await js(m, "document.body.classList.contains('big')&&enlarge(false)");
      await js(m, open);
      await calm();
      const its = await js<{page: number; below: string[]}>(m, LOOSE);
      if (its.page > 0 || its.below.length) loose[part] = its;
    }
    say(
      !Object.keys(loose).length,
      `${name}: every part stays inside the panel, and the page has nowhere to go`,
      loose,
    );
    await shot(m, name.replaceAll(' ', '.')); // which draws it: until a hidden window has, no finger moves it
    await move(finger, Math.round(h * 0.3));
    await calm();
    const moved = await list();
    say(
      moved && (await page()) === 0,
      `${name}: ${finger ? 'a swipe' : 'the wheel'} over the flashcards moves only their list`,
      [moved, await page()],
    );
    await js(m, `(e=>{if(e)e.scrollTop=e.scrollHeight})(${MOVES})`);
    say(
      await js<boolean>(
        m,
        "(e=>e.getBoundingClientRect().bottom<=document.querySelector('#fit').getBoundingClientRect().bottom)([...document.querySelectorAll('#fit .whole button')].at(-1))",
      ),
      `${name}: and its last line can be reached`,
    );
    await js(m, 'scrollTo(0,0)');
  }
  line.detach();
  app.exit(0);
};
