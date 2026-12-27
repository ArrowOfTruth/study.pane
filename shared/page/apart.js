// A part of the panel in a window of its own (the user, 2026.12.27), on any of your screens. It's this same page, with only that part on it (?part=calendar): so it is never drawn in two ways. A part is in one
// place at a time: while it has its own window, the panel says so, and whatever would show it here is passed on to there. What a window can't show itself, such as another chapter, is passed on to the main one.
'use strict';
const apart = (() => {
  const OWN = new URLSearchParams(location.search).get('part') || ''; // the part this window is for, or '' in the main one
  const WITH = { notes: 'class.notes' }, home = id => WITH[id] || id; // a class's notes go with all of them
  const POP = 'M10 5H5v14h14v-5M13 5h6v6M19 5l-9 9';
  let out = []; // in the main window: the parts that have their own now
  /** What one window can ask of another: only these. Each takes names, since the lists are each window's own. */
  const CALLS = {
    show: (...a) => window.show(...a), open: id => tools.open(id), act: (...a) => act(...a),
    day: d => calendar.at(d), place: (...a) => concept.find(...a), start: (...a) => study.begin(...a),
    note: (code, ...a) => notes.open(data.courses.find(c => c.code === code), ...a),
  };
  const its = () => parts.all.filter(p => home(p.id) === OWN);
  /** Where you are in a part, and in what goes with it. */
  const where = id => { const all = parts.all.filter(p => home(p.id) === id); return { tab: it && home(it.tab) === id ? it.tab : id, parts: Object.fromEntries(all.filter(p => p.where).map(p => [p.id, p.where()])) }; };
  const resume = w => { if (w.at) at = { ...at, ...w.at }; for (const [id, x] of Object.entries(w.parts || {})) if (x && (id !== 'notes' || w.tab === id)) try { parts.of(id).resume(x); } catch { /* then it opens as it always does */ } };

  const me = {
    OWN, its, where, resume,
    /** Whether a part has a window of its own, somewhere else than here. */
    out: id => !OWN && out.includes(home(id)),
    /** Whether a part belongs in this window. */
    mine: id => OWN ? home(id) === OWN : !out.includes(home(id)),
    /** When a part isn't in this window: ask the one that has it, and say so. */
    away(id, what, ...args) { if (me.mine(id)) return false; pane.tell(out.includes(home(id)) ? home(id) : '', what, args, at); return true; },
    /** Ask the main window. */
    main(what, ...args) { pane.tell('', what, args); },
    /** The button that gives a part its own window. Not on a phone, whose screen has room for one thing. */
    button: (id, name = parts.of(home(id)).name, act = () => me.pop(home(id))) => !pane.can.apart || OWN || shape.is === 'small' || parts.of(home(id))?.alone ? null : el('button.btn.icon.popb', { 'data-k': `pop.${home(id)}`, 'aria-label': `${name} in a window of its own`, title: `In a window of its own${hintOf(hot, `pop.${home(id)}`)}`, onclick: () => { menus.close(); act('beside'); } }, icon(POP)),
    /** Give it its own window, or go to the one it has. */
    async pop(id) {
      if (OWN) return OWN === id ? pane.back(id) : me.main('act', `pop.${id}`);
      if (out.includes(id)) return pane.pop(id);
      const p = parts.of(id);
      if (!it || p.there && !p.there()) return;
      const w = where(id);
      if (id === 'cards') study.back(); // what you were studying goes on there
      for (const x of parts.all) if (home(x.id) === id) { x.done?.(); x.shut?.(); }
      await pane.pop(id, { ...w, at });
    },
    /** What the panel says meanwhile. */
    says: p => el('div.cal.apart', el('div.calhead', el('div.what', el('p.soft.small.sign', { 'data-its': p.id }, icon(p.icon), el('span', 'In a window of its own')), el('h2', parts.of(home(p.id)).name))),
      el('div.acts', el('button.btn.main', { 'data-k': 'goto', onclick: () => pane.pop(home(p.id)) }, 'Go to it'), el('button.btn', { 'data-k': 'bring', onclick: () => pane.back(home(p.id)) }, 'Bring it back here'))),
    /** Before this window closes: save, and say where you are, so the panel goes on from there. */
    async leaving() { const w = where(OWN); for (const p of its()) await p.done?.(); return JSON.stringify(w); },
  };
  me.begin = () => {
    if (!pane.can.apart) return;
    pane.onApart(async (all, back) => { // a window opened or closed. back: { id, where } of the one that closed
      if (back) for (const p of parts.all) if (home(p.id) === back.id) await p.load?.(); // what you did in it, before anything of it shows here: or notes would open without what you just typed
      const more = all.filter(x => !out.includes(x));
      out = all;
      if (!it) return;
      for (const x of parts.all) if (more.includes(home(x.id))) { x.done?.(); x.shut?.(); } // Android can open one by itself
      if (back && home(it.tab) === back.id) { shows = ''; resume(back.where || {}); looks = it.tab = back.where?.tab || back.id; } // the panel was on it: it goes on from there
      else if (back) resume({ ...back.where, tab: '' });
      frame();
    });
    pane.onCall(async (what, args, there) => { if (there) me.follow(there); await CALLS[what]?.(...args); });
    pane.onAt(there => me.follow(there));
  };
  /** Go to the chapter that's on in the main window. */
  me.follow = there => { if (!OWN || !data.asked) return; const same = ['course', 'side', 'unit'].every(k => at[k] === there[k]); at = { ...at, ...there }; if (!same) draw(); };
  return me;
})();
