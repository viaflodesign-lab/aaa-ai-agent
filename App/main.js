// AAA - Ai Assistend Agjent
const { app, BrowserWindow, globalShortcut, ipcMain, screen, desktopCapturer, Menu, shell, powerMonitor, clipboard, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Vault, dateKey, hm, fileUrl } = require('./src/vault');
const Tracker = require('./src/tracker');
const { describe } = require('./src/describe');
const { recall } = require('./src/memory');
const { BASE } = require('./src/persona');
const { loadBrains } = require('./plugins');
const Recorder = require('./src/recorder');
const { Chats, blank } = require('./src/chats');

const CFG_PATH = path.join(__dirname, 'config.json');
const DEFAULTS = {
  vault: path.join(__dirname, '..', 'AAA Vault'), hotkey: 'Ctrl+Alt+Shift+A', panelHotkey: 'Ctrl+Alt+Shift+Q', tickSeconds: 5, idleSeconds: 120,
  brain: 'local', localModel: 'gemma3:12b', ollamaUrl: 'http://127.0.0.1:11434',
  claudePath: path.join(os.homedir(), '.local', 'bin', 'claude.exe'), model: '', autostart: true, charPos: null,
  // regjistrimi (lokal, pa tokena)
  recHotkey: 'Ctrl+Alt+Shift+R', voiceHotkey: 'Ctrl+Alt+Shift+M', videoDir: path.join(__dirname, '..', 'Video'),
  recMic: false, recFps: 60, micName: '', ffmpegPath: 'ffmpeg',
  whisperPython: 'python', whisperModel: 'large-v3', voiceLang: 'sq'
};
const brains = loadBrains();
let cfg = { ...DEFAULTS };
try { cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(CFG_PATH, 'utf8')) }; } catch (_) {}
const saveCfg = () => fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2));

const CHAR = 96, PW = 440, PH = 640;
const vault = new Vault(cfg.vault);
const tracker = new Tracker(cfg.tickSeconds);
const recorder = new Recorder(() => cfg, path.join(app.getPath('temp'), 'aaa-zeri'));
let mics = [];
const state = { paused: false, busy: false, idle: false, unread: false, conv: blank(), lastCtx: null };
const chats = new Chats(vault);
let charWin = null, panelWin = null, overlayWin = null;
let seg = null, lastRender = 0;

const webPrefs = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false };
const alive = (w) => w && !w.isDestroyed();

// ---------------- karakteri ----------------
function charMode() {
  if (state.paused) return 'paused';
  const rec = recorder.info();
  if (state.busy || (rec && rec.phase !== 'rec')) return 'think';
  if (state.unread) return 'happy';
  return state.idle ? 'sleep' : 'idle';
}
function refreshChar(extra) { if (alive(charWin)) charWin.webContents.send('state', { mode: charMode(), unread: state.unread, rec: recorder.info(), ...extra }); }

function createChar() {
  const wa = screen.getPrimaryDisplay().workArea;
  let pos = cfg.charPos;
  const onScreen = pos && screen.getAllDisplays().some((d) => pos.x >= d.bounds.x && pos.x < d.bounds.x + d.bounds.width && pos.y >= d.bounds.y && pos.y < d.bounds.y + d.bounds.height);
  if (!onScreen) pos = { x: wa.x + wa.width - CHAR - 12, y: wa.y + wa.height - CHAR - 8 };
  charWin = new BrowserWindow({
    width: CHAR, height: CHAR, x: pos.x, y: pos.y, frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false, maximizable: false, minimizable: false,
    webPreferences: webPrefs
  });
  charWin.setAlwaysOnTop(true, 'screen-saver');
  charWin.loadFile(path.join(__dirname, 'ui', 'character.html'));
  charWin.webContents.on('did-finish-load', () => refreshChar());
}

