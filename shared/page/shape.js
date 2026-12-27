// The screen's shape decides the layout, and nothing else does (the user, 2026.12.27). Which device it is (phone, tablet, or computer) only says what it can do: that's pane.can, and never asked here.
//   small       narrow: a phone held upright, or a narrow window. One thing at a time, with a bar at the bottom
//   large       taller than wide, with room: a tablet held upright, or a tall window. The chapter above, the panel under it, and a line between them that can be dragged
//   horizontal  wider than tall. The chapter, and beside it the panel, when there's room (roomy). A phone on its side is one of these with no room
'use strict';
const shapeOf = (w, h) => { const is = w <= 640 ? 'small' : h > w ? 'large' : 'horizontal'; return { is, roomy: is === 'large' || is === 'horizontal' && w >= 1100 && h >= 500 }; };
const shape = {
  is: '', roomy: false, // roomy: whether the panel has a place by the chapter, or only the whole window
  onchange: () => {},
  look() {
    const e = document.activeElement, typing = e && e.matches('input, textarea, select, iframe, [contenteditable]');
    if (this.is && innerWidth === this.w && innerHeight < this.h && typing && matchMedia('(pointer: coarse)').matches) return; // the keyboard on the screen took some of the height: that's no other shape
    const to = shapeOf(innerWidth, innerHeight), other = to.is !== this.is || to.roomy !== this.roomy, first = !this.is;
    Object.assign(this, to, { w: innerWidth, h: innerHeight });
    document.body.dataset.shape = to.is;
    if (other && !first) this.onchange();
  },
};
shape.look();
addEventListener('resize', () => shape.look());

/** The line between the chapter and the panel, in the large shape: drag it, or move it with the arrow keys. Where it is stays on this device. */
const split = (() => {
  const LEAST = 25, MOST = 75, line = document.getElementById('split');
  let at = +localStorage.getItem('split') || 44; // how much of the height the chapter has, in percent
  const put = to => { at = Math.min(MOST, Math.max(LEAST, to)); document.querySelector('.app').style.setProperty('--upper', at); line.setAttribute('aria-valuenow', Math.round(at)); };
  const keep = () => localStorage.setItem('split', at.toFixed(1));
  put(at);
  line.addEventListener('pointerdown', e => { e.preventDefault(); line.setPointerCapture(e.pointerId); });
  line.addEventListener('pointermove', e => { if (!line.hasPointerCapture(e.pointerId)) return; const top = document.querySelector('main').getBoundingClientRect().top; put(100 * (e.clientY - top) / (innerHeight - top)); });
  line.addEventListener('lostpointercapture', keep);
  line.addEventListener('dblclick', () => { put(44); keep(); });
  line.addEventListener('keydown', e => { const by = { ArrowUp: -4, ArrowDown: 4 }[e.key]; if (by) { e.preventDefault(); put(at + by); keep(); } });
  return { get at() { return at; } };
})();
if (typeof module !== 'undefined') module.exports = { shapeOf };
