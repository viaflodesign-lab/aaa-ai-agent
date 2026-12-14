// Kthen info-n e dritares aktive (nga tracker) ne te dhena te lexueshme.
const path = require('path');

const APP_NAMES = {
  explorer: 'Explorer', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', brave: 'Brave', opera: 'Opera',
  photoshop: 'Photoshop', illustrator: 'Illustrator', afterfx: 'After Effects', 'adobe premiere pro': 'Premiere Pro',
  indesign: 'InDesign', bridge: 'Bridge', lightroom: 'Lightroom', acrobat: 'Acrobat', acrord32: 'Acrobat',
  blender: 'Blender', code: 'VS Code', claude: 'Claude', obsidian: 'Obsidian', figma: 'Figma',
  winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', outlook: 'Outlook', windowsterminal: 'Terminal',
  'adobe media encoder': 'Media Encoder', 'creative cloud': 'Creative Cloud', notepad: 'Notepad',
  whatsapp: 'WhatsApp', telegram: 'Telegram', spotify: 'Spotify', discord: 'Discord', teams: 'Teams', 'ms-teams': 'Teams'
};
const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'arc', 'vivaldi']);
const DOC_RE = /([^\\\/:*?"<>|\[\]]+?\.(psb|psd|ai|indd|idml|aep|aepx|prproj|blend|pdf|pptx?|docx?|xlsx?|csv|jpe?g|png|webp|tiff?|mp4|mov|svg|eps|html?|jsx?|tsx?|py|md|txt|zip))(?=$|[\s@\]\)\-–*:,])/i;
const PATH_RE = /([A-Za-z]:\\[^"<>|*?\[\]\r\n]+)/;

function folderLabel(p) {
  const parts = p.split(/[\\/]/).filter(Boolean);
  if (parts.length >= 2) return parts.slice(-2).join(' – ');
  return parts[0] || p;
}

function cleanDesc(d) {
  if (!d) return null;
  return d.replace(/\s+\d{4}$/, '').replace(/^Adobe\s+/, '').trim() || null;
}

function describe(info) {
  const proc = (info.app || '').toLowerCase();
  const appName = APP_NAMES[proc] || cleanDesc(info.desc) || info.app || 'E panjohur';
  let title = (info.t || '').trim();
  let doc = null, folder = null, folderPath = null;

  if (proc === 'explorer') {
    title = title.replace(/\s+[-–]\s+(File Explorer|Explorer|Datei-Explorer)$/i, '');
    if (info.path && !info.path.startsWith('::')) { folderPath = info.path; folder = folderLabel(info.path); }
    else if (title) folder = title;
  } else if (!BROWSERS.has(proc)) {
    const pm = title.match(PATH_RE);
    if (pm) {
      const p = pm[1].trim();
      if (/\.\w{2,5}$/.test(p)) { doc = path.win32.basename(p); folderPath = path.win32.dirname(p); }
      else folderPath = p;
      folder = folderLabel(folderPath);
    }
    if (!doc) {
      const dm = title.replace(/^\*\s*/, '').match(DOC_RE);
      if (dm) doc = dm[1].split(/\s[-–—|]\s/).pop().replace(/^\*\s*/, '').trim();
    }
  }
  const kind = BROWSERS.has(proc) ? 'web' : doc ? 'doc' : folder ? 'folder' : 'app';
  return { proc, appName, title, doc, folder, folderPath, kind };
}

module.exports = { describe, BROWSERS };