// ---------------- paneli ----------------
function createPanel() {
  panelWin = new BrowserWindow({
    width: PW, height: PH, frame: false, transparent: true, resizable: false, show: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, maximizable: false, webPreferences: webPrefs
  });
  panelWin.setAlwaysOnTop(true, 'floating');
  panelWin.loadFile(path.join(__dirname, 'ui', 'panel.html'));
  panelWin.webContents.setWindowOpenHandler(({ url }) => { openUrl(url); return { action: 'deny' }; });
  panelWin.webContents.on('will-navigate', (e, url) => { e.preventDefault(); openUrl(url); });
}
function placePanel() {
  const [cx, cy] = charWin.getPosition();
  const wa = screen.getDisplayNearestPoint({ x: cx, y: cy }).workArea;
  let x = cx + CHAR - PW, y = cy - PH - 4;
  if (y < wa.y) y = cy + CHAR + 4;
  if (y + PH > wa.y + wa.height) y = wa.y + wa.height - PH;
  x = Math.max(wa.x, Math.min(x, wa.x + wa.width - PW));
  y = Math.max(wa.y, y);
  panelWin.setPosition(Math.round(x), Math.round(y));
}
function showPanel(tab) {
  placePanel();
  panelWin.show(); panelWin.focus();
  if (tab) panelWin.webContents.send('tab', tab);
  if (state.unread) { state.unread = false; refreshChar(); }
}
function togglePanel() { if (panelWin.isVisible()) panelWin.hide(); else showPanel(); }
function pushChat() { if (alive(panelWin)) panelWin.webContents.send('chat', { chat: state.conv.chat, busy: state.busy, id: state.conv.id }); }
function saveConv(c) { try { chats.save(c); } catch (e) { console.error(e); } }
function openConv(id) {
  if (id === state.conv.id) return;
  let c = null;
  try { c = state.pending && state.pending.id === id ? state.pending : chats.open(id); } catch (e) { console.error(e); }
  if (c) { state.conv = c; pushChat(); }
}

function openUrl(url) {
  if (/^(https?:|obsidian:|file:)/i.test(url)) shell.openExternal(url);
}
function openInObsidian(abs) {
  if (!abs) return;
  shell.openExternal('obsidian://open?path=' + encodeURIComponent(abs)).catch(() => shell.openPath(abs));
}

// ---------------- ndjekja ----------------
function closeSeg() {
  if (seg && seg.secs > 0) { try { vault.appendSegment(seg); } catch (e) { console.error(e); } }
  seg = null;
}
function renderToday() {
  lastRender = Date.now();
  try { vault.renderDaily(new Date(), seg); vault.renderEntities(); } catch (e) { console.error(e); }
  if (alive(panelWin) && panelWin.isVisible()) panelWin.webContents.send('today-changed');
}
function onTick(info) {
  if (state.paused) return;
  const idleNow = powerMonitor.getSystemIdleTime() >= cfg.idleSeconds;
  if (idleNow !== state.idle) { state.idle = idleNow; refreshChar(); if (idleNow) { closeSeg(); renderToday(); } }
  if (idleNow) return;
  const d = describe(info);
  if (!d.proc || d.proc === 'electron' || d.proc === 'aaa' || d.proc === 'lockapp') return;
  const now = Date.now();
  const key = d.appName + '|' + (d.doc || d.folder || d.title);
  const prev = state.lastCtx;
  state.lastCtx = d;
  const newDay = seg && dateKey(new Date(seg.start)) !== dateKey(new Date(now));
  if (!seg || seg.key !== key || now - seg.end > cfg.tickSeconds * 3000 || newDay) {
    if (newDay) { closeSeg(); renderToday(); }
    closeSeg();
    seg = { key, start: now - cfg.tickSeconds * 1000, end: now, secs: cfg.tickSeconds, app: d.appName, proc: d.proc, kind: d.kind, title: d.title.slice(0, 200), doc: d.doc, folder: d.folder, folderPath: d.folderPath };
    if (prev && prev.appName !== d.appName) refreshChar({ glance: true });
  } else { seg.secs += cfg.tickSeconds; seg.end = now; }
  if (now - lastRender > 60000) { closeSeg(); renderToday(); }
}

