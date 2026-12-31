// What's beside a chapter on the main screen: one of the parts (parts.ts), and
// the menu it's picked from (tools.ts). Where there's no room for it, or you
// ask for it, it has the whole window.
import {apart} from './apart.ts';
import {app, on, state} from './app.ts';
import {byName, el, focused, one} from './el.ts';
import {menus} from './menus.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {sure, wordsOf} from '../rules/sure.ts';
import type {It, To} from './app.ts';
import type {Part, Wrong} from './parts.ts';
import type {Unit} from '../rules/list.ts';

export const fit = one('#fit');
// the calendar first, each time
state.big = !!apart.OWN;
state.looks = apart.OWN || 'calendar';
export const there = (p: Part) => !p.there || !!p.there();
// a window of its own has only its part
if (state.big) document.body.classList.add('big', 'popped');

/** Show it for a chapter and its section. */
export function beside(to: To) {
  fit.hidden = !(shape.roomy || state.big);
  const key = `${to.c.code}|${to.u ? to.u.path : ''}`;
  // the same one stays, so what's still being drawn for it goes on
  const it: It =
    state.it?.key === key ? state.it : {c: to.c, key, place: '', tab: ''};
  state.it = it;
  Object.assign(it, to, {place: to.section ? to.section.section : ''});
  const p = parts.of(state.looks);
  it.tab =
    p && there(p) ? state.looks : apart.OWN || sure(parts.all[0], 'a part').id;
  if (!fit.hidden) {
    void frame();
  } else {
    state.shows = '';
    app.tools.draw();
    bars();
  }
}

/**
 * What you picked, and on the whole window the X that leaves it. What's there
 * already stays as it was, unless it's about something else.
 */
export async function frame() {
  const me = on();
  const p = parts.its(me.tab);
  const out = apart.out(p.id);
  const key = `${out ? 'out' : ''}${p.id}|${p.about && !out ? p.about() : me.key}`;
  const focus = focused(fit);
  for (const x of parts.all) {
    if (x !== p) x.shut?.();
  }
  const head = state.big ? app.tools.leave() : el('i', {hidden: ''});
  if (out) {
    state.shows = key;
    fit.replaceChildren(head, apart.says(p));
  } else if (!there(p)) {
    state.shows = key;
    fit.replaceChildren(
      head,
      el(
        'div.sorry',
        el(
          'p',
          `${me.u ? me.u.label : me.c.name}: ${p.name.toLowerCase()} not made yet.`,
        ),
      ),
    );
  } else if (state.shows === key && p.refresh) {
    fit.firstChild?.replaceWith(head);
    p.refresh();
  } else {
    state.shows = key;
    const its = p.draw();
    if (its instanceof Promise) {
      fit.replaceChildren(head);
      const e = await its.catch((x: unknown): Wrong => ({
        wrong: `This can't be shown: ${wordsOf(x)}.`,
        of: on().u,
      }));
      if (state.it !== me || state.shows !== key) return;
      fit.append(e instanceof HTMLElement ? e : instead(e, p.id));
      // the next time, it's tried again
      if (!(e instanceof HTMLElement)) state.shows = '';
    } else {
      fit.replaceChildren(head, its);
    }
    try {
      p.drawn?.();
    } catch (x) {
      fit.replaceChildren(
        head,
        sorry(`This can't be shown: ${wordsOf(x)}.`, p.id, on().u),
      );
      state.shows = '';
    }
  }
  fit.dataset['its'] = p.id;
  app.tools.draw();
  bars();
  if (focus && focused(fit) !== focus) {
    byName(focus, fit)?.focus({preventScroll: true});
  }
}
/** What stands in a part's place, under its title when its file is damaged. */
function instead({wrong, of, head}: Wrong, kind: string) {
  const says = sorry(wrong, kind, of, !!head);
  return head ? el('div.guide1', head, says) : says;
}
/**
 * Never an empty panel: what's wrong, and what to do about it. A damaged file
 * isn't there as a page by itself either.
 */
export function sorry(
  says: string,
  kind: string,
  u?: Unit | null,
  damaged = false,
) {
  const n = damaged
    ? -1
    : (u ?? on().c).links.findIndex(l => l.kind === kind && !l.gone);
  return el(
    'div.sorry',
    el('p', says),
    el(
      'div.acts',
      el(
        'button.btn',
        {
          'data-k': 'retry',
          onclick: async () => {
            // what it kept may be what's wrong
            const p = parts.its(kind);
            p.forget?.();
            // the main screen says the same
            if (await p.load?.()) app.redraw();
            state.shows = '';
            void frame();
          },
        },
        'Try again',
      ),
      n === -1
        ? null
        : el(
            'button.btn',
            {
              'data-k': 'aspage',
              onclick: () => pane.link(on().c.code, u ? u.path : null, n),
            },
            'Open it as a page',
          ),
    ),
  );
}
/** Show a part. */
export function look(id: string) {
  on().tab = id;
  state.looks = id;
  void frame();
}

