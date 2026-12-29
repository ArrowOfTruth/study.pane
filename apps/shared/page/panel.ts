// What's beside a chapter on the main screen: one of the parts (parts.ts), and
// the menu it's picked from (tools.ts). Where there's no room for it, or you
// ask for it, it has the whole window.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {el} from './el.ts';
import {menus} from './menus.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';

export const fit = document.querySelector('#fit');
// the calendar first, each time
state.big = !!apart.OWN;
state.looks = apart.OWN || 'calendar';
export const there = p => !p.there || !!p.there();
// a window of its own has only its part
if (state.big) document.body.classList.add('big', 'popped');

/** Show it for a chapter and its section. */
export function beside(to) {
  fit.hidden = !(shape.roomy || state.big);
  const key = `${to.c.code}|${to.u ? to.u.path : ''}`;
  if (!state.it || state.it.key !== key) state.it = {key};
  Object.assign(state.it, to, {place: to.section ? to.section.section : ''});
  const p = parts.of(state.looks);
  state.it.tab = p && there(p) ? state.looks : apart.OWN || parts.all[0].id;
  if (!fit.hidden) {
    frame();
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
  const me = state.it;
  const p = parts.of(state.it.tab);
  const out = apart.out(p.id);
  const key = `${out ? 'out' : ''}${p.id}|${p.about && !out ? p.about() : state.it.key}`;
  const focus =
    document.activeElement &&
    fit.contains(document.activeElement) &&
    document.activeElement.dataset.k;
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
          `${state.it.u ? state.it.u.label : state.it.c.name}: ${p.name.toLowerCase()} not made yet.`,
        ),
      ),
    );
  } else if (state.shows === key && p.refresh) {
    fit.firstChild.replaceWith(head);
    p.refresh();
  } else {
    state.shows = key;
    let e = p.draw();
    if (e instanceof Promise) {
      fit.replaceChildren(head);
      e = await e.catch(x => ({
        wrong: `This can't be shown: ${x.message}.`,
        of: state.it.u,
      }));
      if (state.it !== me || state.shows !== key) return;
      fit.append(e.wrong ? sorry(e.wrong, p.id, e.of) : e);
      if (e.wrong) state.shows = ''; // the next time, it's tried again
    } else {
      fit.replaceChildren(head, e);
    }
    try {
      p.drawn?.();
    } catch (x) {
      fit.replaceChildren(
        fit.firstChild,
        sorry(`This can't be shown: ${x.message}.`, p.id, state.it.u),
      );
      state.shows = '';
    }
  }
  fit.dataset.its = p.id;
  app.tools.draw();
  bars();
  if (focus && document.activeElement?.dataset.k !== focus) {
    fit
      .querySelector(`[data-k="${CSS.escape(focus)}"]`)
      ?.focus({preventScroll: true});
  }
}
/** Never an empty panel: what's wrong, and what to do about it. */
function sorry(says, kind, u) {
  const n = (u || state.it.c).links.findIndex(l => l.kind === kind && !l.gone);
  return el(
    'div.sorry',
    el('p', says),
    el(
      'div.acts',
      el(
        'button.btn',
        {
          'data-k': 'retry',
          onclick: () => {
            state.shows = '';
            frame();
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
              onclick: () => pane.link(state.it.c.code, u ? u.path : null, n),
            },
            'Open it as a page',
          ),
    ),
  );
}
/** Show a part. */
export function look(id) {
  state.it.tab = id;
  state.looks = id;
  frame();
}

/** What the keys do here (main.ts sends them). */
// stay: only show it, never the other way around
export function act(what, stay) {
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
    apart.pop(what.slice(4));
    return;
  }
  const p = parts.all.find(x => x.key === what);
  const on = !!p && !fit.hidden && p.id === state.it.tab;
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
    if (on) {
      if (!stay) enlarge();
    } else if (p.start) {
      p.start();
    } else if (there(p)) {
      app.tools.open(p.id);
    }
  } else {
    // a key of what one part has: that part shows first
    const of = parts.of(state.it.tab).acts?.[what]
      ? parts.of(state.it.tab)
      : parts.all.find(x => x.acts?.[what]);
    if (of && apart.away(of.id, 'act', what)) return;
    if (of && !fit.hidden && of.id === state.it.tab) {
      of.acts[what]();
    } else if (of && !what.startsWith('card.')) {
      app.tools.open(of.id);
    }
  }
}
export function enlarge(on = !state.big) {
  if (apart.OWN) return;
  const leaves = state.big && !on && parts.of(state.looks).alone;
  state.big = on;
  if (!on && parts.of(state.looks).alone) state.looks = state.before;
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
  [...fit.querySelectorAll(STOPS)].find(x => x.checkVisibility())?.focus();
/**
 * Where the keyboard is now, before something else opens. What this gives puts
 * it back there once that's left, or where that's gone, at the first thing.
 */
export function whereNow() {
  const was = document.activeElement;
  const k = was?.dataset.k;
  return () => {
    const to = [
      was,
      k && document.querySelector(`[data-k="${CSS.escape(k)}"]`),
    ].find(
      x => x && x !== document.body && x.isConnected && x.checkVisibility(),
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
  if (pane.whole) {
    pane.whole(
      state.big && (shape.roomy || !!parts.of(state.it.tab).whole?.()),
    );
  }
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
  const p = parts.of(state.it.tab);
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
