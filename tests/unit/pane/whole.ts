// How a file gets into its place (apps/windows/whole.ts): beside it, on the
// disk, and then moved. Whatever goes wrong meanwhile, the place has the one
// from before or the new one, whole, and nothing of it stays beside.
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {
  OURS,
  clear,
  clearIn,
  copied,
  into,
  moved,
  named,
  ready,
  whole,
  wholeNew,
} from '../../../apps/windows/whole.ts';
import {
  C,
  PANE,
  Progress,
  assert,
  done,
  folder,
  fs,
  path,
} from '../../helpers/unit.kit.ts';

const error = (code: string) => Object.assign(new Error(code), {code});
const HOUR = 3_600_000;
const onlyWindows = {
  skip:
    process.platform !== 'win32' &&
    'only Windows keeps a file that a program has open from being replaced',
};

/** Have a program of its own hold a file open, until what's given is called. */
async function heldOpen(t: TestContext, file: string) {
  const p = cp.spawn(
    'python',
    [
      '-c',
      'import sys; f = open(sys.argv[1], "rb"); print("open", flush=True); sys.stdin.read()',
      file,
    ],
    {stdio: ['pipe', 'pipe', 'inherit']},
  );
  t.after(() => p.kill());
  await new Promise((resolve, reject) => {
    p.stdout.once('data', resolve);
    p.once('close', () => {
      reject(new Error('it never had it open'));
    });
  });
  return async () => {
    const over = new Promise(resolve => {
      p.once('close', resolve);
    });
    p.stdin.end();
    await over;
  };
}

void test('it is on the disk before it is moved into its place, and then its name is too', async t => {
  const d = folder(t);
  const to = path.join(d, 'new/a.json');
  const did: string[] = [];
  const {fsyncSync, renameSync} = fs;
  t.mock.method(fs, 'fsyncSync', (n: number) => {
    did.push(fs.existsSync(to) ? 'named' : 'waited');
    fsyncSync(n);
  });
  t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    assert.match(path.basename(a), OURS);
    assert.equal(path.dirname(a), path.dirname(b), 'in the same folder');
    did.push('moved');
    renameSync(a, b);
  });
  whole(to, 'one');
  assert.deepEqual(did, ['waited', 'moved', 'named']);
  assert.equal(fs.readFileSync(to, 'utf8'), 'one');
  assert.deepEqual(fs.readdirSync(path.dirname(to)), ['a.json']);
  // a new one, and a copy, which has its own way to wait
  fs.rmSync(to);
  did.length = 0;
  assert.equal(wholeNew(to, 'two'), true);
  assert.deepEqual(did, ['waited', 'named']);
  const from = path.join(d, 'from');
  fs.writeFileSync(from, 'three');
  fs.rmSync(to);
  const {open} = fs.promises;
  const opened: string[] = [];
  t.mock.method(fs.promises, 'open', async (f: string, how: string) => {
    assert.match(path.basename(f), OURS, 'never the file itself');
    opened.push(f.startsWith(`${to}.name.`) ? 'named' : 'waited');
    return open(f, how);
  });
  assert.equal(await copied(from, to), true);
  assert.deepEqual(opened, ['waited', 'named']);
});

void test("when its name can't be waited for, that's said, unless it's only open just then", async t => {
  const d = folder(t);
  const to = path.join(d, 'a.json');
  const from = path.join(d, 'from');
  fs.writeFileSync(from, 'copy');
  const {openSync} = fs;
  const {open} = fs.promises;
  const fails = (code: string) => {
    t.mock.restoreAll();
    t.mock.method(fs, 'openSync', (f: string, how: string) => {
      if (f === to && how === 'r+') throw error(code);
      return openSync(f, how);
    });
    t.mock.method(fs.promises, 'open', async (f: string, how: string) => {
      if (f.startsWith(`${to}.name.`)) throw error(code);
      return open(f, how);
    });
  };
  for (const code of ['EBUSY', 'ENOENT']) {
    fails(code);
    whole(to, code);
    assert.equal(fs.readFileSync(to, 'utf8'), code);
    fs.rmSync(to);
    assert.equal(await copied(from, to), true);
  }
  fails('EIO');
  assert.throws(() => {
    whole(to, 'newer');
  }, /EIO/);
  // whole all the same
  assert.equal(fs.readFileSync(to, 'utf8'), 'newer');
  fs.rmSync(to);
  await assert.rejects(copied(from, to), /EIO/);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(d).toSorted(), ['a.json', 'from']);
});

