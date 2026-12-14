const net = require('net');
const tls = require('tls');
const { Client } = require('ldapts');

const noop = () => {};

/**
 * Accepts "ldap://host:389", "ldaps://host", "host", "host:636".
 * Bare hosts default to ldap://; port defaults by scheme (389 / 636).
 */
function parseConnectionString(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Connection string is empty');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `ldap://${raw}`;
  let u;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error(`Invalid connection string: "${raw}"`);
  }
  const protocol = u.protocol.replace(':', '').toLowerCase();
  if (protocol !== 'ldap' && protocol !== 'ldaps') {
    throw new Error(`Unsupported scheme "${protocol}". Use ldap:// or ldaps://`);
  }
  if (!u.hostname) throw new Error('Host name is missing');
  const port = u.port ? Number(u.port) : protocol === 'ldaps' ? 636 : 389;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const hostPart = host.includes(':') ? `[${host}]` : host;
  return { protocol, host, port, url: `${protocol}://${hostPart}:${port}` };
}

/** Turn a low level error into a code + human friendly hint. */
function classifyError(err) {
  const code = err && err.code;
  const name = (err && err.name) || '';
  const msg = (err && err.message) || String(err);
  const tlsCodes = [
    'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID',
    'CERT_NOT_YET_VALID', 'HOSTNAME_MISMATCH'
  ];
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return { code: 'DNS_FAILURE', hint: 'Host name could not be resolved. Check spelling, DNS and VPN.' };
  if (code === 'ECONNREFUSED')
    return { code: 'CONNECTION_REFUSED', hint: 'Nothing is listening on that host/port, or a firewall rejected it. Verify port (389/636) and firewall.' };
  if (code === 'ETIMEDOUT' || code === 'TIMEOUT' || /timed? ?out/i.test(msg))
    return { code: 'TIMEOUT', hint: 'No response in time. A firewall may be silently dropping packets, or the host is unreachable.' };
  if (code === 'ECONNRESET' || code === 'EPIPE')
    return { code: 'CONNECTION_RESET', hint: 'Server closed the connection. Often a TLS/plain mismatch (using ldap:// on an LDAPS port or vice versa).' };
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH')
    return { code: 'HOST_UNREACHABLE', hint: 'No network route to host. Check network/VPN.' };
  if (tlsCodes.includes(code) || /certificate|self.signed/i.test(msg))
    return { code: 'TLS_CERTIFICATE', hint: 'Server certificate is not trusted. Install the CA certificate, or (for testing only) disable certificate verification.' };
  if (code && String(code).startsWith('ERR_SSL') || /wrong version number|ssl/i.test(msg))
    return { code: 'TLS_ERROR', hint: 'TLS handshake failed. Check that the port really speaks TLS (636) and the TLS version is supported.' };
  if (name === 'InvalidCredentialsError' || /invalid credentials|49/i.test(msg))
    return { code: 'INVALID_CREDENTIALS', hint: 'Bind DN or password rejected. Check DN format and password; for AD try user@domain.' };
  if (name === 'InsufficientAccessError' || /insufficient access/i.test(msg))
    return { code: 'INSUFFICIENT_ACCESS', hint: 'Account authenticated but lacks permission for the operation.' };
  if (name === 'NoSuchObjectError')
    return { code: 'NO_SUCH_OBJECT', hint: 'The DN / base DN does not exist on the server.' };
  if (/strong(er)? auth/i.test(msg) || name === 'StrongAuthRequiredError')
    return { code: 'STRONG_AUTH_REQUIRED', hint: 'Server requires TLS/LDAPS or signing before binding.' };
  return { code: 'UNKNOWN', hint: 'Unclassified error. See log for the raw message.' };
}

function rawTcpCheck(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const timer = setTimeout(() => {
      sock.destroy();
      const e = new Error(`TCP connect timed out after ${timeoutMs}ms`);
      e.code = 'TIMEOUT';
      reject(e);
    }, timeoutMs);
    sock.once('connect', () => { clearTimeout(timer); sock.end(); resolve(); });
    sock.once('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

/**
 * Validates connectivity in steps: parse -> TCP -> (LDAP) bind.
 * Returns { ok, steps[], error? , connection }. Never throws.
 */
async function testConnection(opts = {}, log = noop) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
  const steps = [];
  const run = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      const step = { name, ok: true, ms: Date.now() - t0, detail: detail || '' };
      steps.push(step);
      log('info', `[${name}] OK (${step.ms}ms) ${step.detail}`);
      return true;
    } catch (err) {
      const c = classifyError(err);
      const step = { name, ok: false, ms: Date.now() - t0, detail: err.message, errorCode: c.code, hint: c.hint };
      steps.push(step);
      log('error', `[${name}] FAILED ${c.code}: ${err.message} | hint: ${c.hint}`);
      if (err.stack) log('debug', err.stack);
      return false;
    }
  };

  let conn;
  if (!(await run('Parse connection string', () => {
    conn = parseConnectionString(opts.connectionString);
    return `${conn.protocol.toUpperCase()} ${conn.host}:${conn.port}`;
  }))) return { ok: false, steps };

  if (!(await run('TCP reachability', async () => {
    await rawTcpCheck(conn.host, conn.port, timeoutMs);
    return `Port ${conn.port} is open`;
  }))) return { ok: false, steps, connection: conn };

  const client = new Client({
    url: conn.url,
    timeout: timeoutMs,
    connectTimeout: timeoutMs,
    tlsOptions: { rejectUnauthorized: opts.rejectUnauthorized !== false }
  });
  const hasCreds = !!opts.bindDn;
  const ok = await run(hasCreds ? 'LDAP bind' : 'LDAP anonymous bind', async () => {
    await client.bind(opts.bindDn || '', opts.password || '');
    return hasCreds ? `Authenticated as ${opts.bindDn}` : 'Anonymous bind accepted';
  });
  try { await client.unbind(); } catch { /* ignore */ }
  return { ok, steps, connection: conn };
}

module.exports = { parseConnectionString, classifyError, testConnection };