/** What the keys do here (main.ts sends them). */
// stay: only show it, never the other way around
export function act(what: string, stay?: boolean) {
  if (what === 'classes' || what === 'menu') {
    if (menus.kind || !menus.on) menus.open(what);
    return;
  }
  if (what === 'full' && pane.can.window) {
    menus.close();
    pane.fullscreen();
    return;
  }
  if (!state.it || (menus.on && !menus.kind)) return; // a question is open
  menus.close(); // a key works while a menu is open too
  if (what === 'pop.syllabus') {
    app.tools.plan();
    return;
  }
  if (what.startsWith('pop.')) {
    void apart.pop(what.slice(4));
    return;
  }
  const p = parts.all.find(x => x.key === what);
  const shows = !!p && !fit.hidden && p.id === state.it.tab;
  if (what === 'big' || what === 'full') {
    enlarge();
  } else if (what === 'folds') {
    if (!state.big) app.foldAll();
  } else if (what === 'sync') {
    app.tools.sync();
  } else if (what === 'syllabus') {
    app.tools.plan();
  } else if (p && apart.away(p.id, 'act', what, true)) {
    /* it's shown there */
  } else if (p) {
    if (shows) {
      if (!stay) enlarge();
    } else if (p.start) {
      p.start();
    } else if (there(p)) {
      app.tools.open(p.id);
    }
  } else {
    // a key of what one part has: that part shows first
    const now = parts.its(state.it.tab);
    const of = now.acts?.[what] ? now : parts.all.find(x => x.acts?.[what]);
    if (of && apart.away(of.id, 'act', what)) return;
    if (of && !fit.hidden && of.id === state.it.tab) {
      of.acts?.[what]?.();
    } else if (of && !what.startsWith('card.')) {
      app.tools.open(of.id);
    }
  }
}
export function enlarge(large = !state.big) {
  if (apart.OWN) return;
  const leaves = state.big && !large && parts.its(state.looks).alone;
  state.big = large;
  if (!large && parts.its(state.looks).alone) state.looks = state.before;
  document.body.classList.toggle('big', state.big);
  if (state.it) {
    beside({
      c: state.it.c,
      u: state.it.u,
      s: state.it.s,
      section: state.it.section,
    });
  }
  if (leaves) state.from?.();
}
/** What the keyboard can be on. */
const STOPS =
  'a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex="0"]';
/** The keyboard, at the first thing of what's shown beside the chapter. */
export const focusFirst = () =>
  [...fit.querySelectorAll<HTMLElement>(STOPS)]
    .find(x => x.checkVisibility())
    ?.focus();
/**
 * Where the keyboard is now, before something else opens. What this gives puts
 * it back there once that's left, or where that's gone, at the first thing.
 */
export function whereNow() {
  const was = document.activeElement;
  const k = was instanceof HTMLElement ? was.dataset['k'] : undefined;
  return () => {
    const to = [
      was,
      k && document.querySelector(`[data-k="${CSS.escape(k)}"]`),
    ].find(
      (x): x is HTMLElement =>
        x instanceof HTMLElement &&
        x !== document.body &&
        x.isConnected &&
        x.checkVisibility(),
    );
    if (to) to.focus();
    else focusFirst();
  };
}
/**
 * On the whole window, the app has the whole screen: Android's own bars go too.
 * On a phone, where each of these always has the window, only when the part
 * asks for it.
 */
function bars() {
  pane.whole(state.big && (shape.roomy || !!parts.its(on().tab).whole?.()));
}
addEventListener('keydown', e => {
  if (e.key === 'Escape') backOut();
});
/**
 * Esc, and Android's Back: a step back in what shows, and then out of the whole
 * window. False when there's nothing to go back from.
 */
export function backOut() {
  if (menus.close()) return true;
  if (!state.it || fit.hidden) return false;
  const p = parts.its(state.it.tab);
  if (!(state.big && shape.roomy && p.keeps && !apart.OWN) && p.back?.()) {
    return true;
  }
  if (apart.OWN) return false;
  if (state.big) {
    enlarge(false);
  } else {
    return false;
  }
  return true;
}

Object.assign(app, {act, backOut, fit, frame});
