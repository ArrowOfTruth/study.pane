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
export function same(a: readonly string[], b: readonly string[]) {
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

/** Words that stand together: on which new line, and where among its words. */
type Row = readonly [line: number, from: number, to: number];
/** Each new line's words, and undefined for one that's another line's. */
type Rows = ReadonlyArray<ReadonlyArray<string | undefined>>;

/** Where what's nobody's yet on a line begins and ends. */
const endsOf = (row: ReadonlyArray<string | undefined>): Range => [
  Math.max(
    0,
    row.findIndex(x => x !== undefined),
  ),
  row.findLastIndex(x => x !== undefined) + 1,
];
/**
 * Where all the words of a line that went stand together on a new one. Best is
 * one with nothing else on it.
 */
function wholeOn(words: readonly string[], rows: Rows): Row | undefined {
  let best: Row | undefined;
  const size = (row: Row) => rows[row[0]]?.length ?? 0;
  for (const [n, row] of rows.entries()) {
    for (let at = 0; at + words.length <= row.length; at++) {
      const its: Row = [n, at, at + words.length];
      if (words.some((x, k) => row[at + k] !== x)) continue;
      if (!best || size(its) < size(best)) best = its;
    }
  }
  return best;
}
/**
 * The same for a line that was cut, as by Enter, and maybe typed on: each part
 * is at the start or the end of another line, the longest first. Null when
 * that's not all of it.
 */
function partsOn(words: readonly string[], rows: Rows): Row[] | null {
  const out: Row[] = [];
  for (let done = 0; done < words.length;) {
    let best: Row | undefined;
    for (const [n, row] of rows.entries()) {
      if (out.some(x => x[0] === n)) continue;
      const [start, end] = endsOf(row);
      const most = Math.min(words.length - done, end - start);
      for (let size = most; size > (best ? best[2] - best[1] : 0); size--) {
        const at = [start, end - size].find(x =>
          row.slice(x, x + size).every((y, k) => y === words[done + k]),
        );
        if (at !== undefined) best = [n, at, at + size];
      }
    }
    if (!best) return null;
    out.push(best);
    done += best[2] - best[1];
  }
  return out;
}
/** A line here that the other place doesn't have. */
interface Gone {
  readonly was: string;
  /** It was taken out there, or put somewhere else, and not touched here. */
  readonly isOut: boolean;
  /** It was touched here. */
  readonly isTouched: boolean;
}
/**
 * New lines, and the lines here whose words went to them.
 *   One that wasn't touched goes, when all of it is on a new line: that one can
 * have been typed on. The words of one that was touched go from the new lines.
 * But a sentence that only has the same words in it stays whole, so a word or
 * two can be there twice.
 */
function without(were: readonly Gone[], now: readonly string[]) {
  const all = now.map(x => tokens(x));
  const rows: Array<Array<string | undefined>> = all.map(x =>
    x.filter(y => isWord(y)),
  );
  const isGone = were.map(x => x.isOut);
  const cut: Row[] = [];
  // it has the line to itself, or is at one end of it and long enough to know
  // it by
  const isSure = ([line, from, to]: Row) => {
    const row = rows[line] ?? [];
    const [start, end] = endsOf(row);
    const [isFirst, isLast] = [from === start, to === end];
    const isLong = row.slice(from, to).join('').length > FEW;
    return isLong ? isFirst || isLast : isFirst && isLast;
  };
  /** Whether the words of this line were found. */
  const isFound = (n: number, {was, isTouched}: Gone) => {
    const words = tokens(was).filter(x => isWord(x));
    const one = wholeOn(words, rows);
    const its = one ? [one] : (partsOn(words, rows) ?? []);
    if (!its.length || !its.every(x => isSure(x))) return false;
    for (const [line, from, to] of its) rows[line]?.fill(undefined, from, to);
    if (one && !isTouched) isGone[n] = true;
    if (!isGone[n]) cut.push(...its);
    return true;
  };
  // one in the middle of a new line can be at its end once the others are found
  let left = [...were.entries()].filter(([, x]) => isWord(wordsIn(x.was)));
  for (let size = Infinity; left.length < size;) {
    size = left.length;
    left = left.filter(([n, x]) => !isFound(n, x));
  }
  const lines = all.map((line, n) => {
    let word = 0;
    const stay = line.filter(x => {
      const at = isWord(x) ? word++ : -1;
      return !cut.some(([k, from, to]) => k === n && at >= from && at < to);
    });
    if (stay.length === line.length) return now[n];
    return stay.some(x => isWord(x)) ? begun(stay.join('')) : undefined;
  });
  return {isGone, lines};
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
      const from = new Set<number>();
      for (const x of ts) {
        const line = there[x] ?? '';
        const y = bs.find(z => isMadeFrom(z, line, bs.length === ts.length));
        if (y === undefined) isNew(line);
        else {
          from.add(y);
          out.push(line);
        }
      }
      left.push(...bs.filter(y => its[y] === -1 && !from.has(y)));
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

  // the ones that weren't touched here. When the other one had seen all there
  // was, it took them out, or put them somewhere else
  const all = left.map((y): Gone => {
    const at = mine[y] ?? -1;
    const isTouched = at === -1 || at === stays;
    return {was: base[y] ?? '', isOut: knew && !isTouched, isTouched};
  });
  const {isGone, lines} = without(
    all,
    fresh.map(x => String(out[x])),
  );
  const gone = new Set<Line>(
    left.filter((_, n) => isGone[n]).map(y => mine[y] ?? -1),
  );
  const news = new Map(fresh.map((x, n) => [x, lines[n]]));
  return out.flatMap((x, n) => {
    const line = news.has(n) ? news.get(n) : x;
    return line === undefined || gone.has(x) ? [] : [line];
  });
}
