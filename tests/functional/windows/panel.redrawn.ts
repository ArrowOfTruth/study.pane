// a swipe over the flashcards' list goes on while the page has to be drawn
// again, and it's drawn once the finger is up and the list is at rest. Also when
// neither ever happens
import {MOVES, crowdedPanel} from '../../helpers/crowded.panel.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {app, say, calm, until, js, shot} = t;
  const {m, line, list, move, size} = await crowdedPanel(t);
  /** Put fingers here on the panel, or none, and don't wait for the answer. */
  const fingers = (type: string, ...at: number[]) => {
    const touchPoints = at.map((y, id) => ({x: 960 + 90 * id, y, id}));
    const how = {type, touchPoints};
    sent.push(line.sendCommand('Input.dispatchTouchEvent', how));
  };
  const sent: Array<Promise<unknown>> = [];
  const past = async (at: number) =>
    until(async () => (await list()) > at, 4000);
  const isSame = async () => js<boolean>(m, 'under.isConnected');
  const isNew = async () => until(async () => !(await isSame()), 4000);
  /** Begin a swipe, and have the page read everything again meanwhile. */
  const swiped = async () => {
    // what waited for the finger before this one is drawn first
    await js(m, 'new Promise(done=>setTimeout(done,500))');
    await calm();
    await js(m, `(window.under=${MOVES},under.scrollTop=0,1)`);
    fingers('touchStart', 600);
    fingers('touchMove', 500);
    await past(0);
    fingers('touchMove', 499);
    await js(m, 'load(false)');
    fingers('touchMove', 500);
    return list();
  };
  /** What a swipe does when the page has to be drawn again before it's over. */
  const drawn = async () => {
    const half = await swiped();
    fingers('touchMove', 400);
    await past(half);
    const to = await list();
    say(
      (await isSame()) && to > half,
      'a swipe goes on, though the page is to be drawn again',
      [half, to],
    );
    fingers('touchEnd');
    say(
      (await isNew()) && (await list()) >= to,
      "it's drawn again once the finger is up, and the list stays where it is",
      [to, await list()],
    );

    await swiped();
    fingers('touchStart', 500, 500);
    fingers('touchMove', 500); // only the first is left
    await js(m, 'load(false)');
    say(await isSame(), 'a second finger that comes and goes changes nothing');
    fingers('touchEnd');
    say(await isNew(), "and it's drawn again after the first");

    await swiped();
    // a hidden window is drawn about once a second, and only then says it scrolled
    await js(
      m,
      `(window.glides=new Promise(done=>under.addEventListener('touchend',()=>{
        let n=0;const on=setInterval(()=>{
          under.dispatchEvent(new Event('scroll'));
          if(++n<20&&under.isConnected)return;
          clearInterval(on);done(under.isConnected)},40)})),1)`,
    );
    fingers('touchEnd');
    say(
      await js<boolean>(m, 'glides'),
      'a list that glides on after the finger is up does so',
    );
    say(await isNew(), "and it's drawn again once the list is at rest");

    await swiped();
    // it says it scrolled, on and on, as if it never came to rest
    await js(
      m,
      "(window.rolls=setInterval(()=>under.dispatchEvent(new Event('scroll')),40),1)",
    );
    fingers('touchEnd');
    say(
      await until(async () => !(await isSame()), 9000),
      "a list that never comes to rest: it's drawn again after a while all the same",
    );
    await js(m, '(clearInterval(window.rolls),1)');

    await swiped();
    await js(m, 'under.replaceChildren()');
    const lifted = Date.now();
    fingers('touchEnd');
    say(
      (await isNew()) && Date.now() - lifted < 4000,
      "what the finger was on is gone: it's drawn again once it's up",
      Date.now() - lifted,
    );

    await swiped();
    say(
      (await isSame()) && (await until(async () => !(await isSame()), 9000)),
      "a finger that never says it's up: it's drawn again after a while",
    );
    fingers('touchCancel');
    await Promise.all(sent);
  };

  await size(1280, 800, true);
  await js(m, "(tools.open('cards'),1)");
  await calm();
  await shot(m, 'a.tablet'); // which draws it: until a hidden window has, no finger moves it
  await move(true, 240);
  await drawn();
  line.detach();
  app.exit(0);
};
