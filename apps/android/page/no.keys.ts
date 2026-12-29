// There are no keys to press in the app: they're only on Windows (the user,
// 2026.12.26). This is first on every page of it, so what the shared pages do
// with a key never comes to it. What Android and its keyboard do by themselves
// stays: typing, and Enter on a button.
import {ACTIONS, tips} from '../../shared/rules/keys.ts';

tips.on = false; // so no tip says one (keys.ts)
// the browser's own, in what you type
addEventListener(
  'keydown',
  e => {
    if (e.ctrlKey && /^[biu]$/i.test(e.key)) e.preventDefault();
  },
  true,
);
for (const type of ['keydown', 'keyup'] as const) {
  addEventListener(
    type,
    e => {
      if (e.key !== 'Enter') e.stopImmediatePropagation();
    },
    true,
  );
}
/** Every action, with no key. */
export const noKeys = () => Object.fromEntries(ACTIONS.map(([a]) => [a, []]));
