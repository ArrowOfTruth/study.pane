// A vid's captions and its transcript, from the time of each word that the
// transcript's file has (cstm-transcripts-make): [[from, to, what is said, 1
// where a paragraph starts], ...], in seconds. The pane makes them when a vid
// opens. The Android app gets them made, one file for each vid, in
// cloud.sync/tablet/captions/ (snapshot.ts).
import fs from 'node:fs';
import path from 'node:path';
import type {Caption} from '../shared/page/pane.ts';
import {sure} from '../shared/rules/sure.ts';
import {wholeLater} from './whole.ts';
// letters at once, which is two lines, and the seconds between two words that
// end a caption
const LONG = 80;
const PAUSE = 1.5;
const FORMAT = 1;

interface Word {
  readonly at: number;
  readonly word: string;
}

const long = (its: readonly Word[]) =>
  its.reduce((s, x) => s + x.word.length + 1, -1);
const ends = (w: string) =>
  /[.?!]["”)]*$/.test(w) && !/^(Drs?|Mrs?|Ms|St|vs|e\.g|i\.e|etc)\.$/i.test(w);

function captions(text: string): Caption[] {
  // a "?" after a word only says the model wasn't sure
  const words = [
    ...text.matchAll(/^(\d+):(\d\d):(\d\d(?:\.\d+)?) (\S+)/gm),
  ].map(([, h, m, s, word = '']) => ({
    at: 3600 * Number(h) + 60 * Number(m) + Number(s),
    word,
  }));
  // each caption's words, never none
  const out: Array<[Word, ...Word[]]> = [];
  let one: Word[] = [];
  const add = ([first, ...rest]: Word[]) => {
    if (first) out.push([first, ...rest]);
  };
  for (const [n, w] of words.entries()) {
    one.push(w);
    const next = words[n + 1];
    if (next && next.at - w.at <= PAUSE && !(ends(w.word) && long(one) >= 25)) {
      continue;
    }
    // a long sentence, in parts about as long as each other, after a comma
    // where there's one near
    while (long(one) > LONG) {
      const parts = Math.ceil(long(one) / LONG);
      const goal = long(one) / parts;
      let cut = 1;
      let best = Infinity;
      for (let i = 1; i < one.length; i++) {
        // or a few words would be left over
        const l = long(one.slice(0, i));
        const fits = long(one.slice(i)) <= (parts - 1) * LONG;
        const off =
          Math.abs(l - goal) -
          (/[,;:]$/.test(sure(one[i - 1]).word) ? 14 : 0) +
          (fits ? 0 : 100);
        if (l <= LONG && off < best) {
          best = off;
          cut = i;
        }
      }
      add(one.splice(0, cut));
    }
    add(one);
    one = [];
  }
  let since = -Infinity;
  const at = (n: number) => Math.round(100 * n) / 100;
  const lastOf = (its: readonly [Word, ...Word[]]) => its.at(-1) ?? its[0];
  return out.map((its, n): Caption => {
    const from = its[0].at;
    const last = lastOf(its).at + 1.5;
    const next = out[n + 1]?.[0].at ?? Infinity;
    const before = out[n - 1];
    const starts =
      !before ||
      from - since >= 60 ||
      (from - since >= 30 && ends(lastOf(before).word));
    if (starts) since = from;
    // it stays until the next one, unless nothing is said for a while
    const said = its.map(x => x.word).join(' ');
    const to = at(next - last < 0.7 ? next : last);
    return starts ? [at(from), to, said, 1] : [at(from), to, said];
  });
}

const read = (file: string) => {
  try {
    return captions(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
};
/**
 * Where the Android app finds the ones of this file, in the folder that syncs.
 */
const name = (file: string) =>
  `${path.basename(file).replace(/\.transcript\.words\.md$/, '')}.json`;

/**
 * Write the ones that aren't there yet, or whose words changed since. Nothing
 * else is touched.
 */
const seen = new Map<string, number>();
async function write(files: readonly string[], folder: string) {
  const one = async (file: string) => {
    const to = path.join(folder, name(file));
    const start = `{"format":${FORMAT},`;
    try {
      const when = fs.statSync(file).mtimeMs;
      if (seen.get(to) === when && fs.existsSync(to)) return;
      const old = fs.existsSync(to) ? fs.readFileSync(to, 'utf8') : '';
      if (!old.startsWith(start) || fs.statSync(to).mtimeMs < when) {
        const all = `${start}"captions":${JSON.stringify(read(file))}}\n`;
        if (all !== old) await wholeLater(to, () => all);
      }
      seen.set(to, when);
    } catch {
      /* OneDrive has it for a moment: the next time */
    }
  };
  await Promise.all(files.map(async f => one(f)));
}

export {captions, read, name, write};
