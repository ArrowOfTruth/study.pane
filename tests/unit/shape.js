// The screen's shape, which decides the layout (shared/page/shape.js), whatever the device is.
'use strict';
const test = require('node:test'), { assert } = require('../runners/unit.kit.js');
const doc = { body: { dataset: {} }, getElementById: () => ({ addEventListener() {}, setAttribute() {} }), querySelector: () => ({ style: { setProperty() {} } }) };
Object.assign(globalThis, { innerWidth: 800, innerHeight: 1280, localStorage: { getItem: () => null }, document: doc, addEventListener() {} });
const { shapeOf } = require('../../shared/page/shape.js');
const is = (w, h) => { const s = shapeOf(w, h); return `${s.is}${s.roomy ? ', roomy' : ''}`; };

test('each size of screen has its shape: a phone and a tablet both ways, windows, and two apps side by side', () => {
  const want = { '412x915': 'small', '915x412': 'horizontal', '1180x460': 'horizontal', '800x1280': 'large, roomy', '1280x800': 'horizontal, roomy', '1440x960': 'horizontal, roomy', '720x480': 'horizontal', '1000x800': 'horizontal', '900x900': 'horizontal', '1200x1900': 'large, roomy', '640x1200': 'small', '641x1200': 'large, roomy', '1100x500': 'horizontal, roomy', '1100x499': 'horizontal' };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, is(...k.split('x').map(Number))])), want);
});
test('no width or height is without a shape, and a wider or taller screen never loses the panel its place', () => {
  for (let w = 200; w < 3000; w += 97) for (let h = 200; h < 3000; h += 97) {
    const s = shapeOf(w, h);
    assert.ok(['small', 'large', 'horizontal'].includes(s.is) && !(s.is === 'small' && s.roomy), `${w}x${h}`);
    if (s.roomy) assert.ok(shapeOf(w, h + 1000).roomy, `${w}x${h}, and then taller`);
  }
});
