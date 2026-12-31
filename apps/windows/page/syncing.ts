// The computer's syncing (apps/windows/syncing/syncing.ts), for two pages. The
// first start: signing in, and how far the courses are. Settings: how it goes,
// and what waits for your choice.
import {
  el,
  focused,
  byName,
  icon,
  its,
  one,
  shown,
} from '../../shared/page/el.ts';
import {choices} from '../../shared/page/stands.ts';
import type {Child} from '../../shared/page/el.ts';
import type {SyncingAsk, Syncs} from '../../shared/page/pane.ts';
import * as rules from '../../shared/rules/rules.ts';

const root = one('#syncing');
const OK = 'M6 12.500l4 4 8-9';
/** How it stands. Before it's known there's nothing to draw. */
let stands: Syncs | null = null;
let said = '';
let busy = false;
const compared: Record<string, string> = {};
const button = (text: string, k: string, act: () => unknown, main = false) =>
  el(
    `button.btn${main ? '.main' : ''}`,
    {'data-k': `s.${k}`, ...(busy && {disabled: ''}), onclick: act},
    text,
  );
/**
 * A line: what it is, more about it, and its buttons. n: its number among the
 * steps, with how far it is.
 */
const line = (
  what: string,
  more: string | HTMLElement,
  buttons: readonly Child[] = [],
  n: number | null = null,
  how = '',
  share: number | null = null,
) =>
  el(
    `div.syncrow${n && !how ? '.dim' : ''}`,
    n !== null &&
      el(`span.n${how && `.${how}`}`, how === 'ok' ? icon(OK) : String(n)),
    el(
      'span.what',
      what,
      el('span.small.soft.about', more),
      share === null
        ? null
        : el(
            'span.much',
            el('i', {style: `width: ${Math.round(100 * share)}%`}),
          ),
    ),
    ...buttons,
  );
const part = (name: string, says: string, ...lines: Child[]) =>
  el('section', el('h2', name), el('p.soft', says), el('div.list', ...lines));
/** Ask the pane for something, and say what went wrong with it. */
const ask = async (...what: SyncingAsk) => {
  busy = true;
  draw();
  try {
    said = (await pane.syncing(...what)) || '';
  } catch (e) {
    said = e instanceof Error ? e.message : String(e);
  }
  busy = false;
  await look();
};
const gb = (n: number) =>
  n < 1e6
    ? `${Math.max(1, Math.round(n / 1000))} KB`
    : n < 1e9
      ? `${Math.round(n / 1e6)} MB`
      : `${Number((n / 1e9).toFixed(1))} GB`;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Why a sign-in didn't work, in place of what stands there otherwise. */
const why = (s: Syncs, more: string) =>
  s.trouble ? el('span.why', {role: 'status'}, s.trouble) : more;

/** The first start. */
function steps(s: Syncs) {
  const signs = s.signedIn
    ? line(
        'Signed in to OneDrive',
        'The same sign-in as on the tablet and phone',
        [button('Sign out', 'out', async () => ask('signOut'))],
        1,
        'ok',
      )
    : line(
        'Sign in to OneDrive',
        why(
          s,
          "On Microsoft's own page, in your browser. The same sign-in as on the tablet and phone",
        ),
        [button('Sign in', 'in', async () => ask('signIn'), true)],
        1,
        'now',
      );
  const comes = s.signedIn
    ? line(
        'Your courses come to this computer',
        s.trouble ||
          (s.paused
            ? 'Paused'
            : s.doing || 'The pane opens by itself once every file is here'),
        [
          button(s.paused ? 'Go on' : 'Pause', 'pause', async () =>
            ask('pause', !s.paused),
          ),
        ],
        2,
        'now',
        s.share ?? 0,
      )
    : line('Your courses come to this computer', s.mine, [], 2);
  const all = !s.off.length
    ? 'All of them. Without them it takes less room, and they come from OneDrive when you open them'
    : which(s);
  return part(
    'Set up this computer',
    'Your courses are in your OneDrive. The pane keeps them on this computer, and the same on every device.',
    signs,
    comes,
    s.signedIn
      ? line('Books and saved vids on this computer', all, [
          button('Choose', 'want', async () => ask('want')),
        ])
      : null,
  );
}
/** Which of the books and vids are here, when some aren't. */
const which = (s: Syncs) =>
  `${s.off.length === 2 ? 'Neither' : s.off[0] === 'vids' ? 'The books, not the vids' : 'The vids, not the books'}. The rest comes from OneDrive when you open it`;
