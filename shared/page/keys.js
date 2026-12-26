// The keys you can change, for main.js and the pages both. Settings shows them; main.js saves your own.
'use strict';
const GLOBAL = 'global.'; // 'global.play' and so on: these work in any program, on the vid used last. None has a key until you choose one.
const CARD = 'card.';     // these work while a flashcard is asked, in study.js
const GROUPS = [ // as Settings shows them: [its name, whether they can be global too, [action, what Settings calls it, its keys at first] ...]
  ['General', false,
    ['full', 'Full screen, in any window', ['F', 'F11']],
    ['bar', 'The bar of a vid, a PDF, or the answers in full screen: show it, or put it away', ['Shift+F']],
    ['classes', 'All your classes', ['G']],
    ['menu', 'The menu, with the calendar, the flashcards, and everything else', ['T']],
    ['cal', 'Calendar', ['C']],
    ['calview', 'Switch the calendar between the month and the week', ['V']],
    ['calcourse', 'One course at a time in the calendar, then all of them again', ['D']],
    ['cards', 'Flashcards', ['Q']],
    ['map', 'Concept map, study guide, and course map, in turn', ['M']],
    ['mapkey', 'Concept map', ['Shift+M']],
    ['guidekey', 'Study guide', ['Shift+S']],
    ['coursekey', 'Course map', ['Shift+C']],
    ['folds', "Fold a chapter's parts, or show them all again", ['E']],
    ['notes', "Notes of the class that's on, or was last", ['N']],
    ['allnotes', 'All your class notes, by date', ['B']],
    ['big', 'What the panel shows, on the whole window', ['W']],
    ['syllabus', 'Syllabus', ['Y']],
    ['marks', 'Hide or show the highlight in the book', ['H']],
    ['sync', 'Sync', ['R']],
    ['settings', 'Settings, from any window but a vid', ['P', ',']],
    ['quit', 'Close the whole pane, with every window', ['X X']]],
  ['Vids', true,
    ['play', 'Play or pause', ['Space', 'K']],
    ['back', '10 seconds back', ['J', 'ArrowLeft']],
    ['ahead', '10 seconds ahead', ['L', 'ArrowRight']],
    ['slower', 'Slower', ['<']],
    ['faster', 'Faster', ['>']],
    ['captions', 'Captions, on or off', ['X']],
    ['smaller', 'Smaller captions', ['-']],
    ['larger', 'Larger captions', ['+', '=']],
    ['words', 'Transcript, beside the vid', ['Shift+X']]],
  ['Answers and slides', true,
    ['over', 'Show or hide the answers, or unblur them in their own window', ['A']],
    ['clear', 'Unblur the answers, or blur them again', ['U']],
    ['slides', 'Switch between the answers and the slides', ['S']]],
  ['Flashcards', false,
    [CARD + 'show', 'Show the answer, then take the button that stands out', ['Space']],
    [CARD + '1', 'Again, or the first choice', ['1']],
    [CARD + '2', 'Hard, or the second choice', ['2']],
    [CARD + '3', 'Good, or the third choice', ['3']],
    [CARD + '4', 'Easy, or the fourth choice', ['4']],
    [CARD + 'before', 'The one before', ['ArrowLeft']],
    [CARD + 'after', 'The next one', ['ArrowRight']],
    [CARD + 'undo', 'Take the last answer back', ['Z']],
    [CARD + 'book', 'Open the book where this is', ['O']]],
];
const ACTIONS = GROUPS.flatMap(([, , ...its]) => its);
for (const [, any, ...its] of GROUPS) if (any) for (const [a, label] of its) ACTIONS.push([GLOBAL + a, label, []]);
const slots = a => a.startsWith(GLOBAL) ? 1 : 2; // keys an action can have

