const fs = require('fs');
const path = require('path');

/** Saved connection profiles. Passwords are intentionally NOT stored. */
function createProfileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'profiles.json');
  const load = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
  };
  const strip = (p) => { const { password, userPassword, ...rest } = p || {}; return rest; };
  return {
    list: () => load(),
    save(name, profile) {
      if (!name || !String(name).trim()) throw new Error('Profile name is required');
      const all = load();
      all[String(name).trim()] = strip(profile);
      fs.writeFileSync(file, JSON.stringify(all, null, 2));
      return all;
    },
    remove(name) {
      const all = load();
      delete all[name];
      fs.writeFileSync(file, JSON.stringify(all, null, 2));
      return all;
    }
  };
}
module.exports = { createProfileStore };
