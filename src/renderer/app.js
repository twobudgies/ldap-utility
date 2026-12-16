const $ = (id) => document.getElementById(id);

document.getElementById('app').innerHTML = `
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
</section>`;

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
