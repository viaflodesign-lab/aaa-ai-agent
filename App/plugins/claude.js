// Plugin opsional: Claude Code ne PC (claude -p). Perdor limitin e abonimit Claude.
const { spawn } = require('child_process');

const EXTRA = `
- Fotot jepen si rrugë skedarësh: LEXOJI me Read para se të përgjigjesh.
- Kur kërkon foto/burime, jep linke konkrete (përdor WebSearch).
- Folderi aktual është vault-i Obsidian i përdoruesit: "Ditari", "Pyetje", "Skedarët", "Folderat". Kur pyetja lidhet me punën e kaluar, kërko aty me Grep/Glob.
- Mos shkruaj e mos ndrysho skedarë.`;

module.exports = {
  id: 'claude',
  name: 'Claude',
  ask({ cfg, system, prompt, images, state }) {
    return new Promise((resolve) => {
      if (images && images.length) prompt += '\n\n[Fotot — lexoji me Read]\n' + images.join('\n');
      const args = ['-p', '--output-format', 'json', '--append-system-prompt', system + EXTRA, '--allowedTools', 'Read,Glob,Grep,WebSearch,WebFetch'];
      if (cfg.model) args.push('--model', cfg.model);
      if (state.sessionId) args.push('--resume', state.sessionId);
      const env = { ...process.env };
      delete env.CLAUDECODE; delete env.ELECTRON_RUN_AS_NODE;
      let child;
      try { child = spawn(cfg.claudePath, args, { cwd: cfg.vault, windowsHide: true, env }); }
      catch (e) { return resolve({ ok: false, text: 'Nuk u gjet Claude Code: ' + e.message }); }
      let out = '', err = '';
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => { try { child.kill(); } catch (_) {} resolve({ ok: false, text: 'Mori shumë kohë (5 min). Provo përsëri.' }); }, 300000);
      child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, text: 'Nuk u nis Claude Code: ' + e.message }); });
      child.on('close', () => {
        clearTimeout(timer);
        try {
          const j = JSON.parse(out.trim().split(/\r?\n/).filter(Boolean).pop());
          if (j.session_id) state.sessionId = j.session_id;
          resolve({ ok: !j.is_error, text: (j.result || '(pa përgjigje)').trim() });
        } catch (_) {
          resolve({ ok: false, text: 'Gabim nga Claude: ' + (err || out || 'pa dalje').slice(0, 600) });
        }
      });
      child.stdin.write(prompt, 'utf8');
      child.stdin.end();
    });
  }
};
