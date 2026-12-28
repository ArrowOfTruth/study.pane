// For a concept or course map opened as a page of its own: tells main.js while
// you're typing in one, so that a letter goes in its search box instead of
// working as a key, and gives it an X to leave it.
import {ipcRenderer} from 'electron';

const box = e =>
  !!e.target.matches?.(
    'textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=range])',
  );
addEventListener('focusin', e => ipcRenderer.send('typing', box(e)));
addEventListener('focusout', () => ipcRenderer.send('typing', false));
addEventListener('DOMContentLoaded', () => {
  const b = document.createElement('button');
  const top = document.querySelector('header');
  b.id = 'leave';
  b.textContent = '\u2715';
  b.title = 'Close';
  b.setAttribute('aria-label', 'Close');
  b.style.cssText =
    'position:fixed;right:14px;top:14px;z-index:99;width:40px;height:40px;padding:0;border:1px solid currentColor;border-radius:50%;background:Canvas;color:CanvasText;font:17px system-ui;cursor:pointer';
  b.onclick = () => window.close();
  if (top) top.style.paddingRight = '68px';
  document.body.append(b);
});
