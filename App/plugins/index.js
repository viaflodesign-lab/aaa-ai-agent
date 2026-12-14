// Ngarkon "trurët" e AAA nga ky folder. Çdo skedar .js këtu = një plugin.
// Për të shtuar një tru të ri: kopjo local.js, ndrysho id/name/ask, rinis AAA.
//
// Forma e një plugin-i:
//   module.exports = {
//     id: 'emri', name: 'Emri në panel',
//     async ask({ cfg, system, prompt, images, state }) -> { ok, text }
//       images = rrugë absolute të fotove (zona, ekrani)
//       state  = objekt që ruan bisedën për këtë tru (fshihet te "E re")
//   };
const fs = require('fs');
const path = require('path');

function loadBrains() {
  const brains = new Map();
  for (const f of fs.readdirSync(__dirname)) {
    if (!f.endsWith('.js') || f === 'index.js') continue;
    try {
      const p = require(path.join(__dirname, f));
      if (p && p.id && typeof p.ask === 'function') brains.set(p.id, p);
    } catch (e) { console.error('Plugin-i nuk u ngarkua:', f, e.message); }
  }
  return brains;
}

module.exports = { loadBrains };
