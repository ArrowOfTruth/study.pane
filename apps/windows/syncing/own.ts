// This computer's own files of what's yours (progress.ts), and its log
// (device.log.ts), as the syncing has them (cloud.ts): which ones they are, and
// what to do when OneDrive has another version of one than the last that both
// had. The one here counts, so an older version that's back there is replaced. But two computers can have the
// same name, and then they write the same file, or this one was put back to what
// it was before. So both are put together then. Of a note that both typed in, one
// text can give way: cloud.ts keeps a copy of every version that goes (meets).
import fs from 'node:fs';
import {hasFields, readOwn, sure} from '../../shared/rules/sure.ts';
import {YOURS} from '../../shared/rules/yours.ts';
import {folderName, said} from '../progress.ts';

/** A device's own file, by its place in the courses' folder: [, device, name]. */
const placed = (at: string) =>
  /^study\.pane\/cloud\.sync\/progress\/devices\/([^/]+)\/([^/]+)\.json$/.exec(
    at,
  ) ?? [];
/** What kind of file it is, by its name without .json. */
const kindOf = (name: string) => {
  const all = Object.values(YOURS);
  return (
    all.find(k => k.ext && name.endsWith(k.ext)) ?? sure(all.find(k => !k.ext))
  );
};

/** Whether all of a is in b too: each of its fields, and of its lines. */
function isIn(a: unknown, b: unknown): boolean {
  if (hasFields(a) && hasFields(b)) {
    return Object.entries(a).every(([k, v]) => isIn(v, b[k]));
  }
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
  const all = new Set(b.map(x => JSON.stringify(x)));
  return a.every(x => all.has(JSON.stringify(x)));
}
/**
 * Whether b has every field that a has, whatever is in it. A newer choice,
 * or a newer text of a note, can have fewer in these.
 */
const hasAll = (a: unknown, b: unknown): boolean =>
  !hasFields(a) ||
  !hasFields(b) ||
  Object.entries(a).every(
    ([k, v]) =>
      ['is', 'parts', 'saw'].includes(k) || (k in b && hasAll(v, b[k])),
  );

/** A month of a device's log (device.log.ts), by its place: [, device]. */
const logged = (at: string) =>
  /^study\.pane\/cloud\.sync\/logs\/([^/]+)\/\d{4}\.\d\d\.txt$/.exec(at) ?? [];
/**
 * One log from versions of it: the one that has every line of the others, or
 * else each line once, in the order of their times, which they begin with.
 */
function asOneLog(versions: readonly string[]) {
  const each = versions.map(v => new Set(v.split('\n').filter(Boolean)));
  const all = new Set(each.flatMap(lines => [...lines]));
  const whole = each.findIndex(lines => lines.size === all.size);
  return versions[whole] ?? `${[...all].toSorted().join('\n')}\n`;
}

/**
 * One device's own file from one version of it, or from two, as text: always the
 * same for the same. at: its place in the courses' folder. Null when it isn't
 * such a file, or when something in one would be lost: it makes no sense, or a
 * newer version of the pane wrote it, also if only a field says so.
 */
function asOne(at: string, versions: readonly string[]) {
  if (logged(at).length) return asOneLog(versions);
  const [, me, name] = placed(at);
  if (!me || !name) return null;
  const kind = kindOf(name);
  try {
    const all = versions.map(text => {
      const d = kind.parse(text);
      kind.both(d, kind.parse(text), me);
      const {version: _, ...was} = readOwn<{version?: number}>(text);
      if (!isIn(was, JSON.parse(said(kind, d)))) {
        throw new Error('not all of it');
      }
      return d;
    });
    const d = sure(all[0]);
    for (const other of all.slice(1)) kind.both(d, other, me);
    const text = said(kind, d);
    const isWhole = versions.every(v =>
      hasAll(JSON.parse(v), JSON.parse(text)),
    );
    return isWhole ? text : null;
  } catch {
    return null;
  }
}
/**
 * One device's own file from two versions of it on this computer, a and b, as
 * for asOne().
 */
const joined = (at: string, a: string, b: string) =>
  asOne(
    at,
    [a, b].map(f => fs.readFileSync(f, 'utf8')),
  );

/**
 * Which files in the courses' folder only the computer with this name writes:
 * in its own folder, with a name that the pane gives one. That's a course's,
 * with what kind it is. A second copy isn't: nobody writes it again, and taken
 * away anywhere, it's meant. The pane's has .copy.2 in its name (cloud.ts,
 * beside), and the one of OneDrive's own program a "-" and the computer's name.
 * A course can have a "-" too, and then it's there (isCourse). Its log is one
 * more such folder, with a file for each month.
 */
function isOwn(
  computer: string,
  isCourse: (code: string) => boolean = () => false,
) {
  const its = folderName(computer);
  return (at: string) => {
    if (logged(at)[1] === its) return true;
    const [, device, name] = placed(at);
    if (device !== its || !name) return false;
    const code = name.slice(0, name.length - kindOf(name).ext.length);
    return (
      !/\.copy\.\d+(?:\.|$)/.test(code) &&
      (/^[\w.]+$/.test(code) || isCourse(code))
    );
  };
}

/**
 * What to have of one of them, of the one here and OneDrive's. 'here': nothing
 * in the other one is missing here, so it's an older one. If there is, it's the
 * text of both together. Null when nobody can tell (asOne).
 *   On every computer it comes to the same, or they'd never agree: where neither
 * has anything more than the other, one of the two counts, whoever asks.
 */
function weigh(at: string, here: Uint8Array, other: Uint8Array) {
  const [mine, its] = [here, other].map(x => Buffer.from(x).toString());
  if (mine === undefined || its === undefined) return null;
  const all = asOne(at, [mine, its]);
  if (all === null) return null;
  const isAll = all === asOne(at, [mine]);
  const back = asOne(at, [its, mine]);
  if (back === asOne(at, [its]) && (!isAll || its > mine)) {
    return {text: its};
  }
  return isAll ? ('here' as const) : {text: all};
}

export {isOwn, joined, weigh};
