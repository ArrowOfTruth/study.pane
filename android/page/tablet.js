// Stands in for preload.js on Android: the pane's page (main.js) asks this for what to show, what to open, and to save what's done.
// Progress made here goes in this device's own progress file (rules.js), which the app takes to OneDrive, and so to the computer (Sync.java).
'use strict';
(() => {
  let last = null, changed = () => {}, stamp = '', tooNew = false, waiting = 0, problem = '';
  const { when } = rules;

  /** The parts of a vid watched here add to those the snapshot has. */
  function seen(i, e) {
    if (!e.watched) return;
    i.length ||= e.length;
    i.watched = rules.join([...(i.watched || []), ...e.watched]);
    i.share = Math.max(i.share, rules.share(i));
  }

  /** Put the progress made here over the snapshot's: a change made here counts at once, and until the computer has a newer one. */
  function overlay(d) {
    waiting = 0;
    for (const c of d.courses) {
      let own;
      try { own = keptHere.own('progress', c.code).items; } catch (e) { problem = `Progress you made here for ${c.name} can't be used: ${e.message}.`; continue; }
      for (const i of c.groups.flatMap(g => g.units).flatMap(u => u.items)) {
        const e = own[i.id];
        if (!e || !e.set) continue;
        seen(i, e);
        if (e.set.at > (i.atSet || 0)) Object.assign(i, { at: e.at, atSet: e.set.at });
        if (e.set.planned > (i.plannedSet || 0)) Object.assign(i, { planned: e.planned, plannedSet: e.set.planned });
        if (!(e.set.done > (i.set || 0))) continue;
        i.done = e.done;
        i.set = e.set.done;
        waiting++;
      }
    }
  }

  window.edges = () => JSON.parse(device.edges()).forEach((n, i) => document.documentElement.style.setProperty(i ? '--below' : '--above', `${n}px`));
  edges();

  /** What a file is: on this device, or in OneDrive, where the app can get it when you open it. */
  const has = f => device.has(f) || far.has(f), away = f => device.has(f) ? null : { wrong: "It isn't on this device yet. It comes with the next sync." };
  let far = new Set();

  /** The newest snapshot, with only the files you can open here. A half-synced one is passed over for the last good one. */
  function read() {
    problem = '';
    try {
      const d = JSON.parse(device.snapshot());
      tooNew = d.format > rules.SNAPSHOT;
      if (tooNew) return last;
      far = new Set(JSON.parse(device.far()));
      const here = x => { if (x.file && !has(x.file)) x.file = false; };
      const link = l => { here(l); l.gone = !l.file; };
      for (const c of d.courses) {
        c.links.forEach(link);
        for (const g of c.groups) { g.links.forEach(link); for (const u of g.units) { u.links.forEach(link); u.items.forEach(here); } }
      }
      overlay(d);
      last = d;
      tellVids();
    } catch { /* keep the last one */ }
    return last;
  }

  /** What the wksht screen has to know to play its vid, or open its book beside it. A book goes by its wksht's key, and each of its sections says so. */
  function tellVids() {
    const out = {};
    for (const c of last.courses) for (const u of c.groups.flatMap(g => g.units)) for (const i of u.items) {
      const key = x => `${c.code}|${x.id}`;
      if (i.type === 'vid' && i.file) {
        const w = u.items.find(x => x.type === 'vidwksht' && x.of === i.id), b = u.items.find(x => x.type === 'reading' && x.file), map = u.links.find(l => l.kind === 'concept.map' && !l.gone);
        out[key(i)] = { file: i.file, title: i.title, unit: `${u.label} ${u.title}`, by: i.by || '', done: !!i.done, at: rules.resumeAt(i), watched: i.watched || [], captions: i.captions || '', turns: w?.turns || [], wksht: w?.file || '', map: map?.file || '',
          ...(b && { book: { file: b.file, key: key(b), title: `${b.section} ${b.title}`, page: rules.pageOf(b) || b.first || 0, done: !!b.done } }) };
      }
      if (i.type !== 'wksht' || !i.file) continue;
      const all = u.items.filter(x => x.type === 'reading' && x.book === i.book && x.file), its = all.filter(x => x.file === all[0].file);
      if (!its.length) continue;
      out[key(i)] = { file: its[0].file, title: u.title, done: !!i.done, turns: i.turns || [], wksht: i.file,
        sections: its.map(x => ({ key: key(x), title: `${x.section} ${x.title}`, first: x.first, last: x.last, turn: x.turn || 0, done: !!x.done })) };
      for (const x of its) out[key(x)] = { of: key(i) };
    }
    device.vids(JSON.stringify(out));
  }

  let said = '';
  /** How syncing is going, for the Sync button (tools.js): its state, how many files wait, and all of it in words. */
  function status() {
    const s = JSON.parse(device.sync()), waits = s.waiting ? `${s.waiting} ${s.waiting === 1 ? 'file waits' : 'files wait'} to go to OneDrive.` : '';
    const how = !s.on ? "You're signed out of OneDrive, so nothing syncs." : s.doing || (s.trouble && `Not synced: ${s.trouble}`) || waits || (s.last ? `Synced ${when(s.last)}.` : 'Nothing has synced yet.');
    return { asOf: last && last.saved, state: !s.on ? 'off' : s.doing ? 'busy' : s.trouble ? 'trouble' : s.waiting ? 'waits' : 'ok', n: s.waiting, how, more: [how, s.trouble && !s.doing && waits, last && waiting && `Progress on ${waiting} ${waiting === 1 ? 'item' : 'items'} here isn't in the computer's list yet.`].filter(Boolean).join(' ') };
  }

  /** What's above that: a newer app, or what needs you or is still to be set up. */
  function top() {
    if (apart.OWN) return; // the main page says it
    const bar = document.getElementById('tabletbar'), out = [];
    const button = (text, f) => { const b = document.createElement('button'); b.className = 'btn main'; b.textContent = text; b.onclick = f; return b; };
    const line = (text, b) => { const d = document.createElement('div'), s = document.createElement('span'); s.textContent = text; d.append(s); if (b) d.append(b); out.push(d); };
    const s = JSON.parse(device.sync()), v = device.update();
    if (!s.on) {
      line(s.ready ? "You're signed out of OneDrive, so nothing syncs. What you write stays here until you sign in again."
        : 'Everything comes from your OneDrive. Sign in to begin.', button('Sign in', () => device.drive()));
      if (!last) return finish();
    }
    if (v) { line(`A newer version of this app is here (${v}).`, button('Update', () => device.install())); device.offer(); }
    if (tooNew) line(`This version of the app is too old to show your newest list. ${v ? 'Update it.' : 'The update comes with the next sync.'}`);
    if (s.asks) { line(`${s.asks} ${s.asks === 1 ? 'wksht' : 'wkshts'} changed both here and in OneDrive. Nothing happens to ${s.asks === 1 ? 'it' : 'them'} until you choose.`, button('Choose', () => device.choose(true))); device.choose(false); }
    if (s.on && !last && !tooNew && s.doing) line(s.doing); // the first sync: or there would be nothing on the screen at all
    if (s.on && !last && !tooNew && !s.doing) line('The list from your computer isn\'t in OneDrive yet. Open the study pane there once.');
    if (problem) line(problem);
    finish();
    function finish() {
      const now = out.map(x => x.textContent).join('\n');
      if (now !== said) { said = now; bar.replaceChildren(...out); }
      document.querySelector('.app').classList.toggle('bare', !last); // no list yet: only what's above
    }
  }

  /** Change an item in this device's own progress, and send it. Gives it as it is then. */
  function put(key, i, patch, now, newest) {
    const course = key.split('|')[0], wrong = keptHere.keep('progress', course, { id: i.id, patch, now, newest });
    if (wrong) throw new Error(wrong);
    keptHere.stopped('progress');
    return keptHere.own('progress', course).items[i.id];
  }
  function mark(key, i, done, at) { const e = put(key, i, { done: done ? new Date(at).toISOString() : null }, at, i.set); Object.assign(i, { done: e.done, set: e.set.done }); }

  /** Write down what was marked on the wksht screen. */
  function takeMarks() {
    if (!last || tooNew) return;
    for (const [key, was] of Object.entries(JSON.parse(device.marks()))) {
      const i = items().find(([k]) => k === key)?.[1], [done, at] = was.split(' ').map(Number);
      try { if (i) mark(key, i, done, at); device.marked(key, was); } catch (e) { problem = `What you marked on a wksht couldn't be saved yet: ${e.message}.`; }
    }
  }

  /** Write down how far you got in the vids played and the books read here. */
  function takeSpots() {
    if (!last || tooNew) return;
    for (const [key, was] of Object.entries(JSON.parse(device.spots()))) {
      const i = items().find(([k]) => k === key)?.[1];
      try {
        if (i) {
          const s = JSON.parse(was), e = put(key, i, i.type === 'reading' ? { at: s.at } : { at: s.at, length: s.length, watched: s.pieces }, s.when, i.atSet);
          Object.assign(i, { at: e.at, atSet: e.set.at });
          seen(i, e);
        }
        device.spotted(key, was);
      } catch (e) { problem = `Your place in a vid or a book couldn't be saved yet: ${e.message}.`; }
    }
    tellVids();
  }

  const CARDS = 'study.pane/cloud.sync/tablet/cards/';
  setInterval(() => { for (const kind of Object.keys(YOURS)) keptHere.stopped(kind); }, 180000); // what waits here until you stop
  /** What this app itself has to go with a kind of what's yours. `stamp` changes when it does. */
  const WITH = {
    cards: () => ({ stamp: device.cardStamp(), read() { // the list of them
      let list = { courses: {} };
      const problems = [];
      try { const text = device.text(CARDS + 'cards.json'); if (text) list = JSON.parse(text); } catch (e) { problems.push(`The list of flashcards can't be read (${e.message}).`); }
      if (list.format > cards.FORMAT) { list = { courses: {} }; problems.push('This version of the app is too old to show your newest flashcards.'); }
      return { list, problems };
    } }),
    notes: () => { const its = Object.fromEntries(last.courses.map(c => [c.code, JSON.parse(device.written(c.folder || c.code))])); return { stamp: its, read: () => ({ written: its }) }; }, // which classes have something written with the pen
  };
  const items = () => last.courses.flatMap(c => c.groups.flatMap(g => g.units.flatMap(u => u.items.map(i => [`${c.code}|${i.id}`, i]))));
  const unitOf = key => last.courses.find(c => c.code === key.split('|')[0]).groups.flatMap(g => g.units).find(u => u.items.some(x => `${key.split('|')[0]}|${x.id}` === key));
  const fileOf = (course, at, kind) => { const u = last.courses.find(c => c.code === course).groups.flatMap(g => g.units).find(x => x.path === at); return [u, u.links.find(l => l.kind === kind && !l.gone)?.file]; };
  window.pane = {
    can: { vids: true, pen: true, window: false, apart: device.tablet(), add: false }, // vids from this device, or OneDrive, and a pen to write an answer with
    onDrop: () => {},
    adding: async () => null, // files are added on the computer. What another app shares with this one waits there (ShareActivity.java)
    status: () => status(),
    keys: async () => noKeys(),
    view: async () => { stamp = device.stamp(); const d = read(); takeMarks(); takeSpots(); top(); return d || { courses: [], problems: [] }; },
    mark: (key, done) => {
      const i = items().find(([k]) => k === key)?.[1];
      if (!i) return;
      let failed = '';
      try { mark(key, i, done, Date.now()); } catch (e) { failed = e.message; }
      changed();
      if (failed) device.say(`Couldn't save that progress: ${failed}.`);
    },
    plan: async (key, day) => { // put it on a day of the calendar, or take it off
      const i = items().find(([k]) => k === key)?.[1];
      if (!i) return;
      try {
        Object.assign(i, { planned: day, plannedSet: put(key, i, { planned: day }, Date.now(), i.plannedSet).set.planned });
      } catch (e) { device.say(`Couldn't save that day: ${e.message}.`); }
      changed();
    },
    sync: async () => { device.syncNow(); return ''; },
    signIn: () => device.drive(),
    fullscreen: () => {}, // it has the whole screen already
    also: () => {}, // it has no keys
    // a part of the panel on a screen of its own (apart.js, PartActivity.java)
    pop: async (id, where) => device.pop(id, JSON.stringify(where || null)),
    back: async id => { if (apart.OWN === id) device.left(await apart.leaving()); else device.shut(id); },
    tell: async (id, what, args, at) => device.tell(id, JSON.stringify([what, args, at]).slice(1, -1)),
    at: at => device.at(JSON.stringify(at)),
    mine: async () => JSON.parse(device.place()),
    began: () => device.began(),
    onApart: f => { window.apartNow = f; f(JSON.parse(device.parts())); }, // some can be open already, as after an update
    onCall: f => { window.called = f; },
    onAt: f => { window.atNow = f; },
    whole: on => device.whole(on), // Android's own bars, away or back
    map: async (course, at) => { // a chapter's whole concept map
      const [u, f] = fileOf(course, at, 'concept.map');
      return !f ? null : away(f) || maps.whole(maps.read(device.text(f)), u.items.filter(i => i.type === 'reading' && !i.optional));
    },
    courseMap: async course => {
      const f = last.courses.find(c => c.code === course).links.find(l => l.kind === 'course.map' && !l.gone)?.file;
      return !f ? null : away(f) || maps.course(device.text(f));
    },
    yours: async (kind, was) => { // one kind of what's yours, from every device
      if (!last) return null;
      const more = WITH[kind]?.(), now = JSON.stringify([device.stampOf(YOURS[kind].ext), more?.stamp]);
      return now === was ? null : { stamp: now, files: Object.fromEntries((YOURS[kind].whole ? [YOURS[kind].whole] : last.courses.map(c => c.code)).map(c => [c, keptHere.files(kind, c)])), problems: [], ...more?.read() };
    },
    keep: async (...a) => keptHere.say(...a), // kept here at once. It goes to OneDrive when you stop
    stopped: async kind => keptHere.stopped(kind),
    picture: async name => device.picture(CARDS + name),
    write: (course, path, head) => { const c = last.courses.find(x => x.code === course); device.pen(`${c.folder || c.code}/${path}`, head); },
    note: async (course, path) => { const c = last.courses.find(x => x.code === course); return device.note(`${c.folder || c.code}/${path}`); }, // a small picture of it
    guide: async (course, at) => { // its study guide's page
      const [, f] = fileOf(course, at, 'study.guide');
      return f ? away(f) || { html: device.text(f) } : null;
    },
    open: (key, { page, part, marks, at } = {}) => { // part: the section's of its wksht, or of the answers
      const i = items().find(([k]) => k === key)?.[1];
      if (!i) return;
      if (part && i.type === 'reading') {
        const [k, w] = items().find(([k, x]) => k.startsWith(`${key.split('|')[0]}|`) && x.type === 'wksht' && x.book === i.book && x.file && unitOf(key).items.includes(x)) || [];
        if (!w) return;
        if (part === 'answers') device.read(device.answers(w.file), i.part || 1, '', `${unitOf(key).label}: ${w.title}, answers`, false, '');
        else device.wksht(w.file, k, false, false, i.part || 1);
        return;
      }
      if (i.type === 'wksht' || i.type === 'vidwksht') { // its Mark completed button marks the vid it goes with, or the book's section
        const its = i.of ? `${key.split('|')[0]}|${i.of}` : key, of = items().find(([k]) => k === its)?.[1];
        if (i.file) device.wksht(i.file, of ? its : null, !!of?.done, !!i.of, 0);
        return;
      }
      if (i.type === 'vid') { if (i.file) device.vid(key, at > 0 ? at : -1); else device.web(rules.watchUrl(i, at)); return; }
      if (i.file && marks === null) device.say("The exact spot isn't marked for this one.");
      if (i.file) device.read(i.file, i.type === 'reading' ? page || rules.pageOf(i) || i.first || 0 : 0, key, i.section ? `${i.section} ${i.title}` : i.title, !!i.done, marks ? JSON.stringify(marks) : '');
    },
    link: (course, at, n, beside, page) => {
      const c = last.courses.find(x => x.code === course);
      const of = at == null ? c : c.groups.find(g => g.id === at) || c.groups.flatMap(g => g.units).find(u => u.path === at);
      if (of && of.links[n].file && page > 0 && /\.pdf$/i.test(of.links[n].file)) device.read(of.links[n].file, page, '', of.links[n].label, false, '');
      else if (of && of.links[n].file) device[beside ? 'openBeside' : 'open'](of.links[n].file);
    },
    settings: () => device.settings(),
    here: text => device.here(text), // where you are, each time you leave
    was: async () => device.was(), // and where you were, after an update, or when Android needed the room
    onChange: f => { changed = f; },
  };
  window.leaving = () => { leave(); if (apart.OWN) device.where(JSON.stringify(apart.where(apart.OWN))); for (const kind of Object.keys(YOURS)) keptHere.stopped(kind); }; // another app comes in front
  window.refresh = now => { if (now || device.stamp() !== stamp) changed(); };
  /** Back: out of what's open over the calendar, then the calendar, and on a phone from a chapter to the list. */
  window.goBack = () => { if (last && backOut()) return true; if (!last || apart.OWN || shape.is !== 'small' || document.body.classList.contains('atlist')) return false; document.body.classList.add('atlist'); return true; };
  window.synced = () => { top(); if (!last) return; tools.draw(); colors.load().then(is => is && redraw()); }; // how it's going, while it syncs
})();
