// The screen's shape as it is now (which ones there are: rules/shapes.js), and
// the line between the chapter and the panel.
import {app} from './app.js';
import {shapeOf} from '../rules/shapes.js';

export const shape = {
  // roomy: whether the panel has a place by the chapter, or only the whole
  // window
  is: '',
  roomy: false,
  onchange: () => {},
  look() {
    const e = document.activeElement;
    const typing =
      e && e.matches('input, textarea, select, iframe, [contenteditable]');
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
    const first = !this.is;
    Object.assign(this, to, {w: innerWidth, h: innerHeight});
    document.body.dataset.shape = to.is;
    if (other && !first) this.onchange();
  },
};
shape.look();
addEventListener('resize', () => shape.look());

/**
 * The line between the chapter and the panel, in the large shape: drag it, or
 * move it with the arrow keys. Where it is stays on this device.
 */
const LEAST = 25;
const MOST = 75;
const line = document.getElementById('split');
// how much of the height the chapter has, in percent
let at = +localStorage.getItem('split') || 44;
const put = to => {
  at = Math.min(MOST, Math.max(LEAST, to));
  document.querySelector('.app').style.setProperty('--upper', at);
  line.setAttribute('aria-valuenow', Math.round(at));
};
const keep = () => localStorage.setItem('split', at.toFixed(1));
put(at);
line.addEventListener('pointerdown', e => {
  e.preventDefault();
  line.setPointerCapture(e.pointerId);
});
line.addEventListener('pointermove', e => {
  if (!line.hasPointerCapture(e.pointerId)) return;
  const top = document.querySelector('main').getBoundingClientRect().top;
  put((100 * (e.clientY - top)) / (innerHeight - top));
});
line.addEventListener('lostpointercapture', keep);
line.addEventListener('dblclick', () => {
  put(44);
  keep();
});
line.addEventListener('keydown', e => {
  const by = {ArrowUp: -4, ArrowDown: 4}[e.key];
  if (by) {
    e.preventDefault();
    put(at + by);
    keep();
  }
});

const split = {
  get at() {
    return at;
  },
};

Object.assign(app, {shape});
