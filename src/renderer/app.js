const $ = (id) => document.getElementById(id);

document.getElementById('app').innerHTML = `
<nav class="tabs"><button class="tab active" data-tab="connect">Connection</button><button class="tab" data-tab="logs">Logs</button></nav>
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
  <p><button id="test">Validate connection</button></p>
  <div id="result"></div>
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
      password: $('password').value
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
  $('tab-logs').hidden = b.dataset.tab !== 'logs';
  if (b.dataset.tab === 'logs') loadLogs();
}));
$('logRefresh').addEventListener('click', loadLogs);
$('logOpen').addEventListener('click', () => window.api.invoke('logs:openFolder'));
$('logExport').addEventListener('click', () => window.api.invoke('logs:export'));
$('logClear').addEventListener('click', async () => { await window.api.invoke('logs:clear'); loadLogs(); });
