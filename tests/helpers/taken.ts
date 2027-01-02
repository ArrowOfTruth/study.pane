// The pictures of its screens that a test took, kept apart from everything else
// it leaves: tools/release/screens.py compares them with the last release's.
// Only a test that passed has any, and only when PANE_SCREENS says where.
import fs from 'node:fs';
import path from 'node:path';

/** What's only there because a test failed, or looks at a second start. */
const NOT_ONE = /^(?:at\.first\.fail|at\.the\.end|new\.start)\./;

/** Copy the pictures in a test's own folder to <PANE_SCREENS>/windows/<test>/. */
export const keepScreens = (test: string, from: string) => {
  const to = process.env['PANE_SCREENS'];
  if (!to) return;
  const at = path.join(to, 'windows', test);
  for (const f of fs.readdirSync(from)) {
    if (!f.endsWith('.png') || NOT_ONE.test(f)) continue;
    fs.mkdirSync(at, {recursive: true});
    fs.copyFileSync(path.join(from, f), path.join(at, f));
  }
};

/** When a thing happened, as rules.ts writes it: 5:04 PM today, or Jan 1, 5:04 PM. */
const WHEN = String.raw`(?:[A-Z][a-z]{2} \d+, )?\d{1,2}:\d{2}\s[AP]M(?: today)?`;
/**
 * What's another each time, and what a picture says in its place: where it is,
 * if it has no words of its own around it, the words, and the new ones. Nothing
 * else on a page is touched.
 */
export const WORDS: ReadonlyArray<readonly [string, string, string]> = [
  [
    '',
    `((?:Last made|were read|This computer,|OneDrive,|list is from) )${WHEN}`,
    '$19:41 AM today',
  ],
  ['', `(None since )${WHEN}`, '$1Jan 28, 2:03 AM'],
  ['', String.raw`(\bSaved )\d{1,2}:\d{2}\s[AP]M`, '$19:41 AM'],
  ['', String.raw`(change came in )\d+ seconds?`, '$12 seconds'],
  // where a vid that has played for a moment stopped
  ['', String.raw`((?:stopped|,|Resume) at )\d+:\d{2}$`, '$112:31'],
  // the class that a new file is for, which is the next one
  ['', String.raw`(\b\d{3}, (?:LEC|LAB), )[A-Z][a-z]{2} \d+$`, '$1Jan 19'],
  // how much you'd recall on the day of the exam: by the real time since then
  ['.big2', String.raw`^\d+%$`, '21%'],
];

const escaped = (x: string) =>
  x.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
/** The same for one folder, such as the run's own, which has another name each time. */
export const wordsOf = (
  folder: string,
  says: string,
): readonly [string, string, string] => ['', escaped(folder), says];

/**
 * What a page says of the computer that the test runs on: its name, or yours,
 * or your folder. A picture of a screen goes out with a release, and may show
 * only what's made up.
 */
export const ofThisComputer = (
  text: string,
  {home, user, computer}: Record<'computer' | 'home' | 'user', string>,
) =>
  [home, user, computer].filter(
    x =>
      x.length > 2 &&
      new RegExp(String.raw`(?<!\w)${escaped(x)}(?!\w)`, 'i').test(text),
  );

/**
 * A window's test passed: keep its pictures, and only then clear what it left.
 * clear: not there when all of it stays, as on GitHub's computers.
 */
export const passed = (
  test: string,
  from: string,
  clear?: (folder: string) => void,
) => {
  keepScreens(test, from);
  clear?.(from);
};
