const test = require('node:test');
const assert = require('node:assert');
const ldap = require('ldapjs');
const { testConnection, searchDirectory } = require('../src/main/ldapService');

test('plain ldap:// connect, bind and search work against a real LDAP server', async (t) => {
  const server = ldap.createServer();
  server.bind('', (req, res, next) => { res.end(); next(); });
  server.search('dc=x', (req, res, next) => {
    res.send({ dn: 'cn=a,dc=x', attributes: { cn: 'a', objectClass: ['top'] } });
    res.end(); next();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const connectionString = `ldap://127.0.0.1:${server.address().port}`;
  const res = await testConnection({ connectionString, timeoutMs: 3000 });
  assert.ok(res.ok, JSON.stringify(res.steps));
  const s = await searchDirectory({ connectionString, baseDn: 'dc=x', timeoutMs: 3000 });
  assert.ok(s.ok, JSON.stringify(s.error));
  assert.strictEqual(s.entries.length, 1);
});
