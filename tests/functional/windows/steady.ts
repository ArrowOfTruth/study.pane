// A picture of a screen is the same on any day, and the page goes on by the real
// clock after it. That's what lets a program find the screens that changed since
// the last release (tests/helpers/steady.ts, tools/release/screens.py)
import {nativeImage} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {steadied} from '../../helpers/steady.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, calm, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await calm();
  const day = async () =>
    js<string>(m, 'draw();document.querySelector("#fit").innerText');
  // as tools/release/screens.py does: the same screen drawn twice differs a bit
  const isSame = (one: Buffer, other: Buffer) => {
    const [a, b] = [one, other].map(x =>
      nativeImage.createFromBuffer(x).toBitmap(),
    );
    let far = 0;
    for (const [n, x] of sure(a).entries()) {
      if (Math.abs(x - (b?.[n] ?? 0)) > 8) far++;
    }
    return a?.length === b?.length && far <= 40;
  };
  const taken = async (name: string) => {
    const f = path.join(path.dirname(sure(process.env['PT_LOG'])), name);
    await shot(m, name);
    return fs.readFileSync(`${f}.png`);
  };
  const today = await day();
  const first = await taken('main');
  say(
    (await day()) === today,
    'after a picture the page has its own day again',
  );
  // the same page, as if it were 40 days later
  await js(
    m,
    '(()=>{const D=Date;Date=class extends D{constructor(...a){super(...(a.length?a:[D.now()+40*864e5]))}}})()',
  );
  const later = await day();
  const second = await taken('later');
  say(
    later !== today && isSame(first, second),
    'a picture is the same 40 days later, when the page itself is another',
    {isOther: later !== today, isSame: isSame(first, second)},
  );
  say((await day()) === later, 'and then it goes on by that day');
  const own = path.join(path.dirname(sure(process.env['PT_LOG'])), 'later.png');
  fs.rmSync(own); // the same picture twice says nothing more

  await js(
    m,
    `document.body.append(Object.assign(document.createElement('p'),{id:'own',textContent:${JSON.stringify(`in ${os.homedir()}`)}}))`,
  );
  const {ours, asItWas} = await steadied(m);
  await asItWas();
  await js(m, "document.querySelector('#own').remove()");
  const after = await steadied(m);
  const then = await js<string>(m, 'document.body.innerText');
  await after.asItWas();
  say(
    then.includes('Tuesday, February 2'),
    'and that day is one with classes, always the same',
  );
  say(
    ours.includes(os.homedir()) && !after.ours.length,
    'a page that says something of this computer is found',
    {ours, after: after.ours},
  );
  app.exit(0);
};
