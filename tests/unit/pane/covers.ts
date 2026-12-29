// Which tests a change makes due (covers.py, covers.json): it names only files
// and tests that are there, and a change to any file makes the right ones due.
import test from 'node:test';
import cp from 'node:child_process';
import {assert, path} from '../../helpers/unit.kit.ts';

void test('covers.json is right about which tests a file can break', () => {
  const r = cp.spawnSync(
    'python',
    [path.join(import.meta.dirname, '../../helpers/covers.py'), 'test'],
    {encoding: 'utf8'},
  );
  assert.equal(r.status, 0, r.stderr);
});

void test('kinds.json says what every test is for: its type, what it needs, and its purposes, and no purpose is left without a test', () => {
  const r = cp.spawnSync(
    'python',
    [
      '-X',
      'utf8',
      path.join(import.meta.dirname, '../../helpers/kinds.py'),
      'test',
    ],
    {encoding: 'utf8'},
  );
  assert.equal(r.status, 0, r.stderr);
});