void test('a full disk, or one that breaks, leaves the one from before, says so, and leaves nothing beside it', async t => {
  const d = folder(t);
  const to = path.join(d, 'a.pdf');
  const from = path.join(d, 'from.pdf');
  fs.writeFileSync(to, 'before');
  fs.writeFileSync(from, 'other');
  const {writeFileSync} = fs;
  const half = (name: string, data: string) => {
    writeFileSync(name, data.slice(0, 2));
    throw error('ENOSPC');
  };
  const fails = {
    writeFileSync: half,
    fsyncSync: () => {
      throw error('EIO');
    },
    renameSync: () => {
      throw error('EIO');
    },
  };
  const names = ['writeFileSync', 'fsyncSync', 'renameSync'] as const;
  for (const name of names) {
    t.mock.method(fs, name, fails[name]);
    assert.throws(() => {
      whole(to, 'newer');
    }, /ENOSPC|EIO/);
    t.mock.restoreAll();
    assert.equal(fs.readFileSync(to, 'utf8'), 'before', name);
    assert.deepEqual(fs.readdirSync(d).toSorted(), ['a.pdf', 'from.pdf'], name);
  }
  t.mock.method(fs, 'writeFileSync', half);
  assert.throws(() => wholeNew(path.join(d, 'new.pdf'), 'newer'), /ENOSPC/);
  t.mock.method(fs.promises, 'copyFile', async (_: string, part: string) => {
    await Promise.resolve();
    half(part, 'other');
  });
  await assert.rejects(copied(from, path.join(d, 'new.pdf')), /ENOSPC/);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(d).toSorted(), ['a.pdf', 'from.pdf']);
});

const WRITER = `import { whole } from '${pathToFileURL(path.join(PANE, 'apps/windows/whole.ts')).href}';
for (let n = 1; ; n++) {
  whole(process.argv[1], String(n % 10).repeat(3_000_000));
  if (n === 2) process.stdout.write('going');
}`;

void test('a program that is ended at any moment while it writes leaves a whole file', async t => {
  await Promise.all(
    Array.from({length: 6}, async (_, k) => {
      const d = folder(t);
      const to = path.join(d, 'a.pdf');
      const p = cp.spawn(
        process.execPath,
        ['--input-type=module', '-e', WRITER, to],
        {stdio: ['ignore', 'pipe', 'inherit']},
      );
      const over = new Promise(resolve => {
        p.once('close', resolve);
      });
      await new Promise(resolve => {
        p.stdout.once('data', resolve);
      });
      await new Promise(resolve => {
        setTimeout(resolve, 7 * k);
      });
      p.kill('SIGKILL');
      await over;
      const text = fs.readFileSync(to, 'latin1');
      assert.equal(text.length, 3_000_000);
      assert.equal(text, sureOf(text).repeat(3_000_000));
      // what it left has our name, and goes once it's old
      const left = fs.readdirSync(d).filter(n => n !== 'a.pdf');
      assert.ok(left.every(n => OURS.test(n)));
      clearIn(d, Date.now());
      assert.equal(fs.readdirSync(d).length, left.length + 1);
      clearIn(d, Date.now() + 2 * HOUR);
      assert.deepEqual(fs.readdirSync(d), ['a.pdf']);
    }),
  );
});
const sureOf = (text: string) => text.slice(0, 1);

void test(
  'one that a program has open stays as it is',
  onlyWindows,
  async t => {
    const d = folder(t);
    const to = path.join(d, 'a.pdf');
    fs.writeFileSync(to, 'before');
    const close = await heldOpen(t, to);
    assert.throws(() => {
      whole(to, 'newer');
    }, /EPERM|EACCES|EBUSY/);
    assert.equal(fs.readFileSync(to, 'utf8'), 'before');
    assert.deepEqual(fs.readdirSync(d), ['a.pdf']);
    await close();
    whole(to, 'newer');
    assert.equal(fs.readFileSync(to, 'utf8'), 'newer');
  },
);

