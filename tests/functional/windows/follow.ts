// The tablet is told which vid is open and which wksht page goes with it: heard
// here as the tablet hears it.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, wait, until, byKind, js, D, app} = t;
  const K = 'kite.101|vid:madeup01801';
  const link = path.join(D, '..', 'tablet', 'link');
  // what the pane says where you are, to the devices beside it
  const heard: Array<{key?: string; path: string; at: number; page: number}> =
    [];
  const s = dgram.createSocket('udp4');
  s.on('message', b => {
    try {
      const c = crypto.createDecipheriv(
        'aes-256-gcm',
        Buffer.from(
          readOwn<{key: string}>(
            fs.readFileSync(path.join(link, 'key.json'), 'utf8'),
          ).key,
          'hex',
        ),
        b.subarray(0, 12),
      );
      c.setAuthTag(b.subarray(-16));
      heard.push(
        readOwn(
          c.update(b.subarray(12, -16), undefined, 'utf8') + c.final('utf8'),
        ),
      );
    } catch (e) {
      say(false, 'a message that opens with the synced key', String(e));
    }
  });
  await new Promise<void>(resolve => {
    s.bind(
      Number(sure(process.env['STUDY_PANE_FOLLOW']).split(':')[1]),
      '127.0.0.1',
      resolve,
    );
  });
  const last = () => heard.at(-1);
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await wait(1500);
  say(
    !heard.length && !fs.existsSync(link),
    'nothing is sent, or made, before a vid is open',
    heard.length,
  );
  await js(m, `pane.open('${K}')`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () =>
    js<boolean>(v, '!!info&&v.duration>0').catch(() => 0),
  );
  const a = sure(await until(() => byKind('answers')[0]), 'the answers window');
  await until(async () => js<boolean>(a, '!!sheet.info').catch(() => 0));
  say(
    !!(await until(() => last()?.key === K, 5000)),
    'the vid that opened',
    last(),
  );
  say(
    /^kite\.101\/product\/wkshts\/lec\/ch\.18\/.*\.wksht\.pdf$/.test(
      sure(last()).path,
    ),
    'its wksht, by its place in the courses folder',
    sure(last()).path,
  );
  say(Math.abs(Date.now() - sure(last()).at) < 3000, 'with the time');
  const seek = async (sec: number) =>
    js(
      v,
      `new Promise(r=>{v.addEventListener('seeked',()=>setTimeout(r,150),{once:true});v.currentTime=${sec}})`,
    );
  for (const x of [900, 300, 1800]) {
    await seek(x);
    const p = await js<number>(a, 'sheet.papers.answers.page');
    const t0 = Date.now();
    say(
      !!(await until(() => sure(last()).page === p, 2500)),
      `at ${x} s, the same page as the answers`,
      {told: sure(last()).page, page: p, ms: Date.now() - t0},
    );
  }
  const n = heard.length;
  await wait(3200);
  say(heard.length - n >= 2, 'said again every second', heard.length - n);
  say((await js(m, 'pane.following(false)')) === false, 'turned off');
  say(
    !!(await until(() => last() && !last()?.key, 5000)),
    'says nothing is open',
  );
  await wait(5500);
  const q = heard.length;
  await wait(2500);
  say(heard.length === q, 'then nothing is sent');
  say((await js(m, 'pane.following(true)')) === true, 'on again');
  say(!!(await until(() => sure(last()).key === K, 5000)), 'the vid again');
  // with a book open too, the tablet goes with the one you're at
  await js(m, "pane.open('kite.101|read:ch.18:hale:18-1')");
  const b = sure(await until(() => byKind('pages')[0]), 'the book window');
  const book = await until(() => {
    const key = last()?.key;
    return key && key !== K ? key : null;
  }, 8000);
  say(!!book, 'a book you open is followed', last());
  v.emit('focus');
  say(
    !!(await until(() => last()?.key === K, 5000)),
    'going to the vid: the vid again',
    last(),
  );
  b.emit('focus');
  say(
    !!(await until(() => last()?.key === book, 5000)),
    'going to the book: the book again',
    last(),
  );
  b.close();
  byKind('answers')[0]?.close();
  v.close();
  say(
    !!(await until(() => last() && !last()?.key, 5000)),
    'closing the vid says so',
  );
  s.close();
  app.exit(0);
};
