// Class notes: one note for each class, which is a course, LEC or LAB, and a day. It has a typed part, on a lined page that the letters stay on, and a written part for the
// pen: a PDF of its own, on the devices with a pen (android/). Both go by the same name, "lec/2027-01-19".
//   Each device keeps what's typed on it in a file of its own, devices/<device>/<course>.notes.json, so two devices never write the same one:
//     { version, course, notes: { "lec/2027-01-19": { html, at, saw: { <device>: <at> } } } }     at: when, in ms. saw: the version of each device's that this one was made from
//   A version that another one has seen has given way to it. When two haven't seen each other, both texts show, one under the other, so nothing is ever thrown away.
//   html has only the tags in BLOCKS and MARKS. Everything else is taken out when it's read or pasted, since a note can come from another device, and a page from anywhere.
'use strict';
if (typeof module !== 'undefined') globalThis.YOURS ||= require('./yours.js');
const notes = (() => {
  const FORMAT = 1, KEY = /^(lec|lab)\/\d{4}-\d\d-\d\d$/;

  // ------------------------------------------------------------ the rules, for the pages, the computer, and the tests

  const blank = course => ({ version: FORMAT, course, notes: {} });
  const fits = n => !!n && typeof n.html === 'string' && Number.isFinite(n.at) && !!n.saw && typeof n.saw === 'object';
  /** A device's file. It throws when it can't be read, or a newer version wrote it, so it's never written over. */
  function parse(text) {
    const d = JSON.parse(text);
    if (!d || typeof d !== 'object' || !d.notes || typeof d.notes !== 'object') throw new Error('not a file of notes');
    if (d.version > FORMAT) throw new Error('a newer version of the pane wrote it');
    return { ...d, notes: Object.fromEntries(Object.entries(d.notes).filter(([k, n]) => KEY.test(k) && fits(n))) };
  }
  /** Put a version in this device's own file. `last`: the one this page put there before. If another page here put one there meanwhile, that text stays too, under it. */
  function put(d, key, note, device, last = 0) {
    const was = d.notes[key], lost = was && was.at !== last && was.at > (note.saw[device] || 0) && was.html !== note.html && !empty(was.html);
    d.notes[key] = lost ? { ...note, html: `${note.html}<div><br></div>${was.html}` } : note;
    return d;
  }
  // A change is { key, note, last }, as for put(). Only the newest version waits, over the one that's in the file.
  YOURS.notes = { what: 'notes', ext: '.notes', safe: 'notes.json', blank, parse, fits: x => !!x && KEY.test(x.key) && fits(x.note),
    add: (waits = {}, { key, note, last }) => ({ ...waits, [key]: [note, waits[key] ? waits[key][1] : last || 0] }),
    join: (d, waits, me) => { for (const [key, [note, last]] of Object.entries(waits)) put(d, key, note, me, last); },
    mark: d => Object.values(d.notes).map(x => x.at) };
  // How each level of a list looks, from the first one in. This is the only place that says so: a note keeps just how far in each line is, so a change here changes every note there is, at once.
  // A name is one of CSS's own ways to count; a sign is a bullet. Further in than these, the bullets start over.
  const BULLETS = ['\u2022', '\u25e6', '\u25aa', '\u2013', '\u203a'], LEVELS = { ol: ['upper-roman', 'decimal', 'upper-alpha', 'lower-alpha', ...BULLETS], ul: BULLETS };
  const levels = () => Object.entries(LEVELS).flatMap(([t, all]) => Array.from({ length: 15 }, (_, n) => {
    const look = all[n] || BULLETS[(n - all.length) % BULLETS.length];
    return `.typed ${Array(n + 1).fill(t).join(' ')} { list-style-type: ${/^[a-z-]{2,}$/.test(look) ? look : `"${look}\\00a0\\00a0"`}; }`;
  })).join('\n');
  const empty = html => !html.replace(/<[^>]*>|&nbsp;|\s/g, '');
  /** One note from every device's version of it, [{ device, ...note }]: { html, at, saw: all of them, for the version made from this one }. */
  function best(all) {
    const saw = {};
    for (const v of all) for (const [d, at] of [...Object.entries(v.saw), [v.device, v.at]]) saw[d] = Math.max(saw[d] || 0, at);
    const live = all.filter(v => !all.some(w => w !== v && (w.saw[v.device] || 0) >= v.at)).sort((a, b) => b.at - a.at), [first, ...rest] = live;
    if (!first) return null;
    const more = rest.filter((v, n) => !empty(v.html) && v.html !== first.html && rest.findIndex(w => w.html === v.html) === n);
    return { html: first.html + more.map(v => `<div><br></div><h3>Also typed on ${v.device}</h3>${v.html}`).join(''), at: first.at, saw, both: more.length > 0 };
  }
  /** Every note of a course, from [{ device, text }]: { notes: { key: best }, problems }. */
  function gather(files) {
    const by = {}, problems = [];
    for (const { device, text } of files) try { for (const [k, n] of Object.entries(parse(text).notes)) (by[k] ||= []).push({ device, ...n }); } catch (e) { problems.push(`${device} (${e.message})`); }
    return { notes: Object.fromEntries(Object.entries(by).map(([k, all]) => [k, best(all)])), problems };
  }
  const COUNT = { 'upper-roman': 'I', decimal: '1', 'upper-alpha': 'A', 'lower-alpha': 'a', 'lower-roman': 'i' }; // LEVELS' names, as a page's own list says them
  /** A note as Markdown, so it can be read without the pane, on GitHub too. Markdown can only count 1, 2, 3, so a list with numbers in it is written as a page's own list, which counts by LEVELS at every level, the way it does here. */
  function markdown(html) {
    const spaces = s => s.replace(/&nbsp;|\u00a0/g, ' '), plain = s => spaces(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'), lists = [], marks = { b: '**', i: '*', s: '~~' };
    let out = '', page = 0; // page: how many lists in, in one that's written as a page's own
    const deep = (from, n = 1) => { for (const m of html.slice(from).matchAll(/<(\/?)([uo])l\b[^>]*>/g)) { n += m[1] ? -1 : 1; if (n < 1) return false; if (!m[1] && m[2] === 'o') return true; } return false; }; // whether there's one with numbers in this one
    const line = () => { if (out && !out.endsWith('\n')) out += '\n'; };
    for (const { 0: all, 1: close, 2: tag, 3: text, index } of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*>|([^<]+)/g)) {
      if (page || (tag === 'ol' || tag === 'ul' && !lists.length && deep(index + all.length)) && !close) {
        const list = tag === 'ul' || tag === 'ol', pad = () => '  '.repeat(page);
        if (text !== undefined) out += spaces(text);
        else if (list && close) { page--; line(); out += `${pad()}</${lists.pop().as}>\n${page ? '' : '\n'}`; } else if (list) {
          line();
          if (!page && out && !out.endsWith('\n\n')) out += '\n';
          const look = LEVELS[tag][lists.filter(x => x.tag === tag).length], as = COUNT[look] ? 'ol' : 'ul';
          lists.push({ tag, as });
          out += `${pad()}<${as}${as === 'ol' ? ` type="${COUNT[look]}"` : ''}>\n`;
          page++;
        } else if (tag === 'li') { if (close) out = `${out.trimEnd()}</li>\n`; else { line(); out += `${pad()}<li>`; } } else if (tag === 'br') out += '<br>'; else if (marks[tag] || ['u', 'mark', 'sub', 'sup'].includes(tag)) out += `<${close}${tag}>`;
      } else if (text !== undefined) out += plain(text);
      else if (marks[tag]) out += marks[tag];
      else if (['u', 'mark', 'sub', 'sup'].includes(tag)) out += `<${close}${tag}>`;
      else if (tag === 'ul' || tag === 'ol') { line(); if (close) lists.pop(); else lists.push(tag === 'ol' ? 1 : 0); }
      else if (tag === 'li') { line(); if (!close) { const n = lists.length - 1; out += `${'  '.repeat(Math.max(0, n))}${lists[n] ? `${lists[n]++}.` : '-'} `; } }
      else if (tag === 'br') out += '\n';
      else if (tag !== 'span') { line(); if (!close && /^h[23]$/.test(tag)) out += `\n${tag === 'h2' ? '##' : '###'} `; }
    }
    return out.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  /** Where a note's files are, from the course's folder: "product/notes/lec/2027.01.19/kite.101.lec.2027.01.19.notes" and .pdf or .md. */
  function place(course, key) { const [side, day] = key.split('/'), d = day.replace(/-/g, '.'); return `product/notes/${side}/${d}/${course}.${side}.${d}.notes`; }

  if (typeof document === 'undefined') return { FORMAT, KEY, blank, parse, fits, put, best, gather, markdown, place, empty, LEVELS, levels };

  // ------------------------------------------------------------ what may be in one

  const BLOCKS = { H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', UL: 'ul', OL: 'ol', LI: 'li', DIV: 'div', P: 'div', TR: 'div', BLOCKQUOTE: 'div', PRE: 'div', SECTION: 'div', ARTICLE: 'div' };
  const MARKS = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', INS: 'u', S: 's', STRIKE: 's', DEL: 's', MARK: 'mark', SUB: 'sub', SUP: 'sup' }, ORDER = ['b', 'i', 'u', 's', 'mark', 'ink', 'sub', 'sup'];
  const DROP = /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|EMBED|SVG|MATH|IMG|TITLE|META|LINK|HEAD|NOSCRIPT|SELECT|TEXTAREA|BUTTON|INPUT)$/, INKS = ['red', 'blue', 'green'];
  const probe = document.createElement('i');
  /** A color of style.css's list, the way the browser writes it. */
  const color = name => { document.body.append(probe); probe.style.color = `var(--${name})`; const c = getComputedStyle(probe).color; probe.remove(); return c; };
  const same = (css, name) => { if (!css) return false; document.body.append(probe); probe.style.color = ''; probe.style.color = css; const c = getComputedStyle(probe).color; probe.remove(); return c === color(name); };
  /** Only lines, lists, headings, and what's in MARKS, with the three inks. The browser's own editing makes some of them with colors, one inside the other: each letter gets what it looks like. */
  function clean(html, pasted) {
    const from = new DOMParser().parseFromString(html.replace(/<[^>]+>/g, t => t.replace(/\son\w+\s*=/gi, ' data-x=')), 'text/html').body, out = document.createElement('div');
    let last = null; // what the letters before had: { into, key, e }
    const put1 = (what, to, has) => {
      const key = ORDER.filter(k => has[k]).map(k => k === 'ink' ? has.ink : k).join();
      if (!last || last.key !== key || last.into !== to || to.lastChild !== last.outer) {
        let e = to, outer = null;
        for (const k of ORDER) if (has[k]) { const x = document.createElement(k === 'ink' ? 'span' : k); if (k === 'ink') x.className = `ink-${has.ink}`; e.append(x); outer ||= x; e = x; }
        last = { into: to, key, e, outer };
      }
      (last.outer ? last.e : to).append(what);
    };
    const walk = (a, to, has) => {
      for (const c of a.childNodes) {
        if (c.nodeType === 3) {
          const s = pasted ? c.data.replace(/[ \t\r\n]+/g, ' ') : c.data;
          if (s && !(pasted && s === ' ' && /^(BODY|DIV|UL|OL|TABLE|TBODY|THEAD|TR|SECTION|ARTICLE)$/.test(a.tagName))) put1(s, to, has);
        }
        if (c.nodeType !== 1 || DROP.test(c.tagName.toUpperCase())) continue;
        if (c.tagName === 'BR') { to.append(document.createElement('br')); continue; }
        const now = { ...has }, st = c.style || {}, own = MARKS[c.tagName], css = c.tagName === 'FONT' ? c.getAttribute('color') : st.color, named = INKS.find(k => c.classList.contains(`ink-${k}`));
        if (own) { now[own] = true; if (own === 'sub') now.sup = false; if (own === 'sup') now.sub = false; }
        if (st.fontWeight) now.b = st.fontWeight === 'bold' || +st.fontWeight >= 600;
        if (st.fontStyle) now.i = st.fontStyle === 'italic';
        if (named) now.ink = named; else if (css && !pasted) now.ink = INKS.find(k => same(css, `ink-${k}`));
        if (st.backgroundColor && !pasted) now.mark = same(st.backgroundColor, 'mark');
        const t = BLOCKS[c.tagName];
        if (t) { const e = document.createElement(t); to.append(e); walk(c, e, now); if (/^H/.test(c.tagName)) for (const b of e.querySelectorAll('b')) b.replaceWith(...b.childNodes); } else walk(c, to, now);
        if (/^T[DH]$/.test(c.tagName) && c.nextElementSibling) to.append(', ');
      }
    };
    walk(from, out, {});
    return out.innerHTML;
  }
  /** The same, the way the browser's editing makes it, so that it can take a color away again too. */
  function live(html, pasted) {
    const d = document.createElement('div');
    d.innerHTML = clean(html, pasted);
    for (const m of d.querySelectorAll('mark')) { const s = document.createElement('span'); s.style.backgroundColor = color('mark'); s.append(...m.childNodes); m.replaceWith(s); }
    for (const m of d.querySelectorAll('[class^=ink-]')) { const f = document.createElement('font'); f.setAttribute('color', hex(color(m.className))); f.append(...m.childNodes); m.replaceWith(f); }
    return d.innerHTML;
  }
  const hex = rgb => `#${rgb.match(/[\d.]+/g).slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

  // ------------------------------------------------------------ the notes there are

  let list = null, on = null, root = null, came = ''; // came: the list of all of them, when you came from there.
  // list: { stamp, by: { course: { key: best } }, written: { course: [key] }, problems }. on: the one that's open: { c, side, day, key, html, at, saw }
  /** Read them again. False when nothing changed. */
  async function load() {
    const d = await pane.yours('notes', list && list.stamp);
    if (!d) return false;
    const by = {}, problems = [...d.problems || []];
    for (const [c, files] of Object.entries(d.files)) { const g = gather(files); by[c] = g.notes; problems.push(...g.problems.map(p => `Some of your notes for ${c} can't be read: ${p}. Nothing will be written over them.`)); }
    list = { stamp: d.stamp, by, written: d.written, problems };
    return true;
  }
  const typed = (code, key) => { const n = list && (list.by[code] || {})[key]; return n && !empty(n.html) ? n : null; };
  /** What's written with the pen in a class: usually one file, or more when two devices began one. */
  const written = (code, key) => ((list && list.written[code]) || []).filter(p => p.startsWith(`product/notes/${key.replace(/-/g, '.')}/`)).sort((a, b) => a.length - b.length);
  const has = (c, side, day) => !!typed(c.code, `${side}/${day}`) || written(c.code, `${side}/${day}`).length > 0;
  const NAMES = { lec: 'LEC', lab: 'LAB' }, title = (c, side) => `${c.name} ${NAMES[side]}`;

  const TYPE = 'M4 6.500h16v11H4zM7 10h.010M10.300 10h.010M13.700 10h.010M17 10h.010M8 14h8';
  const PEN = 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3';
  /** Open a class's notes: the page to write on where there's a pen, and the one to type on where there isn't, whichever part you used last (the user's choice, 2026.12.25). The other is a button away. */
  function open(c, side, day, as = pane.can.pen ? 'pen' : 'typed') {
    const key = `${side}/${day}`;
    if (as === 'pen') return write(c, key);
    if (on && on.key === key && on.c.code === c.code && page && page.isConnected) return focus();
    done();
    const n = list && (list.by[c.code] || {})[key];
    on = { c, side, day, key, html: n ? n.html : '', at: n ? n.at : 0, saw: n ? n.saw : {} };
    root = null; since = 0;
    if (it && it.tab !== 'notes') came = it.tab === 'class.notes' ? it.tab : '';
    tools.open('notes');
    if (roomy.matches) focus();
  }
  /** The written part. Where there's no pen, it's there to read. */
  function write(c, key, path = written(c.code, key)[0] || `${place(c.code, key)}.pdf`) {
    done();
    document.activeElement?.blur(); // what's typed beside the written part shows here when you're back
    pane.write(c.code, path, `${dates.say(key.slice(4), { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}      ${title(c, key.slice(0, 3))}`);
  }
  /** The notes of the class that's on now, or was last. Before there was any: today's, for the course that shows. */
  function current() {
    const x = dates.classAt(data.courses, new Date());
    if (x) open(x.c, x.side, x.day); else if (it) open(it.c, it.s || 'lec', dates.iso(new Date()));
  }
  /** The class that's on, about to begin, or just over: its button on the main screen. */
  function top() {
    const x = dates.classNow(data.courses, new Date());
    if (!x) return null;
    return el('button.btn.main.now3', { 'data-k': 'classnow', title: `${title(x.c, x.side)}, ${dates.long(x.day)}${hintOf(hot, 'notes')}`, onclick: () => open(x.c, x.side, x.day) }, icon(PEN), has(x.c, x.side, x.day) ? 'Go on with notes' : 'Start notes', el('span.num', `${title(x.c, x.side)}, ${x.says}`));
  }
  /** Every class with notes, the newest first: { c, side, day, typed: the note, or null, written: its files }. */
  const all = () => !list ? [] : data.courses.flatMap(c => [...new Set([...Object.keys(list.by[c.code] || {}), ...(list.written[c.code] || []).map(p => p.split('/').slice(2, 4).join('/').replace(/\./g, '-'))])]
    .map(key => ({ c, side: key.slice(0, 3), day: key.slice(4), typed: typed(c.code, key), written: written(c.code, key) })).filter(n => n.typed || n.written.length)).sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0);
  /** The buttons for a class: where there's a pen, one to write and one to type. Named, when it isn't clear which class: it's one that isn't in the schedule. */
  function button(c, side, day, name) {
    const key = `${side}/${day}`, one = (as, there, text) => el('button.btn', { 'data-k': `n${as || ''}${c.code}${side}${day}`, title: `${title(c, side)}, ${dates.short(day)}`, onclick: () => open(c, side, day, as) }, icon(as === 'typed' ? TYPE : PEN), `${there ? text[1] : text[0]}${name ? `: ${name}` : ''}`);
    return pane.can.pen ? el('div.acts', one('pen', written(c.code, key).length, ['Write notes', 'Written notes']), one('typed', typed(c.code, key), ['Type notes', 'Typed notes'])) : one(null, has(c, side, day), ['Take notes', 'Notes']);
  }
  /** The small one, on a class in the week: filled in when it has some. */
  const small = (c, side, day) => el('button.btn.icon', { 'data-k': `n${c.code}${side}${day}`, title: 'Notes', 'aria-label': `${has(c, side, day) ? 'Notes' : 'Take notes'}: ${title(c, side)}, ${dates.short(day)}`, 'aria-pressed': has(c, side, day), onclick: () => open(c, side, day) }, icon(PEN));
  /** A chapter's own part of the main screen: the classes that covered it and have notes. */
  function section(c, u) {
    const days = (c.dates || { days: [] }).days.flatMap(d => ['lec', 'lab'].filter(s => d[s] && (d[s].units || []).some(p => u.path.endsWith(p)) && has(c, s, d.day)).map(s => [s, d.day]));
    return days.length ? { id: 'mynotes', name: 'Your notes', says: el('span.soft.num', days.length === 1 ? '1 class' : `${days.length} classes`), body: [el('div.list.secs', el('div.row.acts', ...days.map(([s, d]) => el('button.btn', { 'data-k': `u${s}${d}`, onclick: () => open(c, s, d) }, icon(PEN), dates.short(d)))))] } : null;
  }

  // ------------------------------------------------------------ typing

  { const looks1 = new CSSStyleSheet(); looks1.replaceSync(levels()); document.adoptedStyleSheets = [...document.adoptedStyleSheets, looks1]; }
  let page = null, soon = 0, later = 0, since = 0; // page: what's typed on. since: when the first change was that hasn't gone to the other devices yet
  const run = (what, value) => { page.focus({ preventScroll: true }); document.execCommand(what, false, value); };
  const is = what => { try { return document.queryCommandState(what); } catch { return false; } };
  const block = () => { const b = document.queryCommandValue('formatBlock'); return /^h[23]$/.test(b) ? b : ''; };
  /** Tab, Shift+Tab, and their buttons: a line of a list goes a level in or out. Anywhere else, Tab is a tab. */
  const move = on1 => { if (getSelection().anchorNode?.parentElement?.closest('.typed li') || getSelection().anchorNode?.closest?.('.typed li')) run(on1 ? 'indent' : 'outdent'); else if (on1) run('insertText', '\t'); };
  const heading = h => () => run('formatBlock', block() === h ? 'div' : h);
  const inkNow = () => INKS.find(k => same(document.queryCommandValue('foreColor'), `ink-${k}`)), litNow = () => same(document.queryCommandValue('backColor'), 'mark');
  const LIST = 'M9.500 6.500h10M9.500 12h10M9.500 17.500h10', TOOLS = [ // [id, its name, its sign, what it does, whether it's on, its key, whether a phone keeps it under More]
    ['bold', 'Bold', 'B', () => run('bold'), () => is('bold'), 'Ctrl+B'],
    ['italic', 'Italic', 'I', () => run('italic'), () => is('italic'), 'Ctrl+I'],
    ['underline', 'Underline', 'U', () => run('underline'), () => is('underline'), 'Ctrl+U'],
    ['strike', 'Strikethrough', 'S', () => run('strikeThrough'), () => is('strikeThrough'), 'Ctrl+Shift+X', 1],
    ['mark', 'Highlight', 'a', () => run('hiliteColor', hex(color(litNow() ? 'card' : 'mark'))), litNow, 'Ctrl+Alt+H'],
    ...INKS.map((k, n) => [`ink-${k}`, `${k[0].toUpperCase()}${k.slice(1)} text`, 'A', () => run('foreColor', hex(color(inkNow() === k ? 'text' : `ink-${k}`))), () => inkNow() === k, `Ctrl+Alt+${n + 4}`, 1]),
    ['h2', 'Heading', 'H', heading('h2'), () => block() === 'h2', 'Ctrl+Alt+1'],
    ['h3', 'Smaller heading', 'h', heading('h3'), () => block() === 'h3', 'Ctrl+Alt+2', 1],
    ['ul', 'Bulleted list', `${LIST}M5 6.500h.010M5 12h.010M5 17.500h.010`, () => run('insertUnorderedList'), () => is('insertUnorderedList'), 'Ctrl+Shift+L'],
    ['ol', 'Numbered list', `${LIST}M4.500 5l1-.500v4M4 11h2l-2 3h2M4 16h2l-1 1.500 1 1.500H4`, () => run('insertOrderedList'), () => is('insertOrderedList'), 'Ctrl+Shift+N'],
    ['out', 'Move out', `M12 6.500h8M12 12h8M12 17.500h8M8 8.500L4.500 12 8 15.500`, () => move(false), null, 'Shift+Tab', 1],
    ['in', 'Move in', `M12 6.500h8M12 12h8M12 17.500h8M4.500 8.500L8 12l-3.500 3.500`, () => move(true), null, 'Tab', 1],
    ['sup', 'Raised, as in Ca\u00b2\u207a', 'x\u00b2', () => run('superscript'), () => is('superscript'), 'Ctrl+Shift+=', 1],
    ['sub', 'Lowered, as in H\u2082O', 'x\u2082', () => run('subscript'), () => is('subscript'), 'Ctrl+=', 1],
    ['clear', 'Plain text', 'M5 6h11M10.500 6L8.500 17M14 14l5 5M19 14l-5 5', () => { run('removeFormat'); if (block()) run('formatBlock', 'div'); }, null, 'Ctrl+Space', 1],
    ['undo', 'Undo', 'M8.500 5L4.500 9l4 4M4.500 9h9a5 5 0 0 1 0 10H9', () => run('undo'), null, 'Ctrl+Z'],
    ['redo', 'Redo', 'M15.500 5l4 4-4 4M19.500 9h-9a5 5 0 0 0 0 10H15', () => run('redo'), null, 'Ctrl+Y', 1]];
  const keyOf = e => `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key === ' ' ? 'Space' : /^(Digit|Key)/.test(e.code) ? e.code.slice(-1) : e.code === 'Equal' ? '=' : e.key}`;

  /** What's typed is always in lines of its own, or the first one would be the page's. */
  function lines() { if (!page.firstElementChild || page.firstChild.nodeType === 3) { if (!page.textContent) page.innerHTML = '<div><br></div>'; else run('formatBlock', 'div'); } }
  /** "- ", and "1. " or "I. ", at the start of a line make it a list. */
  function starts() {
    const s = getSelection(), t = s.anchorNode;
    if (!s.isCollapsed || !t || t.nodeType !== 3 || t.previousSibling || !page.contains(t)) return;
    const m = /^(?:([-*\u2022])|[1I][.)])[ \u00a0]$/.exec(t.data.slice(0, s.anchorOffset));
    if (!m || t.parentElement.closest('li, h2, h3') || t.parentElement.closest('div') !== t.parentElement) return;
    s.setBaseAndExtent(t, 0, t, m[0].length);
    run('delete');
    run(m[1] ? 'insertUnorderedList' : 'insertOrderedList');
  }
  /** Make every line sit on its line: how high one is here, with this device's own size of letters, and how far a heading's letters are from where a line's would be. */
  function rule() {
    if (!page || !page.isConnected || !page.offsetWidth) return;
    const was = document.createElement('div');
    was.className = 'typed ruler';
    was.innerHTML = ['div', 'h2', 'h3'].map(t => `<${t}>x<i></i></${t}>`).join('');
    page.after(was);
    const at = t => { const e = was.querySelector(t), r = e.getBoundingClientRect(); return { h: r.height, up: r.bottom - e.lastChild.getBoundingClientRect().bottom }; }, d = at('div');
    page.style.setProperty('--l', `${d.h}px`);
    for (const t of ['h2', 'h3']) page.style.setProperty(`--${t}`, `${at(t).up - d.up}px`);
    was.remove();
  }
  const focus = () => { if (!page) return; page.focus({ preventScroll: true }); getSelection().selectAllChildren(page); getSelection().collapseToEnd(); seen(); };
  /** The line you're on stays in sight, above the keyboard too. */
  function seen() {
    const s = getSelection(), n = s.rangeCount && s.anchorNode, all = page && page.parentElement;
    if (!n || !page.contains(n)) return;
    let r = s.getRangeAt(0).getClientRects()[0] || (n.nodeType === 1 ? n.childNodes[s.anchorOffset] || n : n.parentElement).getBoundingClientRect?.();
    if (!r) return;
    const a = all.getBoundingClientRect(), low = Math.min(a.bottom, visualViewport ? visualViewport.offsetTop + visualViewport.height : a.bottom);
    if (r.bottom > low - 34) all.scrollTop += r.bottom - low + 34; else if (r.top < a.top + 6) all.scrollTop -= a.top + 6 - r.top;
  }
  function pressed1() { // which of them are on where you are
    if (!root || !page || !page.contains(getSelection().anchorNode)) return;
    for (const [id, , , , f] of TOOLS) if (f) root.querySelector(`[data-k="nt${id}"]`)?.setAttribute('aria-pressed', f());
  }
  let waiting = 0;
  document.addEventListener('selectionchange', () => { if (page && page.isConnected && !waiting) waiting = setTimeout(() => { waiting = 0; pressed1(); }, 60); });

  /** Keep what's typed: on this device now, and with `all`, for the other devices too. */
  function save(all) {
    clearTimeout(soon);
    if (!on || !page) return;
    const html = page.textContent.trim() ? clean(page.innerHTML) : '';
    if (html !== on.html) {
      const last = on.at;
      on.html = html;
      on.at = Math.max(Date.now(), on.at + 1);
      since ||= Date.now();
      ((list ||= { by: {}, written: {}, problems: [] }).by[on.c.code] ||= {})[on.key] = { html, at: on.at, saw: on.saw };
      told(pane.keep('notes', on.c.code, { key: on.key, note: { html, at: on.at, saw: on.saw }, last }));
    }
    if (all && since) { since = 0; clearTimeout(later); told(pane.stopped('notes')); }
  }
  /** Say that it's kept, or that it isn't. */
  async function told(p) {
    const wrong = await p, says = root && root.querySelector('.kept1');
    if (says) { says.textContent = wrong ? `Not saved: ${wrong}` : `Saved ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; says.classList.toggle('warns', !!wrong); }
  }
  /** You stopped, or went on to something else. */
  function done() { save(true); }
  function changed() { // within a second here, and for the other devices when you pause, or after a minute
    clearTimeout(soon); clearTimeout(later);
    soon = setTimeout(save, 700);
    later = setTimeout(done, since ? Math.max(1000, Math.min(10e3, since + 60e3 - Date.now())) : 10e3);
  }

  function keydown(e) {
    if (e.key === 'Escape') return; // back, as everywhere
    e.stopPropagation(); // a letter is a letter here
    if (e.key === 'Tab') { e.preventDefault(); move(!e.shiftKey); return; }
    if (!e.ctrlKey || e.metaKey) return;
    const k = keyOf(e), t = TOOLS.find(x => x[5] === k) || k === 'Ctrl+Shift+Z' && TOOLS.find(x => x[0] === 'redo');
    if (t) { e.preventDefault(); t[3](); pressed1(); }
  }
  function sheet() {
    page = el('div.typed', { contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Typed notes', spellcheck: 'true', 'data-k': 'typed',
      oninput: e => { lines(); if (e.data && /[ \u00a0]$/.test(e.data)) starts(); changed(); seen(); }, onkeydown: keydown,
      onpaste: e => { e.preventDefault(); const d = e.clipboardData, h = d.getData('text/html'); run('insertHTML', h ? live(h, true) : d.getData('text/plain').split(/\r?\n/).map(s => { const x = document.createElement('div'); x.textContent = s; if (!s) x.append(document.createElement('br')); return x.outerHTML; }).join('')); },
      ondrop: e => e.preventDefault(), onfocus: () => { document.execCommand('defaultParagraphSeparator', false, 'div'); document.execCommand('styleWithCSS', false, false); } });
    fill();
    return page;
  }
  function fill() { page.innerHTML = live(on.html) || '<div><br></div>'; }

  const bar1 = () => el('div.marks', { role: 'toolbar', 'aria-label': 'Formatting' }, ...TOOLS.map(([id, name, sign, f, state, key, less]) => el(`button.btn.icon.${id}${less ? '.less' : ''}`, { 'data-k': `nt${id}`, 'aria-label': name, title: `${name} (${key})`, ...(state && { 'aria-pressed': 'false' }),
    onpointerdown: e => e.preventDefault(), /* the place you type at stays */ onclick: () => { f(); pressed1(); } }, sign.length > 3 ? icon(sign) : sign)),
    el('button.btn.icon.phone.moretools', { 'data-k': 'ntmore', 'aria-label': 'More formatting', onpointerdown: e => e.preventDefault(), onclick: e => e.currentTarget.parentElement.classList.toggle('all') }, icon('M6 12h.010M12 12h.010M18 12h.010')));

  /** The page to type on, by itself: with only its tools, it goes beside the written part (android/page/typed.js). */
  const typing = () => { const e = el('div.notes', bar1(), el('div.paper', sheet())); root = e; queueMicrotask(rule); return e; };
  function draw() {
    root = typing();
    const { c, side, day, key } = on, either = (id, text, more) => el('button.btn', { 'data-k': `as${id}`, 'aria-pressed': id === 'typed', ...more }, text);
    const head = parts.head('notes', [title(c, side), el('span.kept1')], roomy.matches ? dates.long(day) : dates.short(day),
      el('div.either', { role: 'group', 'aria-label': 'Which part of the notes' }, ...written(c.code, key).slice(1).map((p, n) => either(`pen${n + 2}`, `Written ${n + 2}`, { onclick: () => write(c, key, p) })), either('pen', 'Written', { onclick: () => write(c, key), ...(!pane.can.pen && !written(c.code, key).length && { disabled: '', title: 'Nothing is written with the pen yet' }) }), either('typed', 'Typed', { onclick: () => localStorage.setItem('notes.as', 'typed') })));
    head.prepend(el('button.btn.icon', { 'data-k': 'today1', 'aria-label': came ? 'Back to all class notes' : 'Back to the calendar', title: `${came ? 'Back to all class notes' : 'Back to the calendar'} (Esc)`, onclick: back }, icon(BACK)));
    root.prepend(head);
    return root;
  }
  /** Something changed around it. What you're typing stays; a newer version from another device shows when nothing here is waiting. */
  function refresh() {
    if (!on || !page) return;
    const n = list && (list.by[on.c.code] || {})[on.key];
    if (n && n.html !== on.html && !since && clean(page.innerHTML) === (on.html || '<div><br></div>') && document.activeElement !== page) { Object.assign(on, n); fill(); }
    const pen = root.querySelector('[data-k=aspen]');
    if (pen && !pane.can.pen) pen.toggleAttribute('disabled', !written(on.c.code, on.key).length);
    rule();
  }
  /** Back to the class's day in the calendar, or to all of them. */
  function back() { if (!on) return false; const { day } = on; shut(); if (came) tools.open(came); else calendar.at(day); return true; }
  function shut() { done(); on = null; page = root = null; }
  addEventListener('resize', () => { rule(); if (page && document.activeElement === page) seen(); });
  visualViewport?.addEventListener('resize', () => { if (page && document.activeElement === page) seen(); });

  const now = () => on;
  return { id: 'notes', k: 'notes', name: 'Notes', key: 'notes', icon: PEN, row: false, there: now, about: () => `${on.c.code}|${on.key}`, start: current, // its buttons are in the calendar and on a chapter's page
    load, draw, refresh, back, shut, done, section, top, problems: () => list ? list.problems : [],
    where: () => on ? [on.c.code, on.key] : null, resume: ([code, key]) => { const c = data.courses.find(x => x.code === code); if (c) open(c, ...key.split('/'), 'typed'); },
    open, all, write: (c, path) => write(c, path.split('/').slice(2, 4).join('/').replace(/\./g, '-'), path), button, small, has, typing, begin: x => { on = x; }, now, best, put, gather, clean, live, place, blank, parse, TOOLS };
})();
if (typeof module !== 'undefined') module.exports = notes;
else if (typeof parts !== 'undefined') parts.add(notes); // not on the typed page beside the written one, which has only this
