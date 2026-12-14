// Truri lokal: model open-source ne PC permes Ollama. Pa internet, pa tokena, pa abonim.
const fs = require('fs');
const { nativeImage } = require('electron');

function imageB64(abs) {
  try {
    let img = nativeImage.createFromPath(abs);
    const { width } = img.getSize();
    if (width > 1600) img = img.resize({ width: 1600, quality: 'better' });
    return img.toJPEG(88).toString('base64');
  } catch (_) {
    return fs.readFileSync(abs).toString('base64');
  }
}

module.exports = {
  id: 'local',
  name: 'Lokal',
  async ask({ cfg, system, prompt, images, state }) {
    const url = (cfg.ollamaUrl || 'http://127.0.0.1:11434') + '/api/chat';
    state.history = state.history || [];
    const user = { role: 'user', content: prompt };
    if (images && images.length) user.images = images.map(imageB64);
    const messages = [{ role: 'system', content: system }, ...state.history.slice(-8), user];
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: cfg.localModel || 'gemma3:12b', messages, stream: false, keep_alive: '10m', options: { num_ctx: 8192, temperature: 0.4 } }),
        signal: AbortSignal.timeout(300000)
      });
      if (!r.ok) return { ok: false, text: `Modeli lokal ktheu gabim (${r.status}): ${(await r.text()).slice(0, 300)}` };
      const j = await r.json();
      const text = (j.message && j.message.content || '').trim() || '(pa përgjigje)';
      // historiku ruhet pa foto, që të mos rëndohet
      state.history.push({ role: 'user', content: prompt.split('[Pyetja]').pop().trim() }, { role: 'assistant', content: text });
      return { ok: true, text };
    } catch (e) {
      return { ok: false, text: 'Truri lokal (Ollama) nuk përgjigjet. Hap Ollama ose kalo te "Claude" lart në panel.\n\n' + e.message };
    }
  }
};
