// What a run of the tests leaves behind: nothing when they passed, and only
// what's kept of a try that failed (tests/helpers/run.folder.ts, windows.ts).
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {PANE, assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import {ALL, RunFolder, hasCourses, remove} from '../../helpers/run.folder.ts';

/** A program that ends at once, writes no log, and says that it failed. */
const FAILS =
  process.platform === 'win32'
    ? 'C:/Windows/System32/hostname.exe'
    : '/bin/false';

/** Run windows.ts for real, with a Temp folder of its own. What's left there. */
const left = async (t: TestContext, code: number, ...asked: string[]) =>
  leftWith(t, code, {}, ...asked);

/** The same, with these settings too. */
const leftWith = async (
  t: TestContext,
  code: number,
  more: Record<string, string>,
  ...asked: string[]
) => {
  const temp = folder(t);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TMP: temp,
    TEMP: temp,
    TMPDIR: temp,
    STUDY_PANE_EXE: FAILS,
    // or how it went would count for a release
    PANE_RESULTS: path.join(temp, 'results.jsonl'),
  };
  for (const name of [
    'NODE_TEST_CONTEXT',
    'GITHUB_ACTIONS',
    'PANE_FAILED',
    'PANE_RAN',
  ]) {
    delete env[name];
  }
  Object.assign(env, more);
  const p = cp.spawn(
    process.execPath,
    [path.join(PANE, 'tests/helpers/windows.ts'), ...asked],
    {env},
  );
  t.after(() => p.kill());
  let said = '';
  for (const from of [p.stdout, p.stderr]) {
    from.on('data', x => {
      said += String(x);
    });
  }
  const ended = await new Promise<number | null>(resolve => {
    p.on('close', resolve);
  });
  assert.equal(ended, code, said);
  return fs
    .readdirSync(path.join(temp, ALL), {recursive: true, encoding: 'utf8'})
    .map(f => f.replaceAll('\\', '/').replace(/^windows\.\w+\/?/, ''))
    .filter(Boolean)
    .toSorted();
};

void test('a run that passed leaves no folder', async t => {
  assert.deepEqual(await left(t, 0, 'unit/pane/colors'), []);
});

void test("what a test makes for a while is in the run's folder", async t => {
  const at = folder(t);
  const [tells, seen] = ['tells.mjs', 'seen.txt'].map(f => path.join(at, f));
  fs.writeFileSync(
    String(tells),
    `import fs from 'node:fs';
import os from 'node:os';
fs.appendFileSync(${JSON.stringify(seen)}, os.tmpdir() + '\\n');`,
  );
  const was = process.env['NODE_OPTIONS'];
  process.env['NODE_OPTIONS'] =
    `${was ?? ''} --import=${pathToFileURL(String(tells)).href}`;
  t.after(() => {
    if (was === undefined) delete process.env['NODE_OPTIONS'];
    else process.env['NODE_OPTIONS'] = was;
  });
  await left(t, 0, 'unit/pane/colors');
  const all = fs.readFileSync(String(seen), 'utf8').trim().split('\n');
  // the first is the run itself: it makes the folder
  assert.ok(all.length > 1);
  const own = path.join(String(all[0]), ALL);
  for (const its of all.slice(1)) {
    assert.equal(path.dirname(path.dirname(its)), own);
  }
});

void test('a run that failed leaves only what is kept of each try', async t => {
  const its = await left(t, 1, 'functional/windows/list', '--just');
  const tries = ['list.try.1', 'list.try.2'].flatMap(name => [
    `failed/${name}`,
    ...['failure.json', 'pane.output.txt', 'why.txt'].map(
      f => `failed/${name}/${f}`,
    ),
  ]);
  assert.deepEqual(
    its.filter(f => !f.includes('/cloud.sync')),
    ['failed', ...tries, 'made.by'],
  );
});

/**
 * In place of the pane: `list` passes, and `books` writes where its tests do,
 * and fails. At each start, what the rounds have is written down in seen.txt.
 */