// ---------------- kapja e ekranit ----------------
async function captureDisplay(display) {
  const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
  return src.thumbnail;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startSelect() {
  if (alive(overlayWin) || state.busy) return;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (alive(panelWin) && panelWin.isVisible()) { panelWin.hide(); await sleep(150); }
  const img = await captureDisplay(display);
  const shotUrl = 'data:image/png;base64,' + img.toPNG().toString('base64');
  const b = display.bounds;
  overlayWin = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height, frame: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#000000', webPreferences: webPrefs
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setBounds(b);
  overlayWin.loadFile(path.join(__dirname, 'ui', 'overlay.html'));
  overlayWin.webContents.on('did-finish-load', () => {
    overlayWin.webContents.send('shot', { url: shotUrl });
    overlayWin.show(); overlayWin.focus();
  });
  overlayWin.on('closed', () => { overlayWin = null; });
}

// ---------------- pyetja ----------------
function buildPrompt(text, ctx, crop, full) {
  const now = new Date();
  const L = ['[Konteksti]', `Data dhe ora: ${dateKey(now)} ${hm(now)}`];
  if (ctx) {
    L.push(`Programi aktiv: ${ctx.appName}${ctx.doc ? ' — skedari ' + ctx.doc : ''}${ctx.folderPath ? ' — folderi ' + ctx.folderPath : ''}`);
    L.push(`Titulli i dritares: ${ctx.title}`);
  }
  L.push(`Aktiviteti i 30 min të fundit: ${vault.recentText(1800, seg)}`);
  if (crop || full) {
    L.push('', '[Fotot e bashkëngjitura]');
    if (crop) L.push('1. Zona e zgjedhur nga përdoruesi');
    if (full) L.push(`${crop ? '2' : '1'}. Ekrani i plotë${crop ? ' (zona e shënuar me vijë të kuqe)' : ''}`);
  }
  // kujtesa: shenimet me te lidhura nga vault-i (lokale, pa tokena)
  const mem = recall(cfg.vault, `${text} ${ctx && ctx.doc ? ctx.doc : ''}`);
  if (mem.length) {
    L.push('', '[Nga kujtesa jote në Obsidian]');
    for (const m of mem) L.push(`--- ${m.name} ---`, m.text);
  }
  L.push('', '[Pyetja]', text || 'Çfarë është kjo dhe si më ndihmon?');
  return L.join('\n');
}
function currentBrain() { return brains.get(cfg.brain) || brains.get('local') || [...brains.values()][0]; }

async function ask({ text, cropData = null, fullData = null }) {
  if (state.busy) return;
  text = (text || '').trim();
  const now = new Date();
  const ctx = state.lastCtx;
  const conv = state.conv; // pergjigjja shkon ketu edhe nese hapet bisede tjeter nderkohe
  let crop = null, full = null;
  try {
    if (cropData) crop = vault.saveImage(now, 'zona', cropData);
    if (fullData) full = vault.saveImage(now, 'ekrani', fullData);
  } catch (e) { console.error(e); }
  conv.chat.push({ role: 'user', text: text || '(pa tekst — shiko zonën)', img: crop ? fileUrl(crop.abs) : full ? fileUrl(full.abs) : null, time: hm(now) });
  saveConv(conv);
  state.pending = conv;
  state.busy = true; refreshChar(); pushChat();
  if (!panelWin.isVisible()) showPanel('pyet');
  const brain = currentBrain();
  const bstate = (conv.brainState[brain.id] = conv.brainState[brain.id] || {});
  let res;
  try {
    res = await brain.ask({ cfg, system: BASE, prompt: buildPrompt(text, ctx, crop, full), images: [crop && crop.abs, full && full.abs].filter(Boolean), state: bstate });
  } catch (e) { res = { ok: false, text: 'Gabim në trurin "' + brain.name + '": ' + e.message }; }
  state.busy = false;
  let notePath = null;
  if (res.ok) { try { notePath = vault.saveQuestion({ date: now, question: text || '(pyetje me zonë)', answer: res.text, crop, full, ctx }); } catch (e) { console.error(e); } }
  conv.chat.push({ role: 'aaa', text: res.text, time: hm(new Date()), notePath, error: !res.ok, brain: brain.name });
  saveConv(conv);
  state.pending = null;
  if (!panelWin.isVisible() || !panelWin.isFocused()) state.unread = !panelWin.isVisible();
  refreshChar(); pushChat(); renderToday();
}

// ---------------- regjistrimi ----------------
async function toggleRec(kind) {
  const r = recorder.info();
  if (r) { if (r.phase === 'rec') recorder.stop(); return; }
  if (kind === 'voice') return recorder.startVoice();
  if (panelWin.isVisible()) { panelWin.hide(); await sleep(150); }
  recorder.startScreen();
}
function notify(body, click) {
  const n = new Notification({ title: 'AAA', body });
  if (click) n.on('click', click);
  n.show();
}
function say(item) {
  state.conv.chat.push({ role: 'aaa', time: hm(new Date()), ...item });
  state.unread = !panelWin.isVisible();
  refreshChar(); pushChat();
}
recorder.on('change', () => {
  const rec = recorder.info();
  // karakteri nuk del ne video
  if (alive(charWin)) charWin.setContentProtection(!!rec && rec.kind === 'screen');
  refreshChar();
  if (alive(panelWin)) panelWin.webContents.send('rec', rec);
});
recorder.on('done', (r) => {
  const len = `${Math.floor(r.secs / 60)}:${String(Math.floor(r.secs % 60)).padStart(2, '0')}`;
  const warn = r.warn ? `\n${r.warn}` : '';
  if (r.silent) { fs.unlink(r.abs, () => {}); say({ text: r.warn, error: true }); if (!alive(overlayWin)) showPanel('pyet'); return; }
  let saved = null;
  try { saved = vault.saveRecording({ ...r, len, ctx: state.lastCtx }); } catch (e) { console.error(e); }
  const abs = saved ? saved.media : r.abs, notePath = saved && saved.abs;
  if (r.kind === 'screen') {
    say({ text: `**Video u ruajt** · ${len}${warn}`, notePath, reveal: abs });
    notify(`Video u ruajt (${len}). Kliko për ta parë në folder.${warn}`, () => shell.showItemInFolder(abs));
  } else {
    // teksti shkon te kutia e pyetjes; perdoruesi e kontrollon dhe e dergon vete
    if (!r.text || r.warn) say({ text: r.warn || 'Zëri u ruajt.', notePath, reveal: abs, error: !r.text });
    if (alive(overlayWin)) overlayWin.webContents.send('voice-text', r.text);
    else { showPanel('pyet'); panelWin.webContents.send('voice-text', r.text); }
  }
  renderToday();
});
recorder.on('failed', (r) => {
  const text = `Regjistrimi dështoi: ${r.message}${r.raw ? '\nPjesa e ruajtur: ' + r.raw : ''}`;
  say({ text, error: true, reveal: r.raw });
  notify(text);
});

// ---------------- menuja ----------------
function showMenu() {
  const login = app.getLoginItemSettings({ path: process.execPath, args: [__dirname] }).openAtLogin;
  const rec = recorder.info();
  const recLabel = (kind, start, stop) => (rec && rec.kind === kind ? stop : start);
  const todays = chats.list(dateKey(new Date()));
  const pickMic = (name) => { cfg.micName = name; saveCfg(); };
  Menu.buildFromTemplate([
    { label: `Zgjidh zonë dhe pyet   (${cfg.hotkey})`, click: () => startSelect() },
    { label: `Hap panelin   (${cfg.panelHotkey})`, click: () => showPanel() },
    { label: `Bisedat e sotme (${todays.length})`, submenu: [
      ...todays.slice(0, 25).map((c) => ({ label: `${c.time}   ${c.title.replace(/&/g, '&&')}`, click: () => { openConv(c.id); showPanel('pyet'); } })),
      ...(todays.length ? [{ type: 'separator' }] : [{ label: 'Ende asnjë sot', enabled: false }]),
      { label: 'Të gjitha bisedat…', click: () => showPanel('bisedat') }
    ] },
    { type: 'separator' },
    { label: `${recLabel('screen', 'Regjistro ekranin', 'Ndal regjistrimin')}   (${cfg.recHotkey})`, enabled: !rec || rec.kind === 'screen', click: () => toggleRec('screen') },
    { label: `${recLabel('voice', 'Fol me AAA', 'Ndal zërin')}   (${cfg.voiceHotkey})`, enabled: !rec || rec.kind === 'voice', click: () => toggleRec('voice') },
    { label: 'Zëri im në video', type: 'checkbox', checked: !!cfg.recMic, click: (m) => { cfg.recMic = m.checked; saveCfg(); } },
    { label: 'Mikrofoni', submenu: [
      { label: 'Ai i Windows-it', type: 'radio', checked: !cfg.micName, click: () => pickMic('') },
      ...mics.map((m) => ({ label: m, type: 'radio', checked: cfg.micName === m, click: () => pickMic(m) }))
    ] },
    { label: 'Hap folderin e videove', click: () => { fs.mkdirSync(cfg.videoDir, { recursive: true }); shell.openPath(cfg.videoDir); } },
    { type: 'separator' },
    { label: 'Hap ditarin e sotëm në Obsidian', click: () => { renderToday(); openInObsidian(vault.dailyPath(new Date())); } },
    { type: 'separator' },
    { label: 'Pusho ndjekjen', type: 'checkbox', checked: state.paused, click: (m) => { state.paused = m.checked; if (state.paused) { closeSeg(); renderToday(); } refreshChar(); } },
    { label: 'Nis me Windows', type: 'checkbox', checked: login, click: (m) => setAutostart(m.checked) },
    { label: 'Kthe karakterin në qoshe', click: () => { const wa = screen.getPrimaryDisplay().workArea; charWin.setPosition(wa.x + wa.width - CHAR - 12, wa.y + wa.height - CHAR - 8); cfg.charPos = null; saveCfg(); } },
    { type: 'separator' },
    { label: 'Dil nga AAA', click: () => app.quit() }
  ]).popup({ window: charWin });
}
function setAutostart(on) {
  cfg.autostart = on; saveCfg();
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: [__dirname] });
}

