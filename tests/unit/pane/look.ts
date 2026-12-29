// One list of colors, readable everywhere (apps/shared/page/style.css).
import test from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {COLORS} from '../../../apps/windows/viewer.ts';
import {PANE, assert, fs, path, read} from '../../helpers/unit.kit.ts';

void test('one list of colors: readable, and the only one', () => {
  const css = read('apps/shared/page/style.css');
  const whole = (a: string) =>
    a.length === 4 ? a.replaceAll(/[0-9a-f]/g, '$&$&') : a;
  const c = Object.fromEntries(
    [...css.matchAll(/^\s*--([\w-]+): (#(?:[0-9a-f]{3}){1,2});/gm)].map(
      ([, n, a]): [string, string] => [sure(n), whole(sure(a))],
    ),
  );
  const light = (h: string) => {
    const [r, g, b] = [1, 3, 5]
      .map(i => Number.parseInt(h.slice(i, i + 2), 16) / 255)
      .map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * sure(r) + 0.7152 * sure(g) + 0.0722 * sure(b);
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [light(a), light(b)].toSorted((p, q) => q - p);
    return (sure(x) + 0.05) / (sure(y) + 0.05);
  };
  const on = {
    'ink-red': 'card mark',
    'ink-blue': 'card mark',
    'ink-green': 'card mark',
    text: 'mark bg side card accent-soft vid-soft done-soft',
    soft: 'bg side card accent-soft vid-soft done-soft',
    accent: 'bg side card accent-soft vid-soft done-soft',
    vid: 'bg card vid-soft accent-soft done-soft',
    done: 'bg side card done-soft accent-soft vid-soft',
    warn: 'warn-bg card',
    card: 'read lab quiz guide accent vid done',
    ink: 'course-1 course-2 course-3 course-4 course-5 course-6',
  };
  for (const [ink, backs] of Object.entries(on)) {
    for (const back of backs.split(' ')) {
      const k = contrast(sure(c[ink], ink), sure(c[back], back));
      assert.ok(k >= 4.5, `${ink} on ${back}: ${k.toFixed(1)} to 1`); // WCAG AA
    }
  }
  // a vid's own black
  const rest = css
    .replaceAll(/^\s*--[\w-]+: #.*$/gm, '')
    .replace('background: #000', '');
  assert.doesNotMatch(
    rest,
    /#[0-9a-f]{3,8}\b/i,
    'a color that is not on the list',
  );
  for (const f of [
    'apps/shared/page/main.ts',
    'apps/shared/page/vid.ts',
    'apps/windows/page/pdf.ts',
    'apps/shared/page/sheet.ts',
    'apps/windows/page/settings.ts',
    'apps/windows/main.ts',
    'apps/android/page/tablet.ts',
  ]) {
    assert.doesNotMatch(read(f), /['"`: ]#(?:[0-9a-f]{3}){1,2}\b|rgba?\(/i, f);
  }
  // the program reads the list itself, for a window before its page is there
  // and for the PDF viewer
  assert.equal(COLORS.bg, c['bg']);
  // by any name the viewer's code has for one
  const listed: Partial<Record<string, string>> = COLORS;
  assert.deepEqual(
    [
      ...read('apps/windows/viewer.ts').matchAll(
        /\bc(?:\.([a-z]\w*)|\[['"]([\w-]+)['"]\])/g,
      ),
    ]
      .map(m => sure(m[1] || m[2]))
      .filter(n => !listed[n]),
    [],
    'a color the viewer asks for is not on the list',
  );
  assert.deepEqual(
    [...read('apps/windows/viewer.ts').matchAll(/mix\('([\w-]+)'/g)]
      .map(m => sure(m[1]))
      .filter(n => !listed[n]),
    [],
  );
  // the pens' colors
  const app = path.join(PANE, 'apps/android/kotlin/study/pane/app');
  const own = new Set(['Favorites', 'PenDialog', 'Wheel']);
  for (const f of fs.readdirSync(app)) {
    if (!own.has(path.parse(f).name)) {
      const code = fs
        .readFileSync(path.join(app, f), 'utf8')
        .replaceAll(/^\s*\/?\*.*$/gm, '');
      assert.doesNotMatch(
        code,
        /0xff[0-9a-f]{6}\b(?!00L)|"#(?:[0-9a-f]{3}){1,2}\b/i,
        `${f} has a color of its own: use Look`,
      );
    }
  }
});
