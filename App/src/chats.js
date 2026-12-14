// Bisedat: nje skedar JSON per bisede te .aaa/biseda, qe te hapen dhe te vazhdohen me vone.
const fs = require('fs');
const path = require('path');
const { dateKey, hm, fileUrl } = require('./vault');

const blank = () => ({ id: null, chat: [], brainState: {} });
const titleOf = (chat) => { const m = chat.find((x) => x.role === 'user'); return m ? m.text.replace(/\s+/g, ' ').trim().slice(0, 70) : ''; };

class Chats {
  constructor(vault) { this.vault = vault; this.dir = path.join(vault.meta, 'biseda'); this.index = new Map(); }
  file(id) { return path.join(this.dir, id + '.json'); }

  load() {
    const first = !fs.existsSync(this.dir);
    fs.mkdirSync(this.dir, { recursive: true });
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try { this._note(JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8'))); } catch (e) { console.error(f, e.message); }
    }
    if (first) { try { this._importOld(); } catch (e) { console.error(e); } }
  }
  _note(c) { this.index.set(c.id, { id: c.id, title: c.title, updated: c.updated, count: c.chat.filter((m) => m.role === 'user').length }); }

  // Ruhet vetem kur ka te pakten nje pyetje te perdoruesit.
  save(c, when = Date.now()) {
    if (!c.chat.some((m) => m.role === 'user')) return;
    if (!c.id) { c.start = when; c.id = String(when); while (this.index.has(c.id)) c.id += 'b'; }
    c.title = titleOf(c.chat); c.updated = when;
    const tmp = this.file(c.id) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(c), 'utf8'); fs.renameSync(tmp, this.file(c.id));
    this._note(c);
  }
  open(id) { return this.index.has(id) ? JSON.parse(fs.readFileSync(this.file(id), 'utf8')) : null; }
  // Me te rejat te parat; day = vetem nje dite.
  list(day) {
    return [...this.index.values()].sort((a, b) => b.updated - a.updated)
      .map((c) => { const d = new Date(c.updated); return { ...c, day: dateKey(d), time: hm(d) }; })
      .filter((c) => !day || c.day === day).slice(0, 300);
  }

  // Heren e pare: pyetjet e vjetra behen biseda (pyetjet me me pak se 10 min larg bashkohen).
  _importOld() {
    const dir = path.join(this.vault.meta, 'pyetje');
    if (!fs.existsSync(dir)) return;
    let c = null;
    const flush = () => { if (c) this.save(c, c.last); c = null; };
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
      const day = new Date(f.slice(0, 10) + 'T12:00:00');
      for (const q of this.vault.questions(day)) {
        const note = this.vault.p('Pyetje', this.vault.monthDir(day), q.note + '.md');
        if (!fs.existsSync(note)) continue;
        const m = fs.readFileSync(note, 'utf8').replace(/\r/g, '').match(/\n## Pyetja\n([\s\S]*?)\n## Përgjigjja\n([\s\S]*)$/);
        if (!m) continue;
        const pic = m[1].match(/!\[\[(.+?)\]\]/);
        const text = m[1].replace(/!\[\[.+?\]\]/g, '').trim();
        const answer = m[2].replace(/\n---\nEkrani i plotë: \[\[.+?\]\]\s*$/, '').trim();
        if (c && q.ts - c.last > 600000) flush();
        c = c || { ...blank(), brainState: { local: { history: [] } } };
        c.last = q.ts;
        c.chat.push({ role: 'user', text, time: q.time, img: pic ? fileUrl(this.vault.p('Media', this.vault.monthDir(day), pic[1])) : null }, { role: 'aaa', text: answer, time: q.time, notePath: note });
        c.brainState.local.history.push({ role: 'user', content: text }, { role: 'assistant', content: answer });
      }
    }
    flush();
  }
}

module.exports = { Chats, blank };
