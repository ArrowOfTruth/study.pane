// The course map: a column for each exam or practical, a card for each of its
// chapters, and on it the topics under the parts they're in. A chapter opens
// beside it, and a topic its flashcards. It shows the lecture or the lab,
// whichever is on: the one place to pick that is at the top of the main screen
// (the user's choice, 2026.12.25).
import {app, on as current, state} from './app.ts';
import {SIDES, WHOLE, plural, sidesOf} from './chapters.ts';
import {
  NEXT,
  aloud,
  byName,
  el,
  focused,
  icon,
  its as targetOf,
  one,
} from './el.ts';
import {enlarge, fit} from './panel.ts';
import {parts} from './parts.ts';
import {study} from './study.ts';
import {sure, wordsOf} from '../rules/sure.ts';
import type {Wrong} from './parts.ts';
import type {OrWrong} from './pane.ts';
import type {MapChapter, MapSide, MapTopic} from '../rules/chart.ts';
import type {Unit} from '../rules/list.ts';

/** A chapter on the map, with its own on the main screen if it has one. */
interface Shows {
  readonly ch: MapChapter;
  readonly u: Unit | undefined;
  readonly topics: MapTopic[];
}

// again: draws it again where it is, for another chapter or the other side.
// covers: whether each topic says what's in it
let known: Record<string, OrWrong<MapSide[]> | null> = {};
let again: (() => void) | null = null;
let covers = false;
const closed = new Set(); // the chapters you folded, by their paths
async function draw(): Promise<HTMLElement | Wrong> {
  let all: OrWrong<MapSide[]> | null = null;
  let says = "This map can't be drawn here.";
  let find = '';
  const {c} = current();
  again = null;
  try {
    known[c.code] ??= await pane.courseMap(c.code);
    all = known[c.code] ?? null;
  } catch (e) {
    says = `This map can't be read: ${wordsOf(e)}.`;
  }
  if (!all || !Array.isArray(all) || all.wrong) {
    known[c.code] = null;
    return {wrong: all?.wrong || says, of: null, damaged: all?.damaged};
  }
  const root = el('div.cal.course');
  const none = () => `Nothing on this map has "${find}".`;
  const body = () => {
    const side = current().s || sidesOf(c)[0];
    const words1 = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s: string) => words1.every(w => s.toLowerCase().includes(w));
    const group = sure(
      all.find(x => x.name === (side && WHOLE[side])) ?? all[0],
      'a side of the map',
    );
    const unitOf = (ch: MapChapter) =>
      current()
        .c.groups.filter(g => g.side === side)
        .flatMap(g => g.units)
        .find(u => Number(u.path.split('.').pop()) === Number(ch.c));
    const keyOf = (ch: MapChapter, u: Unit | undefined) =>
      u ? u.path : `${side}${ch.c}`;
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
    const topic = (u: Unit | undefined, k: string) => (t: MapTopic) =>
      el(
        t.cards && u ? 'button.topic' : 'div.topic',
        {
          'data-k': `ct${k}${t.n}`,
          title: [t.sec, t.covers].filter(Boolean).join(': '),
          onclick:
            t.cards && u
              ? () => {
                  study.topic(current().c, u, `${t.n} ${t.name}`);
                }
              : null,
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
    const card = ({ch, u, topics}: Shows) => {
      const k = keyOf(ch, u);
      const on = words1.length > 0 || !closed.has(k);
      const isOn = !!u && u.path === current().u?.path;
      const label = `${ch.pre || 'Ch '}${ch.c}`;
      const its: NonNullable<MapChapter['parts']> = ch.parts?.length
        ? ch.parts
        : [{a: 0, b: 999}];
      return el(
        'div.card3',
        el(
          `div.chap${isOn ? '.on' : ''}`,
          el(
            u ? 'button.what' : 'div.what',
            {
              'data-k': `cg${k}`,
              title: 'Go to this chapter',
              ...(isOn && {'aria-current': 'true'}),
              onclick: u
                ? () => {
                    if (state.big) enlarge(false);
                    app.show(current().c.code, side ?? '', u.path);
                  }
                : null,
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
                ...ts.map(topic(u, k)),
              ])
          : []),
      );
    };
    const at = focused(root);
    one('.over3', root).replaceChildren(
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
    one('.courses3', root).replaceChildren(
      ...cols.map(({g, chs}) =>
        el('section', el('h3', g.h), ...chs.map(x => card(x))),
      ),
      ...(cols.length ? [] : [el('p.soft', none())]),
    );
    if (at) {
      byName(at, root)?.focus({preventScroll: true});
    }
  };
  /** Tell a screen reader how much your search found: you're still in its box. */
  const found = () => {
    const n = root.querySelectorAll('.topic').length;
    aloud(find.trim() ? [n ? plural(n, 'topic') : none()] : []);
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
          find = targetOf(e, HTMLInputElement).value;
          body();
          found();
        },
        onkeydown: e => {
          if (e.key === 'Escape' && find) {
            e.stopPropagation();
            find = '';
            targetOf(e, HTMLInputElement).value = '';
            body();
            found();
          }
        },
      }),
    ),
    el('div.over3'),
    el('div.courses3', {'data-scroll': 'course'}),
  );
  let was = '';
  again = () => {
    const now1 = current().key;
    const {s} = current();
    one('.side3', root).textContent = [c.name, s ? SIDES[s] : undefined]
      .filter(Boolean)
      .join(' ');
    const {u} = current();
    if (u && was !== now1) closed.delete(u.path);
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
  there: () => current().c.links.some(l => l.kind === 'course.map' && !l.gone),
  about: () => current().c.code,
  drawn: () =>
    fit.querySelector('.chap.on')?.scrollIntoView({block: 'nearest'}),
  refresh: () => again?.(),
  forget: () => {
    known = {};
  },
});
