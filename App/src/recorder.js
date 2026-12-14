// Regjistrimi i ekranit dhe i zerit. Gjithcka lokale: ffmpeg (video), Chromium (audio), Whisper (tekst).
const { BrowserWindow, ipcMain, screen } = require('electron');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');

const GB = 1024 ** 3;
const AUDIO_LAG = 80; // ms: vonesa e matur e zerit brenda Chromium-it
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const withTimeout = (p, ms, msg) => { let t; return Promise.race([p, new Promise((_r, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t)); };
const freeBytes = (dir) => { const s = fs.statfsSync(dir); return s.bavail * s.bsize; };
const rm = (f) => { try { fs.unlinkSync(f); } catch (_) {} };

function run(exe, args, env, onSpawn) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { windowsHide: true, env: { ...process.env, ...env } });
    p.stdin.on('error', () => {});
    if (onSpawn) onSpawn(p);
    let out = '', err = '';
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `kodi ${code}`))));
  });
}

// HMONITOR i monitorit ku eshte miu (ffmpeg e kerkon kete, Electron nuk e jep).
async function monitorHandle(display) {
  const b = display.bounds;
  const c = screen.dipToScreenPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
  const ps = `Add-Type -Namespace A -Name M -MemberDefinition '[StructLayout(LayoutKind.Sequential)] public struct P { public int x; public int y; } [DllImport("user32.dll")] public static extern System.IntPtr MonitorFromPoint(P p, uint f); [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v);'
[void][A.M]::SetProcessDpiAwarenessContext([IntPtr](-4)); $p = New-Object A.M+P; $p.x = ${c.x}; $p.y = ${c.y}; [A.M]::MonitorFromPoint($p, 2).ToInt64()`;
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')]);
  const h = out.trim();
  if (!/^\d+$/.test(h)) throw new Error('nuk u gjet monitori');
  return h;
}

class Recorder extends EventEmitter {
  // getCfg() kthen konfigurimin aktual; tmpDir per audion e perkohshme
  constructor(getCfg, tmpDir) {
    super();
    this.getCfg = getCfg; this.tmpDir = tmpDir;
    this.cur = null; this.win = null; this.audioFd = null;
    ipcMain.on('rec-chunk', (e, buf) => { if (this._own(e) && this.audioFd !== null) fs.writeSync(this.audioFd, Buffer.from(buf)); });
    ipcMain.on('rec-end', (e, info) => { if (this._own(e) && this._audioEnd) this._audioEnd(info); });
  }
  _own(e) { return this.win && !this.win.isDestroyed() && e.sender === this.win.webContents; }
  info() { return this.cur && { kind: this.cur.kind, phase: this.cur.phase, startedAt: this.cur.startedAt }; }
  _phase(phase) { this.cur.phase = phase; this.emit('change'); }

