# AAA — Ai Assistend Agjent

> Your AI companion that lives in the corner — local, private, always there.  
> The future isn't a gift. You just have to know how to open it.

Animated desktop companion (bottom-right corner). Logs your work to Obsidian, answers questions about your screen, records your session. Runs fully **local** — no cloud, no API keys required.

---

## Requirements

- [Node.js](https://nodejs.org/) (v18 or newer)
- [Ollama](https://ollama.com/) with `gemma3:12b` pulled — for the local AI brain
- [ffmpeg](https://ffmpeg.org/) in PATH — for screen recording
- *(Optional)* [Claude Code CLI](https://claude.ai/code) — as an alternative brain

## Setup

```bash
# 1. Clone or download the repo
git clone https://github.com/viaflodesign-lab/aaa-ai-agent.git
cd aaa-ai-agent/App

# 2. Install dependencies
npm install
node node_modules/electron/install.js

# 3. Copy and edit config
copy config.example.json config.json
# Edit config.json: set your vault path, etc.

# 4. Run
npx electron .
```

> ⚠️ **Do NOT double-click `main.js`** — Windows will open it with Script Host and show a syntax error. Always run via `npx electron .`

## Config

Copy `config.example.json` → `config.json` and adjust:

| Key | Description |
|-----|-------------|
| `vault` | Path to your Obsidian vault folder |
| `brain` | `"local"` (Ollama) or `"claude"` (Claude Code CLI) |
| `localModel` | Ollama model name, e.g. `gemma3:12b` |
| `claudePath` | Full path to `claude.exe` (only if brain = claude) |
| `whisperPython` | Path to python with faster-whisper installed |

## Hotkeys

| Hotkey | Action |
|--------|--------|
| `Ctrl+Alt+Shift+A` | Open/close panel |
| `Ctrl+Alt+Shift+R` | Start/stop screen recording |
| `Ctrl+Alt+Shift+M` | Record voice note |

## License

MIT