void test("one that can't be moved just now is tried again for a moment", t => {
  const to = path.join(folder(t), 'a.pdf');
  fs.writeFileSync(to, 'before');
  // one of the tries gets through
  const {renameSync} = fs;
  let n = 0;
  t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    if (++n < 3) throw error('EPERM');
    renameSync(a, b);
  });
  whole(to, 'newest');
  assert.equal(n, 3);
  assert.equal(fs.readFileSync(to, 'utf8'), 'newest');
  // what isn't about that is said at once
  n = 0;
  t.mock.method(fs, 'renameSync', () => {
    n++;
    throw error('ENOENT');
  });
  assert.throws(() => {
    moved(to, to);
  }, /ENOENT/);
  assert.equal(n, 1);
});

void test(
  "progress that can't be written because its file is open is said, survives the pane, and is written once it can be",
  onlyWindows,
  async t => {
    const d = folder(t);
    const here = path.join(d, 'own');
    const at = new Date().toISOString();
    const made = () => {
      const p = new Progress(path.join(d, 'progress'), 'pc');
      p.kept.progress.keepIn(here);
      return p;
    };
    const does = async (p: Progress, id: string) => {
      assert.equal(await p.kept.progress.keep(C, {id, patch: {done: at}}), '');
    };
    const first = made();
    await does(first, 'a');
    assert.deepEqual(await first.save(), []);
    assert.ok(!fs.existsSync(here), 'nothing waits, so nothing is kept twice');
    const close = await heldOpen(t, first.file(C));
    await does(first, 'b');
    assert.match((await first.save()).join('\n'), /^kite\.101\.json: /);
    // the pane is closed, and opened again: it's all still there
    const second = made();
    assert.ok(second.busy);
    assert.ok(done(second, 'a') && done(second, 'b'));
    assert.equal((await second.save()).length, 1);
    await close();
    assert.deepEqual(await second.save(), []);
    assert.deepEqual(fs.readdirSync(here), []);
    const third = made();
    assert.ok(!third.busy);
    assert.ok(done(third, 'a') && done(third, 'b'));
    // and when that can't be kept either, both are said
    const again = await heldOpen(t, first.file(C));
    await does(third, 'c');
    fs.rmSync(here, {recursive: true});
    fs.writeFileSync(here, 'a file, where the folder should be');
    assert.equal((await third.save()).length, 2);
    await again();
    fs.rmSync(here);
    assert.deepEqual(await third.save(), []);
  },
);

void test('a new one never takes the place of another', async t => {
  const d = folder(t);
  const [from, to] = [path.join(d, 'from'), path.join(d, 'sub/to')];
  assert.equal(wholeNew(to, 'first'), true);
  assert.equal(wholeNew(to, 'second'), false);
  fs.writeFileSync(from, 'third');
  assert.equal(await copied(from, to), false);
  // it came there right after nobody was there
  t.mock.method(fs, 'existsSync', () => false);
  assert.equal(wholeNew(to, 'second'), false);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(to, 'utf8'), 'first');
  assert.deepEqual(fs.readdirSync(path.dirname(to)), ['to']);
});

void test('a copy has the time of the first one, and may only be read when that may', async t => {
  const d = folder(t);
  const [from, to] = [path.join(d, 'from.pdf'), path.join(d, 'sub/to.pdf')];
  fs.writeFileSync(from, 'x');
  fs.utimesSync(from, 1.7e9, 1.7e9);
  fs.chmodSync(from, 0o444);
  assert.equal(await copied(from, to), true);
  assert.equal(fs.statSync(to).mtimeMs, 1.7e12);
  assert.throws(() => {
    fs.accessSync(to, fs.constants.W_OK);
  });
  assert.deepEqual(fs.readdirSync(path.dirname(to)), ['to.pdf']);
  for (const f of [from, to]) fs.chmodSync(f, 0o666);
});

