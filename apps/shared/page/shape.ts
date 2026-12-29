// The screen's shape as it is now (which ones there are: rules/shapes.ts), and
// the line between the chapter and the panel.
import {app} from './app.ts';
import {one} from './el.ts';
import {shapeOf} from '../rules/shapes.ts';

export const shape = {
  // roomy: whether the panel has a place by the chapter, or only the whole
  // window
  is: '',
  roomy: false,
  w: 0,
  h: 0,
  onchange: () => {},
  look() {
    // Android can start a page before it has a place on the screen: that's no
    // shape yet, and not a narrow one
    if (!innerWidth) return;
    const e = document.activeElement;
    const typing = !!e?.matches(
      'input, textarea, select, iframe, [contenteditable]',
    );
    // the keyboard on the screen took some of the height: that's no other shape
    if (
      this.is &&
      innerWidth === this.w &&
      innerHeight < this.h &&
      typing &&
      matchMedia('(pointer: coarse)').matches
    ) {
      return;
    }
    const to = shapeOf(innerWidth, innerHeight);
    const other = to.is !== this.is || to.roomy !== this.roomy;
    Object.assign(this, to, {w: innerWidth, h: innerHeight});
    document.body.dataset['shape'] = to.is;
    // the size of text that's set on a tablet or phone: 15 is as it comes
    const size = getComputedStyle(document.body).fontSize.replace('px', '');
    document.body.dataset['text'] = Number(size) > 15 ? 'large' : 'normal';
    if (other) this.onchange();
  },
};
shape.look();
addEventListener('resize', () => {
  shape.look();
});

/**
 * The line between the chapter and the panel, in the large shape: drag it, or
 * move it with the arrow keys. Where it is stays on this device.
 */
const LEAST = 25;
const MOST = 75;
const line = one('#split');
// how much of the height the chapter has, in percent
let at = Number(localStorage.getItem('split')) || 44;
const put = (to: number) => {
  at = Math.min(MOST, Math.max(LEAST, to));
  one('.app').style.setProperty('--upper', String(at));
  line.setAttribute('aria-valuenow', String(Math.round(at)));
};
const keep = () => {
  localStorage.setItem('split', at.toFixed(1));
};
put(at);
line.addEventListener('pointerdown', e => {
  e.preventDefault();
  line.setPointerCapture(e.pointerId);
});
line.addEventListener('pointermove', e => {
  if (!line.hasPointerCapture(e.pointerId)) return;
  const top = one('main').getBoundingClientRect().top;
  put((100 * (e.clientY - top)) / (innerHeight - top));
});
line.addEventListener('lostpointercapture', keep);
line.addEventListener('dblclick', () => {
  put(44);
  keep();
});
line.addEventListener('keydown', e => {
  const by = e.key === 'ArrowUp' ? -4 : e.key === 'ArrowDown' ? 4 : 0;
  if (by) {
    e.preventDefault();
    put(at + by);
    keep();
  }
});

Object.assign(app, {shape});
