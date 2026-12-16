const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const tls = require('tls');
const { execFileSync } = require('child_process');
const { inspectCertificate, startTlsResultCode, START_TLS_REQUEST } = require('../src/main/certInfo');

/** Throwaway self-signed certificate; null when openssl is not installed. */
function makeCert(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cert-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = path.join(dir, 'k.pem');
  const cert = path.join(dir, 'c.pem');
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  } catch { return null; }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

async function listen(t, server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return server.address().port;
}

const reply = (code) => Buffer.from([0x30, 0x0c, 0x02, 0x01, 0x01, 0x78, 0x07, 0x0a, 0x01, code, 0x04, 0x00, 0x04, 0x00]);

test('parses StartTLS result code, waits for partial data', () => {
  assert.strictEqual(startTlsResultCode(reply(0)), 0);
  assert.strictEqual(startTlsResultCode(reply(2)), 2);
  assert.strictEqual(startTlsResultCode(reply(0).subarray(0, 6)), null);
});

test('reads an untrusted certificate over ldaps', async (t) => {
  const pair = makeCert(t);
  if (!pair) return t.skip('openssl not available');
  const port = await listen(t, tls.createServer(pair, (s) => s.on('error', () => {})));
  const r = await inspectCertificate({ connectionString: `ldaps://127.0.0.1:${port}`, timeoutMs: 3000 });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.strictEqual(r.trusted, false);
  assert.strictEqual(r.chain[0].subject, 'CN=localhost');
  assert.strictEqual(r.chain[0].selfSigned, true);
  assert.match(r.chain[0].pem, /BEGIN CERTIFICATE/);
});

test('reads the certificate after STARTTLS', async (t) => {
  const pair = makeCert(t);
  if (!pair) return t.skip('openssl not available');
  const port = await listen(t, net.createServer((s) => {
    s.on('error', () => {});
    s.once('data', (d) => {
      assert.deepStrictEqual(d, START_TLS_REQUEST);
      s.write(reply(0));
      new tls.TLSSocket(s, { isServer: true, ...pair }).on('error', () => {});
    });
  }));
  const r = await inspectCertificate({ connectionString: `ldap://127.0.0.1:${port}`, startTls: true, timeoutMs: 3000 });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.strictEqual(r.chain[0].subject, 'CN=localhost');
});

test('reports refused STARTTLS and plain ldap', async (t) => {
  const port = await listen(t, net.createServer((s) => s.once('data', () => s.end(reply(2)))));
  const connectionString = `ldap://127.0.0.1:${port}`;
  const refused = await inspectCertificate({ connectionString, startTls: true, timeoutMs: 3000 });
  assert.match(refused.error.message, /refused STARTTLS/);
  const plain = await inspectCertificate({ connectionString });
  assert.match(plain.error.message, /no certificate/);
});
