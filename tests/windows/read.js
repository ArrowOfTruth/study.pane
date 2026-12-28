// A book and its wksht: the answers and the tablet turn with the book's pages,
// and start where a section does.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';

export const run = async t => {
  const {say, wait, calm, until, byKind, js, shot, D, app} = t;
  const W = 'kite.101|wksht:ch.18:hale';
  const heard = [];
  const s = dgram.createSocket('udp4');
  s.on('message', b => {
    try {
      const c = crypto.createDecipheriv(
        'aes-256-gcm',
        Buffer.from(
          JSON.parse(
            fs.readFileSync(
              path.join(D, '..', 'tablet', 'link', 'key.json'),
              'utf8',
            ),
          ).key,
          'hex',
        ),
        b.subarray(0, 12),
      );
      c.setAuthTag(b.subarray(-16));
      heard.push(
        JSON.parse(
          c.update(b.subarray(12, -16), undefined, 'utf8') + c.final('utf8'),
        ),
      );
    } catch (e) {
      say(false, 'a message that opens', String(e));
    }
  });
  await new Promise(resolve => {
    s.bind(
      Number(process.env.STUDY_PANE_FOLLOW.split(':')[1]),
      '127.0.0.1',
      resolve,
    );
  });
  const last = () => heard.at(-1) || {};
  const T = JSON.parse(
    fs.readFileSync(
      path.join(
        t.AT,
        'kite.101/agent/lec/ch.18/wkshts/hale/kite.101.ch.18.hale.wksht.pdf.times.json',
      ),
      'utf8',
    ),
  ).pages;
  const on = sec =>
    (T.find(p => sec >= p.at[0] && sec < p.at[1]) || {}).page || 0;
  const start = x => T.find(p => p.section === x).page;
  const vf = w =>
    w.webContents.mainFrame.framesInSubtree.find(f =>
      f.url.startsWith('chrome-extension:'),
    );
  const key = async (w, k, vk) => {
    const d = w.webContents.debugger;
    if (!d.isAttached()) d.attach();
    for (const type of ['rawKeyDown', 'keyUp']) {
      await d.sendCommand('Input.dispatchKeyEvent', {
        type,
        key: k,
        code: k,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
      });
    }
  };
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await js(m, "pane.open('kite.101|read:ch.18:hale:18-4')");
  const b = await until(() => byKind('pages')[0]);
  const a = await until(() => byKind('answers')[0]);
  say(!!a, 'the answers open with the book');
  await until(() => js(a, '!!sheet.info&&!!sheet.due').catch(() => 0));
  say(
    !!(await until(
      () => last().key === W && last().page === start('18-4'),
      6000,
    )),
    'the tablet is told its wksht, where the section starts',
    {told: last(), page: start('18-4')},
  );
  say(
    last().path.endsWith('/ch.18/kite.101.ch.18.hale.wksht.pdf'),
    'its place',
    last().path,
  );
  const same = async (p, what) => {
    const t0 = Date.now();
    say(
      !!(await until(
        async () =>
          last().page === p && (await js(a, 'sheet.papers.answers.page')) === p,
        8000,
      )),
      what,
      {
        told: last().page,
        answers: await js(a, 'sheet.papers.answers.page'),
        page: p,
        ms: Date.now() - t0,
      },
    );
  };
  await same(start('18-4'), 'the answers are there too');
  await until(() => js(b, 'at>0'), 20_000);
  await shot(b, 'book');
  await shot(a, 'answers');
  const now = () => js(b, 'at');
  const p = await now();
  await key(b, 'ArrowRight', 39);
  await until(async () => (await now()) !== p, 5000);
  say((await now()) === p + 2, 'the right arrow turns the book two pages', [
    p,
    await now(),
  ]);
  await same(on(p + 2), "the wksht turns with the book's page");
  await vf(b).executeJavaScript(
    "document.querySelector('pdf-viewer').viewport.fitToPage({page:26})",
  );
  await until(async () => (await now()) === 27, 5000);
  await same(on(27), 'and when it is scrolled far');
  say(
    (await js(b, "document.querySelector('#pages').textContent")).startsWith(
      '18-6',
    ) &&
      (await js(b, "document.querySelector('h1').textContent")).startsWith(
        'The paired spars',
      ),
    "the title is the section you're in",
    await js(b, "document.querySelector('h1').textContent"),
  );
  await js(b, "document.getElementById('next').click()");
  await same(start('18-7'), 'Next goes to where the next section starts');
  await js(b, "document.getElementById('next').click()");
  await same(start('18-8'), 'even one that starts on the same page');
  await key(a, 'ArrowRight', 39);
  await until(async () => (await now()) >= 30, 5000);
  const q = await now();
  await same(on(q), 'the right arrow in the answers turns the book');
  await js(a, 'sheet.button.click()');
  say(
    (await js(a, 'sheet.button.textContent')).startsWith('Follow the book'),
    'Unfollow the book',
  );
  const kept = await js(a, 'sheet.papers.answers.page');
  await key(b, 'ArrowRight', 39);
  await until(() => last().page === on(q + 2), 5000);
  await calm();
  say(
    (await js(a, 'sheet.papers.answers.page')) === kept &&
      last().page === on(q + 2),
    'then only the tablet turns',
    [kept, last().page],
  );
  await js(a, 'sheet.button.click()');
  await same(on(q + 2), 'followed again');
  await key(b, 'v', 86);
  await key(b, 'u', 85);
  say(
    !!(await until(
      () =>
        js(a, "document.querySelector('.sheet').classList.contains('clear')"),
      3000,
    )),
    'VU unblurs them',
  );
  await key(b, 'v', 86);
  await key(b, 'a', 65);
  say(
    !!(await until(
      () =>
        js(a, "!document.querySelector('.sheet').classList.contains('clear')"),
      3000,
    )) && !(await js(b, 'sheetOn')),
    'so does VA, or blurs them again, and nothing goes over the book',
  );
  a.setBounds({x: 60, y: 60, width: 820, height: 610});
  await calm();
  a.close();
  await calm();
  const kinds = JSON.parse(
    fs.readFileSync(path.join(process.env.STUDY_PANE_LOCAL, 'windows.json')),
  );
  say(
    kinds['answers.book']?.width === 820 && !kinds.answers,
    "its place is kept apart from a vid's answers",
    kinds,
  );
  say(
    (await js(b, "localStorage.getItem('answers.book')")) === 'closed',
    'closed answers stay closed for the next book',
  );
  await key(b, 'v', 86);
  await key(b, 'a', 65);
  say(
    !!(await until(() => js(b, 'sheetOn'), 3000)),
    'with their window closed, VA puts the answers over the book',
  );
  say(
    await until(
      () =>
        js(b, "document.querySelector('.sheet').classList.contains('clear')"),
      3000,
    ),
    'ready to read',
  );
  await until(() => js(b, '!!(sheet&&sheet.due)'), 8000);
  say(
    (await js(b, 'sheet.papers.answers.page')) === on(q + 2),
    'on the same page',
    await js(b, 'sheet.papers.answers.page'),
  );
  await calm();
  await shot(b, 'over');
  await key(b, 'v', 86);
  await key(b, 'a', 65);
  say(!!(await until(() => js(b, '!sheetOn'), 3000)), 'and puts them away');
  // a vid leads while you look something up from it
  await js(m, "pane.open('kite.101|vid:madeup01801')");
  const v = await until(() => byKind('vid')[0]);
  await until(() => js(v, '!!info&&v.duration>0').catch(() => 0));
  say(
    !!(await until(() => last().key === 'kite.101|vid:madeup01801', 6000)),
    'a vid opened after it is followed instead',
    last().key,
  );
  b.close();
  await calm();
  await js(v, "pane.open('kite.101|read:ch.18:hale:18-1')");
  const c = await until(() => byKind('pages')[0]);
  await until(() => js(c, 'at>0').catch(() => 0), 20_000);
  await wait(1500);
  say(
    last().key === 'kite.101|vid:madeup01801',
    'a book opened from the vid leaves the tablet with the vid',
    last().key,
  );
  await js(m, "pane.open('kite.101|read:ch.18:hale:18-1')");
  say(
    !!(await until(() => last().key === W, 8000)),
    'opened from the list, the book is followed',
    last().key,
  );
  for (const w of byKind('answers')) w.close();
  v.close();
  await calm();
  await until(() => js(c, 'at>0').catch(() => 0), 20_000);
  c.close();
  say(!!(await until(() => !last().key, 6000)), 'closing it says so');
  s.close();
  app.exit(0);
};
