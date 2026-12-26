'use strict';
const said = document.getElementById('said');
let keys = defaults(), taken = [], waiting = null; // the action whose new key it's waiting for, and the first one it got: { a, first }

const part = (tag, look, text, ...its) => { const e = document.createElement(tag); e.className = look; e.textContent = text; e.append(...its); return e; };

const RESET = 'M5.500 9.500h8.500a4.700 4.700 0 0 1 0 9.400H9M9 6L5.500 9.500 9 13';
/** Puts one action's keys back to how they started, its global one too. Dim when they are. */
const reset = (a, label) => {
  const first = defaults(), its = [a, GLOBAL + a].filter(x => keys[x] && String(keys[x]) !== String(first[x]));
  const b = part('button', 'btn icon', '', icon(RESET));
  b.title = its.length ? `Back to ${readKeys(first[a])}` : 'As it started';
  b.setAttribute('aria-label', `Reset the keys for "${label}"`);
  b.dataset.k = `reset.${a}`;
  b.disabled = !its.length;
  b.onclick = async () => { waiting = null; let says = ''; for (const x of its) { await set(x, first[x]); says ||= said.textContent; } said.textContent = says || `Back to how it started: ${label}.`; draw(); };
  return b;
};

/** Every group: what it does, its keys in the app, its global one, and a button to reset them, side by side. */
function draw() {
  const bubble = (a, label) => {
    const on = waiting && waiting.a === a, b = part('button', `btn key${on ? ' main' : keys[a].length ? '' : ' soft'}`, on ? waiting.first ? `${shown(waiting.first)} or ...` : 'Press a key' : readKeys(keys[a]) || 'None');
    b.setAttribute('aria-label', `${label}, ${a.startsWith(GLOBAL) ? 'global' : 'in app'}: ${b.textContent}`);
    b.dataset.k = a;
    b.onclick = () => { waiting = { a }; said.textContent = ''; draw(); };
    return b;
  };
  document.getElementById('keys').replaceChildren(...GROUPS.map(([name, any, ...its]) => part('section', 'group', '',
    part('div', 'keyrow', '', part('h2', '', name), part('span', 'soft', 'In app'), part('span', 'soft', any ? 'Global' : ''), part('span', 'soft', 'Reset')),
    part('div', 'list', '', ...its.map(([a, label]) => part('div', 'row keyrow', '', part('div', 'what', label, ...(taken.includes(GLOBAL + a) ? [part('span', 'small bad', ' Another program uses its global key')] : [])),
      bubble(a, label), any ? bubble(GLOBAL + a, label) : part('span', '', ''), reset(a, label)))))));
  if (waiting) document.querySelector(`[data-k="${waiting.a}"]`).focus();
}

/** Give an action these keys, and take them from any other that had one. */
async function set(a, its) {
  const lost = ACTIONS.filter(([x]) => x !== a && keys[x].some(k => its.some(y => claim(x, k) === claim(a, y))));
  const keys1 = { ...keys };
  for (const [x] of lost) keys[x] = keys[x].filter(k => !its.some(y => claim(x, k) === claim(a, y)));
  keys[a] = its;
  said.textContent = lost.map(([x, label]) => `${readKeys(keys1[x].filter(k => its.some(y => claim(x, k) === claim(a, y))))} was ${x.startsWith(GLOBAL) ? 'the global key' : 'a key'} for "${label}". It isn't anymore.`).join(' ');
  keys = await pane.setKeys(keys);
  taken = await pane.takenKeys();
}

addEventListener('keydown', async e => {
  if (!waiting) return;
  e.preventDefault();
  e.stopPropagation();
  const { a, first } = waiting, k = keyName(e);
  if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key) || e.repeat) return; // more is coming
  if (e.key === 'Escape' || e.key === 'Enter' && first) { waiting = null; if (a === 'quit' && first && e.key === 'Enter') await set(a, [first]); return draw(); }
  if (e.key === 'Backspace') { waiting = null; await set(a, []); return draw(); }
  if (k === null) { said.textContent = "That key can't be used. Try another."; return; }
  if (a.startsWith(GLOBAL) && !canBeGlobal(k)) { said.textContent = 'A global hotkey needs Ctrl or Alt with it, or has to be a function key. Try another.'; return; }
  if (a === 'quit' && first === k) { waiting = null; await set(a, [`${k} ${k}`]); return draw(); }
  waiting = first || slots(a) < 2 ? null : { a, first: k };
  if (a === 'quit' && !first) { said.textContent = 'Press the same key again to need it twice, or Enter to need it once.'; return draw(); } // nothing is taken from another action until it's known
  await set(a, first && first !== k ? [first, k] : [k]);
  if (waiting && waiting.first === k) said.textContent = `${said.textContent} Press a second key for it, or Enter to finish.`.trim();
  draw();
}, true);
// The calendar's colors, now and whenever another device's come
const palette = colors.choices();
document.getElementById('colors').append(palette.root);
const recolor = async () => { const { courses } = await pane.view(false); await colors.load(); palette.draw(courses); };
pane.onChange(recolor);
recolor();

// Newer versions, where the pane was installed. The same as in the Android app's Settings, with its key.
const button = document.getElementById('update');
async function version(go) {
  const says = document.getElementById('updated');
  if (go) { button.disabled = true; says.textContent = button.textContent.startsWith('Check') ? 'Looking for a newer version.' : ''; }
  const v = await pane.update(!!go);
  document.getElementById('version').hidden = !v;
  button.disabled = false;
  if (!v) return;
  document.getElementById('has').textContent = `You have ${v.version}.${v.newer ? ` A newer version is here: ${v.newer}.` : ' The pane looks for a newer one by itself, once an hour.'}`;
  button.textContent = `${v.newer ? 'Install update' : 'Check for update'} (U)`;
  says.textContent = v.said;
}
button.onclick = () => version(true);
addEventListener('keydown', e => { if (!waiting && !e.repeat && !button.disabled && keyName(e) === 'U') { e.preventDefault(); button.click(); } });
version();

document.getElementById('github').onclick = () => pane.github();
addEventListener('keydown', e => { if (!waiting && !e.repeat && keyName(e) === 'G') { e.preventDefault(); pane.github(); } });

const second = pressedTwice();
addEventListener('keydown', e => { // the pane's own key for closing it works here too
  if (waiting || e.repeat) return;
  const name = keyName(e), two = second(name);
  if (name && keys.quit.includes(name) || two && keys.quit.includes(two)) pane.quit();
});

addEventListener('blur', () => { if (waiting) { waiting = null; draw(); } });

const follow = document.getElementById('follow');
follow.onchange = async () => { follow.checked = await pane.following(follow.checked); };

(async () => { document.getElementById('asof').textContent = `The course folders were read ${rules.when(await pane.asOf())}. Progress, answers, and notes are saved here by themselves, and OneDrive takes them to your other devices. Sync on the main screen does both now.`; follow.checked = await pane.following(); keys = await pane.keys(); taken = await pane.takenKeys(); draw(); })();
