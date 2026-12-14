const test = require('node:test');
const assert = require('node:assert');
const ldap = require('ldapjs');
const { runReport, listGroups } = require('../src/main/report');

const BASE = 'dc=example,dc=com';
const people = [
  { uid: 'alice', cn: 'Alice', telephoneNumber: '111', mail: 'a@x.com' },
  { uid: 'bob', cn: 'Bob', mail: 'b@x.com' },
  { uid: 'carol', cn: 'Carol', telephoneNumber: '333' },
  { uid: 'dave', cn: 'Dave' }
].map((p) => ({ dn: `uid=${p.uid},ou=people,${BASE}`, attributes: { objectClass: ['inetOrgPerson'], ...p } }));
const groups = [{
  dn: `cn=staff,ou=groups,${BASE}`,
  attributes: { objectClass: ['groupOfNames'], cn: 'staff', member: [people[0].dn, people[1].dn] }
}];

function startServer() {
  const server = ldap.createServer();
  server.bind('', (req, res, next) => { res.end(); next(); });
  server.search('', (req, res, next) => {
    if ((req.scope === 'base' || req.scope === 0) && req.dn.toString() === '') {
      res.send({ dn: '', attributes: { namingContexts: [BASE], objectClass: ['top'] } });
    }
    res.end(); next();
  });
  server.search(BASE, (req, res, next) => {
    for (const e of [...people, ...groups]) {
      const isBase = req.scope === 'base' || req.scope === 0;
      const sameDn = req.dn.toString().replace(/ /g, '').toLowerCase() === e.dn.replace(/ /g, '').toLowerCase();
      if (req.filter.matches(e.attributes) && (!isBase || sameDn)) res.send(e);
    }
    res.end(); next();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('report against a live (fake) OpenLDAP server', async (t) => {
  const server = await startServer();
  t.after(() => server.close());
  const base = { connectionString: `ldap://127.0.0.1:${server.address().port}`, baseDn: BASE, attribute: 'telephoneNumber', mode: 'missing', serverType: 'auto' };

  const all = await runReport(base);
  assert.ok(all.ok, JSON.stringify(all.error));
  assert.strictEqual(all.serverType, 'openldap');
  assert.deepStrictEqual(all.rows.map((r) => r.login).sort(), ['bob', 'dave']);
  assert.strictEqual(all.rows.find((r) => r.login === 'bob').groups, 'staff');

  const inGroup = await runReport({ ...base, groupDn: groups[0].dn });
  assert.deepStrictEqual(inGroup.rows.map((r) => r.login), ['bob']);

  const has = await runReport({ ...base, mode: 'equals', value: '333' });
  assert.deepStrictEqual(has.rows.map((r) => r.login), ['carol']);

  const g = await listGroups(base);
  assert.deepStrictEqual(g.groups.map((x) => x.cn), ['staff']);
});