// ---------------- IPC ----------------
ipcMain.on('char-drag', (_e, { dx, dy }) => { const [x, y] = charWin.getPosition(); charWin.setPosition(x + dx, y + dy); if (panelWin.isVisible()) placePanel(); });
ipcMain.on('char-drag-end', () => { const [x, y] = charWin.getPosition(); cfg.charPos = { x, y }; saveCfg(); });
ipcMain.on('char-click', () => { if (recorder.info()) toggleRec(); else togglePanel(); });
ipcMain.on('rec-toggle', (_e, kind) => toggleRec(kind === 'voice' ? 'voice' : 'screen'));
ipcMain.on('reveal', (_e, p) => { if (typeof p === 'string') shell.showItemInFolder(p); });
ipcMain.on('char-menu', async () => { if (!recorder.info()) mics = await recorder.listMics(); showMenu(); });
ipcMain.on('panel-close', () => panelWin.hide());
ipcMain.on('start-select', () => startSelect());
ipcMain.on('ask', async (_e, { text, withScreen }) => {
  let fullData = null;
  if (withScreen) {
    const [px, py] = panelWin.getPosition();
    panelWin.hide(); await sleep(200);
    fullData = (await captureDisplay(screen.getDisplayNearestPoint({ x: px, y: py }))).toJPEG(85);
  }
  ask({ text, fullData });
});
ipcMain.on('new-chat', () => { state.conv = blank(); pushChat(); });
ipcMain.on('open-chat', (_e, id) => openConv(String(id)));
ipcMain.handle('get-chats', () => ({ today: dateKey(new Date()), list: chats.list() }));
ipcMain.on('set-brain', (_e, id) => { if (brains.has(id)) { cfg.brain = id; saveCfg(); } });
ipcMain.on('open-path', (_e, p) => openInObsidian(p));
ipcMain.on('open-url', (_e, u) => openUrl(u));
ipcMain.on('copy', (_e, t) => clipboard.writeText(t));
ipcMain.on('overlay-cancel', () => { if (alive(overlayWin)) overlayWin.close(); });
ipcMain.on('overlay-submit', (_e, data) => {
  if (alive(overlayWin)) overlayWin.close();
  ask({ text: data.question, cropData: data.crop, fullData: data.full });
});
ipcMain.handle('get-chat', () => ({ id: state.conv.id, chat: state.conv.chat, busy: state.busy, hotkey: cfg.hotkey, recHotkey: cfg.recHotkey, voiceHotkey: cfg.voiceHotkey, rec: recorder.info(), brain: currentBrain().id, brains: [...brains.values()].map((b) => ({ id: b.id, name: b.name })) }));
ipcMain.handle('get-today', () => vault.today(seg));
ipcMain.handle('get-list', (_e, kind) => vault.list(kind));
ipcMain.handle('search', (_e, q) => vault.search(q));

