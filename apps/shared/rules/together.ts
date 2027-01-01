// One text from two that were typed on from the same one: a note that's open in
// two places on one device (editor.ts). It goes by lines, and nothing that was
// typed in either is lost, or there twice:
//   a line only one of them changed is there as it was changed
//   a line both changed stays as it is here, and under it is only what the other
//     one added to it. When it did more than add, its whole line is there
//   a line the other one took away goes only when it had seen all there was
//   words that only went to another line there, which a line of its own under
//     another one does to them, are where they are here

/** A line of the result: the number of the one here, or a new one's text. */
export type Line = number | string;

/** How the two go together. */
export interface How {
  /** The other one was typed on from all that was known here. */
  readonly knew: boolean;
  /** The line here that has to stay as it is: you're typing in it. */
  readonly stays?: number;
}

/** Where a part of the lines is: from the first one until before the second. */
type Range = readonly [from: number, to: number];

// with more lines than this to compare, they count as changed: both stay
const MOST = 4_000_000;
// so short a line can be in another one by chance
const FEW = 10;

/** Which line of b each line of a is, or -1: as many as can be, in order. */
function same(a: readonly string[], b: readonly string[]) {
  const out = a.map(() => -1);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    out[start] = start;
    start++;
  }
  let [x, y] = [a.length, b.length];
  while (x > start && y > start && a[x - 1] === b[y - 1]) {
    x--;
    y--;
    out[x] = y;
  }
  const [rows, wide] = [x - start, y - start + 1];
  if (!rows || wide < 2 || rows * wide > MOST) return out;
  // how many are the same from here on
  const most = new Uint32Array((rows + 1) * wide);
  const at = (i: number, k: number) => most[i * wide + k] ?? 0;
  for (let i = rows - 1; i >= 0; i--) {
    for (let k = wide - 2; k >= 0; k--) {
      most[i * wide + k] =
        a[start + i] === b[start + k]
          ? at(i + 1, k + 1) + 1
          : Math.max(at(i + 1, k), at(i, k + 1));
    }
  }
  for (let i = 0, k = 0; i < rows && k < wide - 1;) {
    if (a[start + i] === b[start + k]) {
      out[start + i++] = start + k++;
    } else if (at(i + 1, k) >= at(i, k + 1)) {
      i++;
    } else {
      k++;
    }
  }
  return out;
}

