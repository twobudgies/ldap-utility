const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024; // rotate at 2 MB, keep one backup

function createLogger(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'ldap-utility.log');

  function rotate() {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) {
        fs.renameSync(file, file + '.1');
      }
    } catch { /* ignore */ }
  }

  function log(level, message) {
    rotate();
    const line = `${new Date().toISOString()} [${String(level).toUpperCase()}] ${message}\n`;
    try { fs.appendFileSync(file, line); } catch { /* ignore */ }
  }

  function read(maxLines = 1000) {
    try {
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      return lines.slice(-maxLines).join('\n');
    } catch {
      return '';
    }
  }

  function clear() {
    try { fs.writeFileSync(file, ''); } catch { /* ignore */ }
  }

  return { log, read, clear, file, dir };
}

module.exports = { createLogger };
