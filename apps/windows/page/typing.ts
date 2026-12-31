// For a concept or course map opened as a page of its own: tells main.ts while
// you're typing in one, so that a letter goes in its search box instead of
// working as a key, and gives it an X to leave it. And it says which link to a
// page of the web you pressed: only that one opens in the browser. One whose
// file is damaged says so.
import {ipcRenderer} from 'electron';
import {sayUnread} from '../../shared/page/unread.ts';
import {isBox} from './typed.in.ts';

addEventListener('focusin', e => {
  ipcRenderer.send('typing', isBox(e.target));
});
addEventListener('focusout', () => {
  ipcRenderer.send('typing', false);
});
for (const type of ['click', 'auxclick'] as const) {
  addEventListener(
    type,
    e => {
      const a =
        e.isTrusted &&
        e.button < 2 &&
        e.target instanceof Element &&
        e.target.closest<HTMLAnchorElement>('a[href]');
      if (!a) return;
      // once the page itself has heard it, and may have done something else
      setTimeout(() => {
        if (!e.defaultPrevented && /^https?:/.test(a.href)) {
          ipcRenderer.send('web', a.href);
        }
      }, 0);
    },
    true,
  );
}
addEventListener('DOMContentLoaded', () => {
  sayUnread(); // before it has the X
  const b = document.createElement('button');
  const top = document.querySelector('header');
  b.id = 'leave';
  b.textContent = '\u2715';
  b.title = 'Close';
  b.setAttribute('aria-label', 'Close');
  b.style.cssText =
    'position:fixed;right:14px;top:14px;z-index:99;width:40px;height:40px;padding:0;border:1px solid currentColor;border-radius:50%;background:Canvas;color:CanvasText;font:17px system-ui;cursor:pointer';
  b.onclick = () => {
    window.close();
  };
  if (top) top.style.paddingRight = '68px';
  document.body.append(b);
});
