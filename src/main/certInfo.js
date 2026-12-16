const net = require('net');
const tls = require('tls');
const { parseConnectionString, classifyError } = require('./ldapService');

const START_TLS_OID = '1.3.6.1.4.1.1466.20037';
// LDAPMessage { messageID 1, extendedReq [APPLICATION 23] { requestName [0] } }
const START_TLS_REQUEST = Buffer.concat([
  Buffer.from([0x30, 0x1d, 0x02, 0x01, 0x01, 0x77, 0x18, 0x80, 0x16]),
  Buffer.from(START_TLS_OID)
]);

/** Read one BER tag+length header. Returns null until enough bytes arrived. */
function readHeader(buf, at) {
  if (buf.length < at + 2) return null;
  let len = buf[at + 1];
  let start = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (buf.length < start + n) return null;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[start + i];
    start += n;
  }
  return { tag: buf[at], start, end: start + len };
}

/** resultCode of a StartTLS response, or null if the message is incomplete. */
function startTlsResultCode(buf) {
  const msg = readHeader(buf, 0);
  if (!msg || buf.length < msg.end) return null;
  const id = readHeader(buf, msg.start);
  const op = id && readHeader(buf, id.end);
  const code = op && readHeader(buf, op.start);
  if (msg.tag !== 0x30 || !code || op.tag !== 0x78 || code.tag !== 0x0a) throw new Error('Unexpected reply to STARTTLS request');
  return buf[code.start];
}

/** Open a TCP socket and, for STARTTLS, ask the server to switch to TLS. */
function openSocket(conn, startTls) {
  const sock = net.connect({ host: conn.host, port: conn.port });
  const ready = new Promise((resolve, reject) => {
    sock.once('error', reject);
    sock.once('close', () => reject(Object.assign(new Error('Server closed the connection'), { code: 'ECONNRESET' })));
    sock.once('connect', () => {
      if (!startTls) return resolve();
      let buf = Buffer.alloc(0);
      const onData = (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        try {
          const code = startTlsResultCode(buf);
          if (code === null) return;
          sock.off('data', onData);
          if (code !== 0) return reject(new Error(`Server refused STARTTLS (LDAP result code ${code})`));
          resolve();
        } catch (e) { reject(e); }
      };
      sock.on('data', onData);
      sock.write(START_TLS_REQUEST);
    });
  });
  return { sock, ready };
}

const name = (n) => Object.entries(n || {}).map(([k, v]) => `${k}=${[].concat(v).join('+')}`).join(', ');
const toPem = (der) => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;

function describeChain(leaf, now = Date.now()) {
  const chain = [];
  const seen = new Set();
  for (let c = leaf; c && c.raw && !seen.has(c.fingerprint256); c = c.issuerCertificate) {
    seen.add(c.fingerprint256);
    chain.push({
      subject: name(c.subject),
      issuer: name(c.issuer),
      altNames: c.subjectaltname || '',
      validFrom: c.valid_from,
      validTo: c.valid_to,
      daysLeft: Math.floor((Date.parse(c.valid_to) - now) / 86400000),
      fingerprint256: c.fingerprint256,
      selfSigned: name(c.subject) === name(c.issuer),
      pem: toPem(c.raw)
    });
  }
  return chain;
}

/**
 * Fetch the server certificate chain without requiring it to be trusted.
 * No LDAP bind is done, so no credentials are sent. Never throws.
 */
async function inspectCertificate(opts = {}, log = () => {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
  let sock;
  let secure;
  let timer;
  try {
    const conn = parseConnectionString(opts.connectionString);
    const startTls = conn.protocol === 'ldap';
    if (startTls && !opts.startTls) {
      throw new Error('Plain ldap:// has no certificate. Use ldaps:// or tick STARTTLS.');
    }
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`Timed out after ${timeoutMs}ms`), { code: 'TIMEOUT' })), timeoutMs);
    });
    const handshake = async () => {
      const opened = openSocket(conn, startTls);
      sock = opened.sock;
      await opened.ready;
      await new Promise((resolve, reject) => {
        secure = tls.connect({
          socket: sock,
          host: conn.host, // checked against the certificate names
          servername: net.isIP(conn.host) ? undefined : conn.host,
          rejectUnauthorized: false
        }, resolve);
        secure.once('error', reject);
      });
    };
    await Promise.race([handshake(), timeout]);
    const chain = describeChain(secure.getPeerCertificate(true));
    const trustError = secure.authorized ? '' : String(secure.authorizationError);
    log('info', `Certificate ${conn.host}:${conn.port}: ${chain.length} in chain, ${trustError || 'trusted'}`);
    return { ok: true, trusted: secure.authorized, trustError, tlsVersion: secure.getProtocol(), cipher: secure.getCipher().name, chain };
  } catch (err) {
    const c = classifyError(err);
    log('error', `Certificate check FAILED ${c.code}: ${err.message}`);
    return { ok: false, error: { ...c, message: err.message } };
  } finally {
    clearTimeout(timer);
    if (secure) secure.destroy();
    if (sock) sock.destroy();
  }
}

module.exports = { inspectCertificate, startTlsResultCode, START_TLS_REQUEST };
