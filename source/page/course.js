// The course map: each exam or practical, its chapters, and their topics. A chapter opens beside it, and a topic its flashcards.
'use strict';
{
  const SIDE = { lec: 'Lecture', lab: 'Lab' };
  let known = {}, picked = {}, again = null; // picked: the lecture's or the lab's, for the chapter that's on. again: draws it again where it is, for another chapter
  async function draw() {
    let all = null, says = "This map can't be drawn here.", find = '';
    const { c } = it;
    again = null;
    try { all = known[c.code] ||= await pane.courseMap(c.code); } catch (e) { says = `This map can't be read: ${e.message}.`; }
    if (!all || all.wrong) { known[c.code] = null; return { wrong: all && all.wrong || says, of: null }; }
    const open = new Set(it.u ? [it.u.path] : []), root = el('div.cal.course'), unitOf = (side, ch) => it.c.groups.filter(g => g.side === side).flatMap(g => g.units).find(u => +u.path.split('.').pop() === +ch.c);
    const body = () => {
      const side = picked.key === it.key && picked.side || it.s || sidesOf(c)[0], words1 = find.toLowerCase().split(/\s+/).filter(Boolean), hit = s => words1.every(w => s.toLowerCase().includes(w)), group = all.find(x => x.name === WHOLE[side]) || all[0];
      const cols = group.cols.map(g => ({ g, chs: g.chs.map(ch => ({ ch, u: unitOf(side, ch), topics: ch.topics.filter(t => hit(`${ch.c} ${ch.title} ${t.name} ${t.covers} ${t.sec}`)) })).filter(x => !words1.length || x.topics.length) })).filter(x => x.chs.length);
      root.querySelector('.either')?.replaceChildren(...sidesOf(c).map(s => el('button.btn', { 'aria-pressed': s === side, 'data-k': `cs${s}`, onclick: () => { picked = { key: it.key, side: s }; body(); } }, SIDES[s])));
      root.querySelector('.courses3').replaceChildren(...cols.map(({ g, chs }) => el('section', el('h3', g.h), el('div.list', ...chs.flatMap(({ ch, u, topics }) => {
        const k = u ? u.path : ch.c, on = words1.length > 0 || open.has(k), label = `${ch.pre || 'Ch '}${ch.c}`;
        return [el(`div.row.chap${u && it.u && u.path === it.u.path ? '.on' : ''}`, el('button.btn.icon', { 'aria-expanded': on, 'aria-label': `The topics of ${label}`, 'data-k': `cf${k}`, onclick: () => { if (!open.delete(k)) open.add(k); body(); root.querySelector(`[data-k="${CSS.escape(`cf${k}`)}"]`)?.focus({ preventScroll: true }); } }, icon(on ? 'M5.500 9.500L12 16l6.500-6.500' : NEXT)),
            el(u ? 'button.what' : 'div.what', { 'data-k': `cg${k}`, title: 'Go to this chapter', onclick: u && (() => { if (big) enlarge(false); show(it.c.code, side, u.path); }) }, el('strong', label), ` ${ch.title}`), el('span.soft.small.num', ch.cards ? plural(ch.cards, 'flashcard') : 'No flashcards yet')),
          ...(on ? topics.map(t => el(t.cards && u ? 'button.row.line.topic' : 'div.row.line.topic', { 'data-k': `ct${k}${t.n}`, title: t.cards ? 'Study its flashcards' : '', onclick: t.cards && u && (() => study.topic(it.c, u, `${t.n} ${t.name}`)) }, el('span.what', el('span.t', t.name), el('span.soft.small', [t.sec, t.covers].filter(Boolean).join(': '))), t.cards ? el('span.soft.num', `${t.cards}`) : null)) : [])];
      })))), ...(cols.length ? [] : [el('p.soft', `Nothing on this map has "${find}".`)]));
    };
    root.append(el('div.calhead', el('div.what', el('p.soft.small', c.name), el('h2', 'Course map')), el('input.find', { type: 'search', placeholder: 'Find a topic', 'aria-label': 'Find a topic', 'data-k': 'find', oninput: e => { find = e.target.value; body(); }, onkeydown: e => { if (e.key === 'Escape' && find) { e.stopPropagation(); e.target.value = find = ''; body(); } } }), sidesOf(c).length > 1 ? el('div.either', { role: 'group', 'aria-label': 'Lecture or lab' }) : null), el('div.courses3', { 'data-scroll': 'course' }));
    body();
    again = () => { if (it.u) open.add(it.u.path); body(); };
    return root;
  }
  parts.add({ id: 'course.map', k: 'course', name: 'Course map', key: 'map', turn: 3, icon: 'M4 6.500l5-2 6 2 5-2v13l-5 2-6-2-5 2zM9 4.500v13M15 6.500v13', draw,
    there: () => it.c.links.some(l => l.kind === 'course.map' && !l.gone),
    about: () => it.c.code,
    refresh: () => again?.(),
    forget: () => { known = {}; },
    menu: () => sidesOf(it.c).map(s => [SIDE[s], () => { picked = { key: it.key, side: s }; again?.(); }]),
    where: () => picked, resume: w => { picked = w; } });
}
