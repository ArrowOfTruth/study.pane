// The study guide's page, beside its chapter.
import {on} from './app.ts';
import {el, one} from './el.ts';
import {parts} from './parts.ts';
import {sure, wordsOf} from '../rules/sure.ts';

/**
 * It lies on the panel like everything else: its own title is over it already.
 * Its own script can't run in here, so its buttons are given what they do.
 */
function ready(d: Document) {
  const s = d.createElement('style');
  s.textContent =
    'body{background:none}main{max-width:none;padding:0 2px 40px}main>h1{display:none}main>nav{margin-top:0}@media (pointer:fine){::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{border-radius:4px;background:color-mix(in srgb,var(--soft) 28%,transparent)}}';
  d.head.append(s);
  for (const b of d.querySelectorAll<HTMLElement>('nav button')) {
    b.onclick = () => {
      const its = one(`#${CSS.escape(b.dataset['to'] ?? '')}`, d);
      its.scrollIntoView();
      // the keyboard goes along, and a screen reader says the heading
      const heading = one('h2', its);
      heading.tabIndex = -1;
      heading.style.outline = 'none'; // it's no button
      heading.focus({preventScroll: true});
    };
  }
}
parts.add({
  id: 'study.guide',
  k: 'guide',
  name: 'Study guide',
  key: 'guidekey',
  icon: 'M6.500 3.500h8l3.500 3.500v13.500h-11.500zM14 3.500v4h4M9.500 12h5.500M9.500 15.500h5.500',
  there: () => on().u?.links.some(l => l.kind === 'study.guide' && !l.gone),
  refresh: () => {}, // it stays where you are in it
  async draw() {
    const {c, u} = on();
    const read = async () => {
      try {
        return await pane.guide(c.code, sure(u).path);
      } catch (e) {
        return {wrong: `This study guide can't be read: ${wordsOf(e)}.`};
      }
    };
    const page = await read();
    const head = parts.head(
      'study.guide',
      `${c.name}, ${sure(u).label}`,
      'Study guide',
    );
    if (!page || page.wrong !== undefined) {
      return {
        wrong: page?.wrong || "This study guide can't be shown here.",
        of: u,
        damaged: page?.damaged,
        head: page?.damaged && head,
      };
    }
    return el(
      'div.guide1',
      head,
      el('iframe', {
        title: 'Study guide',
        sandbox: 'allow-same-origin', // for ready(), and nothing else: no script
        srcdoc: page.html.replaceAll(/<script\b[^]*?<\/script>/g, ''),
        onload(this: HTMLIFrameElement) {
          if (this.contentDocument) ready(this.contentDocument);
        },
      }),
    );
  },
});
