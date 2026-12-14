const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLogger } = require('../src/main/logger');

test('writes, reads and clears log', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldaplog-'));
  const l = createLogger(dir);
  l.log('info', 'hello');
  l.log('error', 'boom');
  const out = l.read();
  assert.match(out, /\[INFO\] hello/);
  assert.match(out, /\[ERROR\] boom/);
  assert.strictEqual(l.read(1).split('\n').length, 1);
  l.clear();
  assert.strictEqual(l.read(), '');
});