  // ---------- audio (dritare e fshehur) ----------
  async _openWin() {
    this.win = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true,
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
    });
    this.win.webContents.session.setDisplayMediaRequestHandler((req, cb) => {
      // Na duhet vetem zeri; si "video" japim vete dritaren bosh, sepse lista e ekraneve vonon disa sekonda.
      if (!this.win || this.win.isDestroyed() || req.frame !== this.win.webContents.mainFrame) return cb({});
      cb({ video: req.frame, audio: 'loopback' });
    });
    await this.win.loadFile(path.join(__dirname, '..', 'ui', 'recorder.html'));
  }
  _js(code) { return this.win.webContents.executeJavaScript(code, true); }
  async _startAudio(file, opts) {
    await this._openWin();
    this.audioFd = fs.openSync(file, 'w');
    return withTimeout(this._js(`startRec(${JSON.stringify(opts)})`), 10000, 'mikrofoni ose zëri i PC-së nuk u përgjigj');
  }
  async _stopAudio() {
    let info = { peak: 0 };
    try {
      const end = new Promise((r) => { this._audioEnd = r; });
      this._js('stopRec()').catch(() => {});
      info = await withTimeout(end, 5000, 'audio');
    } catch (_) {}
    this._closeAudio();
    return info;
  }
  _closeAudio() {
    this._audioEnd = null;
    if (this.audioFd !== null) { fs.closeSync(this.audioFd); this.audioFd = null; }
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
  // Lista e mikrofonave, per menune.
  async listMics() {
    if (this.win || this.cur) return [];
    try { await this._openWin(); return await withTimeout(this._js('listMics()'), 5000, 'mikrofonat'); } catch (_) { return []; } finally { this._closeAudio(); }
  }

  // ---------- ekrani ----------
  // PowerShell mund te vonoje disa sekonda heren e pare, prandaj numrat e monitoreve ruhen qe ne nisje.
  warmMonitors() {
    const load = () => { this.monitors = new Map(); for (const d of screen.getAllDisplays()) this._monitor(d).catch(() => {}); };
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => { this.monitors = null; clearTimeout(this._warm); this._warm = setTimeout(load, 2000); });
    load();
  }
  _monitor(d) {
    const map = this.monitors = this.monitors || new Map();
    if (!map.has(d.id)) { const p = monitorHandle(d); map.set(d.id, p); p.catch(() => map.delete(d.id)); }
    return map.get(d.id);
  }
  async startScreen() {
    if (this.cur) return;
    const cfg = this.getCfg(), date = new Date(), id = stamp(date);
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const c = this.cur = { kind: 'screen', phase: 'starting', startedAt: Date.now(), date, stderr: '' };
    this.emit('change');
    try {
      fs.mkdirSync(cfg.videoDir, { recursive: true });
      if (freeBytes(cfg.videoDir) < 5 * GB) throw new Error('disku ka më pak se 5 GB të lira');
      c.raw = path.join(cfg.videoDir, `${id}.pjese.mkv`);
      c.out = path.join(cfg.videoDir, `${id}_ekrani.mp4`);
      c.audio = path.join(cfg.videoDir, `${id}.pjese.webm`);
      const hmon = await this._monitor(display);
      try {
        const a = await this._startAudio(c.audio, { system: true, mic: !!cfg.recMic, micName: cfg.micName });
        c.audioStart = a.startedAt; c.warn = a.warn;
      } catch (e) { this._closeAudio(); rm(c.audio); c.audio = null; c.warn = 'Pa zë: ' + e.message; }

      // H.264 i NVIDIA-s shkon deri ne 4096 px gjeresi; monitoret me te gjere marrin HEVC.
      const w = Math.round(display.size.width * display.scaleFactor), h = Math.round(display.size.height * display.scaleFactor);
      c.hevc = Math.max(w, h) > 4096;
      const fps = Number(cfg.recFps) || 60;
      const graph = `gfxcapture=hmonitor=${hmon}:max_framerate=${fps}:width=-2:height=-2,setpts='if(eq(N,0),0*print(RTCTIME)+PTS,PTS)',hwdownload,format=bgra,scale=out_color_matrix=bt709:out_range=tv,format=nv12`;
      const args = ['-hide_banner', '-nostats', '-stats_period', '0.1', '-filter_complex', graph, '-fps_mode', 'cfr', '-r', String(fps),
        '-c:v', c.hevc ? 'hevc_nvenc' : 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-g', String(fps * 2),
        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-y', c.raw];
      await this._spawnVideo(c, cfg.ffmpegPath, args);
      c.startedAt = c.videoStart;
      c.timer = setInterval(() => { try { if (freeBytes(cfg.videoDir) < 2 * GB) { c.warn = 'U ndal vetë: disku po mbushej.'; this.stop(); } } catch (_) {} }, 10000);
      this._phase('rec');
    } catch (e) { this._fail(e); }
  }
  // Zgjidhet kur ffmpeg kap kornizen e pare (koha e sakte, per sinkron me zerin).
  _spawnVideo(c, exe, args) {
    c.ff = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    c.ff.stdin.on('error', () => {});
    c.closed = new Promise((r) => c.ff.on('close', r));
    const ready = new Promise((resolve, reject) => {
      c.ff.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? 'ffmpeg nuk u gjet' : e.message)));
      c.ff.stderr.setEncoding('utf8');
      c.ff.stderr.on('data', (d) => {
        c.stderr = (c.stderr + d).slice(-6000);
        const m = !c.videoStart && c.stderr.match(/\b(1\d{15})\.\d+/);
        if (m) { c.videoStart = Number(m[1]) / 1000; resolve(); }
      });
      c.closed.then(() => {
        reject(new Error((c.stderr.match(/^.*(error|failed|invalid).*$/im) || ['ffmpeg u mbyll'])[0].slice(0, 200)));
        if (this.cur === c && c.phase === 'rec') { c.warn = 'Regjistrimi u ndërpre vetë, por pjesa deri aty u ruajt.'; this.stop(); }
      });
    });
    return withTimeout(ready, 10000, 'ffmpeg nuk nisi');
  }
  async _finishScreen(c) {
    const cfg = this.getCfg();
    clearInterval(c.timer);
    try { c.ff.stdin.write('q'); } catch (_) {}
    const kill = setTimeout(() => c.ff.kill(), 15000);
    const audioDone = c.audio ? this._stopAudio() : null;
    await c.closed; clearTimeout(kill); await audioDone;
    const tag = c.hevc ? ['-tag:v', 'hvc1'] : [];
    const video = ['-hide_banner', '-loglevel', 'error', '-y', '-i', c.raw];
    const end = ['-c:v', 'copy', ...tag, '-movflags', '+faststart', c.out];
    const plain = () => run(cfg.ffmpegPath, [...video, ...end]);
    if (c.audio && fs.statSync(c.audio).size > 0) {
      const off = ((c.audioStart - c.videoStart - AUDIO_LAG) / 1000).toFixed(3);
      try {
        await run(cfg.ffmpegPath, [...video, '-itsoffset', off, '-i', c.audio, '-map', '0:v', '-map', '1:a', '-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-b:a', '192k', ...end]);
      } catch (e) { c.warn = 'Video u ruajt pa zë: ' + e.message; await plain(); }
    } else await plain();
    rm(c.raw); if (c.audio) rm(c.audio);
    return { kind: 'screen', date: c.date, abs: c.out, secs: c.secs, warn: c.warn };
  }

  // ---------- zeri ----------
  async startVoice() {
    if (this.cur) return;
    const cfg = this.getCfg(), date = new Date();
    const c = this.cur = { kind: 'voice', phase: 'starting', startedAt: Date.now(), date };
    this.emit('change');
    try {
      fs.mkdirSync(this.tmpDir, { recursive: true });
      c.audio = path.join(this.tmpDir, stamp(date) + '_zeri.webm');
      const a = await this._startAudio(c.audio, { system: false, mic: true, micName: cfg.micName, voice: true });
      c.startedAt = a.startedAt; c.warn = a.warn; c.mic = a.mic;
      // modeli ngarkohet nderkohe qe flet, qe teksti te dale shpejt
      c.whisper = run(cfg.whisperPython, [path.join(__dirname, 'transcribe.py'), cfg.whisperModel, cfg.voiceLang || ''], { PYTHONIOENCODING: 'utf-8' }, (p) => { c.whisperProc = p; });
      c.whisper.catch(() => {}); // gabimi lexohet te _finishVoice
      this._phase('rec');
    } catch (e) { this._fail(e); }
  }
  async _finishVoice(c) {
    const cfg = this.getCfg();
    const { peak } = await this._stopAudio();
    const m4a = c.audio.replace(/\.webm$/, '.m4a');
    await run(cfg.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', c.audio, '-c:a', 'aac', '-b:a', '96k', m4a]);
    rm(c.audio);
    const res = { kind: 'voice', date: c.date, abs: m4a, secs: c.secs, text: '', warn: c.warn };
    if (peak < 0.005) { res.silent = true; res.warn = `Nuk dëgjova asgjë nga "${c.mic}". Ndërroje mikrofonin: klik i djathtë te karakteri → Mikrofoni.`; c.whisperProc.kill(); return res; }
    try {
      c.whisperProc.stdin.end(m4a + '\n');
      const out = await withTimeout(c.whisper, 180000 + c.secs * 2000, 'zgjati shumë');
      res.text = JSON.parse(out.trim().split('\n').pop()).text;
      if (!res.text) res.warn = 'Zëri u ruajt, por nuk kuptova fjalë.';
    } catch (e) { c.whisperProc.kill(); res.warn = 'Zëri u ruajt, por nuk u kthye në tekst: ' + e.message; }
    return res;
  }

  // ---------- e perbashket ----------
  async stop() {
    const c = this.cur;
    if (!c || c.phase !== 'rec') return;
    c.secs = (Date.now() - c.startedAt) / 1000;
    this._phase('finishing');
    try {
      const res = c.kind === 'screen' ? await this._finishScreen(c) : await this._finishVoice(c);
      this.cur = null; this.emit('change'); this.emit('done', res);
    } catch (e) { this._fail(e); }
  }
  _fail(e) {
    const c = this.cur;
    if (c && c.timer) clearInterval(c.timer);
    if (c && c.whisperProc) c.whisperProc.kill();
    if (c && c.ff && c.ff.exitCode === null) c.ff.kill();
    this._closeAudio();
    const raw = c && c.raw && fs.existsSync(c.raw) && fs.statSync(c.raw).size > 0 ? c.raw : null;
    if (c && c.kind === 'screen' && !raw && c.audio) { rm(c.raw); rm(c.audio); }
    this.cur = null; this.emit('change');
    this.emit('failed', { kind: c && c.kind, message: e.message, raw });
  }
}

module.exports = Recorder;
