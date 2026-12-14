const $ = (id) => document.getElementById(id);

document.getElementById('app').innerHTML = `
<nav class="tabs"><button class="tab active" data-tab="connect">Connection</button><button class="tab" data-tab="tools">Search &amp; Auth</button><button class="tab" data-tab="logs">Logs</button></nav>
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
  <p><button id="test">Validate connection</button></p>
  <div id="result"></div>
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
