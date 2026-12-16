const $ = (id) => document.getElementById(id);

document.getElementById('app').innerHTML = `
<nav class="tabs"><button class="tab active" data-tab="connect">Connection</button><button class="tab" data-tab="report">Attribute Report</button><button class="tab" data-tab="tools">Search &amp; Auth</button><button class="tab" data-tab="logs">Logs</button></nav>
<div id="tab-connect">
<section class="card">
  <h2>Connection</h2>
  <label for="conn">Connection string (e.g. ldap://dc.example.com:389 or ldaps://dc.example.com:636)</label>
  <input type="text" id="conn" placeholder="ldaps://dc.example.com:636">
  <div class="row">
    <div><label for="bindDn">Bind DN / user (optional, blank = anonymous)</label>
      <input type="text" id="bindDn" placeholder="cn=admin,dc=example,dc=com"></div>
    <div><label for="password">Password</label>
      <input type="password" id="password"></div>
  </div>
  <div class="row">
    <div><label for="timeout">Timeout (seconds)</label><input type="number" id="timeout" value="8" min="1"></div>
    <div><label>TLS options</label>
      <label><input type="checkbox" id="insecure"> Ignore certificate errors (testing only)</label>
      <label><input type="checkbox" id="starttls"> Use STARTTLS (ldap:// only)</label></div>
  </div>
  <p><button id="test">Validate connection</button><button id="certView" class="secondary">View certificate</button></p>
  <div id="result"></div>
  <div id="certResult"></div>
</section>
</div>
<div id="tab-report" hidden>
<section class="card">
  <h2>Users by attribute</h2>
  <p class="muted">Uses the connection and bind details from the Connection tab. Find users who are missing an attribute, or have / do not have a specific value.</p>
  <div class="row">
    <div><label>Server type</label><select id="rType"><option value="auto">Auto-detect</option><option value="ad">Active Directory</option><option value="openldap">OpenLDAP</option></select></div>
    <div><label>Base DN (blank = auto)</label><input type="text" id="rBase" placeholder="dc=example,dc=com"></div>
  </div>
  <div class="row">
    <div><label>Scope</label><select id="rScope"><option value="">All users in directory</option><option value="group">Members of a group</option></select></div>
    <div id="rGroupBox" hidden><label>Group (type DN or load list)</label>
      <input type="text" id="rGroup" list="groupList" placeholder="CN=Staff,OU=Groups,DC=example,DC=com"><datalist id="groupList"></datalist></div>
  </div>
  <p id="rGroupOpts" hidden><button id="rLoadGroups" class="secondary">Load groups</button>
    <label class="inline"><input type="checkbox" id="rNested" checked> Include nested groups (Active Directory)</label></p>
  <div class="row">
    <div><label>Attribute</label><input type="text" id="rAttr" value="telephoneNumber" list="attrList">
      <datalist id="attrList"><option>telephoneNumber</option><option>mobile</option><option>mail</option><option>title</option><option>department</option><option>manager</option><option>employeeID</option></datalist></div>
    <div><label>Condition</label><select id="rMode">
      <option value="missing">has no value (missing)</option><option value="present">has a value</option>
      <option value="equals">equals</option><option value="not-equals">does not equal (incl. missing)</option><option value="contains">contains</option></select></div>
  </div>
  <div id="rValueBox" hidden><label>Value</label><input type="text" id="rValue"></div>
  <p><button id="rRun">Run report</button></p>
  <div id="rStatus"></div>
</section>
<section class="card" id="rResults" hidden>
  <div class="row"><input type="text" id="rFilter" placeholder="Filter results (name, login, mail, group...)"><div><button id="rExport" class="secondary">Export CSV</button></div></div>
  <div id="rCount" class="muted"></div>
  <div class="tablewrap"><table id="rTable"><thead><tr><th>Name</th><th>Login</th><th>Mail</th><th>Attribute</th><th>Groups</th></tr></thead><tbody></tbody></table></div>
</section>
</div>
<div id="tab-tools" hidden>
<section class="card">
  <h2>Profiles</h2>
  <div class="row"><select id="profileSel"><option value="">(select saved profile)</option></select>
  <input type="text" id="profileName" placeholder="Profile name"></div>
  <p><button id="profLoad" class="secondary">Load</button><button id="profSave" class="secondary">Save current (no password)</button><button id="profDel" class="secondary">Delete</button></p>
</section>
<section class="card">
  <h2>Search test</h2>
  <div class="row"><div><label>Base DN (blank = RootDSE)</label><input type="text" id="baseDn" placeholder="dc=example,dc=com"></div>
  <div><label>Filter</label><input type="text" id="filter" value="(objectClass=*)"></div></div>
  <div class="row"><div><label>Scope</label><select id="scope"><option>sub</option><option>one</option><option>base</option></select></div>
  <div><label>Max entries</label><input type="number" id="sizeLimit" value="10" min="1"></div></div>
  <p><button id="search">Run search</button></p><div id="searchResult"></div>
</section>
<section class="card">
  <h2>User authentication test</h2>
  <p class="muted">Uses the connection + bind above to look up the user under Base DN, then binds as that user.</p>
  <div class="row"><div><label>User attribute</label><input type="text" id="userAttr" value="uid" placeholder="uid / sAMAccountName / mail"></div>
  <div><label>Username</label><input type="text" id="username"></div></div>
  <label>User password</label><input type="password" id="userPassword">
  <p><button id="userAuth">Test user login</button></p><div id="authResult"></div>
</section>
</div>
<div id="tab-logs" hidden>
<section class="card">
  <h2>Logs</h2>
  <p><button id="logRefresh" class="secondary">Refresh</button><button id="logOpen" class="secondary">Open log folder</button><button id="logExport" class="secondary">Export…</button><button id="logClear" class="secondary">Clear</button></p>
  <div id="logPath" class="muted"></div>
  <pre id="logText"></pre>
</section>
</div>`;

