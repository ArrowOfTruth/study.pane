// Every way a sign-in on the computer doesn't work, each said in the window it
// was started from: the first start (setup.ts) and Settings (syncing.ts).
import fs from 'node:fs';
import {createRequire} from 'node:module';
import type {BrowserWindow} from 'electron';
import {sure} from '../../apps/shared/rules/sure.ts';
import type {Stand} from '../integration/syncing/computer/server.ts';
import type {Given} from './window.kit.ts';

const AXE = fs.readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);
const FOUND = `axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id+' '+v.nodes.map(n=>n.target.join(' ')).join()))`;
const REFUSED = "You didn't let the pane in, so nothing changed.";
const MORE = 'AADSTS90033: A transient error has occurred. Please try again.';
// the line under "Sign in to OneDrive", and what's beside it
const LINE = `(()=>{
  const row=[...document.querySelectorAll('.syncrow')].find(r=>r.querySelector('.what').firstChild.textContent==='Sign in to OneDrive');
  if(!row)return null;
  const about=row.querySelector('.about'), why=about.querySelector('.why'), at=why&&getComputedStyle(why);
  const i=document.createElement('i'); i.style.color='var(--warn)'; document.body.append(i);
  const warn=getComputedStyle(i).color; i.remove();
  return {about:about.textContent, role:why?.getAttribute('role')||'', warns:at?.color===warn, bold:Number(at?.fontWeight)>=600,
    button:row.querySelector('button:not([disabled])')?.textContent||'', opened:document.getElementById('syncing').textContent.includes('Sign in on the page that opened')};
})()`;

/** What LINE gives of it. */
interface Line {
  readonly about: string;
  readonly role: string;
  readonly warns: boolean;
  readonly bold: boolean;
  readonly button: string;
  readonly opened: boolean;
}
/** What the test that calls this has. */
interface Has {
  readonly w: BrowserWindow;
  readonly s: Stand;
  readonly web: string[];
  readonly click: (k: string) => Promise<unknown>;
  readonly where: string;
}

/**
 * Refused, called off, failed, and Microsoft busy, one after the other in the
 * window w. s: the stand-in for Microsoft. web: the pages it has had the
 * browser open, left empty.
 */
export const failsAt = async (t: Given, {w, s, web, click, where}: Has) => {
  const {app, say, until, js, calm, shot} = t;
  const line = async () => js<Line | null>(w, LINE);
  const when = async (is: (v: Line | null) => unknown) => {
    let now = null as Line | null;
    const got = await until(async () => is((now = await line())), 8000);
    return {ok: Boolean(got), now};
  };
  const ways: Array<
    [name: string, answer: (address: string) => string, reason: string]
  > = [
    ['refused', a => s.no(a, 'access_denied'), REFUSED],
    [
      'called off',
      a => s.no(a, 'access_denied', 'The user canceled it.'),
      REFUSED,
    ],
    [
      'failed',
      a => s.no(a, 'server_error', MORE),
      `Microsoft didn't sign you in: ${MORE}`,
    ],
    [
      'Microsoft busy',
      a => {
        s.say = (_, p) => (p === '/token' ? [503, {}] : null);
        return s.yes(a);
      },
      "Microsoft's sign-in is busy. Try again in a few minutes.",
    ],
  ];
  for (const [name, answer, reason] of ways) {
    await click('in');
    await until(() => web.length);
    // which also takes away the reason of the time before
    const open = await when(
      v => v?.opened && v.about.startsWith("On Microsoft's own page"),
    );
    say(
      open.ok,
      `${where}: Sign in opens the page, and no reason stays`,
      open.now,
    );
    app.emit('second-instance', {}, ['x', answer(sure(web.pop()))]);
    const said = await when(v => v?.about === reason && !v.opened);
    s.say = null;
    say(
      said.ok && said.now?.button === 'Sign in',
      `${where}, ${name}: the reason is in place of the line, and Sign in stays`,
      said.now,
    );
    say(
      said.ok && said.now?.warns && said.now.bold && said.now.role === 'status',
      `${where}, ${name}: in the warning's color and bold, and read out`,
      said.now,
    );
    await calm();
    await shot(w, `sign.in.${name}`);
  }
  await js(w, `${AXE};0`);
  const found = await js<string[]>(w, FOUND);
  say(
    !found.length,
    `${where}: axe-core finds nothing with the reason there`,
    found,
  );
  web.length = 0;
};
