// Puts together what the tests wrote down about our JavaScript, in one file
// that c8 can read. covered.py starts it.
//
//     node --expose-internals covered.ts <folder> <file>
//     node --expose-internals covered.ts test
//
// Each number belongs to a place in a script. The pane's pages are put together
// from many files (build_pages.py), so what ran there is taken back to the files
// that we write, word by word: a source map only knows the places roughly, and
// then the same branch would count as two.
import fs from 'node:fs';
import {createRequire, stripTypeScriptTypes} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readOwn, sure} from '../../apps/shared/rules/sure.ts';

/** How often a stretch of a script ran, as V8 says it. */
interface Range {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly count: number;
}
/** A function: its own place first, then the blocks in it. */
interface Func {
  readonly functionName: string;
  readonly ranges: Range[];
  readonly isBlockCoverage: boolean;
}
/** What ran of one script. */
interface Script {
  readonly scriptId: string;
  readonly url: string;
  readonly functions: Func[];
}
/** One process's numbers. */
interface Ran {
  readonly result: Script[];
}

/** A piece of a script's tree: the parts of it that are looked at. */
interface Tree {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly declaration?: Tree | null;
  readonly declarations?: Tree[];
  readonly specifiers?: Array<{
    readonly imported?: {readonly name?: string};
    readonly local: {readonly name: string};
  }>;
  readonly id?: {readonly type: string; readonly name?: string} | null;
  readonly expression?: {
    readonly type: string;
    readonly callee: {readonly body?: {readonly body?: Tree[]}};
  };
}
/** A whole script's tree. */
interface Whole {
  readonly body: Tree[];
}
/** A word or a sign, as the parser gives it. */
interface Token {
  readonly type: {readonly label: string};
  readonly value: unknown;
  readonly start: number;
  readonly end: number;
}
/** The same, as it's compared here. name: whether it's a name. */
interface Word {
  readonly says: string;
  /** For a name that's imported under another one: the one esbuild writes. */
  readonly as: string | undefined;
  readonly name: boolean;
  readonly start: number;
  readonly end: number;
}
/** A script, or a part of one: its text, words, and statements. */
interface Made {
  readonly text: string;
  /** What it imports under another name. */
  readonly aliases?: ReadonlyMap<string, string>;
  readonly words: Word[];
  readonly statements: Tree[];
}

const require = createRequire(import.meta.url);
// Node's own parser, and what c8 itself adds numbers up with
// oxlint-disable-next-line typescript/no-unsafe-assignment -- Node's own copy of acorn comes without types
const {
  parse,
  tokenizer,
}: {
  parse: (text: string, how: object) => Whole;
  tokenizer: (text: string, how: object) => Iterable<Token>;
} = require('internal/deps/acorn/acorn/dist/acorn');
// oxlint-disable-next-line typescript/no-unsafe-assignment -- c8's own part comes without types
const {mergeProcessCovs}: {mergeProcessCovs: (all: Ran[]) => Ran} =
  createRequire(require.resolve('c8'))('@bcoe/v8-coverage');

const PANE = path.resolve(import.meta.dirname, '../..');
const OURS = /^apps\/(windows|shared|android\/page)\/.*\.ts$/;
const BUILT = /^built\/(windows|android)\/[^/]+\.js$/;
const AT_ONCE = 50; // files to add up at a time
const ALIKE = 5; // so many words the same, and the two texts are in step again
const FAR = 60; // words to look ahead for that
const HOW = {ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true};

const read = (name: string) => fs.readFileSync(path.join(PANE, name), 'utf8');
/** What's made only the first time it's asked for. */
const keeper = <T>() => {
  const kept = new Map<string, T>();
  return (key: string, make: () => T) => {
    const got = kept.get(key);
    if (got !== undefined) return got;
    const made = make();
    kept.set(key, made);
    return made;
  };
};
const onceNamed = keeper<string>();
const oncePieces = keeper<Piece[]>();

