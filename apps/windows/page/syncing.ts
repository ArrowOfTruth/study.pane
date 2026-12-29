// The computer's syncing (apps/windows/syncing/syncing.ts), for two pages. The
// first start: signing in, and how far the courses are. Settings: how it goes,
// and what waits for your choice.
import {el, icon} from '../../shared/page/el.ts';
import * as rules from '../../shared/rules/rules.ts';

const root = document.querySelector('#syncing');
const OK = 'M6 12.500l4 4 8-9';
let s = null;
let said = '';
let busy = false;
const compared = {};
const button = (text, k, act, main) =>
  el(
    `button.btn${main ? '.main' : ''}`,
    {'data-k': `s.${k}`, ...(busy && {disabled: ''}), onclick: act},
    text,
  );
/**
 * A line: what it is, more about it, and its buttons. n: its number among the
 * steps, with how far it is.
 */
const line = (what, more, buttons = [], n = null, how = '', share = null) =>
  el(
    `div.syncrow${n && !how ? '.dim' : ''}`,
    n && el(`span.n${how && `.${how}`}`, how === 'ok' ? icon(OK) : String(n)),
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
const part = (name, says, ...lines) =>
  el('section', el('h2', name), el('p.soft', says), el('div.list', ...lines));
/** Ask the pane for something, and say what went wrong with it. */
const ask = async (what, ...a) => {
  busy = true;
  draw();
  try {
    said = (await pane.syncing(what, ...a)) || '';
  } catch (e) {
    said = e.message;
  }
  busy = false;
  await look();
};
const gb = n =>
  n < 1e6
    ? `${Math.max(1, Math.round(n / 1000))} KB`
    : n < 1e9
      ? `${Math.round(n / 1e6)} MB`
      : `${Number((n / 1e9).toFixed(1))} GB`;
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Why a sign-in didn't work, in place of what stands there otherwise. */
const why = more =>
  s.trouble ? el('span.why', {role: 'status'}, s.trouble) : more;

/** The first start. */
function steps() {
  const signs = s.signedIn
    ? line(
        'Signed in to OneDrive',
        'The same sign-in as on the tablet and phone',
        [button('Sign out', 'out', () => ask('signOut'))],
        1,
        'ok',
      )
    : line(
        'Sign in to OneDrive',
        why(
          "On Microsoft's own page, in your browser. The same sign-in as on the tablet and phone",
        ),
        [button('Sign in', 'in', () => ask('signIn'), true)],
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
          button(s.paused ? 'Go on' : 'Pause', 'pause', () =>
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
    : which();
  return part(
    'Set up this computer',
    'Your courses are in your OneDrive. The pane keeps them on this computer, and the same on every device.',
    signs,
    comes,
    s.signedIn
      ? line('Books and saved vids on this computer', all, [
          button('Choose', 'want', () => ask('want')),
        ])
      : null,
  );
}
/** Which of the books and vids are here, when some aren't. */
const which = () =>
  `${s.off.length === 2 ? 'Neither' : s.off[0] === 'vids' ? 'The books, not the vids' : 'The vids, not the books'}. The rest comes from OneDrive when you open it`;
function on() {
  const l = s.late;
  const wrong = s.trouble || s.left;
  const when =
    l &&
    (l.ms < 120_000
      ? `Last change came in ${count(Math.max(1, Math.round(l.ms / 1000)), 'second')} after it was made${l.by ? ` on ${l.by}` : ''}`
      : `Last change came in ${rules.when(l.at)}`);
  const all = !s.off.length
    ? 'All of them, so everything works without the internet'
    : which();
  return [
    part(
      'Syncing',
      'The pane syncs by itself, with your OneDrive, on every device.',
      line(
        !s.signedIn
          ? "You're signed out, so nothing syncs"
          : wrong
            ? "It couldn't sync"
            : s.running && s.doing
              ? 'Syncing'
              : 'Everything is up to date',
        !s.signedIn
          ? 'What you write stays here until you sign in again'
          : wrong ||
              (s.running && s.doing) ||
              when ||
              'It looks once a minute, and as soon as OneDrive says something changed',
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
            [button('Sign out', 'out', () => ask('signOut'))],
          )
        : line(
            'Sign in to OneDrive',
            why("On Microsoft's own page, in your browser"),
            [button('Sign in', 'in', () => ask('signIn'), true)],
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
              onchange: e => ask('closed', e.target.checked),
            }),
            {checked: s.closed, disabled: busy},
          ),
        ],
      ),
      line('Where the courses are', `${s.mine}, ${gb(s.size)}`, [
        button('Open', 'open', () => ask('open')),
        button('Move', 'move', () => ask('move')),
      ]),
      line('Books and saved vids on this computer', all, [
        button('Choose', 'want', () => ask('want')),
      ]),
      line('Older copies', 'A file that was replaced stays 30 days', [
        button('Show', 'older', () => ask('older')),
      ]),
    ),
  ];
}
/** What waits for your choice. */
const both = () =>
  s.asks.length
    ? part(
        'Both changed',
        'Only when the same file was changed in two places at once. Nothing is touched until you choose.',
        ...s.asks.map(q => {
          const time = t => (t ? `, ${rules.when(t)}` : '');
          const pick = p => () => ask('choose', q.path, p, q.here, q.there);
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
const many = () =>
  s.many
    ? part(
        'Many files gone',
        s.many.which === 'remove'
          ? 'More than 25 files went away on this computer at once, so nothing was removed from OneDrive yet.'
          : 'More than 25 files went away in OneDrive at once, so nothing was removed from this computer yet.',
        line(
          `${count(s.many.files.length, 'file')}${s.many.of ? ` of ${s.many.of}` : ''}`,
          s.many.which === 'remove'
            ? "Removed ones stay in OneDrive's recycle bin for a while"
            : 'Removed ones stay in the older copies for 30 days',
          [
            button('Show them', 'many.show', () => ask('many.show')),
            button('Remove them', 'many.yes', () => ask('many', 'yes')),
            button('Bring them back', 'many.no', () => ask('many', 'no'), true),
          ],
        ),
      )
    : null;

function draw() {
  if (!s) return;
  const has = document.activeElement?.dataset?.k;
  root.replaceChildren(
    ...[
      ...(s.first ? [steps()] : on()),
      both(),
      many(),
      said ? el('p.small', {role: 'status'}, said) : null,
    ]
      .flat()
      .filter(Boolean),
  );
  if (has?.startsWith('s.')) {
    root
      .querySelector(`[data-k="${CSS.escape(has)}"]`)
      ?.focus({preventScroll: true});
  }
}
// none: a copy for working on the code
async function look() {
  const was = s?.signedIn;
  const wrong = s?.trouble;
  s = await pane.syncing('status');
  if (s.signedIn !== was && was !== undefined) said = '';
  // why it didn't work, and no longer where to sign in
  if (!s.signedIn && s.trouble && s.trouble !== wrong) said = '';
  if (s.step === 'none') {
    s = null;
    root.replaceChildren();
  } else {
    draw();
  }
}
pane.onSyncing(look);
look();
