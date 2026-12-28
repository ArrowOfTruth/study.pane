// What is said in a vid: its captions over the picture, and its transcript
// beside it. Both are made from the transcript's word times
// (apps/windows/captions.js).
import * as rules from '../rules/rules.js';

// a finger leaves nothing where it was
const HOVERS = matchMedia('(hover: hover)');
export class Said {
  /**
   * `all`: [[from, to, what is said, 1 where a paragraph starts], ...].
   * `go(seconds)` goes to a place in the vid.
   */
  constructor(v, all, go) {
    Object.assign(this, {
      v,
      all,
      go,
      now: -1,
      line: document.querySelector('#said'),
      panel: document.querySelector('#words'),
      size: document.querySelector('#captions'),
    });
    // the player says when each one starts and ends, to the frame. Its own look
    // for them is a black box, so they're drawn here
    const list = v.addTextTrack('metadata');
    list.mode = 'hidden';
    for (const [n, [from, to, text]] of all.entries()) {
      const c = new VTTCue(from, to, text);
      c.id = String(n);
      list.addCue(c);
    }
    list.oncuechange = () => {
      const c = [...(list.activeCues || [])].at(-1);
      this.show(c ? Number(c.id) : -1);
    };
    const shape = () => {
      if (v.videoWidth) {
        this.line.parentElement.style.setProperty(
          '--shape',
          v.videoWidth / v.videoHeight,
        );
      }
    };
    v.addEventListener('loadedmetadata', shape);
    v.addEventListener('resize', shape);
    this.size.replaceChildren(
      ...rules.CAPTIONS.map(
        ([id, label]) => new Option(id ? `${label} captions` : label, id),
      ),
    );
    this.size.onchange = () => {
      this.pick(this.size.value);
      this.size.blur();
    };
    this.find = this.panel.querySelector('input');
    this.find.oninput = () => this.look();
    this.find.onkeydown = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (this.find.value) {
          this.find.value = '';
          this.look();
        } else {
          this.find.blur();
        }
      }
    };
    document.querySelector('#shut').onclick = () => this.open(false);
    this.pick(localStorage.getItem('captions') ?? 'medium');
    if (localStorage.getItem('transcript') === 'open') this.open(true);
  }
  // ---- the captions. How large they are, or that they're off, is kept for
  // every vid on this computer
  pick(id) {
    const [, , much] =
      rules.CAPTIONS.find(x => x[0] === id) || rules.CAPTIONS[2];
    this.size.value = id;
    localStorage.setItem('captions', id);
    if (id) localStorage.setItem('captions.on', id);
    this.line.style.setProperty('--much', much);
    this.line.hidden = !id;
  }
  flip() {
    this.pick(
      this.size.value ? '' : localStorage.getItem('captions.on') || 'medium',
    );
  }
  // smaller than the smallest is off, and larger than off is the smallest
  step(by) {
    const at = rules.CAPTIONS.findIndex(x => x[0] === this.size.value);
    this.pick(
      rules.CAPTIONS[
        Math.min(rules.CAPTIONS.length - 1, Math.max(0, at + by))
      ][0],
    );
  }
  show(n) {
    this.now = n;
    this.line.firstElementChild.textContent = n < 0 ? '' : this.all[n][2];
    this.follow();
  }
  // ---- the transcript
  open(on = this.panel.hidden) {
    this.panel.hidden = !on;
    document.querySelector('#transcript').setAttribute('aria-pressed', on);
    localStorage.setItem('transcript', on ? 'open' : 'closed');
    if (on && !this.made) this.make();
    if (on) {
      this.follow(true);
    } else if (this.panel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }
  make() {
    const make = (tag, name, ...of) => {
      const x = document.createElement(tag);
      if (name) x.className = name;
      x.append(...of);
      return x;
    };
    this.made = [];
    const parts = [];
    for (const [n, [from, , text, starts]] of this.all.entries()) {
      const one = make('span', '', text);
      one.dataset.n = n;
      this.made.push(one);
      if (starts || !parts.length) {
        const time = make(
          'button',
          'num small',
          rules.clock(from, this.all.at(-1)[0] >= 3600),
        );
        time.dataset.n = n;
        time.setAttribute('aria-label', `Go to ${time.textContent}`);
        parts.push(make('div', 'said1', time, make('p', '')));
      }
      parts.at(-1).lastChild.append(one, ' ');
    }
    this.list = this.panel.querySelector('.list1');
    this.list.replaceChildren(...parts);
    for (const e of ['touchstart', 'touchmove']) {
      this.list.addEventListener(
        e,
        () => {
          this.moved = performance.now();
        },
        {passive: true},
      );
    }
    // a drag picks words to copy
    this.list.onclick = e => {
      const x = e.target.closest('[data-n]');
      this.moved = 0;
      if (x && !String(getSelection())) {
        this.go(this.all[x.dataset.n][0] + 0.01);
      }
    };
  }
  /**
   * Mark what's being said, and keep it in sight, unless you're looking
   * elsewhere: the mouse is over the transcript, a finger moved it in the last
   * 5 seconds, or you're searching it.
   */
  follow(anyway) {
    if (this.panel.hidden || !this.made) return;
    this.list.querySelector('.now')?.classList.remove('now');
    const one = this.made[this.now];
    if (!one) return;
    one.classList.add('now');
    if (
      !anyway &&
      ((HOVERS.matches && this.list.matches(':hover')) ||
        performance.now() - (this.moved || -5000) < 5000 ||
        this.find.value)
    ) {
      return;
    }
    const a = one.getBoundingClientRect();
    const b = this.list.getBoundingClientRect();
    if (anyway || a.top < b.top + 10 || a.bottom > b.bottom - 50) {
      this.list.scrollTop += a.top - b.top - b.height / 4;
    }
  }
  look() {
    const q = this.find.value.trim().toLowerCase();
    let many = 0;
    for (const p of this.list.children) {
      let any = !q;
      for (const x of p.lastChild.children) {
        const hit = !!q && x.textContent.toLowerCase().includes(q);
        x.classList.toggle('hit1', hit);
        any ||= hit;
        many += hit;
      }
      // it goes from one line into the next
      if (q && !any && p.textContent.toLowerCase().includes(q)) any = true;
      p.hidden = !any;
    }
    this.panel.querySelector('.many').textContent = q
      ? many
        ? `${many} ${many === 1 ? 'line' : 'lines'}`
        : 'Not said'
      : '';
    if (!q) {
      this.follow(true);
    } else {
      this.list.scrollTop = 0;
    }
  }
}
