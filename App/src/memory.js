// Kujtesa e AAA: gjen shenimet me te lidhura ne vault per nje pyetje (pa internet, pa tokena).
const fs = require('fs');
const path = require('path');

const STOP = new Set(('dhe ose por nga per mbi nje kjo keto ato ajo ishte eshte jane kam ke ka kemi keni kane tani sot dje une ti ai ne ju ata qe cfare çfarë si kur ku pse mund duhet me pa te ne në të një për është janë më the and for with this that from how what').split(' '));

function words(s) {
  return [...new Set(String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]{4,}/g) || [])].filter((w) => !STOP.has(w));
}

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (e.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

// Kthen deri ne `max` copeza nga shenimet me te pershtatshme.
function recall(root, query, max = 4, budget = 2400) {
  const q = words(query);
  if (!q.length) return [];
  const scored = [];
  for (const abs of walk(root, [])) {
    let txt;
    try { txt = fs.readFileSync(abs, 'utf8'); } catch (_) { continue; }
    const norm = (path.basename(abs) + '\n' + txt).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    let score = 0;
    for (const w of q) { const n = norm.split(w).length - 1; if (n) score += 1 + Math.min(n, 5) * 0.2; }
    if (score) scored.push({ abs, txt, score: score + (abs.includes(path.sep + 'Pyetje' + path.sep) ? 0.5 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  const res = [];
  let used = 0;
  for (const s of scored.slice(0, max)) {
    const body = s.txt.replace(/^---[\s\S]*?---\s*/, '').replace(/<!--.*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim();
    const take = body.slice(0, Math.min(700, budget - used));
    if (take.length < 80) break;
    used += take.length;
    res.push({ name: path.basename(s.abs, '.md'), text: take });
  }
  return res;
}

module.exports = { recall };
