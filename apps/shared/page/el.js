// Making elements and line drawings, for every page of the main screen
// (main.html) and the typed notes beside the written ones
// (apps/android/page/typed.js).

/**
 * Make an element: el('p.soft', 'text'), el('button.btn', { onclick }, 'text',
 * child)
 */
export function el(tag, ...rest) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name);
  if (cls.length) e.className = cls.join(' ');
  for (const r of rest) {
    if (r == null || r === false) continue;
    if (r instanceof Node || typeof r === 'string') {
      e.append(r);
    } else {
      for (const [k, v] of Object.entries(r)) {
        if (k.startsWith('on')) {
          e[k] = v;
        } else if (k === 'checked') {
          e.checked = v;
        } else {
          e.setAttribute(k, v);
        }
      }
    }
  }
  return e;
}
/** A line drawing: icon('M4 7h9') */
export function icon(d) {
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
