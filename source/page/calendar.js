// The calendar: the first view beside a chapter, or a screen of its own where there's no room for that (map.js puts it there). A month or a week of every
// course: its classes, quizzes, and exams from schedule.md, and the sections and vids you put on a day yourself. It shows what's left, and never says when to do it.
'use strict';
const calendar = (() => {
  const two = { month: 'Month', week: 'Week' }, ON = 'M6 5.500h12a1.500 1.500 0 0 1 1.500 1.500v11a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V7A1.500 1.500 0 0 1 6 5.500zM4.500 10h15M8.500 3.500v4M15.500 3.500v4';
  const PLUS = 'M12 5.500v13M5.500 12h13', TICK = 'M5.500 12.500l4 4 9-9.500', SCREEN = 'M4 5h16v11H4zM12 16v3.500M8.500 19.500h7';
  let view = localStorage.getItem('calendar') === 'week' ? 'week' : 'month', today = dates.iso(new Date()), day = today, open = false, dialog = null; // open: the class day that a class in the week opened
  const side = { lec: 'LEC', lab: 'LAB' }, short = c => c.name.split(' ').pop(), find = (c, path) => c.groups.flatMap(g => g.units).find(u => u.path.endsWith(path));
  /** Midnight can pass while the pane is open. */
  function fresh() { const t = dates.iso(new Date()); if (t !== today) { if (day === today) day = t; today = t; } }
  const every = () => data.courses.flatMap(c => c.groups.flatMap(g => g.units.flatMap(u => u.items.filter(i => i.type === 'vid' || i.type === 'reading').map(i => ({ c, g, u, i, key: `${c.code}|${i.id}` })))));
  /** Draw it again. The keyboard stays in it, on the day if what it was on is gone. */
  function again() {
    const had = fit.contains(document.activeElement);
    frame();
    if (had && !fit.contains(document.activeElement)) (fit.querySelector(`[data-k="d${day}"]`) || fit.querySelector('.calhead button'))?.focus({ preventScroll: true });
  }
  const put = (key, to) => pane.plan(key, to);

  // ------------------------------------------------------------ in a few words

  /** "Ch 18, 28", "Ex 5-6", or a class's first word: "Review". */
  function brief(x) {
    if (!x.units.length) return (/^Ex [\d, -]*\d/.exec(x.title) || /^[^\s,;:]+/.exec(x.title) || [''])[0];
    const all = x.units.map(p => (find(x.c, p) || {}).label || p.replace(/^.*\/(\w)(\w)\./, (m, a, b) => `${a.toUpperCase()}${b} `));
    return [all[0], ...all.slice(1).map(l => l.replace(/^\D+/, ''))].join(', ');
  }
  /** "18-4", "Ex 27, 1", or "Lark 2". */
  function name({ u, i }) {
    if (i.type === 'reading') return /^\d/.test(i.section) ? i.section : `${u.label}, ${i.section.replace(/^Activity /, '')}`;
    const m = /^(.*?)(?:(?:, part (\d+))|[,:] .*)?$/.exec(i.title);
    return `${m[1].split(' ').pop()}${m[2] ? ` ${m[2]}` : ''}`;
  }
  const size = i => i.type === 'reading' ? pagesOf(i) : i.done ? 'Watched' : i.share > 0 ? `${hours(minutesLeft(i))} left` : i.minutes ? hours(i.minutes) : '';
  const time = x => (x.time || '').replace(/-.*/, ''), room = x => (x.room || '').split(' ').pop();
  const lower = s => s.replace(/(^|; )([A-Z])(?=[a-z])/g, (m, a, b) => a + b.toLowerCase()), plainly = s => s.toLowerCase().replace(/\bthe /g, '');
  const said = d => d === today ? 'Today' : d === dates.plus(today, 1) ? 'Tomorrow' : dates.say(d, { weekday: 'long' });
  const quizzes = xs => { const n = xs.flatMap(x => x.quiz ? [`${/\d+/.exec(x.quiz)[0]}`] : []); return n.length ? `Quiz ${n.sort((a, b) => a - b).join(', ')}` : ''; };

  /** Yellow for what to read next, orange for the vid to go on with, green for what's completed: the same as in the chapter. */
  let next = null, film = null;
  const kind = i => i.done ? 'done' : i === next ? 'now' : i === film ? 'film' : '';

  /** "Exam 1 in 9 days, about 1 h a day", for an exam or practical of a course. Nothing when it has no date. */
  function until(c, g) {
    fresh();
    const t = dates.tests([c]).find(x => x.id === g.id);
    if (!t) return '';
    const n = dates.between(today, t.day);
    return n < 0 ? `${g.label} was ${dates.say(t.day, { month: 'short', day: 'numeric' })}` : [`${g.label} ${dates.days(n)}`, dates.aDay(dates.left(g.units), today, t.day)].filter(Boolean).join(', ');
  }

  // ------------------------------------------------------------ going around

  function pick(d, focus) { day = d; again(); if (focus) fit.querySelector(`[data-k="d${d}"]`)?.focus({ preventScroll: true }); }
  function turn(n) { day = open ? dates.plus(day, n) : view === 'week' ? dates.plus(day, 7 * n) : dates.nextMonth(day, n); again(); top(); }
  function now1() { day = today; again(); top(); }
  function show(v) { view = v; open = false; localStorage.setItem('calendar', v); again(); top(); }
  /** The week's list starts at today, or at the day you came from. */
  function top() {
    const list = fit.querySelector('.days'), its = list && list.querySelector(`[data-day="${day}"]`);
    if (its && list.scrollHeight > list.clientHeight) list.scrollTop = its.offsetTop - list.offsetTop;
  }
  /** Drag a section or a vid onto a day, from the chapter too. */
  const drags = (e, key) => Object.assign(e, { draggable: true, ondragstart: ev => { ev.dataTransfer.setData('text/plain', key); ev.dataTransfer.effectAllowed = 'move'; ev.stopPropagation(); } });
  const takes = (e, d) => Object.assign(e, { ondragover: ev => { ev.preventDefault(); e.classList.add('drop'); }, ondragleave: () => e.classList.remove('drop'),
    ondrop: ev => { ev.preventDefault(); e.classList.remove('drop'); const key = ev.dataTransfer.getData('text/plain'); if (every().some(o => o.key === key)) put(key, d); } });
  addEventListener('keydown', e => {
    if (dialog || !fit.querySelector('.cal') || !(big || fit.contains(document.activeElement)) || e.ctrlKey || e.altKey || e.metaKey) return;
    const f = { PageUp: () => turn(-1), PageDown: () => turn(1), Home: now1 }[e.key];
    if (f) { e.preventDefault(); f(); }
  });

  // ------------------------------------------------------------ what is on a day

  /** A section or a vid you put on a day. The arrow keys move it to the day before or after. */
  function own(o) {
    const { c, u, i, key } = o, k = kind(i), by = { ArrowLeft: -1, ArrowRight: 1 };
    return drags(el(`div.own${k ? `.${k}` : ''}`, { tabindex: 0, 'data-k': `w${key}`, role: 'group', 'aria-label': `${name(o)}: ${i.title}. Left and right arrow move it a day.`,
      onkeydown: async e => { const n = by[e.key]; if (!n || !i.planned) return; e.preventDefault(); day = dates.plus(i.planned, n); await put(key, day); fit.querySelector(`[data-k="w${CSS.escape(key)}"]`)?.focus(); } },
    el('label.tick', el('input', { type: 'checkbox', checked: !!i.done, 'data-k': `ct${key}`, 'aria-label': `Completed: ${name(o)}`, onchange: e => pane.mark(key, e.target.checked) })),
    el('button.what', { 'data-k': `co${key}`, title: `${u.label}: ${i.title}`, onclick: () => main.open(c, i) }, el('strong', i.type === 'vid' ? i.title.replace(/^([^:]+): .*/, '$1') : name(o)), el('span.small.num', size(i)), i.type === 'vid' && !/: /.test(i.title) ? null : el('span.t', i.title.replace(/^[^:]{1,20}: /, i.type === 'vid' ? '' : '$&'))),
    el('button.btn.icon', { 'data-k': `cm${key}`, 'aria-label': `Move ${name(o)} to another day`, title: 'Move it to another day', onclick: () => move(key) }, icon(ON))), key);
  }
  const add = d => el('button.plus', { 'data-k': `a${d}`, 'aria-label': `Put something on ${dates.long(d)}`, title: 'Put a section or a vid here', onclick: () => choose(d) }, icon(PLUS));

  /** A class in the week: a click opens what it covers. */
  const lesson = (x, d) => el(`button.lesson${x.test ? '.test' : ''}`, { 'data-k': `l${d}${x.c.code}${x.side}`, onclick: () => { day = d; open = true; again(); } },
    el('span.small.num', [time(x), room(x)].filter(Boolean).join(', ')), el('strong', `${short(x.c)} ${x.test || side[x.side]}`), x.test ? null : el('span.t', x.units.length ? `${brief(x)}, ${lower(x.title)}` : x.title), x.quiz ? el('b', x.quiz.split(',')[0]) : null);

  /** What a class covers: its chapter in the txtbk or the lab manual, each section at its page, and the professor's slides. */
  function covers(x, d) {
    const { c } = x, units = x.units.map(p => find(c, p)).filter(Boolean), g = x.test && c.groups.find(y => y.id === x.id);
    const head = [el('p.soft.small.num', [`${c.name} ${side[x.side]}`, x.time, room(x)].filter(Boolean).join(', ')),
      el('div.over3', el('h3', units.length ? units.map(u => u.title).join('; ') : x.title), x.quiz ? el('span.tag2', x.quiz) : null)], own1 = x.test ? null : notes.button(c, x.side, d);
    if (x.test) return el('section', ...head, g ? el('div.list', ...g.units.filter(u => !u.notTested).map(u => el('button.row.line', { 'data-k': `t${c.code}${u.path}`, onclick: () => leave(c, x.side, u) }, el('strong.num', u.label), el('span.t', u.title), el('span.soft.num', counts(u).join(' of '))))) : null, study.exam(c, g));
    return el('section', ...head, own1, units.length && !plainly(x.title).split('; ').every(p => units.some(u => plainly(u.title).includes(p))) ? el('p.soft', x.title) : null, ...units.map(u => {
      const main1 = sectionsOf(u), slides = u.links.map((l, n) => ({ l, n })).filter(({ l }) => l.kind === 'lecture' && !l.gone), k = `${c.code}${x.side}`;
      return el('div', main1.length ? el('div.list', el('div.row', el('strong.what', `${x.side === 'lab' ? 'Lab manual' : 'Txtbk'}, ${u.label}`), main1[0].file ? el('button.btn.main', { 'data-k': `b${k}${u.path}`, onclick: () => main.open(c, main1[0], { page: main1[0].first }) }, icon(GO), 'Open') : null),
        ...main1.map(i => el(i.file ? 'button.row.line' : 'div.row.line', { 'data-k': `s${k}${i.id}`, title: `Open the book at ${pagesOf(i)}`, onclick: i.file && (() => main.open(c, i, { page: i.first })) }, el('strong.num', i.section.replace(/^Activity /, '')), el('span.t', i.title), el('span.soft.num', i.printed)))) : null,
      ...(slides.length ? slides.map(({ l, n }) => el('button.btn.slides', { 'data-k': `p${k}${u.path}${n}`, onclick: () => pane.link(c.code, u.path, n) }, icon(SCREEN), l.label)) : [el('p.none2', icon(SCREEN), `${c.dates.by || 'The professor'}'s slides: not added yet`)]));
    }));
  }
  /** To a chapter, from an exam's list of them. */
  function leave(c, s, u) { if (!roomy.matches) enlarge(false); main.show(c.code, s, u.path); }

  /** All of one day: what you put on it, then its classes. */
  function whole(d, all, head = true) {
    const { classes, off } = dates.on(data.courses, d), its = all.filter(o => o.i.planned === d);
    const extra = data.courses.flatMap(c => ['lec', 'lab'].filter(s => notes.has(c, s, d) && !classes.some(x => x.c === c && x.side === s && !x.test)).map(s => ({ c, side: s }))); // notes of a class that isn't in the schedule
    const after = classes.length ? null : data.courses.flatMap(c => (c.dates || { days: [] }).days.filter(x => !x.off && x.day > d).map(x => x.day)).sort()[0];
    return el('div.whole', head ? el('div.over3', el('h2', dates.long(d)), el('span.soft.small', d === today ? 'Today' : dates.days(dates.between(today, d)).replace(/^in -(\d+) days$/, (m, n) => n === '1' ? 'yesterday' : `${n} days ago`))) : null,
      off ? el('p', off) : null, el('div.mine', ...its.map(own), add(d)), ...classes.map(x => covers(x, d)), ...extra.map(o => notes.button(o.c, o.side, d, `${short(o.c)} ${side[o.side]}`)),
      after && !off ? el('button.btn.nextclass', { 'data-k': 'nextclass', onclick: () => { day = after; again(); } }, `Next class: ${dates.short(after)}`, icon(NEXT)) : null);
  }

  // ------------------------------------------------------------ the month, the week, and what's still left

  function monthOf(all) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }, weeks = dates.month(day), label = d => dates.say(d, { weekday: 'short' });
    const cell = d => {
      const { classes, off } = dates.on(data.courses, d), its = all.filter(o => o.i.planned === d), test = classes.find(x => x.test), kinds = [...new Set(its.map(o => kind(o.i)))];
      const byCourse = [...new Set(classes.map(x => x.c))].map(c => [c, quizzes(classes.filter(x => x.c === c))]).filter(([, q]) => q);
      const full = [dates.long(d), off, ...classes.map(x => `${x.c.name} ${x.test || `${side[x.side]} ${brief(x)}`}`), ...byCourse.map(([c, q]) => `${short(c)} ${q}`), classes.some(x => notes.has(x.c, x.side, d)) && 'with notes', ...its.map(name)].filter(Boolean).join(', ');
      return takes(el(`button.day${d.slice(0, 7) !== day.slice(0, 7) ? '.out' : ''}${d === today ? '.today' : ''}${test ? '.hastest' : ''}`, { 'data-k': `d${d}`, 'data-day': d, 'aria-pressed': d === day, 'aria-label': full, onclick: () => pick(d),
        onkeydown: e => { const n = step[e.key]; if (n) { e.preventDefault(); pick(dates.plus(d, n), true); } } },
      el('span.no.num', `${+d.slice(8)}`), test ? el('span.word', test.test.split(' ')[0] === 'Exam' ? 'Exam' : 'Lab') : null,
      el('span.lines', off ? el('span.soft', off) : null, ...classes.map(x => x.test ? el('span.test', ...x.test.split('tical').flatMap((s, n) => n ? [el('i', 'tical'), s] : [`${short(x.c)} ${s}`])) : el('span', el('b', short(x.c), el('i', ` ${side[x.side]}`)), ` ${brief(x)}`)), ...byCourse.map(([c, q]) => el('span.soft', `${short(c)} ${q}`))),
      el('span.chips', ...kinds.map(k => el(`span.chip${k ? `.${k}` : ''}`, k === 'done' ? icon(TICK) : null, its.filter(o => kind(o.i) === k).map(name).join(', ')))),
      el('span.dots', classes.length && !test ? el(`i${classes.some(x => notes.has(x.c, x.side, d)) ? '.noted' : ''}`) : null, ...kinds.map(k => el(`i.mine2${k ? `.${k}` : ''}`)))), d);
    };
    return el('div.grid', { role: 'group', 'aria-label': dates.say(day, { month: 'long', year: 'numeric' }) }, ...weeks[0].map(d => el('span.name', el('span', label(d)), el('abbr', { 'aria-hidden': 'true' }, label(d)[0]))), ...weeks.flat().map(cell));
  }

  const weekOf = all => el('div.days', ...dates.week(day).map(d => {
    const { classes, off } = dates.on(data.courses, d), its = all.filter(o => o.i.planned === d);
    return takes(el(`section.oneday${d === today ? '.today' : ''}`, { 'data-day': d }, el('button.dayname', { 'data-k': `d${d}`, title: 'Open the day', onclick: () => { day = d; open = true; again(); } }, el('span', said(d)), el('span.num', el('i', `${dates.say(d, { month: 'short' })} `), el('b', `${+d.slice(8)}`))),
      off ? el('p.soft', off) : null, ...classes.map(x => x.test ? lesson(x, d) : el('div.lesson1', lesson(x, d), notes.small(x.c, x.side, d))), classes.length ? el('hr') : null, ...its.map(own), add(d)), d);
  }));

  function stillLeft() {
    const all = dates.tests(data.courses).filter(t => t.day >= today), breaks = [...new Set(data.courses.flatMap(c => (c.dates || { days: [] }).days.filter(d => d.off && d.to >= today).map(d => `${d.day}|${d.to}|${d.off}`)))];
    if (!all.length) return null;
    const card = t => {
      const g = t.c.groups.find(x => x.id === t.id), its = g && dates.left(g.units), a = its && dates.aDay(its, today, t.day);
      const what = its && [its.sections && plural(its.sections, 'section'), its.film >= 1 && `${its.film < 60 ? hours(its.film) : `${(its.film / 60).toFixed(1).replace('.0', '')} h`} of vids`].filter(Boolean).join(', ');
      return el('button.test2', { 'data-k': `e${t.c.code}${t.id}`, onclick: () => { view === 'month' ? pick(t.day) : (day = t.day, open = true, again()); } }, el('strong', `${t.c.name} ${t.test}`), el('span.soft.small.num.on2', dates.short(t.day)), el('span.big2.num', dates.days(dates.between(today, t.day))),
        el('span.small.num.what2', its ? what || 'Nothing left' : '', a ? el('span.soft', a) : null));
    };
    const line = (text, d, to) => ({ d, e: el('div.later', el('span', text), el('span.soft.num', dates.say(d, { month: 'short', day: 'numeric' }) + (to ? `–${+to.slice(8)}` : ''))) });
    const later = [...all.slice(3, 6).map(t => line(`${t.c.name} ${t.test}`, t.day)), ...breaks.map(b => b.split('|')).map(([d, to, off]) => line(off, d, to))].sort((a, b) => a.d < b.d ? -1 : 1);
    return el('section.left', el('h2', 'Still left'), ...all.slice(0, 3).map(card), ...later.map(x => x.e));
  }

  /** The calendar as it is now, for the panel. */
  function draw() {
    fresh();
    const was = [...fit.querySelectorAll('.cal [data-scroll]')].map(e => [e.dataset.scroll, e.scrollTop]);
    next = now && rules.current(sectionsOf(now));
    film = (unfinished() || {}).i || now && rules.current(now.items.filter(i => i.type === 'vid'));
    const all = every(), planned = all.filter(o => o.i.planned), week = dates.week(day), tentative = data.courses.some(c => c.dates && c.dates.tentative);
    const month = d => dates.say(d, { month: 'long' }), title = open ? (roomy.matches ? dates.long(day) : dates.short(day)) : view === 'month' ? dates.say(day, { month: 'long', year: 'numeric' }) : week.includes(today) && !(big && roomy.matches) ? 'This week' : `${month(week[0])} ${+week[0].slice(8)} to ${month(week[6]) === month(week[0]) ? '' : `${month(week[6])} `}${+week[6].slice(8)}`;
    const step = (d, n, says) => el('button.btn.icon', { 'data-k': `turn${n}`, 'aria-label': says, title: `${says} (${n < 0 ? 'Page Up' : 'Page Down'})`, onclick: () => turn(n) }, icon(d)), unit = open ? 'day' : view;
    const seg = el('div.either', { role: 'group', 'aria-label': 'The calendar shows' }, ...Object.entries(two).map(([v, text]) => el('button.btn', { 'aria-pressed': view === v && !open, 'data-k': `v${v}`, title: 'V switches between them', onclick: () => show(v) }, text)), el('button.btn.phone', { 'data-k': 'today2', onclick: now1 }, 'Today'));
    const head = el('div.calhead', open ? el('button.btn.icon', { 'data-k': 'toweek', 'aria-label': 'Back to the week', title: 'Back (Esc)', onclick: back }, icon(BACK)) : null,
      el('div.what', el('p.soft.small', open ? `In class${tentative ? ', tentative' : ''}` : tentative ? 'Dates are tentative' : 'Every course'), el('h2', title)),
      step(BACK, -1, `The ${unit} before`), el('button.btn', { 'data-k': 'today', title: 'Today (Home)', onclick: now1 }, 'Today'), step(NEXT, 1, `The next ${unit}`), seg);
    const cal = el(`div.cal.${open ? 'one' : view}`, head, open ? el('div.calbody', { 'data-scroll': 'one' }, whole(day, planned, false))
      : view === 'month' ? el('div.calbody', monthOf(planned), el('div.under', { 'data-scroll': `m${day}` }, whole(day, planned), stillLeft())) : el('div.calbody', weekOf(planned), stillLeft()));
    if (!open && view === 'week') cal.querySelector('.days').dataset.scroll = `w${week[0]}`;
    queueMicrotask(() => { for (const [k, y] of was) { const e = cal.querySelector(`[data-scroll="${k}"]`); if (e) e.scrollTop = y; } if (dialog) dialog.fill(); });
    return cal;
  }
  /** To a day, from the notes of a class on it. */
  function at(d) { day = d; tools.open('calendar'); }
  /** Back: out of a class day to the week. False when there was none open. */
  function back() { if (dialog) { dialog.close(); return true; } if (!open) return false; open = false; again(); top(); return true; }

  // ------------------------------------------------------------ putting something on a day

  /** A panel over the page: `build` gives what's in it, now and after each change. */
  function ask(build) {
    if (dialog) dialog.close();
    const d = el('dialog.ask'), from = document.activeElement && document.activeElement.dataset.k;
    d.fill = () => { const f = d.contains(document.activeElement) && document.activeElement.dataset.k, y = d.querySelector('.pickfrom')?.scrollTop; d.replaceChildren(...build().filter(Boolean)); if (y) d.querySelector('.pickfrom').scrollTop = y; if (f) d.querySelector(`[data-k="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); };
    d.onclose = () => { d.remove(); if (dialog === d) dialog = null; if (from) document.querySelector(`[data-k="${CSS.escape(from)}"]`)?.focus({ preventScroll: true }); };
    d.onclick = e => { if (e.target === d) d.close(); }; // beside it
    document.body.append(d);
    dialog = d;
    d.fill();
    d.showModal();
    const f = fit.getBoundingClientRect();
    if (innerWidth > 640 && !fit.hidden) d.style.marginRight = `${Math.max(12, innerWidth - f.right + (f.width - d.offsetWidth) / 2)}px`;
  }

  /** Move a section or a vid to another day, or take it off. */
  function move(key) {
    const get = () => every().find(o => o.key === key), first = get().i.planned;
    let to = first ? dates.plus(first, 1) : today, shown = to;
    ask(() => {
      const o = get(), on = o.i.planned, tests = dates.tests(data.courses), step = (d, n, says) => el('button.btn.icon', { 'data-k': `mt${n}`, 'aria-label': says, title: says, onclick: () => { shown = dates.nextMonth(shown, n); dialog.fill(); } }, icon(d));
      return [el('h2', on ? `Move ${name(o)}` : `Put ${name(o)} on a day`), el('p.soft', on ? `Now on ${dates.long(on)}` : o.i.title),
        el('div.over3', step(BACK, -1, 'The month before'), el('h3', dates.say(shown, { month: 'long', year: 'numeric' })), step(NEXT, 1, 'The next month')),
        el('div.small3', ...dates.month(shown)[0].map(d => el('span.soft', dates.say(d, { weekday: 'short' })[0])), ...dates.month(shown).flat().map(d => {
          const t = tests.find(x => x.day === d);
          return el(`button.num${d.slice(0, 7) !== shown.slice(0, 7) ? '.out' : ''}${d === on ? '.on' : ''}`, { 'data-k': `md${d}`, 'aria-pressed': d === to, 'aria-label': dates.long(d) + (t ? `, ${t.c.name} ${t.test}` : ''), onclick: () => { to = d; dialog.fill(); }, ondblclick: () => { put(key, d); dialog.close(); } }, `${+d.slice(8)}`, t ? el('small', t.test.startsWith('Exam') ? 'exam' : 'lab') : null);
        })),
        el('div.end2', on ? el('button.btn', { 'data-k': 'off', onclick: () => { put(key, null); dialog.close(); } }, 'Take it off') : null, el('button.btn.main', { 'data-k': 'to', onclick: () => { put(key, to); dialog.close(); } }, icon('M5 12h14M13 6l6 6-6 6'), dates.short(to))),
        el('p.soft.small.keys', 'Or drag it, or press ← or → to move it a day.')];
    });
  }

  /** Choose sections and vids for a day, from any chapter. */
  function choose(d) {
    const places = data.courses.flatMap(c => sidesOf(c).flatMap(s => groupsOf(c, s).flatMap(g => g.units.map(u => ({ c, s, id: `${c.code}|${u.path}`, text: `${u.label}: ${u.title}` })))));
    let from = now && (places.find(p => p.id === `${(it || {}).c?.code}|${now.path}`) || places.find(p => p.id.endsWith(`|${now.path}`)) || {}).id || (places[0] || {}).id;
    ask(() => {
      const all = every().filter(o => `${o.c.code}|${o.u.path}` === from && !o.i.optional && (!o.i.done || o.i.planned === d)), groups = [...new Set(places.map(p => `${p.c.name} ${side[p.s] || ''}`))];
      const pickFrom = el('select', { 'aria-label': 'Chapter', 'data-k': 'from', onchange: e => { from = e.target.value; dialog.fill(); } }, ...groups.map(g => { const e = el('optgroup', { label: g }); e.append(...places.filter(p => `${p.c.name} ${side[p.s] || ''}` === g).map(p => el('option', { value: p.id }, p.text))); return e; }));
      pickFrom.value = from;
      return [el('h2', `Put on ${dates.short(d)}`), pickFrom, el('div.pickfrom', ...all.map(o => {
        const here = o.i.planned === d;
        return el('button.row.line', { 'aria-pressed': here, 'data-k': `f${o.key}`, onclick: () => put(o.key, here ? null : d) }, here ? icon(TICK) : icon(o.i.type === 'vid' ? PLAY : PLUS), el('strong.num', o.i.type === 'vid' ? '' : o.i.section.replace(/^Activity /, '')), el('span.t', o.i.title), el('span.soft.num', o.i.planned && !here ? dates.short(o.i.planned) : size(o.i)));
      }), all.length ? null : el('p.soft', 'Everything here is completed.')),
        el('div.over3.other', el('span.soft', 'Or take notes:'), el('div.acts', ...data.courses.flatMap(c => sidesOf(c).filter(s => !dates.on([c], d).classes.some(x => x.side === s && !x.test)).map(s => el('button.btn', { 'data-k': `on${c.code}${s}`, onclick: () => { dialog.close(); notes.open(c, s, d); } }, `${short(c)} ${side[s]}`))))), el('div.end2', el('button.btn.main', { 'data-k': 'okay', onclick: () => dialog.close() }, 'Done'))];
    });
  }

  const where = () => ({ on: today, day, open }), resume = w => { if (w.on === today) ({ day, open } = w); }; // on another day, it starts at that one
  const flip = () => show(view === 'month' ? 'week' : 'month');
  const main = { open: (...a) => window.open(...a), show: (...a) => window.show(...a) }; // main.js's own
  return { id: 'calendar', k: 'cal', name: 'Calendar', key: 'cal', icon: ON, draw, back, where, resume, acts: { calview: flip },
    menu: () => [['Month', () => show('month')], ['Week', () => show('week')], ['Today', now1]],
    until, drags, at, move, ask, show };
})();
parts.add(calendar);
