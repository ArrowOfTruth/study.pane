// A PDF viewer that never answers: the pane stops waiting for it, and what you
// do with the book works again once it's there.
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WebFrameMain} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, app} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "pane.open('kite.101|read:ch.18:hale:18-4')");
  const p = sure(await until(() => byKind('pages')[0]), 'the pages window');
  const viewer = () =>
    p.webContents.mainFrame.framesInSubtree.find(f =>
      f.url.startsWith('chrome-extension:'),
    );
  const now = 'pane.pageNow(wksht)';
  say(await until(async () => js<number>(p, now)), 'the viewer says its page');

  // What Electron does with a question whose viewer goes away: this one is
  // never done, and then the viewer loads anew
  const frame = sure(viewer(), "the viewer's frame");
  let settled = '';
  frame
    .executeJavaScript('new Promise(() => {})')
    .then(() => (settled = 'answered'))
    .catch(() => (settled = 'refused'));
  await js(p, 'void open(20)');
  const isBack = await until(async () => js<number>(p, now));
  say(isBack, 'a viewer that loads anew says its page');

  // From here on it hears every question, and answers none
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every frame has the same one
  const kind = Object.getPrototypeOf(sure(viewer())) as WebFrameMain;
  // oxlint-disable-next-line typescript/unbound-method -- called with its frame, below
  const real = kind.executeJavaScript;
  let isSilent = true;
  let asked = 0;
  kind.executeJavaScript = async function executeJavaScript(
    this: WebFrameMain,
    ...a
  ) {
    if (!isSilent || !this.url.startsWith('chrome-extension:')) {
      return real.apply(this, a);
    }
    asked++;
    return new Promise(() => {});
  };
  await js(
    p,
    `window.said = {};
     for (const [name, asks] of Object.entries({
       now: () => pane.pageNow(wksht),
       page: () => pane.page(20, wksht),
       marks: () => pane.marks(wksht, 20, [], []),
     })) asks().then(x => (said[name] = x), () => (said[name] = 'refused'));
     0`,
  );
  const said = await until(
    async () =>
      js(p, '!!window.said && Object.keys(said).length === 3 && said'),
    40_000,
  );
  say(
    JSON.stringify(said) === '{"now":0,"page":false,"marks":false}',
    'none of the questions waits for good',
    [said, asked],
  );
  isSilent = false;
  say(
    await until(async () => js<number>(p, now)),
    'asked again, it says its page',
    // Electron's own part, only to know: '' is no word of it, this long after
    {'what became of the question to the one that went': settled},
  );
  app.exit(0);
};
