// Updates of the installed pane: only a later one, only a whole one, and
// nothing at all for a folder someone works on.
import test from 'node:test';
import assert from 'node:assert';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type * as Updating from '../../../apps/windows/update.ts';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.update.'));
const mine = path.join(at, 'mine.json');
const kept = path.join(at, 'update');
const files: Record<string, string | Buffer> = {};
/** How one of them comes, when it isn't at once. */
const how: Record<string, 'halfway' | 'no answer' | 'slowly'> = {};
const server = http.createServer((q, r) => {
  const name = sure(q.url).slice(1);
  const f = files[name];
  if (how[name] === 'no answer') return;
  if (f && how[name]) {
    const b = Buffer.from(f);
    if (how[name] === 'halfway') {
      r.write(b.subarray(0, b.length / 2));
      return;
    }
    let n = 0;
    const next = setInterval(() => {
      r.write(b.subarray((n * b.length) / 24, (++n * b.length) / 24));
      if (n === 24) {
        clearInterval(next);
        r.end();
      }
    }, 50);
    return;
  }
  r.writeHead(f ? 200 : 404);
  r.end(f);
});
const exe = Buffer.from('a newer one'.repeat(5000));
const setup = 'study.pane.setup.exe';
const there = (
  version: string,
  pane: string,
  more: {readonly size?: number; readonly sha256?: string} = {},
) => {
  files['version.json'] = JSON.stringify({
    version: 7,
    windows: {
      version,
      pane,
      size: exe.length,
      sha256: crypto.createHash('sha256').update(exe).digest('hex'),
      ...more,
    },
  });
  files[setup] = exe;
};
let Update: typeof Updating.Update;
let later: typeof Updating.later;
test.before(async () => {
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it listens on a port, so it has one
  const {port} = server.address() as AddressInfo;
  process.env['STUDY_PANE_LATEST'] = `http://127.0.0.1:${port}`;
  ({Update, later} = await import('../../../apps/windows/update.ts'));
  fs.writeFileSync(mine, JSON.stringify({version: '2026.1225.900', pane: 'a'}));
});
test.after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(at, {recursive: true, force: true});
});

void test('later is by number, and the same pane released again is not', () => {
  const v = (version: string, pane = version) => ({version, pane});
  assert.ok(
    later(v('2026.1225.1000'), v('2026.1225.900')) &&
      later(v('2027.101.5'), v('2026.1231.2359')),
  );
  assert.ok(
    !later(v('2026.1225.900'), v('2026.1225.900', 'b')) &&
      !later(v('2026.1224.2359'), v('2026.1225.0')) &&
      !later(undefined, v('1.1.1')),
  );
  assert.ok(!later(v('2027.101.5', 'a'), v('2026.1225.900', 'a')));
});

void test('a folder someone works on is never updated', () => {
  assert.equal(new Update(kept, path.join(at, 'none.json')).mine, null);
  assert.ok(
    !fs.existsSync(path.join(import.meta.dirname, '../../../version.json')),
  );
});

void test('which version runs is told by every script of the pane, whatever they end in', () => {
  const windows = path.join(import.meta.dirname, '../../../apps/windows');
  const main = fs.readFileSync(path.join(windows, 'main.ts'), 'utf8');
  const [, ends = ''] = sure(/\\\.\(([\w|]+)\)\$\/\.test\(f\)/.exec(main));
  const scripts = [windows, path.join(windows, 'syncing')]
    .flatMap(dir => fs.readdirSync(dir))
    .filter(f => /\.(?!md$)\w+$/.test(f));
  assert.ok(scripts.length > 10);
  for (const f of scripts) {
    assert.ok(ends.split('|').includes(path.extname(f).slice(1)), f);
  }
});

