// The month says how many more things there are on a day only once it has been
// laid out, a frame later (crowd() in calendar.ts). A hidden window can be slow
// to draw that one, and a test that looked before it passed by chance.
import type {BrowserWindow} from 'electron';
import type {Given} from './window.kit.ts';

/** Wait until every day of the month says what has no room on it. */
export const crowded = async (
  {calm, until, js, say}: Given,
  w: BrowserWindow,
) => {
  await calm();
  const ready = await until(async () =>
    js<boolean>(
      w,
      "!document.querySelector('.entry.more:not([hidden]):empty')",
    ),
  );
  if (!ready) say(false, 'the month says what has no room on a day');
};
