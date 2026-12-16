const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProfileStore } = require('../src/main/profiles');

test('saves profiles without passwords', () => {
  const s = createProfileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'prof-')));
  s.save('prod', { connectionString: 'ldaps://x', bindDn: 'cn=a', password: 'secret' });
  const p = s.list().prod;
  assert.strictEqual(p.password, undefined);
  assert.strictEqual(p.bindDn, 'cn=a');
  s.remove('prod');
  assert.deepStrictEqual(s.list(), {});
});