/** A key's name, like "Ctrl+Shift+A" or "<". Takes a page's key event or one from Electron. Null if it can't be used. */
function keyName(e) {
  const ctrl = e.ctrlKey ?? e.control, alt = e.altKey ?? e.alt, shift = e.shiftKey ?? e.shift, meta = e.metaKey ?? e.meta;
  if (meta || !e.key || ['Escape', 'Tab', 'Enter', 'Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'CapsLock', 'NumLock', 'Dead', 'Process', 'Unidentified'].includes(e.key)) return null;
  if (alt && e.key === 'F4') return null; // Windows closes the window with it
  const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const letter = key.length > 1 || key !== e.key.toLowerCase(); // with a sign, Shift is already part of it: "<" is Shift and a comma
  return `${ctrl ? 'Ctrl+' : ''}${alt ? 'Alt+' : ''}${shift && letter ? 'Shift+' : ''}${key}`;
}
/** For a key that's pressed twice, saved as "X X": gives that when a press is the second one of the same key within a bit more than half a second. */
const pressedTwice = () => {
  let last = null, at = 0;
  return (name, now = Date.now()) => {
    const two = !!name && name === last && now - at < 600;
    last = two ? null : name;
    at = now;
    return two ? `${name} ${name}` : null;
  };
};
const defaults = () => Object.fromEntries(ACTIONS.map(([a, , k]) => [a, [...k]]));
const actionOf = (keys, name) => name && (ACTIONS.find(([a]) => !a.startsWith(GLOBAL) && !a.startsWith(CARD) && keys[a].includes(name)) || [null])[0];
/** The same for a flashcard: 'show', '1' and so on. */
const cardOf = (keys, name) => { const hit = name && ACTIONS.find(([a]) => a.startsWith(CARD) && keys[a].includes(name)); return hit ? hit[0].slice(CARD.length) : null; };
/** Which keys can't be used twice: one mark for each. Space and the arrows are left to the window you're in (listen in main.js), so a flashcard can have the ones a vid has. */
const claim = (a, k) => (a.startsWith(CARD) && /^(Space|Arrow\w+)$/.test(k) ? CARD : '') + k;
/** Whether a key can work in any program: alone, only a function or media key, or every program would lose a key it types with. */
const canBeGlobal = k => /^(Ctrl\+|Alt\+)/.test(k) || /^(Shift\+)?(F\d+|Media\w+)$/.test(k);
/** A key's name the way Electron's globalShortcut wants it. A sign made with Shift goes by the key it's on (US keyboard). */
function accelerator(k) {
  const m = /^((?:Ctrl\+|Alt\+|Shift\+)*)(.+)$/.exec(k), on = '~!@#$%^&*()_+{}|:"<>?'.indexOf(m[2]);
  const key = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', MediaTrackNext: 'MediaNextTrack', MediaTrackPrevious: 'MediaPreviousTrack' }[m[2]];
  return m[1] + (key || (m[2].length === 1 && on >= 0 ? 'Shift+' + "`1234567890-=[]\\;',./"[on] : m[2]));
}

/** Keys as saved, made safe: only actions there are, and no key twice. A key you chose wins over a newer action's first one. */
function clean(saved) {
  const out = defaults(), used = new Set(), yours = a => saved && Array.isArray(saved[a]);
  if (yours('full') && yours('pdfFull')) { // until 2026.12.22 a PDF's full screen had keys of its own
    const [f, ...f2] = saved.full, [p, ...p2] = saved.pdfFull;
    saved = { ...saved, full: [f, p, ...f2, ...p2].filter(Boolean) };
  }
  for (const [a] of ACTIONS) if (yours(a)) out[a] = saved[a].filter(k => typeof k === 'string' && k && k.length < 40 && (!a.startsWith(GLOBAL) || canBeGlobal(k))).slice(0, slots(a));
  for (const mine of [true, false]) for (const [a] of ACTIONS) if (!!yours(a) === mine) out[a] = out[a].filter(k => !used.has(claim(a, k)) && used.add(claim(a, k)));
  return out;
}
const shown = k => k.replace(/^(\S+) \1$/, '$1 twice').replace('ArrowLeft', 'Left arrow').replace('ArrowRight', 'Right arrow').replace('ArrowUp', 'Up arrow').replace('ArrowDown', 'Down arrow');
/** An action's keys, to read: "Space or K". */
const readKeys = its => its.map(shown).join(' or ');
/** The same, after what a button does: " (Space or K)", or nothing. */
const hintOf = (keys, a) => keys[a].length ? ` (${readKeys(keys[a])})` : '';
/** For a key that's always the same. Nothing in the Android app, which has no keys (no.keys.js there). */
const keyTip = key => typeof KEYLESS === 'undefined' ? ` (${key})` : '';
if (typeof module !== 'undefined') module.exports = { ACTIONS, GLOBAL, GROUPS, keyName, defaults, actionOf, cardOf, claim, readKeys, accelerator, clean, pressedTwice };
