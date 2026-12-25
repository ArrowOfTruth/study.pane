// The study guide's page, beside its chapter.
'use strict';
parts.add({ id: 'study.guide', k: 'guide', name: 'Study guide', key: 'map', turn: 2, icon: 'M6.500 3.500h8l3.500 3.500v13.500h-11.500zM14 3.500v4h4M9.500 12h5.500M9.500 15.500h5.500',
  there: () => it.u && it.u.links.some(l => l.kind === 'study.guide' && !l.gone),
  refresh: () => {}, // it stays where you are in it
  async draw() {
    const { c, u } = it;
    let page = null, says = "This study guide can't be shown here.";
    try { page = await pane.guide(c.code, u.path); } catch (e) { says = `This study guide can't be read: ${e.message}.`; }
    if (!page || page.wrong) return { wrong: page && page.wrong || says, of: u };
    return el('div.guide1', el('div.calhead.only', el('div.what', el('p.soft.small', u.label), el('h2', 'Study guide'))), el('iframe', { title: 'Study guide', ...(page.html ? { srcdoc: page.html, onload: e => page.ready(e.target.contentDocument) } : { src: page }) }));
  } });
