// Making elements and line drawings, for every page of the main screen
// (main.html) and the typed notes beside the written ones
// (apps/android/page/typed.ts).

import {sure} from '../rules/sure.ts';

type Tags = HTMLElementTagNameMap;
/** What 'button.btn' makes: a button. */
type Made<T extends string> = T extends `${infer Name}.${string}`
  ? Made<Name>
  : T extends keyof Tags
    ? Tags[T]
    : HTMLElement;
/** What it's given: its attributes, whether it's marked, and what it does. */
type Said = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;
type Does<E> = {
  readonly [
    K in Extract<keyof GlobalEventHandlers, `on${string}`>
  ]?: GlobalEventHandlers[K] extends ((...a: infer A) => unknown) | null
    ? ((this: E, ...a: A) => unknown) | null
    : never;
};
/** What goes in an element. */
export type Child = Node | string | false | null | undefined;

/**
 * Make an element: el('p.soft', 'text'), el('button.btn', { onclick }, 'text',
 * child)
 */
export function el<T extends string>(
  tag: T,
  ...rest: ReadonlyArray<Child | (Does<Made<T>> | Said)>
): Made<T> {
  const [name = '', ...cls] = tag.split('.');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its tag says which
  const e = document.createElement(name) as Made<T>;
  if (cls.length) e.className = cls.join(' ');
  for (const r of rest) {
    if (r == null || r === false) continue;
    if (r instanceof Node || typeof r === 'string') {
      e.append(r);
    } else {
      for (const [k, v] of Object.entries(r)) {
        if (k.startsWith('on') || k === 'checked') {
          Reflect.set(e, k, v);
        } else {
          e.setAttribute(k, String(v));
        }
      }
    }
  }
  return e;
}
/** The element that's always there: one('#fit'). */
export const one = (q: string, from: ParentNode = document): HTMLElement =>
  sure(from.querySelector<HTMLElement>(q), q);
/** An element by the name it goes by for the keyboard and the tests, if any. */
export const byName = (k: string, from: ParentNode = document) =>
  from.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
/** What's there, of what may be. */
export const shown = (all: readonly Child[]) =>
  all.flatMap(x => (x ? [x] : []));
/** The name of what has the keyboard in an element, or ''. */
export const focused = (box: Element) => {
  const e = document.activeElement;
  return e instanceof HTMLElement && box.contains(e)
    ? (e.dataset['k'] ?? '')
    : '';
};
/**
 * Tell a screen reader what no focus says, once it's done with what it says now
 * (main.html has the line). Nobody sees it.
 */
export function aloud(said: readonly string[]) {
  document.querySelector('#said')?.replaceChildren(el('p', said.join(' ')));
}
/** What was clicked, or typed in. */
export const its = <E extends HTMLElement>(
  e: Event,
  kind: abstract new () => E,
): E => {
  if (e.currentTarget instanceof kind) return e.currentTarget;
  throw new Error("that isn't what it happened to");
};
/** A line drawing: icon('M4 7h9') */
export function icon(d: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', d);
  p.setAttribute('class', 'wire');
  s.append(p);
  return s;
}
export const BACK = 'M14.5 5.5L8 12l6.5 6.5';
export const NEXT = 'M9.500 5.500L16 12l-6.500 6.500';
export const GO = 'M7 17L17 7M9 7h8v8';
export const PLAY = 'M8 5.5v13l10.5-6.5z';
export const MAP =
  'M9 4H4v5h5zM20 4h-5v5h5zM14.500 15h-5v5h5zM9 6.500h6M6.500 9v3.500h11V9M12 12.500V15';
