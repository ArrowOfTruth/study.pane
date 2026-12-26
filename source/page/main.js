'use strict';
const nav = document.querySelector('nav'), body = document.getElementById('body'), problems = document.getElementById('problems');
let data = { courses: [], problems: [] };
let at = JSON.parse(localStorage.getItem('at') || '{}'); // on this device: the course, side, and chapter shown last, the last one of every other side, and what is folded out

const { clock, counts, resumeAt, pageOf } = rules;
const hours = m => (m = Math.round(m), m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`);
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

const tag = by => by ? el('span.tag', `Extracurricular: ${by}`) : null;
/** A button for each of a course's, an exam's, or a chapter's files. */
const links = (c, at, all, k, but = []) => all.map((l, n) => l.gone || but.includes(l.kind) ? null : el('button.btn', { 'data-k': `${k}${n}`, title: l.label, onclick: () => pane.link(c.code, at, n) }, l.short || l.label, tag(l.by))).filter(Boolean);
const bar = (share, says) => el('div.bar', { role: 'img', 'aria-label': says }, el('i', { style: `width:${100 * share}%` }));
// The Android app shows this page too. Ask what the app can do (pane.can), never which one it is.
const plays = i => i.file && pane.can.vids; // else it opens on YouTube
const kept = i => i.file || !pane.can.vids; // whether your place in it is known: not for a vid the computer has no copy of
/** What only you can add to a course, in one line: how many chapters lack each kind of file. */
function toAdd(units) {
  const n = {};
  for (const w of units.flatMap(u => u.waiting)) n[w] = (n[w] || 0) + 1;
  const all = Object.entries(n).map(([w, k]) => `${w.toLowerCase()} (${k})`);
  return all.length ? el('p.missing.add', `Files only you can add: ${all.join(', ')}`) : null;
}

const SIDES = { lab: 'LAB', lec: 'LEC' }, WHOLE = { lab: 'Lab', lec: 'Lecture' }; // the lab and the lecture of a course are two separate views, always in this order
const sidesOf = c => Object.keys(SIDES).filter(s => c.groups.some(g => g.side === s));
/** The view a side has: only its exams or practicals. A course with nothing yet has one view, with no side. */
const groupsOf = (c, s) => c.groups.filter(g => !s || g.side === s);

const roomy = matchMedia('(min-width: 1100px)'); // whether there's room for the calendar, the map, or the guide beside a chapter
roomy.onchange = () => draw();
function side(list) { document.body.classList.toggle('atlist', list); sight(); } // a phone has room for the list or the chapter, not both

let picked = ''; // the course that was last brought into view
/** On a phone, many courses are wider than the screen. The row stays where you slid it (`from`), and the one you're in comes into view when you pick it, or come back to the list. */
function sight(from) {
  const row = document.querySelector('.courses'), mine = row.querySelector('[aria-pressed=true]')?.parentNode;
  if (!row.clientWidth) picked = ''; // it's out of sight, and forgets where it was
  if (!mine || !row.clientWidth) return;
  if (from !== undefined) row.scrollLeft = from;
  if (picked === mine.textContent) return;
  picked = mine.textContent;
  if (mine.offsetLeft < row.scrollLeft || mine.offsetLeft + mine.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = mine.offsetLeft + mine.offsetWidth / 2 - row.clientWidth / 2;
}
function keep() { localStorage.setItem('at', JSON.stringify(at)); }
/** Go to a course's lab or lecture, where you were in it last, or to one of its chapters. */
function show(course, s, unit) {
  side(!unit);
  const last = at.last || {}, k = `${course}|${s}`;
  if (unit) last[k] = unit;
  at = { ...at, course, side: s, unit: unit || last[k], last };
  tab = 'reading';
  keep();
  draw();
  document.querySelector('main').scrollTop = 0;
}
let tab = 'reading', past = false; // on a phone: which part of the chapter shows, and whether the sections you've read do

/** An exam or practical folds, and stays the way you left it on this device. */
const isOpen = (c, g) => (at.open || {})[`${c.code}|${g.id}`] ?? true;
function fold(c, g) { (at.open ||= {})[`${c.code}|${g.id}`] = !isOpen(c, g); keep(); draw(); }

/** The vid to go on with: the one played last here, or else one of this course's. */
function unfinished() {
  const all = data.courses.flatMap(c => c.groups.flatMap(g => g.units.flatMap(x => x.items.filter(i => i.type === 'vid' && kept(i) && resumeAt(i)).map(i => ({ c, x, i })))));
  const last = localStorage.getItem('lastvid') || '';
  return all.find(o => [o.i.id, `${o.c.code}|${o.i.id}`].includes(last)) || all.find(o => o.c.code === at.course) || all[0];
}
const minutesLeft = i => (i.minutes || 0) * (1 - i.share);
let now = null; // the chapter that shows

/** What the parts have for you right now, such as the notes of the class that's on. As time goes by it's asked again, and only something new is drawn. */
function soon(always) {
  const box = document.querySelector('.soon'), its = parts.all.map(p => p.top?.()).filter(Boolean), as = all => all.map(e => e.outerHTML).join('');
  if (always || as(its) !== as([...box.children])) box.replaceChildren(...its);
}
setInterval(() => { if (!document.hidden && !pressed) soon(); }, 20e3);

/** The line along the top: the courses, a vid to go on with that isn't in this chapter, what there is to do right now, and the row of buttons (tools.js). */
function ribbon() {
  soon(true);
  const go = document.getElementById('resume'), it = unfinished();
  go.hidden = !it || it.x === now;
  if (go.hidden) return;
  go.textContent = `Resume ${it.i.title}`;
  go.append(el('span.num', ` ${it.x.label}, ${plays(it.i) ? `at ${clock(it.i.at)}` : 'on YouTube'}`));
  go.title = `${it.c.name}, ${it.x.label} ${it.x.title}, stopped at ${clock(it.i.at)}`;
  go.onclick = () => open(it.c, it.i);
}

function draw() {
  const focus = document.activeElement && document.activeElement.dataset.k;
  problems.replaceChildren(...[...data.problems, ...parts.all.flatMap(p => p.problems?.() || [])].map(p => el('p', p)));
  const c = data.courses.find(x => x.code === at.course) || data.courses[0];
  if (!c) { ribbon(); body.replaceChildren(el('p', 'No course folders were found next to the pane.')); return; }
  const sides = sidesOf(c), was = at.side || (/\/lab\//.test(at.unit) ? 'lab' : ''), s = sides.includes(was) ? was : sides.includes('lec') ? 'lec' : sides[0] || '';
  const groups = groupsOf(c, s), units = groups.flatMap(g => g.units);
  const u = now = units.find(x => x.path === at.unit) || units[0] || null, g = groups.find(x => x.units.includes(u));
  ribbon();

  // a line for each course: its name, and then its lab and its lecture. This is the one place to pick them
  const row = document.querySelector('.courses'), from = row.scrollLeft;
  row.replaceChildren(...data.courses.map(x => {
    const has = sidesOf(x), pick = (y, text) => el(`button.btn${y ? `.${y}` : ''}`, { 'aria-pressed': x === c && y === s, 'aria-label': [x.name, SIDES[y]].filter(Boolean).join(' '), 'data-k': `${x.code}|${y}`, title: x.title || x.name, onclick: () => show(x.code, y) }, text);
    return el('div.course1', ...(has.length ? [el('span.name1', x.name), ...has.map(y => pick(y, SIDES[y]))] : [pick('', x.name)]));
  }));
  sight(from);

  // the chapters: round numbers in a strip, or on a phone a list with their names
  const it = unfinished();
  nav.replaceChildren(...[
    el('h1.phone', c.name, el('span', WHOLE[s] || '')),
    el('button.btn.phone.until', { 'data-k': 'untill', onclick: () => act('cal') }, icon(calendar.icon), el('span.what', g && calendar.until(c, g) || 'Calendar'), icon(NEXT)),
    study.ready() ? el('button.btn.phone.until', { 'data-k': 'cardsl', onclick: () => act('cards') }, icon(study.icon), el('span.what', `Flashcards: ${study.ready()} ready`), icon(NEXT)) : null,
    u && nowCard(c, s, g, u),
    it && el('div.card.film.phone', el('div.what', el('div', it.i.title), el('p.small.num', `${it.x.label}, stopped at ${clock(it.i.at)}`)), el('button.btn.dot', { 'data-k': 'goon', onclick: () => open(it.c, it.i) }, icon(PLAY), 'Resume')),
    ...groups.flatMap(x => {
      const all = x.units.map(counts), d = all.reduce((n, y) => n + y[0], 0), t = all.reduce((n, y) => n + y[1], 0), on = isOpen(c, x);
      return [el('h2', el('button.fold', { 'aria-expanded': on, 'data-k': `g${x.id}`, title: `${x.label}: ${d} of ${t} completed`, onclick: () => fold(c, x) }, el('span', x.label), t ? el('span.num', `${d} of ${t}`) : null)),
        on && x.units.length ? el('div.units', ...x.units.map(y => {
          const [n, m] = counts(y);
          return el('button.unit', { 'aria-current': y === u, title: `${y.label}: ${y.title}, ${n} of ${m} completed`, 'aria-label': `${y.label}: ${y.title}, ${n} of ${m} completed`, 'data-k': y.path, onclick: () => show(c.code, s, y.path) },
            el('span.no.num', { style: `--part:${m ? 100 * n / m : 0}%` }, y.label.replace(/^\D+/, '') || y.label), el('span.t', y.title), el('span.n.num', `${n} of ${m}`));
        })) : null];
    }),
    el('div.files.phone')].filter(Boolean));

  const wide = roomy.matches;
  body.replaceChildren(...[...(u ? unit(c, g, u, wide) : []), toAdd(units)].filter(Boolean));
  beside({ c, u, s, section: u && rules.current(sectionsOf(u)) });
  if (focus) document.querySelector(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function open(c, i, how) { if (i.type === 'vid') localStorage.setItem('lastvid', `${c.code}|${i.id}`); pane.open(`${c.code}|${i.id}`, how); }
/** Open the book at a printed page of this chapter. */
function openPage(c, u, printed) {
  const i = u.items.find(x => x.type === 'reading' && !x.optional && x.file && rules.pdfPage(x, printed));
  if (i) open(c, i, { page: rules.pdfPage(i, printed) });
}
/** Open the book where it says something: at, a flashcard's spot (places.py), stands out there. False if this chapter's book hasn't got that page. */
function openSpot(c, u, [page, marks], first = []) {
  const i = [...first, ...sectionsOf(u)].find(x => x.file && x.type === 'reading' && page >= x.first && page <= x.last);
  if (i) open(c, i, { page, marks });
  return !!i;
}
const sectionsOf = u => u.items.filter(i => i.type === 'reading' && !i.optional);
const pagesOf = i => /^[^\d]*\d+$/.test(i.printed) ? `p. ${i.printed}` : `pp. ${i.printed}`;

/** On a phone's list, the chapter you're in. */
function nowCard(c, s, g, u) {
  const [n, m] = counts(u);
  return el('div.card.now.phone', { title: 'Open it', onclick: () => show(c.code, s, u.path) }, el('div.what', el('p.small', `${u.label}, ${g.label}`), el('h3', u.title), bar(m ? n / m : 0, `${n} of ${m} completed`)),
    el('div.end', el('button.btn.dot.icon', { 'data-k': 'now', 'aria-label': `${u.label}: ${u.title}`, onclick: () => show(c.code, s, u.path) }, icon(GO)), el('p.small.num', `${n} of ${m}`)));
}

/** A half circle that fills up. */
function arc(n, m) {
  const s = icon('M10 60a46 46 0 0 1 92 0'), more = s.firstChild.cloneNode(), L = Math.PI * 46;
  s.setAttribute('viewBox', '0 0 112 66');
  more.setAttribute('class', 'wire full');
  more.setAttribute('stroke-dasharray', `${L * n / m} 999`);
  if (n) s.append(more);
  return el('div.arc.num', { role: 'img', 'aria-label': `${n} of ${m} completed` }, s, el('span', el('b', `${n}`), ` of ${m}`));
}

function unit(c, g, u, wide) {
  const [n, all] = counts(u), v = u.items.filter(i => i.type === 'vid');
  const box = i => el('label.tick', el('input', { type: 'checkbox', checked: !!i.done, 'data-k': `t${i.id}`, 'aria-label': `Completed: ${i.section || ''} ${i.title}`,
    onchange: e => pane.mark(`${c.code}|${i.id}`, e.target.checked) }));
  const button = (i, text, how, cls = '', k = '') => el(`button.btn${cls}`, { 'data-k': `o${k}${i.id}`, onclick: () => open(c, i, how) }, ...[].concat(text));
  /** The title, which opens it. */
  const title = (i, ...what) => i.file || i.type === 'vid' ? el('button.what', { 'data-k': `n${i.id}`, onclick: () => open(c, i) }, ...what) : el('div.what', ...what);

  // A section's part of the wksht goes with it, the way a vid's wksht goes with the vid
  const books = u.items.filter(i => i.type === 'reading'), main = books.filter(i => !i.optional), here = rules.current(main), film = rules.current(v);
  const itsWksht = i => { const w = i.part && u.items.find(x => x.type === 'wksht' && x.book === i.book);
    return w ? el('div.acts', button(i, 'Wksht', { part: 'wksht' }, '', 'w'), w.answers ? button(i, 'Answers', { part: 'answers' }, '', 'a') : null) : null; };
  const drag = (e, i) => calendar.drags(e, `${c.code}|${i.id}`); // onto a day of the calendar
  const line = (i, first) => drag(el(`div.row.sec${i.done ? '.isdone' : ''}${first ? '.past' : ''}`, box(i), title(i, el('span.at.num', el('strong', i.section), el('span', pagesOf(i))), el('span.t', i.title)), itsWksht(i)), i);
  const card = i => {
    const size = i.last - i.first + 1, to = i.last - (pageOf(i) || i.first) + 1;
    return drag(el('div.card.now', el('div.top2', box(i), el('div.what', el('h3', i.title), el('p.num', `${i.section}, ${pagesOf(i)}, ${pageOf(i) ? `${plural(to, 'page')} left of ${size}` : plural(size, 'page')}`))),
      bar(rules.readShare(i), `${size - to} of ${plural(size, 'page')} read`),
      el('div.end', itsWksht(i), i.file ? button(i, [icon(GO), `${pageOf(i) ? 'Resume' : 'Start'} at p. ${rules.printedAt(i, pageOf(i) || i.first)}`], undefined, '.dot') : null)), i);
  };
  const left = all => { const n = all.filter(i => !i.done).length; return el('span.soft.num', all.length ? (n ? `${n} of ${plural(all.length, 'section')} left` : 'All read') : ''); };
  const read = main.findIndex(i => !i.done), first = read < 0 ? main.length : read; // the ones before the first you haven't read: on a phone, one line until you ask
  const others = [...new Set(books.filter(i => i.optional).map(i => i.book))].map(b => books.filter(i => i.optional && i.book === b));
  const loose = u.items.filter(i => i.type === 'wksht' && i.file && !books.some(r => r.book === i.book && r.part)); // one that goes with no section
  const reading = el('section.reading', el('h2', 'Reading', left(main)), u.note && el('p.soft.note2', u.note),
    main.length || loose.length ? el(`div.list.secs${first > 1 && !past ? '.folded' : ''}`,
      first > 1 ? el('div.row.sum', el('span.what', `${main[0].section} to ${main[first - 1].section} read`), el('button.btn', { 'data-k': 'past', 'aria-expanded': past, onclick: () => { past = !past; draw(); } }, past ? 'Hide' : 'Show')) : null,
      ...main.map((i, n) => i === here ? card(i) : line(i, first > 1 && n < first)), ...loose.map(i => el('div.row.sec', el('span'), title(i, el('span.t', i.title)), el('div.acts', button(i, 'Wksht'))))) : null,
    ...others.flatMap(all => [el('h3', `Optional: ${all[0].bookName}`, left(all)), el('div.list.secs', ...all.map(i => line(i)))]), ...parts.all.map(p => p.line?.(c, u)));

  const min = v.filter(i => !i.done).reduce((n, i) => n + minutesLeft(i), 0);
  const watch = i => !plays(i) ? 'YouTube' : i.done ? 'Watch again' : resumeAt(i) ? `Resume at ${clock(i.at)}` : 'Watch';
  const vid = i => {
    const pc = Math.floor(i.share * 100), on = i === film, its = u.items.filter(x => x.of === i.id && x.file).map(w => button(w, w.label.replace(/^Wksht (.)/, (m, a) => a.toUpperCase())));
    const how = [i.minutes && hours(i.minutes), !kept(i) && 'no saved copy, opens on YouTube', kept(i) && pc > 0 && !i.done && `${pc}% watched`].filter(Boolean).join(', ');
    const says = [el('span.t', i.title), el('span.small.num', tag(i.by), el('span.how', how))];
    if (!on) return drag(el(`div.card.vid${i.done ? '.isdone' : ''}`, box(i), title(i, ...says), el('div.acts', ...its, i.done ? null : button(i, watch(i)))), i);
    return drag(el('div.card.film', el('div.top2', box(i), el('div.what', ...says)), kept(i) ? bar(i.share, `${pc}% watched`) : null,
      el('div.end', its.length ? el('div.acts', ...its) : null, button(i, [icon(PLAY), watch(i)], undefined, '.dot'))), i);
  };
  const vids = v.length ? el('section.vids', el('h2', 'Vids', el('span.soft.num', min >= 1 ? `${hours(min)} left` : v.every(i => i.done) ? 'All watched' : `${v.filter(i => !i.done).length} left`)), ...v.map(vid)) : null;

  // Where the section you're on fits: beside the chapter when there's room for the whole map, else its part of it here
  const fit = !wide && here && (u.fits || {})[here.section], own = fit && (fit.chain || fit.words);
  const its = kind => u.links.findIndex(l => l.kind === kind && !l.gone), opens = (kind, text) => its(kind) < 0 ? null : el('button.btn', { 'data-k': `f${kind}`, onclick: () => tools.open(kind) }, text);
  const where = own ? el('section.fits', el('h2', `Where ${here.section} fits`, el('div.acts', opens('study.guide', 'Study guide'), opens('concept.map', 'Concept map'))),
    el('div.card.vid.chain', fit.chain ? el('div.steps', ...fit.chain.map(([t, s, on]) => el(`div${on ? '.on' : ''}`, el('b', t), s ? el('span', s) : null))) : null,
      fit.words ? words(c, u, fit.words) : null)) : null;
  const files = [...links(c, u.path, u.links, 'l', ['wksht.answers', 'concept.map', 'study.guide']), ...links(c, g.id, g.links, g.id)];
  const more = files.length ? el('div.links', ...files) : null;

  document.querySelector('main').dataset.tab = tab;
  const pick = (id, text, n) => el('button.btn', { 'aria-pressed': tab === id, 'data-k': `tab${id}`, onclick: () => { tab = id; draw(); } }, text, n ? el('span.num', ` ${n} left`) : null);
  const go = unfinished(), ends = calendar.until(c, g);
  return [
    el('div.phone.over', el('button.btn.icon.tolist', { 'data-k': 'list', 'aria-label': 'All chapters', onclick: () => side(true) }, icon(BACK)), el('p.soft', `${u.label}, ${g.label}`),
      ...['concept.map', 'study.guide'].map(parts.of).map(p => its(p.id) < 0 ? null : el('button.btn.icon', { 'data-k': `top${p.id}`, 'aria-label': p.name, onclick: () => tools.open(p.id) }, icon(p.icon)))),
    el('div.head', el('div', el('div.where', el('p.soft', ends ? u.label : `${u.label}, ${g.label}`), ends ? el('button.btn.until', { 'data-k': 'until', title: `The calendar${hintOf(hot, 'cal')}`, onclick: () => act('cal') }, icon(calendar.icon), ends) : null), el('h1', u.title), u.notTested && el('p.soft', `Not on the tests: ${u.notTested}`)), all ? arc(n, all) : null),
    el('div.phone.tabs', pick('reading', 'Reading', main.filter(i => !i.done).length), v.length ? pick('vids', 'Vids', v.filter(i => !i.done).length) : null, files.length || where ? pick('files', 'Files') : null),
    wide || !(vids || where) ? el('div.cols', more, reading, vids) : el('div.cols.two', el('div', more, reading), el('div', vids, where)),
    u.notMade.length ? el('p.missing', `Not made yet: ${u.notMade.join(', ').toLowerCase()}`) : null,
    go ? el('div.phone.float', el('div.what', el('b', go.i.title), el('span.small.num', [go.x !== u && go.x.label, go.i.minutes && `${hours(minutesLeft(go.i))} left`].filter(Boolean).join(', '))),
      el('button.btn.film', { 'data-k': 'goin', 'aria-label': `Resume at ${clock(go.i.at)}`, onclick: () => open(go.c, go.i) }, icon(PLAY), clock(go.i.at))) : null];
}

/** Where you are, for coming back to it (pane.here): the page starts over when an update is installed, or when Android needed the room. Everything by its name, since the lists are read again. */
function whereabouts() {
  return { at, tab, looks, lately, big, list: document.body.classList.contains('atlist'), down: document.querySelector('main').scrollTop, parts: Object.fromEntries(parts.all.filter(p => p.where).map(p => [p.id, p.where()])) };
}
function leave() { for (const p of parts.all) p.done?.(); if (asked) pane.here(JSON.stringify(whereabouts())); }
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else soon(); });
addEventListener('pagehide', leave);
/** Back to where you were, once everything has been read. */
function comeBack(w) {
  ({ tab } = w);
  side(w.list);
  for (const p of parts.all) if (w.parts && w.parts[p.id]) p.resume(w.parts[p.id]);
  big = false;
  enlarge(w.big);
  draw();
  document.querySelector('main').scrollTop = w.down;
}

async function load(again) {
  if (again) for (const p of parts.all) p.forget?.();
  let back = null;
  if (!asked) try { back = JSON.parse(await pane.was() || 'null'); } catch { /* then it opens as it always does */ }
  if (back) { ({ at, looks } = back); lately = Object(back.lately); }
  hot = await pane.keys();
  data = await pane.view(again);
  data.asked = ++asked;
  if (pressed) late = true; else draw();
  for (const p of parts.all) if (await p.load?.()) { if (pressed) late = true; else draw(); } // your notes and the flashcards, when they or your answers changed
  if (back) comeBack(back);
}
let asked = 0;

// Drawing again puts new buttons in place of the old ones, so a click that has only begun would be lost. That's every click that
// also brings the window back to the front. So the list waits until the button or key is up.
let pressed = false, late = false, up = 0;
const press = on => { clearTimeout(up); pressed = on; if (!on && late) { late = false; draw(); } };
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => press(true), true);
for (const e of ['pointerup', 'pointercancel', 'keyup', 'click']) addEventListener(e, x => { clearTimeout(up); up = setTimeout(press, x.type === 'pointerup' && x.pointerType !== 'mouse' ? 350 : 0, false); }, true); // the click comes right after, or for a finger or a pen, a moment later
addEventListener('blur', () => press(false)); // the window's own, so not with true: pressing a button also takes the focus from the one used last
pane.onChange(() => load(false));
let seen = Date.now();
addEventListener('focus', () => { if (Date.now() - seen > 60000) { seen = Date.now(); load(true); } }); // new files in the course folders
load(true);
