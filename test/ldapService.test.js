const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { parseConnectionString, classifyError, testConnection } = require('../src/main/ldapService');

test('parses full ldap url', () => {
  assert.deepStrictEqual(parseConnectionString('ldap://dc.example.com:3890'),
    { protocol: 'ldap', host: 'dc.example.com', port: 3890, url: 'ldap://dc.example.com:3890' });
});
test('defaults ports by scheme', () => {
  assert.strictEqual(parseConnectionString('ldaps://dc.example.com').port, 636);
  assert.strictEqual(parseConnectionString('dc.example.com').port, 389);
  assert.strictEqual(parseConnectionString('dc.example.com:1389').port, 1389);
});
test('rejects bad input', () => {
  assert.throws(() => parseConnectionString(''));
  assert.throws(() => parseConnectionString('http://x'));
});
test('classifies errors', () => {
  assert.strictEqual(classifyError({ code: 'ENOTFOUND', message: 'x' }).code, 'DNS_FAILURE');
  assert.strictEqual(classifyError({ code: 'ECONNREFUSED', message: 'x' }).code, 'CONNECTION_REFUSED');
  assert.strictEqual(classifyError({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT', message: 'x' }).code, 'TLS_CERTIFICATE');
  assert.strictEqual(classifyError({ name: 'InvalidCredentialsError', message: 'x' }).code, 'INVALID_CREDENTIALS');
});
test('reports connection refused on closed port', async () => {
  const srv = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  const res = await testConnection({ connectionString: `ldap://127.0.0.1:${port}`, timeoutMs: 2000 });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.steps.at(-1).errorCode, 'CONNECTION_REFUSED');
});

test('escapes filter values', () => {
  const { escapeFilterValue } = require('../src/main/ldapService');
  assert.strictEqual(escapeFilterValue('a*(b)'), 'a\\2a\\28b\\29');
});

test('tls options only for ldaps (ldapts forces TLS otherwise)', () => {
  const { tlsOptionsFor } = require('../src/main/ldapService');
  assert.strictEqual(tlsOptionsFor('ldap', true), undefined);
  assert.deepStrictEqual(tlsOptionsFor('ldaps', false), { rejectUnauthorized: false });
});
