// A vid's captions and its transcript, from the time of each word that the
// transcript's file has (cstm-transcripts-make): [[from, to, what is said, 1
// where a paragraph starts], ...], in seconds. The pane makes them when a vid
// opens. The Android app gets them made, one file for each vid, in
// cloud.sync/tablet/captions/ (snapshot.js).
'use strict';
const fs = require('fs');
const path = require('path');
// letters at once, which is two lines, and the seconds between two words that
// end a caption
const LONG = 80;
const PAUSE = 1.5;
const FORMAT = 1;

const long = its => its.reduce((s, x) => s + x.word.length + 1, -1);
const ends = w =>
  /[.?!]["”)]*$/.test(w) && !/^(Drs?|Mrs?|Ms|St|vs|e\.g|i\.e|etc)\.$/i.test(w);

function captions(text) {
  // a "?" after a word only says the model wasn't sure
  const words = [
    ...text.matchAll(/^(\d+):(\d\d):(\d\d(?:\.\d+)?) (\S+)/gm),
  ].map(m => ({at: 3600 * m[1] + 60 * m[2] + +m[3], word: m[4]}));
  const out = [];
  let one = [];
  words.forEach((w, n) => {
    one.push(w);
    const next = words[n + 1];
    if (next && next.at - w.at <= PAUSE && !(ends(w.word) && long(one) >= 25)) {
      return;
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
          (/[,;:]$/.test(one[i - 1].word) ? 14 : 0) +
          (fits ? 0 : 100);
        if (l <= LONG && off < best) {
          best = off;
          cut = i;
        }
      }
      out.push(one.splice(0, cut));
    }
    if (one.length) out.push(one);
    one = [];
  });
  let since = -Infinity;
  const at = n => Math.round(100 * n) / 100;
  return out.map((its, n) => {
    const from = its[0].at;
    const last = its.at(-1).at + 1.5;
    const next = out[n + 1] ? out[n + 1][0].at : Infinity;
    const starts =
      !n ||
      from - since >= 60 ||
      (from - since >= 30 && ends(out[n - 1].at(-1).word));
    if (starts) since = from;
    // it stays until the next one, unless nothing is said for a while
    return [
      at(from),
      at(next - last < 0.7 ? next : last),
      its.map(x => x.word).join(' '),
      ...(starts ? [1] : []),
    ];
  });
}

const read = file => {
  try {
    return captions(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
};
/**
 * Where the Android app finds the ones of this file, in the folder that syncs.
 */
const name = file =>
  `${path.basename(file).replace(/\.transcript\.words\.md$/, '')}.json`;

/**
 * Write the ones that aren't there yet, or whose words changed since. Nothing
 * else is touched.
 */
const seen = new Map();
function write(files, folder) {
  for (const file of files) {
    const to = path.join(folder, name(file));
    const start = `{"format":${FORMAT},`;
    try {
      const when = fs.statSync(file).mtimeMs;
      if (seen.get(to) === when && fs.existsSync(to)) continue;
      const old = fs.existsSync(to) ? fs.readFileSync(to, 'utf8') : '';
      if (!old.startsWith(start) || fs.statSync(to).mtimeMs < when) {
        const all = `${start}"captions":${JSON.stringify(read(file))}}\n`;
        fs.mkdirSync(folder, {recursive: true});
        if (all !== old) fs.writeFileSync(to, all);
      }
      seen.set(to, when);
    } catch {
      /* OneDrive has it for a moment: the next time */
    }
  }
}

module.exports = {captions, read, name, write};
