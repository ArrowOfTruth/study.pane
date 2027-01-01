// Every test without a window ends, also one that hangs, and it says where
// (tests/helpers/always.ends.ts).
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {PANE, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

const ENDS = pathToFileURL(
  path.join(PANE, 'tests/helpers/always.ends.ts'),
).href;

/**
 * Run these files as windows.ts does, with much shorter limits. None of their lines starts with a
 * test: every_test.py would count it as one of ours that never ran.
 */
const run = async (
  t: TestContext,
  files: Record<string, string>,
  after = '1',
) => {
  const d = folder(t);
  for (const [name, code] of Object.entries(files)) {
    fs.writeFileSync(
      path.join(d, name),
      `import test from 'node:test';\nimport http from 'node:http';\n${code}`,
    );
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PANE_TEST_LONGEST: '3',
    PANE_TEST_AFTER: after,
  };
  delete env['NODE_TEST_CONTEXT']; // or it takes itself for a part of this one
  const p = cp.spawn(
    process.execPath,
    [
      `--import=${ENDS}`,
      '--test',
      '--test-reporter=tap',
      '--test-timeout=3000',
      ...Object.keys(files),
    ],
    {cwd: d, env},
  );
  t.after(() => p.kill());
  let said = '';
  for (const from of [p.stdout, p.stderr]) {
    from.on('data', x => {
      said += String(x);
    });
  }
  const code = await new Promise<number | null>(resolve => {
    p.on('close', resolve);
  });
  return {code, said};
};
const SERVER = `const web = http.createServer(() => {});
  await new Promise(resolve => { web.listen(0, '127.0.0.1', resolve); });`;

void test('a file whose tests all pass, and that leaves nothing open, ends by itself', async t => {
  const {code, said} = await run(t, {'good.mjs': "test('good', () => {});"});
  assert.equal(code, 0, said);
  assert.match(said, /^# pass 1$/m);
});

void test('a file that is slow to end, with nothing open, is left to it', async t => {
  // looked at while its tests are only just over
  const {code, said} = await run(
    t,
    {
      // work of Node's own that it doesn't name
      'slow.mjs': `import crypto from 'node:crypto'; test('good', () => {
  crypto.pbkdf2('a', 'b', 900_000, 32, 'sha512', () => {});
});`,
    },
    '0.3',
  );
  assert.equal(code, 0, said);
  assert.doesNotMatch(said, /doesn't end/);
});

void test('a request that is never answered fails its test by name, and the next ones still run', async t => {
  const {code, said} = await run(t, {
    'waits.mjs': `test('no answer', async t => {
  ${SERVER}
  t.after(() => { web.closeAllConnections(); web.close(); });
  await fetch('http://127.0.0.1:' + web.address().port);
}); test('the next', () => {});`,
  });
  assert.equal(code, 1, said);
  assert.match(said, /not ok \d+ - no answer/);
  assert.match(said, /timed out after 3000ms/);
  assert.match(said, /^\s*ok \d+ - the next/m);
});

void test('a stand-in that stays open after a failed test, or a good one, ends its file, and that is said', async t => {
  const {code, said} = await run(t, {
    'fails.mjs': `test('fails first', async () => {
  ${SERVER}
  throw new Error('why it failed');
});`,
    'forgets.mjs': `test('forgets it', async () => {
  ${SERVER}
});`,
  });
  assert.equal(code, 1, said);
  for (const file of ['fails.mjs', 'forgets.mjs']) {
    assert.match(
      said,
      new RegExp(
        `${file}: its tests are over, but it doesn't end\\. Still open: TCPServerWrap\\.`,
      ),
    );
  }
  assert.match(said, /not ok \d+ - fails first/);
  assert.match(said, /why it failed/);
  assert.match(said, /not ok \d+ - .*forgets\.mjs/);
});

void test('one that lets nothing else have a turn is ended from outside, by name', async t => {
  const {code, said} = await run(t, {
    'stuck.mjs': "test('round and round', () => { for (;;); });",
    'good.mjs': "test('good', () => {});",
  });
  assert.equal(code, 1, said);
  assert.match(said, /stuck\.mjs: "round and round" never ends/);
  assert.match(said, /^\s*ok \d+ - good/m);
});
