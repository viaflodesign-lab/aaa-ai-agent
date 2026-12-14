// Ndjek dritaren aktive me nje proces PowerShell qe punon vazhdimisht (pa module native).
const { spawn } = require('child_process');
const readline = require('readline');
const EventEmitter = require('events');

const PS = (interval) => `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class AAAW {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
}
"@
$shell = New-Object -ComObject Shell.Application
$descs = @{}
while ($true) {
  try {
    $h = [AAAW]::GetForegroundWindow()
    $sb = New-Object System.Text.StringBuilder 1024
    [void][AAAW]::GetWindowText($h, $sb, 1024)
    $title = $sb.ToString()
    $procId = 0
    [void][AAAW]::GetWindowThreadProcessId($h, [ref]$procId)
    $name = ''; $desc = ''
    try {
      $p = [System.Diagnostics.Process]::GetProcessById([int]$procId)
      $name = $p.ProcessName
      if ($descs.ContainsKey($name)) { $desc = $descs[$name] }
      else { try { $desc = $p.MainModule.FileVersionInfo.FileDescription } catch {}; $descs[$name] = $desc }
    } catch {}
    $path = ''
    if ($name -eq 'explorer') {
      $best = $null
      foreach ($w in $shell.Windows()) {
        try {
          if ([int64]$w.HWND -eq $h.ToInt64()) {
            $fp = $w.Document.Folder.Self.Path
            if (-not $best) { $best = $fp }
            if ($w.LocationName -and $title.StartsWith($w.LocationName)) { $best = $fp }
          }
        } catch {}
      }
      if ($best) { $path = $best }
    }
    $o = @{ t = $title; app = $name; desc = $desc; path = $path } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($o)
    [Console]::Out.Flush()
  } catch {}
  Start-Sleep -Seconds ${interval}
}
`;

class Tracker extends EventEmitter {
  constructor(intervalSec) { super(); this.interval = intervalSec; this.ps = null; this.stopped = false; }
  start() {
    this.stopped = false;
    const enc = Buffer.from(PS(this.interval), 'utf16le').toString('base64');
    this.ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { windowsHide: true });
    this.ps.stdout.setEncoding('utf8');
    const rl = readline.createInterface({ input: this.ps.stdout });
    rl.on('line', (line) => {
      try { this.emit('tick', JSON.parse(line.replace(/^﻿/, ''))); } catch (_) {}
    });
    this.ps.on('exit', () => { if (!this.stopped) setTimeout(() => this.start(), 3000); });
  }
  stop() { this.stopped = true; if (this.ps) try { this.ps.kill(); } catch (_) {} }
}

module.exports = Tracker;
