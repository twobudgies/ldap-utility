const { Client } = require('ldapts');
const { parseConnectionString, classifyError, escapeFilterValue, tlsOptionsFor } = require('./ldapService');

const noop = () => {};
const AD_NESTED_RULE = '1.2.840.113556.1.4.1941'; // LDAP_MATCHING_RULE_IN_CHAIN
const MODES = ['missing', 'present', 'equals', 'not-equals', 'contains'];

const AD_USER = '(&(objectCategory=person)(objectClass=user))';
const LDAP_USER = '(objectClass=inetOrgPerson)';
const AD_GROUP = '(objectClass=group)';
const LDAP_GROUP = '(|(objectClass=groupOfNames)(objectClass=groupOfUniqueNames)(objectClass=posixGroup))';

function first(v) { return Array.isArray(v) ? v[0] : v; }
function asArray(v) { return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]; }
const normDn = (dn) => String(dn).replace(/\s*,\s*/g, ',').toLowerCase();

/** Decide AD vs OpenLDAP from RootDSE attributes. */
function detectTypeFromRootDse(root = {}) {
  // ldapts returns requested-but-missing attributes as [] (truthy), so test for real values.
  const has = (v) => asArray(v).some((x) => x !== '' && x !== undefined && x !== null);
  if (['defaultNamingContext', 'rootDomainNamingContext', 'supportedCapabilities'].some((k) => has(root[k]))) return 'ad';
  return 'openldap';
}

/** Filter for the attribute condition only (no scope/group). */
function attributeCondition(attribute, mode, value) {
  if (!attribute || !/^[A-Za-z][A-Za-z0-9-;.]*$/.test(attribute)) throw new Error('Attribute name is invalid');
  if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}"`);
  const v = escapeFilterValue(value || '');
  if (['equals', 'not-equals', 'contains'].includes(mode) && !value) throw new Error('A value is required for this condition');
  switch (mode) {
    case 'missing': return `(!(${attribute}=*))`;
    case 'present': return `(${attribute}=*)`;
    case 'equals': return `(${attribute}=${v})`;
    case 'not-equals': return `(!(${attribute}=${v}))`; // also matches users without the attribute
    case 'contains': return `(${attribute}=*${v}*)`;
  }
}

/**
 * Full user filter. For AD a group scope is pushed to the server (optionally nested).
 * For OpenLDAP group membership is applied afterwards (see filterByMembers).
 */
function buildUserFilter({ serverType, attribute, mode, value, groupDn, nested }) {
  const parts = [serverType === 'ad' ? AD_USER : LDAP_USER, attributeCondition(attribute, mode, value)];
  if (groupDn && serverType === 'ad') {
    const g = escapeFilterValue(groupDn);
    parts.push(nested ? `(memberOf:${AD_NESTED_RULE}:=${g})` : `(memberOf=${g})`);
  }
  return `(&${parts.join('')})`;
}

/** Members of an OpenLDAP-style group entry as { dns:Set, uids:Set }. */
function groupMembers(groupEntry) {
  const dns = new Set([...asArray(groupEntry.member), ...asArray(groupEntry.uniqueMember)].map(normDn));
  const uids = new Set(asArray(groupEntry.memberUid).map((u) => String(u).toLowerCase()));
  return { dns, uids };
}

function filterByMembers(entries, members) {
  return entries.filter((e) => members.dns.has(normDn(e.dn)) || (e.uid && members.uids.has(String(first(e.uid)).toLowerCase())));
}

/** Flatten an entry into a table row. */
function toRow(entry, attribute, groupsByDn) {
  const login = first(entry.sAMAccountName) || first(entry.uid) || '';
  let groups = asArray(entry.memberOf);
  if (groupsByDn && groupsByDn.has(normDn(entry.dn))) groups = groupsByDn.get(normDn(entry.dn));
  return {
    dn: entry.dn,
    name: first(entry.cn) || first(entry.displayName) || '',
    login,
    mail: first(entry.mail) || '',
    attribute: asArray(entry[attribute]).join('; '),
    groups: groups.map((g) => (/^cn=([^,]+)/i.exec(g) || [])[1] || g).join('; ')
  };
}

const CSV_COLS = [['name', 'Name'], ['login', 'Login'], ['mail', 'Mail'], ['attribute', 'Attribute value'], ['groups', 'Groups'], ['dn', 'DN']];
function toCsv(rows) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  // Prefix formula-like values so Excel does not execute them.
  const safe = (s) => (/^[=+\-@]/.test(String(s ?? '')) ? `'${s}` : s);
  return [CSV_COLS.map(([, h]) => q(h)).join(','), ...rows.map((r) => CSV_COLS.map(([k]) => q(safe(r[k]))).join(','))].join('\r\n');
}