/** The name in this repo of a script that ran, wherever its copy was. */
function named(url: string) {
  if (!url.startsWith('file:')) return '';
  const at = decodeURIComponent(sure(url.split(/[?#]/)[0])).replace(
    'file:///android_asset/page/',
    'built/android/',
  );
  return onceNamed(at, () => {
    const parts = at.split('/');
    for (let i = 0; i < parts.length; i += 1) {
      const name = parts.slice(i).join('/');
      if (OURS.test(name) || BUILT.test(name)) {
        return fs.existsSync(path.join(PANE, name)) ? name : '';
      }
    }
    return '';
  });
}

/** What a file imports under another name: esbuild writes its own again. */
function renamed({body}: Whole) {
  const aliases = new Map<string, string>();
  for (const {specifiers = []} of body) {
    for (const {imported, local} of specifiers) {
      if (imported?.name) aliases.set(local.name, imported.name);
    }
  }
  return aliases;
}

/** Every word and sign of a script, but for its comments. */
function words(text: string, aliases?: ReadonlyMap<string, string>) {
  const its: Word[] = [];
  for (const {type, value, start, end} of tokenizer(text, HOW)) {
    // a name keeps what it is, and a text in any quotes is the same text
    const says =
      type.label === 'template' || type.label === 'string'
        ? String(value)
        : text.slice(start, end);
    const name = type.label === 'name';
    const as = name ? aliases?.get(says) : undefined;
    its.push({says, as, name, start, end});
  }
  return its;
}

// esbuild gives a name that two files have a number behind it, and writes var
const same = (made: Word, own: Word) => {
  if (made.says === own.says) return true;
  if (made.says === 'var' && /^(const|let)$/.test(own.says)) return true;
  if (!made.name || !own.name) return false;
  const bare = made.says.replace(/\d+$/, '');
  return bare === own.says || bare === own.as;
};

// What esbuild puts in or leaves out: (x) => for x =>, or a last comma
const LOOSE = /^([(),;]|export)$/;

/** For each word of one statement as it was made: which one of ours, or -1. */
function alike(made: Word[], own: Word[]) {
  const which = Array.from({length: made.length}, () => -1);
  const solid = (list: Word[]) =>
    list.flatMap(({says}, i) => (LOOSE.test(says) ? [] : [i]));
  const [yours, theirs] = [solid(own), solid(made)];
  // the i-th of the solid words, as made and as ours
  const their = (i: number) => sure(made[sure(theirs[i])]);
  const your = (j: number) => sure(own[sure(yours[j])]);
  const step = (i: number, j: number) => {
    for (let k = 0; k < ALIKE; k += 1) {
      if (i + k >= theirs.length && j + k >= yours.length) return true;
      if (i + k >= theirs.length || j + k >= yours.length) return false;
      if (!same(their(i + k), your(j + k))) return false;
    }
    return true;
  };
  /** Where both texts are in step again, from i and j on. */
  const again = (i: number, j: number): [number, number] => {
    for (let far = 1; far < FAR; far += 1) {
      for (let a = 0; a <= far; a += 1) {
        if (step(i + a, j + far - a)) return [i + a, j + far - a];
      }
    }
    return [theirs.length, yours.length];
  };
  for (let i = 0, j = 0; i < theirs.length && j < yours.length;) {
    if (same(their(i), your(j))) {
      which[sure(theirs[i])] = sure(yours[j]);
      i += 1;
      j += 1;
    } else {
      [i, j] = again(i, j);
    }
  }
  // the loose signs between two words, in their order
  let last = -1;
  for (const [i, word] of made.entries()) {
    const found = sure(which[i]);
    if (found >= 0) {
      last = found;
    } else if (LOOSE.test(word.says)) {
      for (let j = last + 1; j < own.length; j += 1) {
        const mine = sure(own[j]).says;
        if (!LOOSE.test(mine)) break;
        if (mine === word.says) {
          which[i] = j;
          last = j;
          break;
        }
      }
    }
  }
  return which;
}

/** The statements at the top of a script, or of the function that's all of it. */
function statements(tree: Whole) {
  const only = tree.body.at(-1)?.expression;
  const all = only?.type === 'CallExpression' && only.callee.body?.body;
  return tree.body.length < 3 && all ? all : tree.body;
}

/** What a statement can be known by: the name it gives, or how it begins. */
function known({text, aliases}: Made, statement: Tree) {
  const its = statement.declaration ?? statement;
  const name = its.id ?? its.declarations?.[0]?.id;
  if (name?.type === 'Identifier') return sure(name.name).replace(/\d+$/, '');
  const begins = words(text.slice(its.start, its.end), aliases).slice(0, 12);
  return begins
    .filter(({says}) => !LOOSE.test(says))
    .slice(0, 4)
    .map(word => word.as ?? word.says)
    .map(says => (says === 'var' ? 'const' : says.replace(/\d+$/, '')))
    .join(' ');
}

const inside = (list: Word[], {start, end}: Tree): [number, Word[]] => {
  const first = list.findIndex(word => word.start >= start);
  const past = list.findIndex(word => word.end > end);
  return [first, list.slice(first, past === -1 ? list.length : past)];
};

/** For each word of a file as a page has it: which one of ours it is, or -1. */
function together(made: Made, own: Made) {
  const which = Array.from({length: made.words.length}, () => -1);
  const found: Tree[] = [];
  let from = 0;
  for (const statement of made.statements) {
    const name = known(made, statement);
    const at = own.statements.findIndex(
      (one, i) => i >= from && known(own, one) === name,
    );
    if (at === -1) continue; // esbuild's own
    from = at + 1;
    found.push(statement);
    const [i, its] = inside(made.words, statement);
    const [j, yours] = inside(own.words, sure(own.statements[at]));
    for (const [k, n] of alike(its, yours).entries()) {
      which[i + k] = n === -1 ? -1 : j + n;
    }
  }
  return {which, found};
}

/** A part of a tree that can have parts: a node, or a list of them. */
const isNode = (
  x: unknown,
): x is {
  readonly type?: string;
  readonly start: number;
  readonly end: number;
  readonly value?: {readonly type?: string};
} => !!x && typeof x === 'object';

/** Where each function of a file ends, by where it starts. */
function functionsOf(tree: Whole) {
  const its = new Map<number, number>();
  const look = (node: unknown) => {
    if (!isNode(node)) return;
    // a method's own place is the whole of it, and not only what's in it
    const method = /^(MethodDefinition|Property)$/.test(String(node.type));
    const kind = method ? node.value?.type : node.type;
    if (String(kind).includes('Function')) its.set(node.start, node.end);
    for (const part of Object.values(node)) look(part);
  };
  look(tree);
  return its;
}

const real = (range: Range) => range.startOffset < range.endOffset;

/** One file of ours in a page, and how to go from a place there to one here. */
interface Piece {
  readonly name: string;
  /** Where it starts and ends in the page. */
  readonly from: number;
  readonly to: number;
  readonly blocks: (ranges: Range[]) => Range[];
  readonly whole: (range: Range) => Range;
  readonly starts: ReadonlySet<number>;
  readonly ours: (range: Range) => boolean;
  readonly length: number;
}

/** The files that a page was put together from, each with how to go back. */
function pieces(name: string): Piece[] {
  const text = read(name);
  const starts = [...text.matchAll(/^ *\/\/ (\S+\.ts)$/gm)].filter(m =>
    OURS.test(sure(m[1])),
  );
  if (!starts.length) strays.add(`no file of ours is named in ${name}`);
  const all = words(text);
  const top = statements(parse(text, HOW));
  return starts.map((m, k) => {
    const from = m.index;
    const to = starts[k + 1]?.index ?? text.length;
    const within = (one: {start: number; end: number}) =>
      one.start >= from && one.end <= to;
    const made = all.filter(one => within(one));
    const file = sure(m[1]);
    // the page has no types: blanked out, every word keeps its place in ours
    const source = stripTypeScriptTypes(read(file));
    const tree = parse(source, HOW);
    const aliases = renamed(tree);
    const own = words(source, aliases);
    const functions = functionsOf(tree);
    const {which, found} = together(
      {text, words: made, statements: top.filter(one => within(one))},
      {text: source, aliases, words: own, statements: tree.body},
    );
    const begins = new Map(made.map((word, i) => [word.start, i]));
    const ends = new Map(made.map((word, i) => [word.end, i]));
    const next = (i: number) => {
      let n = i;
      while (n < which.length && sure(which[n]) < 0) n += 1;
      return n < which.length ? sure(own[sure(which[n])]).start : source.length;
    };
    const last = (i: number) => {
      let n = i;
      while (n >= 0 && sure(which[n]) < 0) n -= 1;
      return n < 0 ? 0 : sure(own[sure(which[n])]).end;
    };
    const after = (at: number) => {
      const n = made.findIndex(word => word.start >= at);
      return n === -1 ? made.length : n;
    };
    const start = (at: number) => {
      if (begins.has(at)) return next(sure(begins.get(at)));
      if (ends.has(at)) return last(sure(ends.get(at)));
      return next(after(at));
    };
    const end = (at: number) => {
      if (ends.has(at)) return last(sure(ends.get(at)));
      if (begins.has(at)) return next(sure(begins.get(at)));
      return last(after(at) - 1);
    };
    const back = ({startOffset, endOffset, count}: Range) => ({
      startOffset: start(startOffset),
      endOffset: end(endOffset),
      count,
    });
    return {
      name: file,
      from,
      to,
      // the blocks that are in it, and are more than nothing, as they are in ours
      blocks: (ranges: Range[]) =>
        ranges
          .filter(one => one.startOffset >= from && one.endOffset <= to)
          .map(one => back(one))
          .filter(one => real(one)),
      // esbuild leaves out brackets around all that a function gives
      whole: (one: Range) => {
        const its = back(one);
        const past = functions.get(its.startOffset) ?? 0;
        return {...its, endOffset: Math.max(its.endOffset, past)};
      },
      starts: new Set(functions.keys()),
      ours: ({startOffset: at}: Range) =>
        found.some(({start: first, end: past}) => at >= first && at < past),
      length: source.length,
    };
  });
}

// functions that aren't where one of ours begins, and pages that name no file
const strays = new Set<string>();

/** What ran in a page, as what ran in each of the files it's made from. */
function apart(name: string, script: {functions: Func[]}): Script[] {
  return oncePieces(name, () => pieces(name)).map(piece => {
    const functions: Func[] = [];
    // what runs before a page has no function around it, and ran if it's here
    const around = (f: Func) =>
      sure(f.ranges[0]).startOffset <= piece.from &&
      sure(f.ranges[0]).endOffset >= piece.to - 20;
    const all = {
      startOffset: 0,
      endOffset: piece.length,
      count: script.functions.some(f => around(f)) ? 0 : 1,
    };
    const blocks: Range[] = [];
    for (const f of script.functions) {
      const [head, ...parts] = f.ranges;
      const its = sure(head);
      if (its.startOffset >= piece.from && its.endOffset <= piece.to) {
        if (!piece.ours(its)) continue;
        const first = piece.whole(its);
        functions.push({...f, ranges: [first, ...piece.blocks(parts)]});
        if (!piece.starts.has(first.startOffset)) {
          strays.add(`${piece.name}, at ${first.startOffset} (${name})`);
        }
      } else if (around(f)) {
        // the function that esbuild puts around everything
        all.count = Math.max(all.count, its.count);
        blocks.push(...piece.blocks(parts));
      }
    }
    return {
      scriptId: '0',
      url: pathToFileURL(path.join(PANE, piece.name)).href,
      functions: [
        {functionName: '', ranges: [all, ...blocks], isBlockCoverage: true},
        ...functions,
      ],
    };
  });
}

/** One process's numbers, as numbers about our own files. */
function ours({result}: Ran): Ran {
  return {
    result: result.flatMap(script => {
      const name = named(script.url);
      if (!name) return [];
      if (BUILT.test(name)) return apart(name, script);
      const url = pathToFileURL(path.join(PANE, name)).href;
      return [{...script, scriptId: '0', url}];
    }),
  };
}

/** What's said of the functions that are asked for, script by script. */
const only = (ran: Ran, asks: (url: string, f: Func) => boolean): Ran => ({
  result: ran.result
    .map(x => ({...x, functions: x.functions.filter(f => asks(x.url, f))}))
    .filter(x => x.functions.length),
});
const placed = (url: string, {ranges: [its]}: Func) =>
  `${url} ${sure(its).startOffset} ${sure(its).endOffset}`;

/**
 * Add up what ran, some at a time. Now and then Chrome only says that a function
 * ran, and not which of its branches. That counts as all of them, so it's only
 * taken for a function of which nothing better is known. Added up with the
 * others, it would depend on which files are taken together.
 */
function sumOf(all: Iterable<Ran[]>) {
  let sum: Ran = {result: []};
  let vague: Ran = {result: []};
  for (const some of all) {
    sum = mergeProcessCovs([
      sum,
      ...some.map(x => only(x, (_, f) => f.isBlockCoverage)),
    ]);
    vague = mergeProcessCovs([
      vague,
      ...some.map(x => only(x, (_, f) => !f.isBlockCoverage)),
    ]);
  }
  const exact = new Set(
    sum.result.flatMap(x => x.functions.map(f => placed(x.url, f))),
  );
  return mergeProcessCovs([
    sum,
    only(vague, (url, f) => !exact.has(placed(url, f))),
  ]);
}

/** Add up what's in a folder, and write it in one file. */
function add(from: string, to: string) {
  const files = fs
    .readdirSync(from, {recursive: true, withFileTypes: true})
    .filter(f => f.isFile() && /^coverage-.*\.json$/.test(f.name))
    .map(f => path.join(f.parentPath, f.name));
  function* some() {
    for (let i = 0; i < files.length; i += AT_ONCE) {
      yield files
        .slice(i, i + AT_ONCE)
        .map(file => ours(readOwn<Ran>(fs.readFileSync(file, 'utf8'))));
    }
  }
  fs.writeFileSync(to, JSON.stringify(sumOf(some())));
}

/** What's added up is the same, whichever files are taken together. */
function steady() {
  const ran = (isBlockCoverage: boolean, ...ranges: Range[]): Ran => ({
    result: [
      {
        scriptId: '0',
        url: 'file:///a',
        functions: [{functionName: 'a', ranges, isBlockCoverage}],
      },
    ],
  });
  const whole = {startOffset: 10, endOffset: 100, count: 1};
  const exact = ran(true, whole, {startOffset: 20, endOffset: 40, count: 0});
  const vague = ran(false, whole);
  // the branch at 20, and whether anything says that it ran
  const isRun = (all: Ran[][]) =>
    !sumOf(all).result[0]?.functions[0]?.ranges.some(r => !r.count);
  for (const all of [
    [[exact, vague, vague]],
    [[exact], [vague, vague]],
    [[vague, vague], [exact]],
  ]) {
    if (isRun(all)) {
      throw new Error('a branch counts that nothing shows to run');
    }
  }
  if (!isRun([[vague], [vague]])) throw new Error('what ran is lost');
}

/** Take every function of every page back: each has to be one of ours. */
function test() {
  steady();
  let count = 0;
  for (const kind of ['windows', 'android']) {
    const folder = path.join(PANE, 'built', kind);
    for (const file of fs.readdirSync(folder)) {
      if (!file.endsWith('.js')) continue;
      const name = `built/${kind}/${file}`;
      const functions = [...functionsOf(parse(read(name), HOW))].map(
        ([startOffset, endOffset]) => ({
          functionName: '',
          ranges: [{startOffset, endOffset, count: 1}],
          isBlockCoverage: true,
        }),
      );
      for (const script of apart(name, {functions})) {
        count += script.functions.length - 1;
      }
    }
  }
  if (count < 1000) strays.add(`only ${count} were found`);
  console.log(`covered.ts took ${count} functions back to their files`);
}

const [from, to] = process.argv.slice(2);
if (from === 'test') test();
else add(sure(from), sure(to));
if (strays.size) {
  console.error(`Not one of our functions: ${[...strays].join('; ')}`);
  process.exitCode = 1;
}