function tlsOpts() {
  return {
    timeoutMs: Number($('timeout').value || 8) * 1000,
    rejectUnauthorized: !$('insecure').checked,
    startTls: $('starttls').checked
  };
}
function base() {
  return { connectionString: $('conn').value, bindDn: $('bindDn').value, password: $('password').value, ...tlsOpts() };
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderResult(res) {
  const lines = res.steps.map((s) =>
    `${s.ok ? '✔' : '✘'} ${s.name} (${s.ms}ms)\n    ${s.detail}` + (s.hint ? `\n    Hint: ${s.hint}` : '')).join('\n');
  $('result').innerHTML = `<div class="result ${res.ok ? 'ok' : 'err'}"><strong>${res.ok ? 'Connection successful' : 'Connection failed'}</strong>\n${esc(lines)}</div>`;
}

$('test').addEventListener('click', async () => {
  const btn = $('test');
  btn.disabled = true;
  $('result').innerHTML = '<div class="result">Testing…</div>';
  try {
    renderResult(await window.api.invoke('ldap:test', {
      connectionString: $('conn').value,
      bindDn: $('bindDn').value,
      password: $('password').value,
      ...tlsOpts()
    }));
  } catch (e) {
    $('result').innerHTML = `<div class="result err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
});

// ---- Certificate viewer ----
$('certView').addEventListener('click', async () => {
  $('certView').disabled = true;
  $('certResult').innerHTML = '<div class="result">Reading certificate…</div>';
  const r = await window.api.invoke('cert:inspect', base());
  $('certView').disabled = false;
  if (!r.ok) { $('certResult').innerHTML = `<div class="result err">${esc(r.error.code)}: ${esc(r.error.message)}</div>`; return; }
  const head = `${r.trusted ? 'Certificate is trusted by this app' : 'Certificate is NOT trusted by this app: ' + r.trustError}\n${r.tlsVersion}, ${r.cipher}`;
  $('certResult').innerHTML = `<div class="result ${r.trusted ? 'ok' : 'err'}">${esc(head)}</div>` + r.chain.map((c, i) => {
    const expiry = c.daysLeft < 0 ? 'EXPIRED' : `${c.daysLeft} days left`;
    const text = `Subject: ${c.subject}\nIssuer: ${c.issuer}${c.selfSigned ? ' (self-signed)' : ''}\nNames: ${c.altNames || '(none)'}\n` +
      `Valid: ${c.validFrom} to ${c.validTo} (${expiry})\nSHA-256: ${c.fingerprint256}`;
    return `<div class="cert"><strong>${i === 0 ? 'Server certificate' : 'Issuer ' + i}</strong>\n${esc(text)}\n<button class="secondary" data-cert="${i}">Save…</button></div>`;
  }).join('');
  $('certResult').querySelectorAll('[data-cert]').forEach((b) =>
    b.addEventListener('click', () => window.api.invoke('cert:save', r.chain[Number(b.dataset.cert)].pem)));
});

// ---- Tabs & logs ----
async function loadLogs() {
  const { text, file } = await window.api.invoke('logs:read');
  $('logText').textContent = text || '(log is empty)';
  $('logPath').textContent = file;
  $('logText').scrollTop = $('logText').scrollHeight;
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
  $('tab-connect').hidden = b.dataset.tab !== 'connect';
  $('tab-tools').hidden = b.dataset.tab !== 'tools';
  $('tab-report').hidden = b.dataset.tab !== 'report';
  $('tab-logs').hidden = b.dataset.tab !== 'logs';
  if (b.dataset.tab === 'logs') loadLogs();
}));
$('logRefresh').addEventListener('click', loadLogs);
$('logOpen').addEventListener('click', () => window.api.invoke('logs:openFolder'));
$('logExport').addEventListener('click', () => window.api.invoke('logs:export'));
$('logClear').addEventListener('click', async () => { await window.api.invoke('logs:clear'); loadLogs(); });

// ---- Search ----
$('search').addEventListener('click', async () => {
  $('searchResult').innerHTML = '<div class="result">Searching…</div>';
  const r = await window.api.invoke('ldap:search', {
    ...base(), baseDn: $('baseDn').value, filter: $('filter').value,
    scope: $('scope').value, sizeLimit: Number($('sizeLimit').value)
  });
  $('searchResult').innerHTML = r.ok
    ? `<div class="result ok">${r.entries.length} entr${r.entries.length === 1 ? 'y' : 'ies'} returned</div><pre>${esc(JSON.stringify(r.entries, null, 2))}</pre>`
    : `<div class="result err">${esc(r.error.code)}: ${esc(r.error.message)}\nHint: ${esc(r.error.hint)}</div>`;
});

// ---- User auth ----
$('userAuth').addEventListener('click', async () => {
  $('authResult').innerHTML = '<div class="result">Testing…</div>';
  const r = await window.api.invoke('ldap:userAuth', {
    ...base(), baseDn: $('baseDn').value, userAttribute: $('userAttr').value,
    username: $('username').value, userPassword: $('userPassword').value
  });
  let txt;
  if (r.error) txt = `Lookup failed - ${r.error.code}: ${r.error.message}\nHint: ${r.error.hint}`;
  else txt = `${r.ok ? 'User authenticated' : 'User bind failed'}\nDN: ${r.userDn}\n` +
    r.steps.map((s) => `${s.ok ? '✔' : '✘'} ${s.name}: ${s.detail}${s.hint ? '\nHint: ' + s.hint : ''}`).join('\n');
  $('authResult').innerHTML = `<div class="result ${r.ok ? 'ok' : 'err'}">${esc(txt)}</div>`;
});

// ---- Profiles ----
const FIELDS = { conn: 'connectionString', bindDn: 'bindDn', baseDn: 'baseDn', filter: 'filter', userAttr: 'userAttribute' };
async function refreshProfiles(all) {
  all = all || await window.api.invoke('profiles:list');
  $('profileSel').innerHTML = '<option value="">(select saved profile)</option>' +
    Object.keys(all).map((n) => `<option>${esc(n)}</option>`).join('');
  return all;
}
$('profSave').addEventListener('click', async () => {
  const name = $('profileName').value || $('profileSel').value;
  const profile = { timeoutSec: $('timeout').value, insecure: $('insecure').checked, starttls: $('starttls').checked };
  for (const [id, key] of Object.entries(FIELDS)) profile[key] = $(id).value;
  try { await refreshProfiles(await window.api.invoke('profiles:save', { name, profile })); } catch (e) { alert(e.message); }
});
$('profLoad').addEventListener('click', async () => {
  const p = (await window.api.invoke('profiles:list'))[$('profileSel').value];
  if (!p) return;
  for (const [id, key] of Object.entries(FIELDS)) $(id).value = p[key] || '';
  $('timeout').value = p.timeoutSec || 8; $('insecure').checked = !!p.insecure; $('starttls').checked = !!p.starttls;
  $('profileName').value = $('profileSel').value;
});
$('profDel').addEventListener('click', async () => {
  if ($('profileSel').value) await refreshProfiles(await window.api.invoke('profiles:remove', $('profileSel').value));
});
refreshProfiles();

// ---- Attribute report ----
let reportRows = [];
const syncReportUi = () => {
  const g = $('rScope').value === 'group';
  $('rGroupBox').hidden = !g; $('rGroupOpts').hidden = !g;
  $('rValueBox').hidden = !['equals', 'not-equals', 'contains'].includes($('rMode').value);
};
$('rScope').addEventListener('change', syncReportUi);
$('rMode').addEventListener('change', syncReportUi);
const reportBase = () => ({ ...base(), serverType: $('rType').value, baseDn: $('rBase').value });

$('rLoadGroups').addEventListener('click', async () => {
  $('rStatus').innerHTML = '<div class="result">Loading groups…</div>';
  const r = await window.api.invoke('report:groups', reportBase());
  if (!r.ok) { $('rStatus').innerHTML = `<div class="result err">${esc(r.error.code)}: ${esc(r.error.message)}\nHint: ${esc(r.error.hint)}</div>`; return; }
  $('groupList').innerHTML = r.groups.map((g) => `<option value="${esc(g.dn)}">${esc(g.cn)}</option>`).join('');
  $('rStatus').innerHTML = `<div class="result ok">${r.groups.length} groups loaded (${esc(r.serverType)}). Start typing in the Group box to pick one.</div>`;
});

function renderReportRows() {
  const q = $('rFilter').value.trim().toLowerCase();
  const rows = q ? reportRows.filter((r) => [r.name, r.login, r.mail, r.attribute, r.groups].join(' ').toLowerCase().includes(q)) : reportRows;
  $('rCount').textContent = `${rows.length} of ${reportRows.length} users shown`;
  const tb = $('rTable').querySelector('tbody');
  tb.innerHTML = rows.slice(0, 2000).map((r) =>
    `<tr title="${esc(r.dn)}"><td>${esc(r.name)}</td><td>${esc(r.login)}</td><td>${esc(r.mail)}</td><td>${esc(r.attribute)}</td><td>${esc(r.groups)}</td></tr>`).join('');
  if (rows.length > 2000) $('rCount').textContent += ' (first 2000 displayed; export CSV for all)';
}
$('rFilter').addEventListener('input', renderReportRows);

$('rRun').addEventListener('click', async () => {
  $('rRun').disabled = true;
  $('rStatus').innerHTML = '<div class="result">Running report… large directories can take a while.</div>';
  const r = await window.api.invoke('report:run', {
    ...reportBase(), attribute: $('rAttr').value.trim(), mode: $('rMode').value, value: $('rValue').value,
    groupDn: $('rScope').value === 'group' ? $('rGroup').value.trim() : '', nested: $('rNested').checked
  });
  $('rRun').disabled = false;
  if (!r.ok) {
    $('rResults').hidden = true;
    $('rStatus').innerHTML = `<div class="result err">${esc(r.error ? r.error.code + ': ' + r.error.message + '\nHint: ' + r.error.hint : 'Failed')}</div>`;
    return;
  }
  reportRows = r.rows;
  $('rStatus').innerHTML = `<div class="result ok">${r.rows.length} users found (${esc(r.serverType)}, base ${esc(r.baseDn)})\nFilter: ${esc(r.filter)}</div>`;
  $('rResults').hidden = false; $('rFilter').value = '';
  renderReportRows();
});
$('rExport').addEventListener('click', () => window.api.invoke('report:exportCsv', reportRows));
syncReportUi();