const standIn = (t: TestContext) => {
  const at = folder(t);
  const [does, seen] = ['does.mjs', 'seen.txt'].map(f => path.join(at, f));
  fs.writeFileSync(
    String(does),
    `import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const real = cp.spawn;
cp.spawn = (exe, args, options) => {
  const env = options?.env ?? {};
  if (!env.PT_CASE) return real(exe, args, options);
  const local = env.STUDY_PANE_LOCAL;
  const run = path.resolve(local, '../../..');
  const rounds = fs.readdirSync(run).filter(f => /^[0-9]+$/.test(f));
  const all = rounds.flatMap(r =>
    fs.readdirSync(path.join(run, r)).map(f => r + '/' + f));
  fs.appendFileSync(${JSON.stringify(seen)}, all.join(' ') + '\\n');
  const fails = path.basename(env.PT_CASE) === 'books.ts';
  fs.writeFileSync(env.PT_LOG, fails ? '1 s FAIL it' : '1 s ok it');
  for (const its of ['local/courses', 'local/own/courses', 'a.copy']) {
    const course = path.join(local, '..', its, 'kite.101');
    fs.mkdirSync(path.join(course, 'agent/course'), {recursive: true});
    const old = path.join(course, 'agent/course/course.json');
    fs.writeFileSync(old, '{}');
    fs.utimesSync(old, 1, 1);
    fs.writeFileSync(path.join(course, 'written.txt'), 'by the test');
    const soon = Date.now() / 1000 + 60;
    fs.utimesSync(path.join(course, 'written.txt'), soon, soon);
  }
  return real(process.execPath, ['-e', '0'], options);
};`,
  );
  const was = process.env['NODE_OPTIONS'] ?? '';
  return {
    env: {
      NODE_OPTIONS: `${was} --import=${pathToFileURL(String(does)).href}`,
    },
    seen: () => fs.readFileSync(String(seen), 'utf8').trim().split('\n'),
  };
};
const BOTH = ['functional/windows/books', 'functional/windows/list', '--just'];

void test('of its own courses, only what the test wrote is kept', async t => {
  const pane = standIn(t);
  const its = await leftWith(t, 1, pane.env, ...BOTH);
  const kept = its.filter(f => /\.(?:json|txt)$/.test(f));
  const tries = ['books.try.1', 'books.try.2'].flatMap(name =>
    [
      'failure.json',
      'local/courses.written/kite.101/written.txt',
      'local/own/courses.written/kite.101/written.txt',
      'log.txt',
      'pane.output.txt',
      'why.txt',
    ].map(f => `failed/${name}/${f}`),
  );
  assert.deepEqual(kept, tries);
});

void test('one that passed goes at once, not only at the end', async t => {
  const pane = standIn(t);
  await leftWith(t, 1, pane.env, ...BOTH);
  const last = String(pane.seen().at(-1)).split(' ');
  // the second round, for the one that failed
  assert.deepEqual(last, ['1/books', '2/books']);
});

void test("on GitHub's computers all of it stays", async t => {
  const pane = standIn(t);
  const its = await leftWith(
    t,
    0,
    {...pane.env, GITHUB_ACTIONS: 'true'},
    'functional/windows/list',
    '--just',
  );
  // the readme's pictures are picked out of it
  assert.ok(its.includes('1/list/log.txt'), its.join('\n'));
});

void test('each round has a folder of its own, and all of it goes', t => {
  const temp = folder(t);
  const one = new RunFolder(temp, 'a copy');
  const two = new RunFolder(temp, 'a copy');
  const [first, second] = [one.round(), one.round()];
  assert.notEqual(first, second);
  fs.writeFileSync(path.join(first, 'log.txt'), 'x');
  fs.writeFileSync(path.join(one.temp, 'x'), 'x');
  one.end();
  assert.deepEqual(
    fs.readdirSync(path.join(temp, ALL)),
    [path.basename(two.at)],
    "another run's stays",
  );
  two.end();
});

void test('what a link in it leads to stays', t => {
  const temp = folder(t);
  const tools = path.join(temp, 'tools');
  fs.mkdirSync(tools);
  fs.writeFileSync(path.join(tools, 'a.js'), 'shared');
  const at = path.join(temp, 'run');
  fs.mkdirSync(at);
  fs.symlinkSync(tools, path.join(at, 'node_modules'), 'junction');
  remove(at);
  assert.ok(!fs.existsSync(at));
  assert.equal(fs.readFileSync(path.join(tools, 'a.js'), 'utf8'), 'shared');
});

void test('a copy of the courses is known by what is in it', t => {
  const at = folder(t);
  const its = path.join(at, 'kite.101/agent/course');
  fs.mkdirSync(its, {recursive: true});
  assert.equal(hasCourses(at), false);
  fs.writeFileSync(path.join(its, 'course.json'), '{}');
  assert.equal(hasCourses(at), true);
});
