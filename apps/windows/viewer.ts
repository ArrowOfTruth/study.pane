// How Electron's own PDF viewer looks: like the rest of the pane. Its bar has
// everything it had, but it's a bar of glass on soft light, as a vid's controls
// are. The light goes on around the pages too, and nothing slides or fades. The
// viewer sits in a frame of its own, with its own page
// (chrome-extension://...), so this is put in while that page opens, before it
// draws the PDF. If a new Electron has another viewer inside, this does
// nothing, and the PDF opens as it does anywhere else.
import fs from 'node:fs';
import path from 'node:path';
import type {BrowserWindow, WebFrameMain} from 'electron';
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
    const pages = v?.shadowRoot?.querySelector<HTMLElement>('#scroller');
    if (pages && !isPresent) {
      isPresent = true;
      presents(pages);
    }
    if ((!isPresent || Object.keys(its).length) && n++ < 400) {
      setTimeout(parts, 10);
    }
  };
  // Present asks for the pages to fill the screen, which lifts this whole frame
  // out of the pane's page and puts it back. That can start the PDF engine again
  // with nothing left to load ("Failed to load PDF document"). So the window is
  // asked to fill the screen (present(), below), and the viewer is told what it
  // waits for: it looks the same.
  let isPresent = false;
  const presents = (pages: HTMLElement) => {
    const change = (isOn: boolean) => {
      // over the viewer's bars, as a page in full screen is, and as large as the
      // screen until the window is back: the viewer sees one change of size
      pages.style.cssText = isOn
        ? `position: fixed; inset: 0; z-index: 9999; width: ${screen.width}px; height: ${screen.height}px; max-width: none; max-height: none; margin: 0; overflow: hidden;`
        : '';
      full = isOn ? pages : null;
      pages.dispatchEvent(new Event('fullscreenchange'));
    };
    // once the size has stayed the same for a tenth of a second
    const whenStill = (then: () => void) => {
      let same = 0;
      let was = '';
      const settle = () => {
        const now = `${innerWidth} ${innerHeight}`;
        same = now === was ? same + 1 : 0;
        was = now;
        if (same < 4) {
          setTimeout(settle, 25);
        } else {
          then();
        }
      };
      settle();
    };
    window.presented = () => {
      // still there from the time before
      stop();
      change(true);
      let isLarge = false;
      const back = () => {
        stop();
        const port = v?.viewport;
        const page = port?.getMostVisiblePage() ?? 0;
        change(false);
        // the window takes a few steps back. After the last one, the page that
        // was showing is there again, as after the pane's own full screen
        whenStill(() => {
          if (port?.fittingType === 'fit-to-page') {
            port.fitToPage({page});
          } else {
            port?.goToPage(page);
          }
        });
      };
      const look = () => {
        isLarge ||= innerHeight >= screen.height;
        // the first step back, before the pane's own bar is there again
        if (isLarge && innerHeight < screen.height) back();
      };
      let isOver = false;
      stop = () => {
        isOver = true;
        removeEventListener('resize', look);
      };
      // The window has left the full screen. The page may never have been as high
      // as the screen: Esc came first, or Windows' scaling left it a dot lower
      window.left = () => {
        whenStill(() => {
          if (!isOver) back();
        });
      };
      addEventListener('resize', look);
      look();
    };
    let stop = () => {};
    // the viewer looks here too
    let full: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {get: () => full});
    // oxlint-disable-next-line typescript/require-await -- the viewer waits for it, as for the page's own
    pages.requestFullscreen = async () => {
      if (window.present) window.present();
      else window.isAsked = true;
    };
  };
  parts();
  return isFound;
};

/**
 * Fill the screen with this window, without the pane's own tab, each time that
 * Present is pressed in this viewer, until it's left.
 */
async function present(win: BrowserWindow, frame: WebFrameMain) {
  for (;;) {
    await frame.executeJavaScript(
      `new Promise(done => {
        window.present = () => { window.present = undefined; done(1); };
        // pressed again before this was waiting for it
        if (window.isAsked) window.present();
        window.isAsked = false;
      })`,
    );
    if (win.isDestroyed() || win.isFullScreen()) continue;
    const css = await win.webContents.insertCSS(
      '.pull { display: none !important; }',
    );
    const left = new Promise<void>(resolve => {
      win.once('leave-full-screen', resolve);
    });
    const isIn = new Promise<void>(resolve => {
      win.once('enter-full-screen', resolve);
    });
    win.presents = true;
    win.wasMax = win.isMaximized();
    win.setFullScreen(true);
    await isIn;
    await frame.executeJavaScript('window.presented()').catch(() => {});
    await left;
    win.presents = false;
    await win.webContents.removeInsertedCSS(css);
    await frame.executeJavaScript('window.left()').catch(() => {});
  }
}
/** Dress every PDF viewer that opens in this window. */
function viewer(win: BrowserWindow) {
  win.webContents.on('frame-created', (_, {frame}) => {
    frame?.on('dom-ready', () => {
      // 45: how high the pane's bar above it is, so the light goes on from
      // there
      if (frame.url.startsWith('chrome-extension:')) {
        frame
          .executeJavaScript(
            `(${String(dress)})(${JSON.stringify(COLORS)}, 45)`,
          )
          .catch(() => {});
        // loaded again meanwhile, it's no longer presented
        if (win.presents) win.setFullScreen(false);
        // the frame goes when the PDF is closed, or loaded again
        present(win, frame).catch(() => {});
      }
    });
  });
}
export {viewer, COLORS};