void test('one beside it that cannot be taken away right then is left for later, and it still counts as put there', t => {
  const d = folder(t);
  const [from, to] = [path.join(d, 'from'), path.join(d, 'to')];
  fs.writeFileSync(from, 'x');
  t.mock.method(fs, 'rmSync', () => {
    throw error('EBUSY');
  });
  assert.equal(into(from, to), true);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(to, 'utf8'), 'x');
});

void test('only what we left half written goes, and only once it is old', t => {
  const d = folder(t);
  const dirs = ['k', '_archive/k'].map(n => path.join(d, n));
  const ours = 'a.pdf.study.pane.12.3.tmp';
  const others = ['a.tmp', 'study.pane.tmp', 'a.study.pane.x.1.tmp', 'a.pdf'];
  for (const dir of dirs) {
    fs.mkdirSync(path.join(dir, 'b.study.pane.1.1.tmp'), {recursive: true});
    for (const n of [ours, ...others]) fs.writeFileSync(path.join(dir, n), '');
    // the time a file has in OneDrive says nothing about when it was left
    fs.utimesSync(path.join(dir, ours), 1e9, 1e9);
  }
  const all = dirs.flatMap(x => fs.readdirSync(x).map(n => path.join(x, n)));
  const left = () => all.filter(f => !fs.existsSync(f));
  clear(all, Date.now() + HOUR / 2);
  assert.deepEqual(left(), []);
  clear([...all, path.join(d, `gone.${ours}`)], Date.now() + 2 * HOUR);
  assert.deepEqual(left(), [path.join(d, 'k', ours)]);
  clearIn(path.join(d, 'no such folder'), Date.now());
});

void test("one that's just being written stays, also on a disk that only knows when it was made", t => {
  const d = folder(t);
  const now = Date.now();
  const at = path.join(d, 'a.pdf.study.pane.12.3.tmp');
  fs.writeFileSync(at, '');
  const {lstatSync} = fs;
  const made = (ms: number) => {
    t.mock.method(fs, 'lstatSync', (f: string) =>
      Object.assign(lstatSync(f), {ctimeMs: 0, birthtimeMs: ms}),
    );
    clearIn(d, now);
    t.mock.restoreAll();
  };
  made(now);
  assert.ok(fs.existsSync(at));
  made(now - 2 * HOUR);
  assert.ok(!fs.existsSync(at));
});

void test('the name of one that is open, or gone on, is waited for with a file of our own', t => {
  const d = folder(t);
  const to = path.join(d, 'a.pdf');
  fs.writeFileSync(to, 'x');
  const {fsyncSync, openSync} = fs;
  const held = (is: (f: string) => boolean) => {
    t.mock.restoreAll();
    let n = 0;
    t.mock.method(fs, 'openSync', (f: string, how: string) => {
      if (how === 'r+' && is(f)) throw error('EBUSY');
      return openSync(f, how);
    });
    t.mock.method(fs, 'fsyncSync', (its: number) => {
      n++;
      fsyncSync(its);
    });
    return () => n;
  };
  const n = held(f => f === to);
  assert.equal(named(to), true);
  assert.equal(named(path.join(d, 'gone.pdf')), true);
  assert.equal(n(), 2);
  assert.equal(named(path.join(d, 'gone/a.pdf')), false);
  assert.equal(named(path.join(d, 'gone/a.pdf'), d), true);
  held(() => true);
  assert.equal(named(to), false);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(d), ['a.pdf']);
});

void test('the name beside it is never the same twice, and never too long for Windows', t => {
  const d = folder(t);
  const to = path.join(d, `${'long.name.'.repeat(18)}pdf`);
  const names = Array.from({length: 50}, () => ready(to));
  assert.equal(new Set(names).size, 50);
  assert.ok(names.every(n => OURS.test(n) && n.length <= 250));
  // one that a program with the same number left before
  const [last = ''] = names.slice(-1);
  const next = last.replace(/(\d+)\.tmp$/, (_, n) => `${Number(n) + 1}.tmp`);
  fs.writeFileSync(next, '');
  assert.notEqual(ready(to), next);
});
