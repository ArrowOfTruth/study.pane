// How Electron's own PDF viewer looks: like the rest of the pane. Its bar has
// everything it had, but it's a bar of glass on soft light, as a vid's controls
// are. The light goes on around the pages too, and nothing slides or fades. The
// viewer sits in a frame of its own, with its own page
// (chrome-extension://...), so this is put in while that page opens, before it
// draws the PDF. If a new Electron has another viewer inside, this does
// nothing, and the PDF opens as it does anywhere else.
import fs from 'node:fs';
import path from 'node:path';
import type {WebContents} from 'electron';
import {sure} from '../shared/rules/sure.ts';

/**
 * The colors of the list in apps/shared/page/style.css, by their names: { bg:
 * '#e3dfd4', ... }. It's the only list there is.
 */
const found = new Map(
  [
    ...fs
      .readFileSync(
        path.join(import.meta.dirname, '../../built/windows/style.css'),
        'utf8',
      )
      .matchAll(/^\s*--([\w-]+): (#(?:[0-9a-f]{3}){1,2});/gm),
  ].map(([, name, color = '']) => [name, color]),
);
const color = (name: string) => sure(found.get(name), `the color ${name}`);
const COLORS = {
  accent: color('accent'),
  'accent-soft': color('accent-soft'),
  bg: color('bg'),
  card: color('card'),
  glow1: color('glow1'),
  glow2: color('glow2'),
  glow3: color('glow3'),
  glow4: color('glow4'),
  line: color('line'),
  pill: color('pill'),
  shade: color('shade'),
  shine: color('shine'),
  side: color('side'),
  soft: color('soft'),
  text: color('text'),
};

/** Runs in the viewer. */
const dress = (c: typeof COLORS, above: number) => {
  const v = document.querySelector('pdf-viewer');
  let kind: unknown = v && customElements.get('pdf-viewer')?.prototype;
  while (kind instanceof Object && !Object.hasOwn(kind, 'getBackgroundColor')) {
    kind = Object.getPrototypeOf(kind);
  }
  // around the pages. The PDF engine asks once, when it starts
  const isFound = kind instanceof Object;
  if (kind instanceof Object) {
    Reflect.set(kind, 'getBackgroundColor', () =>
      Number.parseInt(`ff${c.bg.slice(1)}`, 16),
    );
  }
  const mix = (name: keyof typeof COLORS, part: number) =>
    `color-mix(in srgb, ${c[name]} ${part}%, transparent)`;
  const wear = (root: Document | ShadowRoot, css: string) => {
    const s = new CSSStyleSheet();
    s.replaceSync(
      `*, *::before, *::after { transition: none !important; animation: none !important; } ${css}`,
    );
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, s];
  };
  const glow = `radial-gradient(46% 60% at 13% 29%, ${c.glow1}, transparent), radial-gradient(45% 62% at 89% 42%, ${c.glow2}, transparent), radial-gradient(52% 48% at 52% 105%, ${c.glow3}, transparent), radial-gradient(42% 42% at 64% -2%, ${c.glow4}, transparent), ${c.bg}`;
  const button = `cr-icon-button { --cr-icon-button-fill-color: ${c.text}; } cr-icon-button:hover { background: ${c['accent-soft']}; } input { background: ${mix('pill', 62)}; border-radius: 99px; color: ${c.text}; }`;
  const its: Record<string, string> = {
    '#toolbar': `:host { --viewer-pdf-toolbar-height: 46px; }
      #toolbar { box-sizing: border-box; height: 40px; margin: 0 10px 8px; padding: 0 8px; border-radius: 99px; color: ${c.text}; background: ${mix('pill', 38)}; border: 1px solid ${mix('shine', 45)}; box-shadow: inset 0 1px 0 ${mix('shine', 60)}, 0 14px 32px ${mix('shade', 15)}; }
      #title { display: none; } .vertical-separator { background: ${mix('soft', 30)}; } ${button} viewer-page-selector::part(input) { background: ${mix('pill', 62)}; border-radius: 99px; color: ${c.text}; }
      cr-action-menu { --cr-menu-background-color: ${c.card}; --cr-primary-text-color: ${c.text}; --cr-menu-background-focus-color: ${c['accent-soft']}; --cr-separator-line: 1px solid ${mix('soft', 22)}; }`, // the pane's own bar has the title
    'viewer-pdf-sidenav': `:host, #content, #icons { background: ${c.side} !important; color: ${c.text}; } ${button}`,
  };
  for (const e of [document, v?.shadowRoot]) {
    if (!e) continue;
    wear(
      e,
      `html { --google-blue-300: ${c.accent} !important; } html, body { background: ${glow}; background-size: 100% calc(100vh + ${above}px); background-position: 0 -${above}px; }
    :host { --viewer-pdf-toolbar-background-color: transparent; } viewer-toolbar, viewer-pdf-sidenav { --pdf-toolbar-text-color: ${c.text} !important; --active-button-bg: ${c['accent-soft']} !important; --viewer-icon-ink-selected-fill-color: ${c.text}; } #sidenav-container { border-color: ${mix('soft', 22)}; }`,
    );
  }
  let n = 0;
  const parts = () => {
    // each is there a moment later
    for (const [name, css] of Object.entries(its)) {
      const e = v?.shadowRoot?.querySelector(name);
      if (e?.shadowRoot) {
        wear(e.shadowRoot, css);
        delete its[name];
        for (const x of e.shadowRoot.querySelectorAll(
          'viewer-download-controls, viewer-page-selector',
        )) {
          if (x.shadowRoot) {
            wear(
              x.shadowRoot,
              `:host, span { color: ${c.text} !important; } ${button}`,
            );
          }
        }
      }
    }
    if (Object.keys(its).length && n++ < 400) setTimeout(parts, 10);
  };
  parts();
  return isFound;
};

/** Dress every PDF viewer that opens in this window. */
function viewer(contents: WebContents) {
  contents.on('frame-created', (_, {frame}) => {
    frame?.on('dom-ready', () => {
      // 45: how high the pane's bar above it is, so the light goes on from
      // there
      if (frame.url.startsWith('chrome-extension:')) {
        frame
          .executeJavaScript(
            `(${String(dress)})(${JSON.stringify(COLORS)}, 45)`,
          )
          .catch(() => {});
      }
    });
  });
}
export {viewer, COLORS};
