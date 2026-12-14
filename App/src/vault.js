// Shkruan gjithcka ne vault-in Obsidian, me foldera te rregullt sipas dates dhe emrave.
const fs = require('fs');
const path = require('path');

const MUAJT = ['Janar', 'Shkurt', 'Mars', 'Prill', 'Maj', 'Qershor', 'Korrik', 'Gusht', 'Shtator', 'Tetor', 'Nëntor', 'Dhjetor'];
const DITET = ['e Diel', 'e Hënë', 'e Martë', 'e Mërkurë', 'e Enjte', 'e Premte', 'e Shtunë'];
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const START = '<!-- AAA:fillim (kjo pjesë mbushet vetë nga AAA) -->';
const END = '<!-- AAA:fund -->';

function dur(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${pad(m)}m`;
  return `${Math.max(m, 1)}m`;
}
function safeName(s) {
  return String(s).replace(/[\\/:*?"<>|#^\[\]{}]/g, '').replace(/\./g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'pa-emer';
}
function docNoteName(doc) {
  const m = doc.match(/^(.*)\.(\w+)$/);
  return m ? `${safeName(m[1])} (${m[2].toLowerCase()})` : safeName(doc);
}
function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }
function readJsonl(f) {
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
}
function fileUrl(p) { return 'file:///' + encodeURI(p.replace(/\\/g, '/')); }

// Shkruan pjesen automatike pa prekur "Shenimet e mia" te perdoruesit.
function writeAuto(file, head, auto, tail) {
  mkdir(path.dirname(file));
  const block = `${START}\n${auto}\n${END}`;
  if (fs.existsSync(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    const a = cur.indexOf(START), b = cur.indexOf(END);
    if (a >= 0 && b > a) {
      const next = cur.slice(0, a) + block + cur.slice(b + END.length);
      if (next !== cur) fs.writeFileSync(file, next, 'utf8');
      return;
    }
  }
  fs.writeFileSync(file, `${head}\n${block}\n\n${tail}\n`, 'utf8');
}

class Vault {
  constructor(root) {
    this.root = root;
    this.meta = path.join(root, '.aaa');
    this.dirty = { docs: new Set(), folders: new Set() };
  }
  p(...a) { return path.join(this.root, ...a); }
  monthDir(d) { return path.join(String(d.getFullYear()), `${pad(d.getMonth() + 1)} ${MUAJT[d.getMonth()]}`); }

  ensure() {
    for (const d of ['Ditari', 'Pyetje', 'Regjistrime', 'Skedarët', 'Folderat', 'Media', 'Shënime', '.aaa/aktiviteti', '.aaa/pyetje', '.obsidian']) mkdir(this.p(d));
    const appJson = this.p('.obsidian', 'app.json');
    if (!fs.existsSync(appJson)) {
      fs.writeFileSync(appJson, JSON.stringify({
        attachmentFolderPath: 'Media', alwaysUpdateLinks: true, newFileLocation: 'folder',
        newFileFolderPath: 'Shënime', showUnsupportedFiles: false, readableLineLength: true
      }, null, 2));
    }
  }

  // ---------- aktiviteti ----------
  appendSegment(seg) {
    const d = new Date(seg.start);
    const f = path.join(this.meta, 'aktiviteti', dateKey(d) + '.jsonl');
    mkdir(path.dirname(f));
    const rec = { start: seg.start, end: seg.end, secs: seg.secs, app: seg.app, proc: seg.proc, kind: seg.kind, title: seg.title, doc: seg.doc, folder: seg.folder, folderPath: seg.folderPath };
    fs.appendFileSync(f, JSON.stringify(rec) + '\n', 'utf8');
    this.updateIndex(rec);
  }
  segments(d, live) {
    const segs = readJsonl(path.join(this.meta, 'aktiviteti', dateKey(d) + '.jsonl'));
    if (live && dateKey(new Date(live.start)) === dateKey(d)) segs.push(live);
    return segs;
  }
  questions(d) { return readJsonl(path.join(this.meta, 'pyetje', dateKey(d) + '.jsonl')); }

  recordings(d) { return readJsonl(path.join(this.meta, 'regjistrime', dateKey(d) + '.jsonl')); }

  aggregate(segs) {
    const apps = {}, docs = {}, folders = {}, web = {};
    let total = 0;
    for (const s of segs) {
      total += s.secs;
      apps[s.app] = (apps[s.app] || 0) + s.secs;
      if (s.doc) { const k = docNoteName(s.doc); docs[k] = docs[k] || { name: s.doc, note: k, app: s.app, secs: 0 }; docs[k].secs += s.secs; }
      if (s.folder) { const k = safeName(s.folder); folders[k] = folders[k] || { name: s.folder, note: k, path: s.folderPath, secs: 0 }; folders[k].secs += s.secs; }
      if (s.kind === 'web' && s.title) {
        const t = s.title.replace(/\s+[-–—]\s+(Google Chrome|Microsoft​? Edge|Mozilla Firefox|Brave)$/i, '').slice(0, 90);
        web[t] = (web[t] || 0) + s.secs;
      }
    }
    const sort = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
    // rrjedha e dites: bashko segmentet e njejta qe vijne njera pas tjetres
    const blocks = [];
    for (const s of [...segs].sort((a, b) => a.start - b.start)) {
      const label = s.app + (s.doc ? ' · ' + s.doc : s.folder ? ' · ' + s.folder : s.kind === 'web' ? ' · ' + (s.title || '').slice(0, 50) : '');
      const last = blocks[blocks.length - 1];
      if (last && last.label === label && s.start - last.end < 180000) { last.end = s.end; last.secs += s.secs; }
      else blocks.push({ label, start: s.start, end: s.end, secs: s.secs });
    }
    return {
      total,
      apps: sort(apps).map(([name, secs]) => ({ name, secs })),
      docs: Object.values(docs).sort((a, b) => b.secs - a.secs),
      folders: Object.values(folders).sort((a, b) => b.secs - a.secs),
      web: sort(web).map(([name, secs]) => ({ name, secs })),
      timeline: blocks.filter((b) => b.secs >= 120)
    };
  }

  dailyPath(d) { return this.p('Ditari', this.monthDir(d), dateKey(d) + '.md'); }

  renderDaily(d, live) {
    const a = this.aggregate(this.segments(d, live));
    const qs = this.questions(d);
    const rs = this.recordings(d);
    if (!a.total && !qs.length && !rs.length) return;
    const key = dateKey(d);
    const L = [];
    L.push(`**Koha aktive:** ${dur(a.total)} · **Pyetje:** ${qs.length} · _përditësuar ${hm(new Date())}_`, '');
    if (qs.length) {
      L.push('## 💬 Pyetjet');
      for (const q of qs) L.push(`- ${q.time} · [[${q.note}|${q.title}]]`);
      L.push('');
    }
    if (rs.length) {
      L.push('## 🎬 Regjistrimet');
      for (const r of rs) L.push(`- ${r.time} · [[${r.note}|${r.title}]] · ${r.len}`);
      L.push('');
    }
    if (a.apps.length) {
      L.push('## 🖥️ Programet', '| Programi | Koha |', '|---|---|');
      for (const x of a.apps.slice(0, 12)) L.push(`| ${x.name} | ${dur(x.secs)} |`);
      L.push('');
    }
    const docs = a.docs.filter((x) => x.secs >= 60);
    if (docs.length) {
      L.push('## 📄 Skedarët');
      for (const x of docs.slice(0, 30)) L.push(`- [[${x.note}]] · ${dur(x.secs)} · ${x.app}`);
      L.push('');
    }
    const folders = a.folders.filter((x) => x.secs >= 30);
    if (folders.length) {
      L.push('## 📁 Folderat');
      for (const x of folders.slice(0, 30)) L.push(`- [[${x.note}]] · ${dur(x.secs)}`);
      L.push('');
    }
    const web = a.web.filter((x) => x.secs >= 60);
    if (web.length) {
      L.push('## 🌐 Në web');
      for (const x of web.slice(0, 12)) L.push(`- ${x.name.replace(/[\[\]|]/g, '')} · ${dur(x.secs)}`);
      L.push('');
    }
    if (a.timeline.length) {
      L.push('## 🕒 Rrjedha e ditës');
      for (const b of a.timeline.slice(-80)) L.push(`- ${hm(new Date(b.start))}–${hm(new Date(b.end))} · ${b.label.replace(/[\[\]|]/g, '')} (${dur(b.secs)})`);
    }
    const head = `---\ndata: ${key}\ndita: ${DITET[d.getDay()]}\ntags: [ditari]\n---\n# ${DITET[d.getDay()]}, ${d.getDate()} ${MUAJT[d.getMonth()]} ${d.getFullYear()}\n`;
    writeAuto(this.dailyPath(d), head, L.join('\n'), '## ✍️ Shënimet e mia\n_Shkruaj këtu çfarë të duash. AAA nuk e prek këtë pjesë._\n');
  }

  // ---------- skedaret & folderat (nje shenim per secilin) ----------
  indexPath() { return path.join(this.meta, 'index.json'); }
  loadIndex() {
    if (!this._index) {
      try { this._index = JSON.parse(fs.readFileSync(this.indexPath(), 'utf8')); } catch (_) { this._index = { docs: {}, folders: {} }; }
    }
    return this._index;
  }
  updateIndex(s) {
    const idx = this.loadIndex();
    const key = dateKey(new Date(s.start));
    if (s.doc) {
      const k = docNoteName(s.doc);
      const e = (idx.docs[k] = idx.docs[k] || { name: s.doc, app: s.app, path: null, days: {} });
      if (s.folderPath) e.path = s.folderPath;
      e.days[key] = (e.days[key] || 0) + s.secs;
      this.dirty.docs.add(k);
    }
    if (s.folder) {
      const k = safeName(s.folder);
      const e = (idx.folders[k] = idx.folders[k] || { name: s.folder, path: null, days: {} });
      if (s.folderPath) e.path = s.folderPath;
      e.days[key] = (e.days[key] || 0) + s.secs;
      this.dirty.folders.add(k);
    }
    fs.writeFileSync(this.indexPath(), JSON.stringify(idx), 'utf8');
  }
  renderEntities() {
    const idx = this.loadIndex();
    const dayLines = (days) => Object.entries(days).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, s]) => `- [[${k}]] · ${dur(s)}`);
    const total = (days) => Object.values(days).reduce((a, b) => a + b, 0);
    for (const k of this.dirty.docs) {
      const e = idx.docs[k]; if (!e || total(e.days) < 60) continue;
      const head = `---\ntags: [skedar]\nprogrami: ${e.app}\n---\n# ${e.name}\n`;
      const auto = [`**Programi:** ${e.app}`, e.path ? `**Folderi:** [${e.path}](${fileUrl(e.path)})` : '', `**Koha gjithsej:** ${dur(total(e.days))}`, '', '## Ditët kur ke punuar', ...dayLines(e.days)].filter((x) => x !== '').join('\n');
      writeAuto(this.p('Skedarët', k + '.md'), head, auto, '## ✍️ Shënimet e mia\n');
    }
    for (const k of this.dirty.folders) {
      const e = idx.folders[k]; if (!e || total(e.days) < 30) continue;
      const head = `---\ntags: [folder]\n---\n# ${e.name}\n`;
      const auto = [e.path ? `**Rruga:** [${e.path}](${fileUrl(e.path)})` : '', `**Koha gjithsej:** ${dur(total(e.days))}`, '', '## Ditët kur ke punuar', ...dayLines(e.days)].filter((x) => x !== '').join('\n');
      writeAuto(this.p('Folderat', k + '.md'), head, auto, '## ✍️ Shënimet e mia\n');
    }
    this.dirty.docs.clear(); this.dirty.folders.clear();
  }

  // ---------- pyetjet ----------
  saveImage(date, kind, data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data).split(',')[1], 'base64');
    const ext = kind === 'zona' ? 'png' : 'jpg';
    const name = `${dateKey(date)}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}_${kind}.${ext}`;
    const dir = this.p('Media', String(date.getFullYear()), `${pad(date.getMonth() + 1)} ${MUAJT[date.getMonth()]}`);
    mkdir(dir);
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, buf);
    return { abs, name };
  }
  saveQuestion({ date, question, answer, crop, full, ctx }) {
    const key = dateKey(date);
    const title = question.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Pyetje';
    const note = `${key} ${pad(date.getHours())}${pad(date.getMinutes())} - ${safeName(title)}`;
    const dir = this.p('Pyetje', this.monthDir(date));
    mkdir(dir);
    const abs = path.join(dir, note + '.md');
    const fm = ['---', `data: ${key} ${hm(date)}`];
    if (ctx) { fm.push(`programi: ${ctx.appName}`); if (ctx.doc) fm.push(`skedari: "${ctx.doc.replace(/"/g, '')}"`); }
    fm.push('tags: [pyetje]', '---');
    const body = [fm.join('\n'), `# ${title}`, '', `**Dita:** [[${key}]] · **Ora:** ${hm(date)}${ctx ? ` · **Programi:** ${ctx.appName}` : ''}${ctx && ctx.doc ? ` · **Skedari:** [[${docNoteName(ctx.doc)}]]` : ''}`, ''];
    body.push('## Pyetja', question, '');
    if (crop) body.push(`![[${crop.name}]]`, '');
    body.push('## Përgjigjja', answer, '');
    if (full) body.push('---', `Ekrani i plotë: [[${full.name}]]`);
    fs.writeFileSync(abs, body.join('\n') + '\n', 'utf8');
    const f = path.join(this.meta, 'pyetje', key + '.jsonl');
    mkdir(path.dirname(f));
    fs.appendFileSync(f, JSON.stringify({ ts: date.getTime(), time: hm(date), title: title.replace(/[\[\]|]/g, ''), note, abs }) + '\n', 'utf8');
    return abs;
  }

  // ---------- regjistrimet ----------
  // Zeri ruhet ne Media (luhet brenda Obsidian). Video mbetet ne folderin e vet, shenimi ka vetem lidhjen.
  saveRecording({ kind, date, abs: src, len, text, ctx }) {
    const key = dateKey(date), voice = kind === 'voice';
    let media = src;
    if (voice) {
      const dir = this.p('Media', this.monthDir(date));
      mkdir(dir);
      media = path.join(dir, path.basename(src));
      fs.copyFileSync(src, media); fs.unlinkSync(src);
    }
    const title = voice ? '🎤 ' + ((text || '').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Zë') : '🎬 Ekrani' + (ctx ? ' – ' + (ctx.doc || ctx.appName) : '');
    const note = `${key} ${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())} - ${safeName(title.slice(3))}`;
    const dir = this.p('Regjistrime', this.monthDir(date));
    mkdir(dir);
    const abs = path.join(dir, note + '.md');
    const body = ['---', `data: ${key} ${hm(date)}`, `tags: [${voice ? 'ze' : 'video'}]`, '---', `# ${title}`, '',
      `**Dita:** [[${key}]] · **Ora:** ${hm(date)} · **Zgjatja:** ${len}${ctx && ctx.doc ? ` · **Skedari:** [[${docNoteName(ctx.doc)}]]` : ''}`, '',
      voice ? `![[${path.basename(media)}]]` : `[▶ Hap videon](${fileUrl(media)}) · [📁 Folderi](${fileUrl(path.dirname(media))})`, ''];
    if (voice) body.push('## Teksti', text || '_(pa tekst)_', '');
    body.push('## ✍️ Shënimet e mia', '');
    fs.writeFileSync(abs, body.join('\n'), 'utf8');
    const f = path.join(this.meta, 'regjistrime', key + '.jsonl');
    mkdir(path.dirname(f));
    fs.appendFileSync(f, JSON.stringify({ time: hm(date), title: title.replace(/[\[\]|]/g, ''), note, abs, media, len, kind }) + '\n', 'utf8');
    return { abs, media };
  }

  // ---------- per panelin ----------
  today(live) {
    const d = new Date();
    const a = this.aggregate(this.segments(d, live));
    return {
      total: a.total, apps: a.apps.slice(0, 8), docs: a.docs.slice(0, 10), folders: a.folders.slice(0, 8),
      timeline: a.timeline.slice(-25).reverse().map((b) => ({ from: hm(new Date(b.start)), to: hm(new Date(b.end)), label: b.label, secs: b.secs })),
      questions: this.questions(d).reverse(), recordings: this.recordings(d).reverse(), dailyPath: this.dailyPath(d), fmt: { total: dur(a.total) }
    };
  }
  recentText(seconds, live) {
    const since = Date.now() - seconds * 1000;
    const segs = this.segments(new Date(), live).filter((s) => s.end >= since);
    const a = this.aggregate(segs);
    if (!a.total) return 'asgjë e regjistruar';
    const parts = a.apps.slice(0, 5).map((x) => `${x.name} ${dur(x.secs)}`);
    const docs = a.docs.slice(0, 5).map((x) => x.name);
    return parts.join(', ') + (docs.length ? ` | skedarët: ${docs.join(', ')}` : '');
  }
  list(kind) {
    const base = { ditet: 'Ditari', pyetje: 'Pyetje', regjistrime: 'Regjistrime', skedaret: 'Skedarët', folderat: 'Folderat' }[kind] || 'Ditari';
    const out = [];
    const walk = (dir, rel) => {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs, rel ? rel + ' · ' + e.name : e.name);
        else if (e.name.endsWith('.md')) out.push({ name: e.name.slice(0, -3), abs, group: rel || '', mtime: fs.statSync(abs).mtimeMs });
      }
    };
    walk(this.p(base), '');
    if (kind === 'ditet' || kind === 'pyetje' || kind === 'regjistrime') out.sort((a, b) => (a.name < b.name ? 1 : -1));
    else out.sort((a, b) => b.mtime - a.mtime);
    return out.slice(0, 300);
  }
  search(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const res = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.name.endsWith('.md')) {
          const txt = fs.readFileSync(abs, 'utf8');
          const low = (e.name + '\n' + txt).toLowerCase();
          if (words.every((w) => low.includes(w))) {
            const i = txt.toLowerCase().indexOf(words[0]);
            const snip = i >= 0 ? txt.slice(Math.max(0, i - 40), i + 80).replace(/\s+/g, ' ') : '';
            res.push({ name: e.name.slice(0, -3), abs, group: path.relative(this.root, dir), snip });
          }
        }
        if (res.length >= 40) return;
      }
    };
    walk(this.root);
    return res;
  }
}

module.exports = { Vault, dateKey, hm, dur, fileUrl };
