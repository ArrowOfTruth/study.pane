// Which tests a change makes due (covers.py, covers.json): it names only files
// and tests that are there, and a change to any file makes the right ones due.
'use strict';
const test = require('node:test');
const cp = require('node:child_process');
const {assert, path} = require('../runners/unit.kit.js');

test('covers.json is right about which tests a file can break', () => {
  const r = cp.spawnSync(
    'python',
    [path.join(__dirname, '../runners/covers.py'), 'test'],
    {encoding: 'utf8'},
  );
  assert.equal(r.status, 0, r.stderr);
});

test('kinds.json says what every test is for: its level and its purposes, and no purpose is left without a test', () => {
  const r = cp.spawnSync(
    'python',
    ['-X', 'utf8', path.join(__dirname, '../runners/kinds.py'), 'test'],
    {encoding: 'utf8'},
  );
  assert.equal(r.status, 0, r.stderr);
});
