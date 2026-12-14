const test = require('node:test');
const assert = require('node:assert');
const r = require('../src/main/report');

test('detects server type', () => {
  assert.strictEqual(r.detectTypeFromRootDse({ defaultNamingContext: 'DC=x' }), 'ad');
  assert.strictEqual(r.detectTypeFromRootDse({ namingContexts: ['dc=x'] }), 'openldap');
  assert.strictEqual(r.detectTypeFromRootDse({ defaultNamingContext: [], supportedCapabilities: [] }), 'openldap');
});
test('attribute conditions', () => {
  assert.strictEqual(r.attributeCondition('telephoneNumber', 'missing'), '(!(telephoneNumber=*))');
  assert.strictEqual(r.attributeCondition('title', 'equals', 'Boss*'), '(title=Boss\\2a)');
  assert.strictEqual(r.attributeCondition('title', 'not-equals', 'x'), '(!(title=x))');
  assert.strictEqual(r.attributeCondition('title', 'contains', 'eng'), '(title=*eng*)');
  assert.throws(() => r.attributeCondition('title', 'equals', ''));
  assert.throws(() => r.attributeCondition('a)(b', 'missing'));
});
test('AD filter with nested group', () => {
  const f = r.buildUserFilter({ serverType: 'ad', attribute: 'telephoneNumber', mode: 'missing', groupDn: 'CN=G,DC=x', nested: true });
  assert.match(f, /memberOf:1\.2\.840\.113556\.1\.4\.1941:=CN=G,DC=x/);
  assert.match(f, /\(!\(telephoneNumber=\*\)\)/);
});
test('OpenLDAP filter has no group clause', () => {
  const f = r.buildUserFilter({ serverType: 'openldap', attribute: 'mail', mode: 'missing', groupDn: 'cn=g,dc=x' });
  assert.ok(!f.includes('memberOf'));
});
test('member filtering by dn and memberUid', () => {
  const m = r.groupMembers({ member: ['uid=a, ou=p,dc=x'], memberUid: ['bob'] });
  const out = r.filterByMembers([{ dn: 'UID=a,OU=p,DC=x' }, { dn: 'uid=b,dc=x', uid: 'bob' }, { dn: 'uid=c,dc=x', uid: 'c' }], m);
  assert.strictEqual(out.length, 2);
});
test('csv escapes quotes and formulas', () => {
  const csv = r.toCsv([{ name: 'A "B"', login: '=cmd', mail: '', attribute: '', groups: '', dn: 'x' }]);
  assert.match(csv, /"A ""B"""/);
  assert.match(csv, /"'=cmd"/);
});
