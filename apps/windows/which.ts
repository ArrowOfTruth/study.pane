// After the first of two letters, the window you're in shows what can follow,
// in a bar at the bottom, until the second one, Esc, or a click (the user,
// 2026.12.27). It's the same bar in every window, also in one whose page isn't
// ours (a map's own), so it brings its look with it. Nothing on the page is
// touched otherwise.
import type {BrowserWindow} from 'electron';
import {ACTIONS} from '../shared/rules/keys.ts';
import type {Did} from '../shared/rules/keys.ts';
import {COLORS as c} from './viewer.ts';

const NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  ACTIONS.map(([a, name]) => [a, name]),
);
const LOOK = `#which { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: 2147483647; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; width: max-content; max-width: calc(100vw - 32px); box-sizing: border-box; margin: 0; padding: 10px 16px;
  color: ${c.text}; background: ${c.card}; border: 1px solid ${c.line}; border-radius: 24px; box-shadow: 0 10px 30px ${c.shade}40; font: 14px/1.3 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
#which > span { display: inline-flex; align-items: center; gap: 8px; margin-right: 6px; white-space: nowrap; }
#which kbd { display: inline-grid; place-items: center; min-width: 26px; height: 26px; padding: 0 7px; box-sizing: border-box; border-radius: 7px; color: ${c.text}; background: ${c.side}; font: 600 13px/1 inherit; }
#which kbd.on { color: ${c.card}; background: ${c.accent}; }`;

/** Runs on the page: show it, or take it away. */
const bar = (
  to: {first: string; next: Array<[key: string, name: string]>} | null,
) => {
  document.querySelector('#which')?.remove();
  if (!to) return;
  const make = (tag: string, text = '', its: Array<Node | string> = []) => {
    const e = document.createElement(tag);
    e.append(text, ...its);
    return e;
  };
  const first = make('kbd', to.first);
  const e = make('div', '', [
    make('span', '', [first, 'then']),
    ...to.next.map(([k, name]) => make('span', '', [make('kbd', k), name])),
  ]);
  first.className = 'on';
  e.id = 'which';
  e.setAttribute('role', 'status');
  // over an open menu, what isn't in it can't be seen
  (document.querySelector('dialog[open]') ?? document.body).append(e);
};
/** Its look, on every page this window opens. */
const ready = (win: BrowserWindow) =>
  win.webContents.on('dom-ready', () => {
    win.webContents.insertCSS(LOOK).catch(() => {});
  });
/** `hit`: from pairs().press in keys.ts, or nothing to take it away. */
function which(win: BrowserWindow, hit?: Did | null) {
  if (win.isDestroyed()) return;
  const to =
    hit && 'first' in hit
      ? {first: hit.first, next: hit.next.map(([k, a]) => [k, NAMES[a]])}
      : null;
  win.webContents
    .executeJavaScript(`(${String(bar)})(${JSON.stringify(to)})`)
    .catch(() => {});
}
export {which, ready};