// ---------------- nisja ----------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (alive(panelWin)) showPanel(); });
  app.whenReady().then(() => {
    app.setAppUserModelId('AAA');
    vault.ensure();
    chats.load();
    createChar();
    createPanel();
    if (!globalShortcut.register(cfg.hotkey, startSelect)) {
      new Notification({ title: 'AAA', body: `Shkurtorja ${cfg.hotkey} është e zënë nga një program tjetër. Ndryshoje te config.json.` }).show();
    }
    if (cfg.panelHotkey && !globalShortcut.register(cfg.panelHotkey, () => togglePanel())) {
      new Notification({ title: 'AAA', body: `Shkurtorja ${cfg.panelHotkey} është e zënë nga një program tjetër.` }).show();
    }
    for (const [key, fn] of [[cfg.recHotkey, () => toggleRec('screen')], [cfg.voiceHotkey, () => toggleRec('voice')]]) {
      if (key && !globalShortcut.register(key, fn)) notify(`Shkurtorja ${key} është e zënë nga një program tjetër.`);
    }
    recorder.warmMonitors();
    if (cfg.autostart) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [__dirname] });
    tracker.on('tick', onTick);
    tracker.start();
    powerMonitor.on('lock-screen', () => { closeSeg(); renderToday(); });
    renderToday();
  });
  app.on('window-all-closed', (e) => e.preventDefault());
  app.on('before-quit', (e) => {
    // mos humb nje regjistrim ne vazhdim: mbylle, pastaj dil
    const rec = recorder.info();
    if (rec && rec.phase !== 'starting') {
      e.preventDefault();
      const bye = () => setTimeout(() => app.quit(), 300);
      recorder.once('done', bye); recorder.once('failed', bye);
      recorder.stop();
      return;
    }
    closeSeg(); renderToday(); tracker.stop(); globalShortcut.unregisterAll();
  });
}
