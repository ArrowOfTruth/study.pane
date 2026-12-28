// The tablet is told which vid is open and which wksht page goes with it: heard
// here as the tablet hears it.
module.exports = async t => {
  const {say, wait, until, byKind, js, D, app} = t;
  const dgram = require('dgram');
  const crypto = require('crypto');
  const fs = require('fs');
  const path = require('path');
  const K = 'kite.101|vid:madeup01801';
  const link = path.join(D, '..', 'tablet', 'link');
  const heard = [];
  const s = dgram.createSocket('udp4');
  s.on('message', b => {
    try {
      const c = crypto.createDecipheriv(
        'aes-256-gcm',
        Buffer.from(
          JSON.parse(fs.readFileSync(path.join(link, 'key.json'), 'utf8')).key,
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
      say(false, 'a message that opens with the synced key', String(e));
    }
  });
  await new Promise(r =>
    s.bind(+process.env.STUDY_PANE_FOLLOW.split(':')[1], '127.0.0.1', r),
  );
  const last = () => heard[heard.length - 1];
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await wait(1500);
  say(
    !heard.length && !fs.existsSync(link),
    'nothing is sent, or made, before a vid is open',
    heard.length,
  );
  await js(m, `pane.open('${K}')`);
  const v = await until(() => byKind('vid')[0]);
  await until(() => js(v, '!!info&&v.duration>0').catch(() => 0));
  const a = await until(() => byKind('answers')[0]);
  await until(() => js(a, '!!sheet.info').catch(() => 0));
  say(
    !!(await until(() => last() && last().key === K, 5000)),
    'the vid that opened',
    last(),
  );
  say(
    /^kite\.101\/product\/wkshts\/lec\/ch\.18\/.*\.wksht\.pdf$/.test(
      last().path,
    ),
    'its wksht, by its place in the courses folder',
    last().path,
  );
  say(Math.abs(Date.now() - last().at) < 3000, 'with the time');
  const info = await js(a, 'sheet.info');
  const seek = s =>
    js(
      v,
      `new Promise(r=>{v.addEventListener('seeked',()=>setTimeout(r,150),{once:true});v.currentTime=${s}})`,
    );
  for (const x of [900, 300, 1800]) {
    await seek(x);
    const p = await js(a, 'sheet.papers.answers.page');
    const t0 = Date.now();
    say(
      !!(await until(() => last().page === p, 2500)),
      `at ${x} s, the same page as the answers`,
      {told: last().page, page: p, ms: Date.now() - t0},
    );
  }
  const n = heard.length;
  await wait(3200);
  say(heard.length - n >= 2, 'said again every second', heard.length - n);
  say((await js(m, 'pane.following(false)')) === false, 'turned off');
  say(
    !!(await until(() => last() && !last().key, 5000)),
    'says nothing is open',
  );
  await wait(5500);
  const q = heard.length;
  await wait(2500);
  say(heard.length === q, 'then nothing is sent');
  say((await js(m, 'pane.following(true)')) === true, 'on again');
  say(!!(await until(() => last().key === K, 5000)), 'the vid again');
  const {BrowserWindow} = require('electron');
  byKind('answers')[0]?.close();
  v.close();
  say(
    !!(await until(() => last() && !last().key, 5000)),
    'closing the vid says so',
  );
  s.close();
  app.exit(0);
};
