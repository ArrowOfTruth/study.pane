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
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const require = createRequire(import.meta.url);
// Node's own parser, and what c8 itself adds numbers up with
const {parse, tokenizer} = require('internal/deps/acorn/acorn/dist/acorn');
const {mergeProcessCovs} = createRequire(require.resolve('c8'))(
  '@bcoe/v8-coverage',
);

const PANE = path.resolve(import.meta.dirname, '../..');
const OURS = /^apps\/(windows|shared|android\/page)\/.*\.ts$/;
const BUILT = /^built\/(windows|android)\/[^/]+\.js$/;
const AT_ONCE = 50; // files to add up at a time
const ALIKE = 5; // so many words the same, and the two texts are in step again
const FAR = 60; // words to look ahead for that
const HOW = {ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true};

const read = name => fs.readFileSync(path.join(PANE, name), 'utf8');
const kept = new Map();
const once = (key, make) => {
  if (!kept.has(key)) kept.set(key, make());
  return kept.get(key);
};

/** The name in this repo of a script that ran, wherever its copy was. */
function named(url) {
  if (!url.startsWith('file:')) return '';
  const at = decodeURIComponent(url.split(/[?#]/)[0]).replace(
    'file:///android_asset/page/',
    'built/android/',
  );
  return once(at, () => {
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

/** Every word and sign of a script, but for its comments. */
function words(text) {
  const its = [];
  for (const {type, value, start, end} of tokenizer(text, HOW)) {
    // a name keeps what it is, and a text in any quotes is the same text
    const says =
      type.label === 'template' || type.label === 'string'
        ? String(value)
        : text.slice(start, end);
    its.push({says, name: type.label === 'name', start, end});
  }
  return its;
}

// esbuild gives a name that two files have a number behind it, and writes var
const same = (made, own) =>
  made.says === own.says ||
  (made.says === 'var' && /^(const|let)$/.test(own.says)) ||
  (made.name && own.name && made.says.replace(/\d+$/, '') === own.says);

// What esbuild puts in or leaves out: (x) => for x =>, or a last comma
const LOOSE = /^([(),;]|export)$/;

/** For each word of one statement as it was made: which one of ours, or -1. */
function alike(made, own) {
  const which = Array.from({length: made.length}, () => -1);
  const solid = list =>
    list.flatMap(({says}, i) => (LOOSE.test(says) ? [] : [i]));
  const [yours, theirs] = [solid(own), solid(made)];
  const step = (i, j) => {
    for (let k = 0; k < ALIKE; k += 1) {
      if (i + k >= theirs.length && j + k >= yours.length) return true;
      if (i + k >= theirs.length || j + k >= yours.length) return false;
      if (!same(made[theirs[i + k]], own[yours[j + k]])) return false;
    }
    return true;
  };
  /** Where both texts are in step again, from i and j on. */
  const again = (i, j) => {
    for (let far = 1; far < FAR; far += 1) {
      for (let a = 0; a <= far; a += 1) {
        if (step(i + a, j + far - a)) return [i + a, j + far - a];
      }
    }
    return [theirs.length, yours.length];
  };
  for (let i = 0, j = 0; i < theirs.length && j < yours.length;) {
    if (same(made[theirs[i]], own[yours[j]])) {
      which[theirs[i]] = yours[j];
      i += 1;
      j += 1;
    } else {
      [i, j] = again(i, j);
    }
  }
  // the loose signs between two words, in their order
  let last = -1;
  for (let i = 0; i < made.length; i += 1) {
    if (which[i] >= 0) {
      last = which[i];
    } else if (LOOSE.test(made[i].says)) {
      for (let j = last + 1; j < own.length; j += 1) {
        if (!LOOSE.test(own[j].says)) break;
        if (own[j].says === made[i].says) {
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
function statements(tree) {
  const only = tree.body.at(-1)?.expression;
  const all = only?.type === 'CallExpression' && only.callee.body?.body;
  return tree.body.length < 3 && all ? all : tree.body;
}

/** What a statement can be known by: the name it gives, or how it begins. */
function known(text, statement) {
  const its = statement.declaration ?? statement;
  const name = its.id ?? its.declarations?.[0].id;
  if (name?.type === 'Identifier') return name.name.replace(/\d+$/, '');
  const begins = words(text.slice(its.start, its.end)).slice(0, 12);
  return begins
    .filter(({says}) => !LOOSE.test(says))
    .slice(0, 4)
    .map(({says}) => (says === 'var' ? 'const' : says.replace(/\d+$/, '')))
    .join(' ');
}

const inside = (list, {start, end}) => {
  const first = list.findIndex(word => word.start >= start);
  const past = list.findIndex(word => word.end > end);
  return [first, list.slice(first, past === -1 ? list.length : past)];
};

/** For each word of a file as a page has it: which one of ours it is, or -1. */
function together(made, own) {
  const which = Array.from({length: made.words.length}, () => -1);
  const found = [];
  let from = 0;
  for (const statement of made.statements) {
    const name = known(made.text, statement);
    const at = own.statements.findIndex(
      (one, i) => i >= from && known(own.text, one) === name,
    );
    if (at === -1) continue; // esbuild's own
    from = at + 1;
    found.push(statement);
    const [i, its] = inside(made.words, statement);
    const [j, yours] = inside(own.words, own.statements[at]);
    for (const [k, n] of alike(its, yours).entries()) {
      which[i + k] = n === -1 ? -1 : j + n;
    }
  }
  return {which, found};
}

/** Where each function of a file ends, by where it starts. */
function functionsOf(tree) {
  const its = new Map();
  const look = node => {
    if (!node || typeof node !== 'object') return;
    // a method's own place is the whole of it, and not only what's in it
    const method = /^(MethodDefinition|Property)$/.test(node.type);
    const kind = method ? node.value?.type : node.type;
    if (/Function/.test(kind)) its.set(node.start, node.end);
    for (const part of Object.values(node)) look(part);
  };
  look(tree);
  return its;
}

const real = range => range.startOffset < range.endOffset;

/** The files that a page was put together from, each with how to go back. */
function pieces(name) {
  const text = read(name);
  const starts = [...text.matchAll(/^ *\/\/ (\S+\.ts)$/gm)].filter(m =>
    OURS.test(m[1]),
  );
  const all = words(text);
  const top = statements(parse(text, HOW));
  return starts.map((m, k) => {
    const from = m.index;
    const to = starts[k + 1]?.index ?? text.length;
    const within = one => one.start >= from && one.end <= to;
    const made = all.filter(one => within(one));
    const source = read(m[1]);
    const own = words(source);
    const tree = parse(source, HOW);
    const functions = functionsOf(tree);
    const {which, found} = together(
      {text, words: made, statements: top.filter(one => within(one))},
      {text: source, words: own, statements: tree.body},
    );
    const begins = new Map(made.map((word, i) => [word.start, i]));
    const ends = new Map(made.map((word, i) => [word.end, i]));
    const next = i => {
      let n = i;
      while (n < which.length && which[n] < 0) n += 1;
      return n < which.length ? own[which[n]].start : source.length;
    };
    const last = i => {
      let n = i;
      while (n >= 0 && which[n] < 0) n -= 1;
      return n < 0 ? 0 : own[which[n]].end;
    };
    const after = at => {
      const n = made.findIndex(word => word.start >= at);
      return n === -1 ? made.length : n;
    };
    const start = at => {
      if (begins.has(at)) return next(begins.get(at));
      if (ends.has(at)) return last(ends.get(at));
      return next(after(at));
    };
    const end = at => {
      if (ends.has(at)) return last(ends.get(at));
      if (begins.has(at)) return next(begins.get(at));
      return last(after(at) - 1);
    };
    const back = ({startOffset, endOffset, count}) => ({
      startOffset: start(startOffset),
      endOffset: end(endOffset),
      count,
    });
    return {
      name: m[1],
      from,
      to,
      // the blocks that are in it, and are more than nothing, as they are in ours
      blocks: ranges =>
        ranges
          .filter(one => one.startOffset >= from && one.endOffset <= to)
          .map(one => back(one))
          .filter(one => real(one)),
      // esbuild leaves out brackets around all that a function gives
      whole: one => {
        const its = back(one);
        const past = functions.get(its.startOffset) ?? 0;
        return {...its, endOffset: Math.max(its.endOffset, past)};
      },
      starts: new Set(functions.keys()),
      ours: ({startOffset: at}) =>
        found.some(({start: first, end: past}) => at >= first && at < past),
      length: source.length,
    };
  });
}

const strays = new Set(); // functions that aren't where one of ours begins

/** What ran in a page, as what ran in each of the files it's made from. */
function apart(name, script) {
  return once(`pieces of ${name}`, () => pieces(name)).map(piece => {
    const functions = [];
    // what runs before a page has no function around it, and ran if it's here
    const around = f =>
      f.ranges[0].startOffset <= piece.from &&
      f.ranges[0].endOffset >= piece.to - 20;
    const all = {
      startOffset: 0,
      endOffset: piece.length,
      count: script.functions.some(f => around(f)) ? 0 : 1,
    };
    const blocks = [];
    for (const f of script.functions) {
      const [its, ...parts] = f.ranges;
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
function ours({result}) {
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

/** Add up what's in a folder, and write it in one file. */
function add(from, to) {
  let sum = {result: []};
  const files = fs
    .readdirSync(from, {recursive: true, withFileTypes: true})
    .filter(f => f.isFile() && /^coverage-.*\.json$/.test(f.name))
    .map(f => path.join(f.parentPath, f.name));
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files
      .slice(i, i + AT_ONCE)
      .map(file => ours(JSON.parse(fs.readFileSync(file, 'utf8'))));
    sum = mergeProcessCovs([sum, ...some]);
  }
  fs.writeFileSync(to, JSON.stringify(sum));
}

/** Take every function of every page back: each has to be one of ours. */
function test() {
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
else add(from, to);
if (strays.size) {
  console.error(`Not one of our functions: ${[...strays].join('; ')}`);
  process.exitCode = 1;
}
