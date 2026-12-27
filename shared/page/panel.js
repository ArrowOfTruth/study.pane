// What's beside a chapter on the main screen: one of the parts (parts.js), and the menu it's picked from (tools.js). Where there's no room for it, or you ask for it, it has the whole window.
'use strict';
const fit = document.getElementById('fit');
let it = null, shows = '', big = !!apart.OWN, looks = apart.OWN || 'calendar'; // it: the chapter that's on, with its section, and the part that shows (tab). looks: the part you picked; the calendar first, each time
const there = p => !p.there || !!p.there();
if (big) document.body.classList.add('big', 'popped'); // a window of its own has only its part

/** Show it for a chapter and its section. */
function beside(to) {
  fit.hidden = !(shape.roomy || big);
  const key = `${to.c.code}|${to.u ? to.u.path : ''}`;
  if (!it || it.key !== key) it = { key };
  Object.assign(it, to, { place: to.section ? to.section.section : '' });
  const p = parts.of(looks);
  it.tab = p && there(p) ? looks : apart.OWN || parts.all[0].id;
  if (!fit.hidden) frame(); else { shows = ''; tools.draw(); bars(); }
}

/** What you picked, and on the whole window the X that leaves it. What's there already stays as it was, unless it's about something else. */
async function frame() {
  const me = it, p = parts.of(it.tab), out = apart.out(p.id), key = `${out ? 'out' : ''}${p.id}|${p.about && !out ? p.about() : it.key}`, focus = document.activeElement && fit.contains(document.activeElement) && document.activeElement.dataset.k;
  for (const x of parts.all) if (x !== p) x.shut?.();
  const head = big ? tools.leave() : el('i', { hidden: '' });
  if (out) { shows = key; fit.replaceChildren(head, apart.says(p)); } else if (!there(p)) { shows = key; fit.replaceChildren(head, el('div.sorry', el('p', `${it.u ? it.u.label : it.c.name}: ${p.name.toLowerCase()} not made yet.`))); } else if (shows === key && p.refresh) { fit.firstChild.replaceWith(head); p.refresh(); } else {
    shows = key;
    let e = p.draw();
    if (e instanceof Promise) {
      fit.replaceChildren(head);
      e = await e.catch(x => ({ wrong: `This can't be shown: ${x.message}.`, of: it.u }));
      if (it !== me || shows !== key) return;
      fit.append(e.wrong ? sorry(e.wrong, p.id, e.of) : e);
      if (e.wrong) shows = ''; // the next time, it's tried again
    } else fit.replaceChildren(head, e);
    try { p.drawn?.(); } catch (x) { fit.replaceChildren(fit.firstChild, sorry(`This can't be shown: ${x.message}.`, p.id, it.u)); shows = ''; }
  }
  fit.dataset.its = p.id;
  tools.draw();
  bars();
  if (focus && document.activeElement?.dataset.k !== focus) fit.querySelector(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}
/** Never an empty panel: what's wrong, and what to do about it. */
function sorry(says, kind, u) {
  const n = (u || it.c).links.findIndex(l => l.kind === kind && !l.gone);
  return el('div.sorry', el('p', says), el('div.acts', el('button.btn', { 'data-k': 'retry', onclick: () => { shows = ''; frame(); } }, 'Try again'), n < 0 ? null : el('button.btn', { 'data-k': 'aspage', onclick: () => pane.link(it.c.code, u ? u.path : null, n) }, 'Open it as a page')));
}
/** Show a part. */
function look(id) { looks = it.tab = id; frame(); }

/** What the keys do here (main.js sends them). */
function act(what, stay) { // stay: only show it, never the other way around
  if (what === 'classes' || what === 'menu') { if (menus.kind || !menus.on) menus.open(what); return; }
  if (what === 'full' && pane.can.window) { menus.close(); pane.fullscreen(); return; }
  if (!it || menus.on && !menus.kind) return; // a question is open
  menus.close(); // a key works while a menu is open too
  if (what === 'pop.syllabus') { tools.plan(); return; }
  if (what.startsWith('pop.')) { apart.pop(what.slice(4)); return; }
  const p = parts.all.find(x => x.key === what), on = !!p && !fit.hidden && p.id === it.tab;
  if (what === 'big' || what === 'full') enlarge();
  else if (what === 'folds') { if (!big) foldAll(); }
  else if (what === 'sync') tools.sync();
  else if (what === 'syllabus') tools.plan();
  else if (p && apart.away(p.id, 'act', what, true)) { /* it's shown there */ }
  else if (p) { if (on) { if (!stay) enlarge(); } else if (p.start) p.start(); else if (there(p)) tools.open(p.id); }
  else { // a key of what one part has: that part shows first
    const of = parts.of(it.tab).acts?.[what] ? parts.of(it.tab) : parts.all.find(x => x.acts?.[what]);
    if (of && apart.away(of.id, 'act', what)) return;
    if (of && !fit.hidden && of.id === it.tab) of.acts[what](); else if (of && !what.startsWith('card.')) tools.open(of.id);
  }
}
let before = 'calendar'; // what the panel had, before a part that is always alone
function enlarge(on = !big) { if (apart.OWN) return; big = on; if (!on && parts.of(looks).alone) looks = before; document.body.classList.toggle('big', big); if (it) beside({ c: it.c, u: it.u, s: it.s, section: it.section }); }
/** On the whole window, the app has the whole screen: Android's own bars go too. On a phone, where each of these always has the window, only when the part asks for it. */
function bars() { if (pane.whole) pane.whole(big && (shape.roomy || !!parts.of(it.tab).whole?.())); }
addEventListener('keydown', e => { if (e.key === 'Escape') backOut(); });
/** Esc, and Android's Back: a step back in what shows, and then out of the whole window. False when there's nothing to go back from. */
function backOut() {
  if (menus.close()) return true;
  if (!it || fit.hidden) return false;
  const p = parts.of(it.tab);
  if (!(big && shape.roomy && p.keeps && !apart.OWN) && p.back?.()) return true;
  if (apart.OWN) return false;
  if (big) enlarge(false); else return false;
  return true;
}
