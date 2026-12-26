// Which tests a change makes due (covers.py, covers.json): it names only files and tests that are there, and a change to any file makes the right ones due.
'use strict';
const test = require('node:test'), cp = require('node:child_process'), { assert, path } = require('../runners/unit.kit.js');

test('covers.json is right about which tests a file can break', () => {
  const r = cp.spawnSync('python', [path.join(__dirname, '../runners/covers.py'), 'test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
