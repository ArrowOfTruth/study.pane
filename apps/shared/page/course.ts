// The course map: a column for each exam or practical, a card for each of its
// chapters, and on it the topics under the parts they're in. A chapter opens
// beside it, and a topic its flashcards. It shows the lecture or the lab,
// whichever is on: the one place to pick that is at the top of the main screen
// (the user's choice, 2026.12.25).
import {app, state} from './app.ts';
import {SIDES, WHOLE, plural, sidesOf} from './chapters.ts';
import {NEXT, el, icon} from './el.ts';
import {enlarge, fit} from './panel.ts';
import {parts} from './parts.ts';
import {study} from './study.ts';

// again: draws it again where it is, for another chapter or the other side.
// covers: whether each topic says what's in it
let known = {};
let again = null;
let covers = false;
const closed = new Set(); // the chapters you folded, by their paths
async function draw() {
  let all = null;
  let says = "This map can't be drawn here.";
  let find = '';
  const {c} = state.it;
  again = null;
  try {
    known[c.code] ||= await pane.courseMap(c.code);
    all = known[c.code];
  } catch (e) {
    says = `This map can't be read: ${e.message}.`;
  }
  if (!all || all.wrong) {
    known[c.code] = null;
    return {wrong: (all && all.wrong) || says, of: null};
  }
  const root = el('div.cal.course');
  const body = () => {
    const side = state.it.s || sidesOf(c)[0];
    const words1 = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = s => words1.every(w => s.toLowerCase().includes(w));
    const group = all.find(x => x.name === WHOLE[side]) || all[0];
    const unitOf = ch =>
      state.it.c.groups
        .filter(g => g.side === side)
        .flatMap(g => g.units)
        .find(u => Number(u.path.split('.').pop()) === Number(ch.c));
    const keyOf = (ch, u) => (u ? u.path : `${side}${ch.c}`);
    const cols = group.cols
      .map(g => ({
        g,
        chs: g.chs
          .map(ch => ({
            ch,
            u: unitOf(ch),
            topics: ch.topics.filter(t =>
              hit(`${ch.c} ${ch.title} ${t.name} ${t.covers} ${t.sec}`),
            ),
          }))
          .filter(x => !words1.length || x.topics.length),
      }))
      .filter(x => x.chs.length);
    const every = cols.flatMap(({chs}) => chs.map(({ch, u}) => keyOf(ch, u)));
    const some = every.some(k => !closed.has(k));
    const topic = (ch, u, k) => t =>
      el(
        t.cards && u ? 'button.topic' : 'div.topic',
        {
          'data-k': `ct${k}${t.n}`,
          title: [t.sec, t.covers].filter(Boolean).join(': '),
          onclick:
            t.cards &&
            u &&
            (() => study.topic(state.it.c, u, `${t.n} ${t.name}`)),
        },
        el('span.soft.num', t.n),
        el(
          'span.what',
          t.name,
          covers
            ? el(
                'span.soft.small',
                [t.sec, t.covers].filter(Boolean).join(': '),
              )
            : null,
        ),
        t.cards ? el('span.soft.num', `${t.cards}`) : null,
      );
    const card = ({ch, u, topics}) => {
      const k = keyOf(ch, u);
      const on = words1.length > 0 || !closed.has(k);
      const label = `${ch.pre || 'Ch '}${ch.c}`;
      const its = (ch.parts || []).length ? ch.parts : [{a: 0, b: 999}];
      return el(
        'div.card3',
        el(
          `div.chap${u && state.it.u && u.path === state.it.u.path ? '.on' : ''}`,
          el(
            u ? 'button.what' : 'div.what',
            {
              'data-k': `cg${k}`,
              title: 'Go to this chapter',
              onclick:
                u &&
                (() => {
                  if (state.big) enlarge(false);
                  app.show(state.it.c.code, side, u.path);
                }),
            },
            el('strong', label),
            ` ${ch.title}`,
            el(
              'span.soft.small.num',
              `${plural(ch.topics.length, 'topic')}, ${ch.cards ? plural(ch.cards, 'flashcard') : 'no flashcards yet'}`,
            ),
          ),
          el(
            'button.btn.icon',
            {
              'aria-expanded': on,
              'aria-label': `The topics of ${label}`,
              'data-k': `cf${k}`,
              onclick: () => {
                if (!closed.delete(k)) closed.add(k);
                body();
              },
            },
            icon(on ? 'M5.500 9.500L12 16l6.500-6.500' : NEXT),
          ),
        ),
        ...(on
          ? its
              .map((p, n) => ({
                p,
                n,
                ts: topics.filter(
                  t => Number(t.n) >= p.a && Number(t.n) <= p.b,
                ),
              }))
              .filter(x => x.ts.length)
              .flatMap(({p, n, ts}) => [
                p.name ? el(`p.part3.part-${(n % 5) + 1}`, p.name) : null,
                ...ts.map(topic(ch, u, k)),
              ])
          : []),
      );
    };
    const at =
      document.activeElement &&
      root.contains(document.activeElement) &&
      document.activeElement.dataset.k;
    root.querySelector('.over3').replaceChildren(
      el(
        'button.btn',
        {
          'data-k': 'covers',
          'aria-pressed': covers,
          onclick: () => {
            covers = !covers;
            body();
          },
        },
        'What each topic covers',
      ),
      el(
        'button.btn',
        {
          'data-k': 'foldall',
          onclick: () => {
            for (const k of every) {
              if (some) {
                closed.add(k);
              } else {
                closed.delete(k);
              }
            }
            body();
          },
        },
        some ? 'Fold all' : 'Unfold all',
      ),
    );
    root
      .querySelector('.courses3')
      .replaceChildren(
        ...cols.map(({g, chs}) =>
          el('section', el('h3', g.h), ...chs.map(x => card(x))),
        ),
        ...(cols.length
          ? []
          : [el('p.soft', `Nothing on this map has "${find}".`)]),
      );
    if (at) {
      root
        .querySelector(`[data-k="${CSS.escape(at)}"]`)
        ?.focus({preventScroll: true});
    }
  };
  root.append(
    parts.head(
      'course.map',
      el('span.side3'),
      'Course map',
      el('input.find', {
        type: 'search',
        placeholder: 'Find a topic',
        'aria-label': 'Find a topic',
        'data-k': 'find',
        oninput: e => {
          find = e.target.value;
          body();
        },
        onkeydown: e => {
          if (e.key === 'Escape' && find) {
            e.stopPropagation();
            find = '';
            e.target.value = '';
            body();
          }
        },
      }),
    ),
    el('div.over3'),
    el('div.courses3', {'data-scroll': 'course'}),
  );
  let was = '';
  again = () => {
    const now1 = state.it.key;
    root.querySelector('.side3').textContent = [c.name, SIDES[state.it.s]]
      .filter(Boolean)
      .join(' ');
    if (state.it.u && was !== now1) closed.delete(state.it.u.path);
    body();
    if (was !== now1) {
      root.querySelector('.chap.on')?.scrollIntoView({block: 'nearest'});
    }
    was = now1;
  };
  again();
  return root;
}
parts.add({
  id: 'course.map',
  k: 'course',
  name: 'Course map',
  key: 'coursekey',
  icon: 'M4 6.500l5-2 6 2 5-2v13l-5 2-6-2-5 2zM9 4.500v13M15 6.500v13',
  draw,
  there: () => state.it.c.links.some(l => l.kind === 'course.map' && !l.gone),
  about: () => state.it.c.code,
  drawn: () =>
    fit.querySelector('.chap.on')?.scrollIntoView({block: 'nearest'}),
  refresh: () => again?.(),
  forget: () => {
    known = {};
  },
});