// ---------------- LDAP I/O ----------------
function makeClient(opts) {
  const conn = parseConnectionString(opts.connectionString);
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
  return {
    conn,
    client: new Client({
      url: conn.url, timeout: timeoutMs * 4, connectTimeout: timeoutMs,
      tlsOptions: tlsOptionsFor(conn.protocol, opts.rejectUnauthorized)
    })
  };
}

async function withClient(opts, fn) {
  const { conn, client } = makeClient(opts);
  try {
    if (opts.startTls && conn.protocol === 'ldap') await client.startTLS({ rejectUnauthorized: opts.rejectUnauthorized !== false });
    await client.bind(opts.bindDn || '', opts.password || '');
    return await fn(client);
  } finally {
    try { await client.unbind(); } catch { /* ignore */ }
  }
}

async function readRootDse(client) {
  const { searchEntries } = await client.search('', {
    scope: 'base', filter: '(objectClass=*)',
    attributes: ['defaultNamingContext', 'rootDomainNamingContext', 'namingContexts', 'dnsHostName', 'supportedCapabilities', 'vendorName']
  });
  return searchEntries[0] || {};
}

function resolveBase(opts, root) {
  return opts.baseDn || first(root.defaultNamingContext) || first(root.namingContexts) || '';
}

async function resolveContext(client, opts, log) {
  const root = await readRootDse(client);
  const serverType = opts.serverType && opts.serverType !== 'auto' ? opts.serverType : detectTypeFromRootDse(root);
  const baseDn = resolveBase(opts, root);
  log('info', `Server type=${serverType} (${opts.serverType === 'auto' || !opts.serverType ? 'auto-detected' : 'manual'}) baseDn="${baseDn}"`);
  return { serverType, baseDn };
}

function fail(err, log, what) {
  const c = classifyError(err);
  log('error', `${what} FAILED ${c.code}: ${err.message} | hint: ${c.hint}`);
  return { ok: false, error: { ...c, message: err.message } };
}

async function listGroups(opts, log = noop) {
  try {
    return await withClient(opts, async (client) => {
      const { serverType, baseDn } = await resolveContext(client, opts, log);
      const { searchEntries } = await client.search(baseDn, {
        scope: 'sub', filter: serverType === 'ad' ? AD_GROUP : LDAP_GROUP, attributes: ['cn'], paged: { pageSize: 500 }
      });
      const groups = searchEntries.map((e) => ({ dn: e.dn, cn: first(e.cn) || e.dn })).sort((a, b) => a.cn.localeCompare(b.cn));
      log('info', `Found ${groups.length} groups`);
      return { ok: true, serverType, baseDn, groups };
    });
  } catch (err) { return fail(err, log, 'List groups'); }
}

async function runReport(opts, log = noop) {
  try {
    return await withClient(opts, async (client) => {
      const { serverType, baseDn } = await resolveContext(client, opts, log);
      const filter = buildUserFilter({ ...opts, serverType });
      const attrs = ['cn', 'displayName', 'mail', 'sAMAccountName', 'uid', 'memberOf', opts.attribute];
      log('info', `Report filter=${filter} base="${baseDn}" group="${opts.groupDn || '(all)'}"`);
      let { searchEntries } = await client.search(baseDn, { scope: 'sub', filter, attributes: attrs, paged: { pageSize: 500 } });

      let groupsByDn = null;
      if (serverType !== 'ad') {
        // OpenLDAP: membership lives on the group entries.
        const groupFilter = opts.groupDn ? '(objectClass=*)' : LDAP_GROUP;
        const g = await client.search(opts.groupDn || baseDn, {
          scope: opts.groupDn ? 'base' : 'sub', filter: groupFilter,
          attributes: ['cn', 'member', 'uniqueMember', 'memberUid'], paged: { pageSize: 500 }
        });
        if (opts.groupDn) {
          searchEntries = filterByMembers(searchEntries, groupMembers(g.searchEntries[0] || {}));
        } else {
          groupsByDn = new Map();
          for (const grp of g.searchEntries) {
            const m = groupMembers(grp);
            for (const e of filterByMembers(searchEntries, m)) {
              const k = normDn(e.dn);
              groupsByDn.set(k, [...(groupsByDn.get(k) || []), `cn=${first(grp.cn)}`]);
            }
          }
        }
      }
      const rows = searchEntries.map((e) => toRow(e, opts.attribute, groupsByDn));
      log('info', `Report returned ${rows.length} users`);
      return { ok: true, serverType, baseDn, filter, rows };
    });
  } catch (err) { return fail(err, log, 'Report'); }
}

module.exports = {
  detectTypeFromRootDse, attributeCondition, buildUserFilter, groupMembers, filterByMembers,
  toRow, toCsv, listGroups, runReport
};