const tokens = (line: string) => line.match(/<[^>]*>|[^<\s]+|\s+/g) ?? [];
const isWord = (x: string) => !x.startsWith('<') && !!x.trim();
const letters = (line: string) => line.match(/<[^>]*>|&#?\w+;|[^]/g) ?? [];
const wordsIn = (line: string) => line.replaceAll(/<[^>]*>/g, '');

/** The tags that are still open after these, on from the ones before. */
function open(all: readonly string[], before: readonly string[] = []) {
  const out = [...before];
  for (const x of all) {
    if (x.startsWith('</')) out.pop();
    else if (x.startsWith('<') && !/^<br\b/.test(x)) out.push(x);
  }
  return out;
}

/**
 * What was added to a line, in the tags it was in. Null when more was done to it
 * than that.
 */
export function added(before: string, now: string) {
  return (
    more(tokens(before), tokens(now)) ??
    // a word can have been typed on too, or one put within it. With only a few
    // letters that's no sign of it: they're in many lines
    (wordsIn(now).startsWith(wordsIn(before)) || wordsIn(before).length > FEW
      ? more(letters(before), letters(now))
      : null)
  );
}
function more(a: readonly string[], b: readonly string[]) {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  if (b.length <= a.length || start + end < a.length) return null;
  const its = b.slice(start, b.length - end);
  const around = open(b.slice(0, start));
  const ends = open(its, around)
    .toReversed()
    .map(x => x.replace(/^<(\w+)[^]*$/, '</$1>'));
  return [...around, ...its, ...ends].join('').replaceAll('<li></li>', '');
}

/**
 * What of another's line goes under the one here. before: what it was made from,
 * if it was from one. Null when there's nothing new in it.
 */
function rest(before: string | undefined, now: string) {
  if (before === undefined) return now;
  if (wordsIn(before) === wordsIn(now)) return null; // only how it looks
  return begun(added(before, now) ?? now);
}
/** A line, without the space that was between it and what was before it. */
const begun = (line: string) =>
  line.replace(/^((?:<[^>]*>)*)(?:\s|&nbsp;)+/, '$1');

/**
 * New lines, without what was put on them from a line that's still here. moved:
 * whether all of a line's words are on them. If not, it was changed or taken
 * out, and they stay whole.
 */
function without(were: readonly string[], now: readonly string[]) {
  const all = now.map(x => tokens(x));
  const flat = all.flat();
  const taken = new Set<number>();
  const moved = were.map(line => {
    const words = tokens(line).filter(x => isWord(x));
    const left = [...flat.keys()].filter(k => !taken.has(k));
    // in the order they were, where that can be
    const its = same(
      words,
      left.map(k => flat[k] ?? ''),
    ).map(x => left[x] ?? -1);
    const mine = new Set(its);
    for (const [n, x] of words.entries()) {
      if (its[n] !== -1) continue;
      const k = left.find(y => flat[y] === x && !mine.has(y));
      if (k === undefined) return false;
      mine.add(k);
    }
    for (const k of mine) taken.add(k);
    return words.length > 0;
  });
  let n = 0;
  const lines = all.map((line, k) => {
    const stay = line.filter(() => !taken.has(n++));
    if (stay.length === line.length) return now[k];
    return stay.some(x => isWord(x)) ? begun(stay.join('')) : undefined;
  });
  return {moved, lines};
}

/**
 * The lines of both. base: what this place knew. here: what it has now. there:
 * what another place made of it.
 */
export function together(
  base: readonly string[],
  here: readonly string[],
  there: readonly string[],
  {knew, stays = -1}: How,
): Line[] {
  const mine = same(base, here);
  const its = same(base, there);
  const out: Line[] = [];
  // the lines that are like none there was: where each is in out
  const fresh: number[] = [];
  // those of base that are still here, and nowhere there
  const left: number[] = [];
  const range = ([from, to]: Range) =>
    Array.from({length: to - from}, (_, n) => from + n);
  const wordsOf = (line: string) => tokens(line).filter(x => isWord(x));
  // the lines that aren't there anymore as they were, and the words on each
  const were = new Map(
    [...base.entries()]
      .filter(([y]) => its[y] === -1)
      .map(([y, line]) => [y, wordsOf(line)]),
  );
  // alone: it's the only one it can be made from, so also within a word. Not
  // with words that were on another line: those can have been put on this one
  const isMadeFrom = (y: number, line: string, alone: boolean) => {
    const was = base[y] ?? '';
    if (wordsIn(was) === wordsIn(line)) return true;
    const part = alone ? added(was, line) : more(tokens(was), tokens(line));
    if (part === null) return false;
    const on = new Set(wordsOf(part));
    return [...were].every(([x, all]) => x === y || !all.some(w => on.has(w)));
  };
  const isNew = (line: string) => {
    fresh.push(out.length);
    out.push(line);
  };

  /** What's between two lines that all three have. */
  const between = (b: Range, h: Range, t: Range) => {
    const [bs, hs, ts] = [range(b), range(h), range(t)];
    if (bs.length === ts.length && bs.every((x, n) => its[x] === ts[n])) {
      out.push(...hs); // nothing was changed there
      return;
    }
    const isAsItWas =
      bs.length === hs.length && bs.every((x, n) => mine[x] === hs[n]);
    if (knew && isAsItWas && !hs.includes(stays)) {
      // nothing was changed here
      for (const x of ts) {
        const line = there[x] ?? '';
        if (bs.some(y => isMadeFrom(y, line, bs.length === ts.length))) {
          out.push(line);
        } else isNew(line);
      }
      return;
    }
    const has = new Set(hs.map(x => here[x]));
    const typed = new Map<number, string>();
    const under: Array<() => void> = [];
    const gone = bs.filter(x => its[x] === -1);
    for (const x of ts) {
      const line = there[x] ?? '';
      // one that was there before is as it is here by now, or gone
      if (bs.some(y => its[y] === x)) continue;
      if (has.has(line)) {
        const from = gone.findIndex(y => base[y] === line);
        if (from !== -1) gone.splice(from, 1); // it's only in another place
        continue;
      }
      const from = gone.findIndex(y =>
        isMadeFrom(y, line, bs.length === ts.length),
      );
      if (from === -1) {
        under.push(() => {
          isNew(line);
        });
        continue;
      }
      const [y = -1] = gone.splice(from, 1);
      const at = mine[y] ?? -1;
      if (at !== -1 && at !== stays) {
        typed.set(at, line); // it wasn't touched here
        continue;
      }
      const part = rest(base[y], line);
      if (part) {
        under.push(() => {
          out.push(part);
        });
      }
    }
    left.push(...gone);
    out.push(...hs.map(x => typed.get(x) ?? x));
    for (const f of under) f();
  };

  let [b, h, t] = [0, 0, 0];
  for (const [n, x] of mine.entries()) {
    const y = its[n] ?? -1;
    if (x === -1 || y === -1) continue;
    between([b, n], [h, x], [t, y]);
    out.push(x);
    [b, h, t] = [n + 1, x + 1, y + 1];
  }
  between([b, base.length], [h, here.length], [t, there.length]);

  const {moved, lines} = without(
    left.map(y => base[y] ?? ''),
    fresh.map(x => String(out[x])),
  );
  // the ones that were taken out there, and not touched here
  const gone = new Set<Line>(
    knew ? left.filter((_, n) => !moved[n]).map(y => mine[y] ?? -1) : [],
  );
  gone.delete(stays);
  const news = new Map(fresh.map((x, n) => [x, lines[n]]));
  return out.flatMap((x, n) => {
    const line = news.has(n) ? news.get(n) : x;
    return line === undefined || gone.has(x) ? [] : [line];
  });
}
