// after an update the pane opens where you were: a flashcard with its answer, a
// part of the map, a class day. Without one, on the calendar
import fs from 'node:fs';
import path from 'node:path';

export const run = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const C = 'kite.101';
  const U = `${C}/lec/ch.18`;
  const deck = path.join(process.env.STUDY_PANE_PROGRESS, '../tablet/cards');
  const text = q =>
    js(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const size = async (w, h) => {
    m.setMinimumSize(300, 300);
    m.setContentSize(w, h);
    await calm();
  };
  fs.mkdirSync(deck, {recursive: true});
  fs.writeFileSync(
    path.join(deck, 'cards.json'),
    JSON.stringify({
      format: 1,
      courses: {
        [C]: {
          [U]: {
            topics: [['01 Flyers and Kites', '18-1']],
            cards: [1, 2, 3, 4].map(n => ({
              id: `RQ-${n}`,
              t: 0,
              q: `Question ${n}?`,
              a: `**Reply ${n}**`,
              s: 'Hale 3e, Checkpoint 1, p. 641',
            })),
          },
        },
      },
    }),
  );
  // the pane puts it down once more as the page goes, so that one is kept from
  // it
  const again = async updated => {
    await js(
      m,
      `document.querySelector('main').scrollTop=60;leave();if(${updated}){const h=JSON.parse(localStorage.getItem('here'));localStorage.setItem('here',JSON.stringify({...h,version:1}))}`,
    );
    if (updated) {
      await js(
        m,
        "window.leave=()=>{};removeEventListener('pagehide',leave);addEventListener('pagehide',e=>e.stopImmediatePropagation(),true);const h1=localStorage.getItem('here');addEventListener('unload',()=>localStorage.setItem('here',h1))",
      );
    }
    m.webContents.reload();
    await calm();
    await until(() =>
      js(m, "!!document.querySelector('.row')").catch(() => null),
    );
    await calm();
  };
  await size(1440, 1000);
  await js(m, `show('${C}','lec','${U}')`);
  await js(m, 'load()');
  await js(m, `pane.mark('${C}|read:ch.18:hale:18-1',true)`);
  await calm();
  await js(
    m,
    "tools.open('cards');study.topic(data.courses.find(c=>c.code==='kite.101'),it.u,'01 Flyers and Kites')",
  );
  await calm();
  const key = async k => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    if (k === 'Space') {
      m.webContents.sendInputEvent({type: 'char', keyCode: ' '});
    }
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  say(
    /Question 1\?/.test(await text('.ask1')),
    'a flashcard',
    await text('.study'),
  );
  await key('Space');
  await key('3');
  await key('Space');
  await js(m, 'enlarge(true)');
  await calm();
  say(
    /Reply 2/.test(await text('.answer')),
    'the second one, with its answer, on the whole window',
    await text('.study'),
  );
  await again(true);
  say(
    /Question 2\?/.test(await text('.ask1')) &&
      /Reply 2/.test(await text('.answer')) &&
      (await js(m, "document.body.classList.contains('big')")),
    'after an update it is there, answer and all',
    await text('.study'),
  );
  await shot(m, 'back');
  await js(m, "study.now()&&document.querySelector('[data-k=g3]').click()");
  await calm();
  say(
    /Question 3\?/.test(await text('.ask1')),
    'and goes on',
    await text('.ask1'),
  );
  await js(m, 'enlarge(false)');
  await js(m, "tools.open('concept.map')");
  await until(() => js(m, "!!document.querySelector('.stage2 [data-n]')"));
  await js(
    m,
    "document.querySelector('[data-k=by1]').click();document.querySelector('.stage2 [data-n=\"1\"]').click()",
  );
  await calm();
  const was = [
    await js(m, "document.querySelector('[data-k=panel]').value"),
    await text('.detail'),
  ];
  await again(true);
  await until(() => js(m, "!!document.querySelector('.stage2 .picked')")).catch(
    () => {},
  );
  const is = [
    await js(m, "document.querySelector('[data-k=panel]')?.value"),
    await text('.detail'),
  ];
  say(JSON.stringify(is) === JSON.stringify(was), 'the same part of the map', {
    was,
    is,
  });
  await js(
    m,
    "tools.open('calendar');calendar.show('week');document.querySelector('.dayname').click()",
  );
  await calm();
  const day = await text('.dayrow h2');
  await again(true);
  say(
    (await text('.dayrow h2')) === day &&
      !!day &&
      (await js(m, "!!document.querySelector('.cal.week')")),
    'the same day in the calendar',
    [day, await text('.dayrow h2')],
  );
  await js(m, "tools.open('concept.map')");
  await calm();
  await again(false);
  say(
    !(await js(m, "!!document.querySelector('.stage2')")) &&
      !!(await text('.calhead h2')),
    'without an update, it opens on the calendar',
    await text('.calhead h2'),
  );
  // a flashcard that's gone meanwhile
  await js(
    m,
    "tools.open('cards');study.topic(data.courses.find(c=>c.code==='kite.101'),it.u,'01 Flyers and Kites')",
  );
  await calm();
  const q = await text('.ask1');
  const f = path.join(deck, 'cards.json');
  const l = JSON.parse(fs.readFileSync(f));
  l.courses[C][U].cards = l.courses[C][U].cards.filter(c => !q.includes(c.q));
  fs.writeFileSync(f, JSON.stringify(l));
  await again(true);
  say(
    (await text('.study')).startsWith('Every course Flashcards'),
    'one that is gone: the list of flashcards',
    [q, await text('.study')],
  );
  t.app.exit(0);
};
