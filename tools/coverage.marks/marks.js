// Puts a numbered mark in every branch of a script: cover(n) says it ran.
// coverage.py runs it on a copy of the code, never on the code itself.
//   node --expose-internals marks.js <first number> <file>... changes those
//   files, and prints { file: [[number, line, what's there], ...] }
'use strict';
// Node's own parser: nothing to install
const fs = require('fs');
const {parse} = require('internal/deps/acorn/acorn/dist/acorn');
let n = +process.argv[2];
const all = {};
// In the pane's main program and in Node it writes the number down itself. A
// page tells the Android app, or the console, which the window tests listen to
const TELL =
  "globalThis.cover??=(()=>{const had=new Set(),of=n=>f=>had.has(n)||(had.add(n),f(n));const node=typeof process==='object'&&process.versions?.node&&process.type!=='renderer';" +
  "if(node){const to=process.env.PANE_COVER&&require('path').join(process.env.PANE_COVER,(process.env.PT_CASE?'windows.'+require('path').basename(process.env.PT_CASE,'.js'):'unit')+'.txt');return n=>of(n)(x=>{if(to)require('fs').appendFileSync(to,x+'\\n')})}" +
  "return n=>of(n)(x=>{if(globalThis.device?.cover)device['cover'](x);else console.debug('cover '+x)})})();";

function marks(text) {
  const tree = parse(text, {
    ecmaVersion: 'latest',
    sourceType: 'script',
    locations: true,
    allowReturnOutsideFunction: true,
    allowHashBang: true,
  });
  const put = [];
  const its = [];
  const mark = node => {
    its.push([
      n,
      node.loc.start.line,
      text.slice(node.start, node.start + 90).split(/\r?\n/)[0],
    ]);
    return `cover(${n++})`;
  };
  // after: closes something, so it comes before what opens at the same place
  const add = (at, what, after) => put.push([at, what, after]);
  const value = e => {
    add(e.start, `(${mark(e)},`);
    add(e.end, ')', true);
  };
  const LEAVES =
    /^(If|For|ForIn|ForOf|While|DoWhile|Try|Switch|Labeled)Statement$/;
  // the first statement, and any that comes after one that can have left
  function list(body) {
    const real = body.filter(
      s =>
        !s.directive &&
        s.type !== 'FunctionDeclaration' &&
        s.type !== 'EmptyStatement',
    );
    real.forEach((s, i) => {
      if (!i || LEAVES.test(real[i - 1].type)) add(s.start, `${mark(s)};`);
    });
  }
  function one(s) {
    if (s && s.type !== 'BlockStatement') {
      add(s.start, `{${mark(s)};`);
      add(s.end, '}', true);
    }
  }
  function walk(x, up) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(y => walk(y, up));
    if (typeof x.type !== 'string') return;
    switch (x.type) {
      case 'BlockStatement':
      case 'StaticBlock':
        list(x.body);
        break;
      case 'SwitchCase':
        list(
          x.consequent.length === 1 && x.consequent[0].type === 'BlockStatement'
            ? []
            : x.consequent,
        );
        break;
      case 'IfStatement':
        one(x.consequent);
        if (x.alternate && x.alternate.type !== 'IfStatement') one(x.alternate);
        break;
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
        one(x.body);
        break;
      case 'ArrowFunctionExpression':
        if (x.body.type !== 'BlockStatement') value(x.body);
        break;
      case 'ConditionalExpression':
        value(x.consequent);
        value(x.alternate);
        break;
      case 'LogicalExpression':
        value(x.right);
        break;
    }
    for (const k in x) {
      if (k !== 'loc') walk(x[k], x);
    }
  }
  add(
    tree.body.filter(s => s.directive).at(-1)?.end ??
      (/^#!.*/.exec(text)?.[0].length || 0),
    TELL,
  );
  walk(tree);
  // from the end to the start. At one place: what closes comes first, and of
  // what opens, the outer one
  const at = put
    .map((p, i) => [...p, i])
    .sort(
      (a, b) => a[0] - b[0] || (b[2] ? 1 : 0) - (a[2] ? 1 : 0) || a[3] - b[3],
    );
  let out = '';
  let from = 0;
  for (const [i, what] of at) {
    out += text.slice(from, i) + what;
    from = i;
  }
  return [out + text.slice(from), its];
}
for (const f of process.argv.slice(3)) {
  const [text, its] = marks(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, text);
  all[f] = its;
}
console.log(JSON.stringify(all));