void test('a later one comes down, is still there after a restart, and goes once it is installed', async () => {
  there('2026.1226.1', 'b');
  const u = new Update(kept, mine);
  await Promise.all([u.look(), u.look()]); // twice at once is once
  assert.equal(sure(u.newer).version, '2026.1226.1');
  assert.ok(fs.readFileSync(path.join(kept, setup)).equals(exe) && u.whole());
  assert.equal(sure(new Update(kept, mine).newer).version, '2026.1226.1');
  fs.writeFileSync(
    path.join(at, 'then.json'),
    JSON.stringify({version: '2026.1226.1', pane: 'b'}),
  );
  assert.equal(new Update(kept, path.join(at, 'then.json')).newer, null);
  assert.ok(!fs.existsSync(kept));
});

void test(
  'its installer still runs as the pane opens again: the pane starts, and the folder goes at a later look',
  {
    skip:
      process.platform !== 'win32' &&
      'only Windows keeps a program that runs from being deleted',
  },
  async () => {
    const own = path.join(at, 'own.json');
    fs.writeFileSync(own, JSON.stringify({version: '2026.1226.1', pane: 'b'}));
    fs.mkdirSync(kept, {recursive: true});
    fs.writeFileSync(
      path.join(kept, 'version.json'),
      JSON.stringify({version: '2026.1226.1', pane: 'b'}),
    );
    // a program that goes on until it's stopped
    fs.copyFileSync(process.execPath, path.join(kept, setup));
    const runs = spawn(
      path.join(kept, setup),
      ['-e', 'console.log(1); setInterval(() => {}, 1000)'],
      {stdio: ['ignore', 'pipe', 'ignore']},
    );
    const over = new Promise<unknown>(resolve => {
      runs.once('close', resolve);
    });
    try {
      await new Promise((resolve, reject) => {
        runs.stdout.once('data', resolve);
        runs.once('error', reject);
        runs.once('close', () => reject(new Error('it never ran')));
      });
      const u = new Update(kept, own);
      assert.ok(!u.newer && fs.existsSync(path.join(kept, setup)));
      there('2026.1226.1', 'b');
      await u.look();
      assert.ok(!u.newer);
      runs.kill();
      await over;
      await u.look();
      assert.ok(!fs.existsSync(kept));
    } finally {
      runs.kill();
    }
  },
);

void test('one that is damaged, too long, missing, or gone meanwhile is never installed', async () => {
  const u = new Update(kept, mine);
  there('2026.1226.1', 'b', {sha256: '0'.repeat(64)});
  await assert.rejects(u.look(), /damaged/);
  there('2026.1226.1', 'b', {size: 10});
  await assert.rejects(u.look(), /damaged/);
  delete files[setup];
  await assert.rejects(u.look(), /no newer version to give now \(404\)/);
  files['version.json'] = '<html>';
  await assert.rejects(u.look(), /couldn't be read/);
  assert.ok(!u.newer && !fs.existsSync(path.join(kept, setup)));
  there('2026.1226.1', 'b');
  await u.look();
  fs.appendFileSync(path.join(kept, setup), 'x');
  assert.ok(!u.whole() && !u.newer);
});

void test('GitHub goes quiet: it is given up in time, and what comes slowly is not', async () => {
  there('2026.1226.1', 'b');
  const u = new Update(kept, mine);
  u.wait = 1000;
  for (const [name, its, says] of [
    ['version.json', 'no answer', /can't be reached now/],
    ['version.json', 'halfway', /couldn't be read/],
    [setup, 'no answer', /can't be reached now/],
    [setup, 'halfway', /can't be reached now/],
  ] as const) {
    how[name] = its;
    await assert.rejects(u.look(), says, `${name}, ${its}`);
    assert.ok(!u.newer && !fs.existsSync(path.join(kept, setup)));
    how[name] = 'slowly'; // longer than the limit in all
  }
  await u.look();
  assert.ok(u.whole());
  assert.ok(fs.readFileSync(path.join(kept, setup)).equals(exe));
  delete how[setup];
  delete how['version.json'];
  u.clear();
});

void test('nothing newer, or only the Android app: nothing comes down', async () => {
  const u = new Update(kept, mine);
  there('2026.1225.900', 'c');
  await u.look();
  there('2026.1226.1', 'a');
  await u.look();
  // a release from before there was an installer
  files['version.json'] = JSON.stringify({version: 7});
  await u.look();
  assert.ok(!u.newer && !fs.existsSync(kept));
});
