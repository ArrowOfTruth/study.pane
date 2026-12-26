// The calendar's colors, chosen in Settings: one for each course, and one for each kind of item. Only from the two lists approved by the user (2026.12.26), so none is ever too close to another. Each color is
// used once in its list: picking one that's taken makes the two trade places. The colors themselves are in style.css. Everywhere but in the calendar, what they mean stays as it is.
//   Each device keeps its own choice in devices/<device>/all.colors.json, one file for all the courses, and the newest choice of each list counts on every device:
//     { version, courses: { is: { "kite.101": 1 }, at }, items: { is: [1, 2, 3, 4, 5, 6], at } }     is: null once it was put back. at: when, in ms
'use strict';
if (typeof module !== 'undefined') { globalThis.YOURS ||= require('./yours.js'); globalThis.dates ||= require('./dates.js'); }
const colors = (() => {
  const FORMAT = 1, ALL = 'all', LISTS = ['courses', 'items'];
  const LIGHT = ['Lime', 'Pink', 'Sky', 'Lavender', 'Aqua', 'Green']; // --course-1 to 6
  const DEEP = [['Blue', 'read'], ['Purple', 'lab'], ['Red', 'quiz'], ['Slate', 'accent'], ['Brown', 'vid'], ['Green', 'done']]; // and each one's name in style.css
  /** The kinds of items, in the order of their first colors: its name in the calendar's styles (--is-read), what it's called, and an example. */
  const ITEMS = [['read', 'Lecture and reading', 'Ch 18'], ['lab', 'Lab', 'Ex 32'], ['quiz', 'Quiz', 'Quiz 1'], ['exam', 'Exam or practical', 'Exam 1'], ['vid', 'Vid', 'Vid 2'], ['done', 'Completed', '18-2']];
  const FIRST = ITEMS.map((_, n) => n + 1);

  // ------------------------------------------------------------ the rules, for the pages, the computer, and the tests

  const one = n => FIRST.includes(n);
  const fits = x => !!x && LISTS.includes(x.list) && Number.isFinite(x.at) && (x.is === null || (x.list === 'items' ? Array.isArray(x.is) && x.is.length === 6 && FIRST.every(n => x.is.includes(n))
    : !!x.is && typeof x.is === 'object' && !Array.isArray(x.is) && Object.values(x.is).every(one)));
  /** A device's file. It throws when it can't be read, or a newer version wrote it, so it's never written over. A list that makes no sense is left out. */
  function parse(text) {
    const d = JSON.parse(text);
    if (!d || !(d.version > 0)) throw new Error('not a file of colors');
    if (d.version > FORMAT) throw new Error('a newer version of the pane wrote it');
    return { version: FORMAT, ...Object.fromEntries(LISTS.filter(l => d[l] && fits({ list: l, ...d[l] })).map(l => [l, { is: d[l].is, at: d[l].at }])) };
  }
  const newer = (a, b) => !a || b.at > a.at || b.at === a.at && JSON.stringify(b.is) > JSON.stringify(a.is) ? b : a; // at the very same moment, every device still has to pick the same one
  const join = (d, more) => { for (const l of LISTS) if (more[l]) d[l] = newer(d[l], more[l]); return d; };
  // A change is { list, is, at }
  YOURS.colors = { what: 'colors', ext: '.colors', safe: 'colors.json', whole: ALL, blank: () => ({ version: FORMAT }), parse, fits, join, text: ({ courses, items }) => JSON.stringify({ version: FORMAT, courses, items }, null, 1) + '\n',
    add: (waits = {}, { list, is, at }) => join(waits, { [list]: { is, at } }), mark: d => LISTS.map(l => d[l] && d[l].at) };
  /** What counts, from every device's file, [{ device, text }]: { courses, items, problems }. */
  function gather(files) {
    const out = { problems: [] };
    for (const { device, text } of files) try { join(out, parse(text)); } catch (e) { out.problems.push(`The calendar's colors from ${device} can't be read (${e.message}).`); }
    return out;
  }
  /** Give one of a list color n: { is: the whole list as it is then, with: the one it traded places with, if any }. now: { name: color } or [color, ...]. */
  function trade(now, who, n) {
    const is = Array.isArray(now) ? [...now] : { ...now }, other = Object.keys(is).find(k => is[k] === n && k !== String(who));
    if (other !== undefined) is[other] = is[who];
    is[who] = n;
    return { is, with: other };
  }

  // ------------------------------------------------------------ the page

  let chosen = { problems: [] }, stamp = '';
  /** Which of the six light colors each course has: { "kite.101": 1 }. */
  const of = courses => dates.colors(courses, chosen.courses?.is);
  const items = () => chosen.items?.is || FIRST;
  /** The calendar's bars go by --is-read and so on, and without them by the first colors. */
  function put() { ITEMS.forEach(([id], n) => { const s = document.documentElement.style; if (chosen.items?.is) s.setProperty(`--is-${id}`, `var(--${DEEP[items()[n] - 1][1]})`); else s.removeProperty(`--is-${id}`); }); }
  /** Read them again. True when any changed. */
  async function load() {
    const d = await pane.yours('colors', stamp);
    if (!d) return false;
    stamp = d.stamp;
    const now = gather(d.files[ALL] || []), same = JSON.stringify(now) === JSON.stringify(chosen);
    chosen = now;
    put();
    return !same;
  }
  /** Choose a whole list, or null to put it back. It counts here at once, and goes to the other devices. */
  async function choose(list, is) {
    const at = Math.max(Date.now(), (chosen[list]?.at || 0) + 1); // also after a device whose clock is ahead
    chosen = { ...chosen, [list]: { is, at } };
    put();
    return await pane.keep('colors', ALL, { list, is, at }) || await pane.stopped('colors') || '';
  }

  /** What Settings has for it: a week as it looks, and a row for each course and each kind of item with its colors to pick from. draw(): show it again, for these courses. */
  function choices() {
    const root = el('section.colors'), said = el('p.small', { role: 'status' });
    let courses = [];
    const short = c => c.name.split(' ').pop();
    const bar = (kind, c, text) => el(`span.entry.${kind}`, { 'data-course': of(courses)[c.code] }, el('b.co', short(c)), ' ', el('span.words1', text));
    const KIND = { read: 'read', lab: 'lab', quiz: 'quiz1', exam: 'test', vid: 'vid', done: 'done' };
    const pick = async (list, is, says) => {
      const wait = choose(list, is);
      said.textContent = says;
      draw();
      const wrong = await wait;
      if (wrong) said.textContent = `That couldn't be saved: ${wrong}`;
    };
    /** One of them, with its line as it looks now and the six colors. all: [[its key, its name], ...] of its list. */
    const row = (list, names, now, all, [who, name], look, color) => el('div.row.crow', el('div.who', look, el('span.what', name)), el('div.swatches', { role: 'group', 'aria-label': name }, ...names.map((c, i) => {
      const n = i + 1, on = now[who] === n, has = !on && all.find(([k]) => now[k] === n), t = has ? `${c}: ${has[1]} has it, so they trade places` : c;
      return el(`button.sw${list === 'items' ? '.deep' : ''}`, { 'data-k': `${list}.${who}.${n}`, 'aria-pressed': on, 'aria-label': t, title: t, style: `--of: var(--${color(i)})`, onclick: () => {
        if (on) return;
        const got = trade(now, who, n), other = got.with !== undefined && all.find(([k]) => String(k) === got.with);
        pick(list, got.is, `${name} is ${c.toLowerCase()} now${other ? `, and ${other[1]} is ${names[got.is[got.with] - 1].toLowerCase()}` : ''}.`);
      } }, on ? icon('M5.5 12.500l4 4 9-9.500') : null);
    })));
    const part = (list, name, first, ...rows) => [el('div.headrow', el('h3', name), el('button.btn', { 'data-k': `${list}.back`, 'aria-label': `Put back: ${name}`, onclick: () => pick(list, null, `${name}: back to how they started.`), ...(first ? { disabled: '' } : {}) }, 'Put back')), el('div.list', ...rows)];
    function draw(its = courses) {
      const at = root.contains(document.activeElement) && document.activeElement.dataset.k;
      courses = its;
      root.hidden = !courses.length;
      if (root.hidden) return;
      const a = courses[0], b = courses[1] || a, mine = of(courses), all = courses.map(c => [c.code, c.name]), kinds = ITEMS.map(([, name], n) => [n, name]);
      const week = [['Mon', ['read', a], ['vid', a], ['done', b]], ['Tue', ['quiz', a], ['lab', a], ['read', b]], ['Wed', ['read', a], ['quiz', b]], ['Thu', ['exam', a], ['vid', b], ['read', b]], ['Fri', ['exam', b], ['done', a]]];
      root.replaceChildren(el('h2', 'Calendar colors'), el('p.soft', 'Each color is used once. Pick one that something else has, and the two trade places. They change on every device.'),
        el('div.list.sample', { 'aria-hidden': 'true' }, ...week.map(([d, ...its]) => el('div', el('span.no', d), ...its.map(([k, c]) => bar(KIND[k], c, ITEMS.find(x => x[0] === k)[2]))))),
        ...part('courses', 'Courses', JSON.stringify(mine) === JSON.stringify(dates.colors(courses)), ...courses.map((c, n) => row('courses', LIGHT, mine, all, all[n], bar('read', c, 'Ch 18'), i => `course-${i + 1}`))),
        ...part('items', 'What it is', items().join() === FIRST.join(), ...ITEMS.map(([id, , text], n) => row('items', DEEP.map(d => d[0]), items(), kinds, kinds[n], bar(KIND[id], a, text), i => DEEP[i][1]))),
        said, ...chosen.problems.map(p => el('p.small.bad', p)));
      if (at) (root.querySelector(`[data-k="${at}"]:not(:disabled)`) || root.querySelector('button')).focus();
    }
    return { root, draw };
  }

  return { FORMAT, ALL, fits, parse, gather, trade, of, load, choices, problems: () => chosen.problems };
})();
if (typeof module !== 'undefined') module.exports = colors;
