// The answers and slides in a window of their own. main.ts passes on where the
// vid is, and moves it.
import {Sheet, fullButton, pullBar, pullHint} from '../../shared/page/sheet.ts';
import {one} from '../../shared/page/el.ts';
import {hintOf} from '../../shared/rules/keys.ts';

const key = new URLSearchParams(location.search).get('key') ?? '';
const sheet = new Sheet(one('#sheet'), key, t => {
  pane.jump(key, t);
});
pane.onTime(t => sheet.time(t));

const button = (text: string) => {
  const b = document.createElement('button');
  b.className = 'btn';
  b.textContent = text;
  one('.top').append(b);
  return b;
};
const clear = button('Unblur');
const full = button('Full screen');
fullButton(full);
const act = (a: string) => {
  if (a === 'bar') pullBar();
};
clear.onclick = () => {
  void pane.unblur(key);
};
sheet.oncleared = on => {
  clear.textContent = on ? 'Blur' : 'Unblur';
  clear.setAttribute('aria-pressed', String(on));
};
pane.onClear(on => sheet.clear(on));
const hint = async () => {
  const k = await pane.keys();
  const of = (a: string) => hintOf(k, a);
  full.title = `Full screen, on or off${of('full')}`;
  pullHint(k);
  clear.title = `Read the answers without the mouse over them, or blur them again${of('over')}`;
  sheet.seg.title = `Switch between the answers and the slides${of('slides')}`;
};
void hint();
pane.onChange(() => {
  void hint();
});

Object.assign(window, {act, sheet}); // main.ts asks for these: act for keys
