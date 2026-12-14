// Pyet Claude Code (claude -p) qe eshte i instaluar ne PC. Pa API me pagese.
const { spawn } = require('child_process');

const SYS = `Ti je AAA (Ai Assistend Agjent), asistenti personal në PC-në e përdoruesit. Përdoruesi është dizajner grafik (Photoshop, Illustrator, After Effects, Blender, foto produktesh për Amazon, prompt-e AI).
RREGULLAT:
- Përgjigju GJITHMONË në shqip, SHKURT dhe konkret: hapa të numëruar, pa filozofi, pa hyrje. Maksimum ~10 rreshta, përveç kur përdoruesi kërkon më shumë.
- Shkurtoret jepi për Windows. Emrat e menuve jepi në anglisht si në program (p.sh. Filter > Blur > Gaussian Blur).
- Kur ka foto ekrani në mesazh, LEXOJI me Read para se të përgjigjesh. "Zona e zgjedhur" është pjesa që përdoruesi ka shënuar; ekrani i plotë jep kontekstin.
- Kur kërkon prompt për AI (Midjourney, Firefly, Higgsfield etj.), jepe prompt-in në anglisht brenda një blloku kodi.
- Kur kërkon foto/burime, jep linke konkrete (përdor WebSearch).
- Folderi aktual është vault-i Obsidian i përdoruesit: "Ditari" (çfarë ka bërë çdo ditë), "Pyetje" (pyetjet e mëparshme), "Skedarët", "Folderat". Kur pyetja lidhet me punën e kaluar ("çfarë bëra dje", "si e bëra atë efekt"), kërko aty me Grep/Glob.
- Mos shkruaj e mos ndrysho skedarë.`;

function askClaude({ claudePath, cwd, prompt, sessionId, model, timeoutMs = 300000 }) {
  return new Promise((resolve) => {
    const args = ['-p', '--output-format', 'json', '--append-system-prompt', SYS,
      '--allowedTools', 'Read,Glob,Grep,WebSearch,WebFetch'];
    if (model) args.push('--model', model);
    if (sessionId) args.push('--resume', sessionId);
    const env = { ...process.env };
    delete env.CLAUDECODE; delete env.ELECTRON_RUN_AS_NODE;
    let child;
    try { child = spawn(claudePath, args, { cwd, windowsHide: true, env }); }
    catch (e) { return resolve({ ok: false, text: 'Nuk u gjet Claude Code: ' + e.message }); }
    let out = '', err = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => { try { child.kill(); } catch (_) {} resolve({ ok: false, text: 'Mori shumë kohë (5 min). Provo përsëri.' }); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, text: 'Nuk u nis Claude Code: ' + e.message }); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const line = out.trim().split(/\r?\n/).filter(Boolean).pop();
        const j = JSON.parse(line);
        resolve({ ok: !j.is_error, text: (j.result || '(pa përgjigje)').trim(), sessionId: j.session_id });
      } catch (_) {
        resolve({ ok: false, text: 'Gabim nga Claude: ' + (err || out || 'pa dalje').slice(0, 600) });
      }
    });
    child.stdin.write(prompt, 'utf8');
    child.stdin.end();
  });
}

module.exports = { askClaude };
