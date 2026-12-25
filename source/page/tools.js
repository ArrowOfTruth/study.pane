// The one row of buttons, for the calendar, the flashcards, the maps, and the app itself: at the top of the panel beside a chapter, in the line along the top where there's
// no room for a panel, and on a phone under its chapters. It's the same list everywhere, so nothing shows twice, and a button never moves: one whose map isn't made yet is dim.
//   A long press, a right click, or the Menu key gives a button's menu. A menu is only a shortcut: all of it can be reached without one.
'use strict';
let hot = defaults(); // the keys as you've set them (keys.js); load() in main.js asks for them
const tools = (() => {
  const PLAN = 'M7 4h10v16H7zM10 8h4M10 11.500h4M10 15h2.500', WHOLE1 = { lec: 'Lecture', lab: 'Lab' };
  const SYNC = 'M18.900 9.500A7.500 7.500 0 0 0 5.500 8.300M5.100 14.500a7.500 7.500 0 0 0 13.400 1.200M5.500 4.500v4h4M18.500 19.500v-4h-4', SETS = 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5', WHOLE = 'M4.500 9V4.500H9M15 4.500h4.500V9M19.500 15v4.500H15M9 19.500H4.500V15';
  const LEAVE = 'M6.500 6.500l11 11M17.500 6.500l-11 11', phone = matchMedia('(max-width: 640px)');
  let told = ''; // what the Sync button says right after you press it

  /** What shows it beside the chapter, or on the whole window where there's no room for that. */
  const open = id => { if (fit.hidden) { looks = id; enlarge(true); } else look(id); };
  /** A part's menu: what's in it happens there, so it's shown first. */
  const menuOf = p => p.menu && (async () => (await p.menu()).map(([text, f]) => [text, f && (() => { open(p.id); f(); })]));

  function sync() {
    const s = pane.status();
    if (s.state === 'trouble' || s.state === 'off') return s.state === 'off' ? pane.signIn() : menu('sync');
    told = 'Syncing';
    draw();
    Promise.resolve(pane.sync()).then(says => { told = says || ''; draw(); if (told) setTimeout(() => { told = ''; draw(); }, 4000); });
  }
  /** How the Sync button looks: its word, and a number of files that wait. */
  const syncs = s => told ? { name: told, dim: told === 'Syncing' } : { busy: { name: 'Syncing', dim: true }, trouble: { name: 'Not synced', warns: true }, off: { name: 'Signed out', warns: true }, waits: { name: 'Sync', n: s.n } }[s.state] || { name: 'Sync' };

  function list() {
    const { c } = it, plans = c.links.map((l, n) => ({ l, n })).filter(({ l }) => l.kind === 'syllabus' && !l.gone && (!l.side || !it.s || l.side === it.s));
    const s = pane.status(), sy = syncs(s);
    return [ // the parts between them are in the order of main.html, which is the one the user asked for (2026.12.25)
      roomy.matches ? { id: 'big', name: 'Full screen', key: 'big', icon: WHOLE, act: () => enlarge(true) } : null,
      ...parts.all.filter(p => p.row !== false).map(p => ({ id: p.k, name: p.name, key: p.key, icon: p.icon, on: !fit.hidden && it.tab === p.id, off: !there(p), n: p.count?.(), act: () => open(p.id), menu: menuOf(p) })),
      { id: 'plan', name: 'Syllabus', icon: PLAN, off: !plans.length, leaves: true, act: () => pane.link(c.code, null, plans[0].n), menu: () => plans.length < 2 ? [] : plans.map(({ l, n }) => [[l.label, WHOLE1[l.side]].filter(Boolean).join(', '), () => pane.link(c.code, null, n)]) },
      { id: 'sync', ...sy, key: 'sync', icon: SYNC, title: s.how, act: sync, menu: () => [[[s.asOf && `This list is from ${rules.when(s.asOf)}.`, s.more].filter(Boolean).join(' ')], ...(s.state === 'off' ? [['Sign in', () => pane.signIn()]] : [['Sync now', () => pane.sync(true)]]), ['Settings', () => pane.settings()]] },
      { id: 'set', name: 'Settings', key: 'settings', icon: SETS, act: () => pane.settings() }].filter(Boolean);
  }
  const button = t => el(`button.tool${t.warns ? '.warns' : ''}`, { 'data-k': t.id, ...('on' in t && { 'aria-pressed': t.on }), ...((t.off || t.dim) && { disabled: '' }), title: t.off ? `${t.name}: not made yet` : `${t.title || t.name}${t.key ? hintOf(hot, t.key) : ''}`,
    onclick: t.act, oncontextmenu: e => { e.preventDefault(); menu(t.id); } }, icon(t.icon), el('span.name', t.name), t.n ? el('span.num.count', `${t.n}`) : null);
  const row = () => el('div.tools', { role: 'toolbar', 'aria-label': 'Calendar, flashcards, maps, and the app' }, ...list().map(button));

  /** Put the row where it goes now. The panel's own is put there by frame() (panel.js). */
  function draw() {
    if (!it) return;
    const beside1 = !fit.hidden && !big, top = document.querySelector('.ribbon .files'), low = document.querySelector('nav .files'), focus = document.activeElement?.closest?.('.tools') && document.activeElement.dataset.k;
    top.replaceChildren(...(beside1 || phone.matches ? [] : [row()]));
    low?.replaceChildren(...(phone.matches ? [row()] : []));
    if (beside1) fit.querySelector('.tools')?.replaceWith(row());
    if (focus) document.querySelector(`.tools [data-k="${focus}"]`)?.focus({ preventScroll: true });
  }

  /** A button's menu: what it does, one under the other. The arrows, Enter, and Esc work in it. A line with nothing to do is only words. */
  async function menu(id) {
    const t = list().find(x => x.id === id), all = t && !t.off && t.menu ? (await t.menu()).filter(([text]) => text) : [];
    if (!all.length || document.querySelector('dialog')) return;
    calendar.ask(() => [el('h2', t.name), el('div.pickfrom', { onkeydown: e => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], its = [...e.currentTarget.querySelectorAll('button')]; if (by) { e.preventDefault(); its[(its.indexOf(document.activeElement) + by + its.length) % its.length].focus(); } } },
      ...all.map(([text, f], n) => f ? el('button.row.line', { 'data-k': `menu${n}`, onclick: () => { calendar.back(); f(); } }, el('span.t', text)) : el('p.soft.says', text)))]);
  }
  /** What leaves the whole window, at its upper right. */
  const leave = () => el('button.btn.icon.leave', { 'data-k': 'close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: () => enlarge(false) }, icon(LEAVE));

  return { row, draw, leave, open, sync, menu };
})();