function on(s: Syncs) {
  const l = s.late;
  const wrong = s.trouble || s.left;
  const when =
    l &&
    (l.ms < 120_000
      ? `Last change came in ${count(Math.max(1, Math.round(l.ms / 1000)), 'second')} after it was made${l.by ? ` on ${l.by}` : ''}`
      : `Last change came in ${rules.when(l.at)}`);
  const syncs = (s.running && s.doing) || s.changed || s.waits;
  // all is well but for what stands under "Both changed" and "Damaged"
  const decide = s.signedIn && !wrong && !syncs && s.asks.length > 0;
  const looks =
    'It looks once a minute, and as soon as OneDrive says something changed';
  const all = !s.off.length
    ? 'All of them, so everything works without the internet'
    : which(s);
  return [
    part(
      'Syncing',
      'The pane syncs by itself, with your OneDrive, on every device.',
      line(
        !s.signedIn
          ? "You're signed out, so nothing syncs"
          : wrong
            ? "It couldn't sync"
            : syncs
              ? 'Syncing'
              : decide
                ? choices(s.asks.length)
                : 'Everything is up to date',
        !s.signedIn
          ? 'What you write stays here until you sign in again'
          : decide
            ? 'Choose below. Everything else is up to date'
            : wrong || (s.running && s.doing) || (!s.waits && when) || looks,
        [
          el(
            'span.soft',
            !s.last || wrong
              ? ''
              : Date.now() - s.last < 90_000
                ? 'Just now'
                : rules.when(s.last),
          ),
        ],
      ),
      s.signedIn
        ? line(
            'Signed in to OneDrive',
            'The same sign-in as on the tablet and phone',
            [button('Sign out', 'out', async () => ask('signOut'))],
          )
        : line(
            'Sign in to OneDrive',
            why(s, "On Microsoft's own page, in your browser"),
            [button('Sign in', 'in', async () => ask('signIn'), true)],
          ),
      line(
        'While the pane is closed',
        'It keeps syncing, from when Windows starts. No window shows',
        [
          Object.assign(
            el('input', {
              type: 'checkbox',
              'data-k': 's.closed',
              'aria-label': 'Keep syncing while the pane is closed',
              onchange: async e =>
                ask('closed', its(e, HTMLInputElement).checked),
            }),
            {checked: s.closed, disabled: busy},
          ),
        ],
      ),
      line('Where the courses are', `${s.mine}, ${gb(s.size)}`, [
        button('Open', 'open', async () => ask('open')),
        button('Move', 'move', async () => ask('move')),
      ]),
      line('Books and saved vids on this computer', all, [
        button('Choose', 'want', async () => ask('want')),
      ]),
      line('Older copies', 'A file that was replaced stays 30 days', [
        button('Show', 'older', async () => ask('older')),
      ]),
    ),
  ];
}
type SyncingAsks = Syncs['asks'];
/** Files that a crash or a full disk left broken, here or in OneDrive. */
function damaged(all: SyncingAsks) {
  const bad = all.filter(q => q.damaged);
  if (!bad.length) return null;
  return part(
    'Damaged',
    'A crash or a full disk can leave a file empty or cut short. Nothing is sent or replaced until you choose.',
    ...bad.map(q => {
      const isHere = q.damaged?.side === 'here';
      const is = q.damaged?.fault === 'empty' ? 'is empty' : "can't be read";
      const time = (t: number) => (t ? `, from ${rules.when(t)}` : '');
      const pick = (words: string, p: 'mine' | 'theirs', main = false) =>
        button(
          words,
          `${p}.${q.path}`,
          async () => ask('choose', q.path, p, q.here, q.there),
          main,
        );
      // the one that keeps the good file stands out
      if (!isHere) {
        return line(
          q.title,
          `OneDrive's ${is}. This computer's is whole${time(q.mine)}`,
          [
            pick("Take OneDrive's", 'theirs'),
            pick("Send this computer's", 'mine', true),
          ],
        );
      }
      return q.there
        ? line(
            q.title,
            `This computer's ${is}. OneDrive's is whole${time(q.theirs)}`,
            [
              pick('Send it anyway', 'mine'),
              pick("Get OneDrive's back", 'theirs', true),
            ],
          )
        : line(q.title, `This computer's ${is}, and OneDrive has none`, [
            pick('Send it anyway', 'mine', true),
          ]);
    }),
  );
}
/** What changed in two places, and waits for your choice. */
function both(all: SyncingAsks) {
  const changed = all.filter(q => !q.damaged);
  return changed.length
    ? part(
        'Both changed',
        'Only when the same file was changed in two places at once. Nothing is touched until you choose.',
        ...changed.map(q => {
          const time = (t: number) => (t ? `, ${rules.when(t)}` : '');
          const pick = (p: 'mine' | 'theirs' | 'both') => async () =>
            ask('choose', q.path, p, q.here, q.there);
          const seen = compared[q.path] === q.here + q.there;
          return line(
            q.title,
            `This computer${time(q.mine)}. OneDrive${time(q.theirs)}`,
            seen
              ? [
                  button(
                    "Keep this computer's",
                    `mine.${q.path}`,
                    pick('mine'),
                  ),
                  button("Keep OneDrive's", `theirs.${q.path}`, pick('theirs')),
                  button('Keep both', `both.${q.path}`, pick('both'), true),
                ]
              : [
                  button('Compare', `compare.${q.path}`, async () => {
                    compared[q.path] = q.here + q.there;
                    await ask('compare', q.path, q.here, q.there);
                  }),
                  button('Keep both', `both.${q.path}`, pick('both'), true),
                ],
          );
        }),
      )
    : null;
}

function draw() {
  const s = stands;
  if (!s) return;
  const has = focused(root);
  root.replaceChildren(
    ...shown([
      ...(s.first ? [steps(s)] : on(s)),
      both(s.asks),
      damaged(s.asks),
      said ? el('p.small', {role: 'status'}, said) : null,
    ]),
  );
  if (has.startsWith('s.')) byName(has, root)?.focus({preventScroll: true});
}
// none: a copy for working on the code
async function look() {
  const was = stands?.signedIn;
  const wrong = stands?.trouble;
  const now = await pane.syncs();
  const s = now.step === 'none' ? null : now;
  stands = s;
  if (s?.signedIn !== was && was !== undefined) said = '';
  // why it didn't work, and no longer where to sign in
  if (s && !s.signedIn && s.trouble && s.trouble !== wrong) said = '';
  if (s) draw();
  else root.replaceChildren();
}
pane.onSyncing(() => {
  void look();
});
void look();
