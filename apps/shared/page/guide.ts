// The study guide's page, beside its chapter.
import {state} from './app.ts';
import {el} from './el.ts';
import {parts} from './parts.ts';

/**
 * It lies on the panel like everything else: its own title is over it already.
 * Its own script can't run in here, so its buttons are given what they do.
 */
function ready(d) {
  const s = d.createElement('style');
  s.textContent =
    'body{background:none}main{max-width:none;padding:0 2px 40px}main>h1{display:none}main>nav{margin-top:0}@media (pointer:fine){::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{border-radius:4px;background:color-mix(in srgb,var(--soft) 28%,transparent)}}';
  d.head.append(s);
  for (const b of d.querySelectorAll('nav button')) {
    b.onclick = () =>
      d.querySelector(`#${CSS.escape(b.dataset.to)}`).scrollIntoView();
  }
}
parts.add({
  id: 'study.guide',
  k: 'guide',
  name: 'Study guide',
  key: 'guidekey',
  icon: 'M6.500 3.500h8l3.500 3.500v13.500h-11.500zM14 3.500v4h4M9.500 12h5.500M9.500 15.500h5.500',
  there: () =>
    state.it.u &&
    state.it.u.links.some(l => l.kind === 'study.guide' && !l.gone),
  refresh: () => {}, // it stays where you are in it
  async draw() {
    const {c, u} = state.it;
    let page = null;
    let says = "This study guide can't be shown here.";
    try {
      page = await pane.guide(c.code, u.path);
    } catch (e) {
      says = `This study guide can't be read: ${e.message}.`;
    }
    if (!page || page.wrong) {
      return {wrong: (page && page.wrong) || says, of: u};
    }
    return el(
      'div.guide1',
      parts.head('study.guide', `${c.name}, ${u.label}`, 'Study guide'),
      el('iframe', {
        title: 'Study guide',
        sandbox: 'allow-same-origin', // for ready(), and nothing else: no script
        srcdoc: page.html.replaceAll(/<script\b[^]*?<\/script>/g, ''),
        onload: e => ready(e.target.contentDocument),
      }),
    );
  },
});
