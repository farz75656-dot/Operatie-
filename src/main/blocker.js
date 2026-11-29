// Website + app restriction engine.
//  - Websites: a local filtering HTTP(S) proxy, registered as the Windows system proxy
//    while Study Mode is on. Chrome, Edge, Brave, Opera and Firefox (default settings) obey it.
//  - Apps: a hidden PowerShell scanner reports running processes; anything not allowed is closed.
//  - Safety: the original proxy settings are backed up and restored on exit, on crash
//    (an orphaned guardian process watches the app), and on next launch.
const { EventEmitter } = require('events');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const IS_WIN = process.platform === 'win32';

// Domains that allowed sites commonly depend on (CDNs, logins, certificates, fonts).
const HELPER_DOMAINS = [
  'gstatic.com', 'googleapis.com', 'googleusercontent.com', 'ggpht.com', 'gvt1.com', 'gvt2.com',
  'recaptcha.net', 'hcaptcha.com', 'cloudflare.com', 'cloudflareinsights.com', 'jsdelivr.net',
  'unpkg.com', 'akamaized.net', 'akamaihd.net', 'akamai.net', 'edgekey.net', 'edgesuite.net',
  'cloudfront.net', 'fastly.net', 'fastly.com', 'azureedge.net', 'msecnd.net', 'msauth.net',
  'msftauth.net', 'live.com', 'microsoftonline.com', 'microsoft.com', 'windows.net', 'office.net',
  'sharepoint.com', 'onedrive.com', 'digicert.com', 'pki.goog', 'lencr.org', 'letsencrypt.org',
  'sectigo.com', 'usertrust.com', 'globalsign.com', 'mozilla.net', 'mozilla.org', 'firefox.com',
  'typekit.net', 'fontawesome.com', 'bootstrapcdn.com', 'jquery.com', 'kastatic.org',
  'kasandbox.org', 'wikimedia.org', 'wikidata.org', 'quizletcdn.com', 'notion-static.com',
  'oaistatic.com', 'oaiusercontent.com', 'openai.com', 'anthropic.com', 'githubassets.com',
  'githubusercontent.com', 'sstatic.net', 'wolframcdn.com', 'msftconnecttest.com', 'msftncsi.com'
];

// Never closed, whatever the rules say.
const SAFE_APPS = new Set([
  'explorer', 'applicationframehost', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost',
  'searchapp', 'searchui', 'textinputhost', 'lockapp', 'dwm', 'csrss', 'winlogon', 'ctfmon', 'sihost',
  'taskhostw', 'runtimebroker', 'systemsettings', 'taskmgr', 'securityhealthsystray',
  'securityhealthhost', 'conhost', 'openconsole', 'msedgewebview2', 'system', 'idle', 'registry',
  'smss', 'services', 'lsass', 'svchost', 'fontdrvhost', 'wininit', 'logonui', 'consent', 'dllhost',
  'electron', 'lockin', 'widgets', 'shellhost', 'useroobebroker', 'credentialuibroker'
]);

// Extra apps closed in Hardcore mode (so the lock can't be switched off mid-session).
const HARDCORE_KILL = ['taskmgr', 'procexp', 'procexp64', 'processhacker', 'systeminformer', 'regedit', 'systemsettings'];

// ---------- helpers ----------
function normalizeDomain(input) {
  let d = String(input || '').trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').replace(/^\*\./, '');
  d = d.split('/')[0].split('?')[0].split('#')[0];
  d = d.replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return d;
}

function normalizeApp(input) {
  return String(input || '').trim().toLowerCase().replace(/\.exe$/, '');
}

function domainMatches(host, list) {
  for (const d of list) {
    if (!d) continue;
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

function isPrivateHost(host) {
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || !host.includes('.')) return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

function psQuote(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }

// Scripts are written as plain, readable .ps1 files in LockIn's data folder (no encoded commands).
let SCRIPT_DIR = path.join(require('os').tmpdir(), 'LockIn-scripts');
function setScriptDir(dir) { SCRIPT_DIR = dir; }
const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'];
const PS_HEADER = "# Written by LockIn (study mode). Safe to delete when LockIn is not running.\r\n$ErrorActionPreference = 'SilentlyContinue'\r\ntry { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}\r\n";

function writeScript(name, script) {
  fs.mkdirSync(SCRIPT_DIR, { recursive: true });
  const file = path.join(SCRIPT_DIR, name + '.ps1');
  // UTF-8 with BOM so Windows PowerShell 5.1 reads non-ASCII paths correctly.
  fs.writeFileSync(file, '\ufeff' + PS_HEADER + script.replace(/\r?\n/g, '\r\n'), 'utf8');
  return file;
}

function runPS(script, timeoutMs = 20000, name = 'lockin-task') {
  return new Promise((resolve) => {
    if (!IS_WIN) return resolve({ code: -1, stdout: '', stderr: 'not windows' });
    let out = '', err = '';
    let file;
    try { file = writeScript(name, script); } catch (e) { return resolve({ code: -1, stdout: '', stderr: String(e) }); }
    const p = spawn('powershell.exe', [...PS_ARGS, file], { windowsHide: true });
    const t = setTimeout(() => { try { p.kill(); } catch (_) {} }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, stdout: out, stderr: String(e) }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code, stdout: out, stderr: err }); });
  });
}

function runPSSync(script, name = 'lockin-restore') {
  if (!IS_WIN) return;
  try { spawnSync('powershell.exe', [...PS_ARGS, writeScript(name, script)], { windowsHide: true, timeout: 15000 }); } catch (_) {}
}

const REG = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const PS_REFRESH = `
try {
  Add-Type -Namespace LockIn -Name WinInet -MemberDefinition '[DllImport("wininet.dll", SetLastError = true)] public static extern bool InternetSetOption(IntPtr h, int o, IntPtr b, int l);' -ErrorAction SilentlyContinue
  [LockIn.WinInet]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null
  [LockIn.WinInet]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null
} catch {}
`;

function restoreScript(backup) {
  const b = backup || { ProxyEnable: 0 };
  const lines = [`$k = ${psQuote(REG)}`,
    "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce' -Name 'LockInRestoreInternet' -ErrorAction SilentlyContinue"];
  const set = (name, val, dword) => {
    if (val === null || val === undefined) lines.push(`Remove-ItemProperty -Path $k -Name ${name} -ErrorAction SilentlyContinue`);
    else if (dword) lines.push(`Set-ItemProperty -Path $k -Name ${name} -Value ${Number(val) ? 1 : 0} -Type DWord`);
    else lines.push(`Set-ItemProperty -Path $k -Name ${name} -Value ${psQuote(val)}`);
  };
  set('ProxyEnable', b.ProxyEnable ?? 0, true);
  set('ProxyServer', b.ProxyServer, false);
  set('ProxyOverride', b.ProxyOverride, false);
  set('AutoConfigURL', b.AutoConfigURL, false);
  return lines.join('\n') + '\n' + PS_REFRESH;
}

// ---------- the filtering proxy ----------
class FilterProxy extends EventEmitter {
  constructor() {
    super();
    this.server = null;
    this.port = 0;
    this.sockets = new Set();
    this.tunnels = new Set();
    this.filtering = true;
    this.rules = { mode: 'allow', allowed: [], blocked: [], helpers: true };
  }

  setRules(r) {
    this.rules = {
      mode: r.mode === 'block' ? 'block' : 'allow',
      allowed: (r.allowed || []).map(normalizeDomain).filter(Boolean),
      blocked: (r.blocked || []).map(normalizeDomain).filter(Boolean),
      helpers: r.helpers !== false
    };
    this._cutDisallowed();
  }

  setFiltering(on) {
    this.filtering = !!on;
    this._cutDisallowed();
  }

  isAllowed(hostRaw) {
    if (!this.filtering) return true;
    const host = normalizeDomain(hostRaw).replace(/^\[|\]$/g, '');
    if (!host || isPrivateHost(host)) return true;
    const r = this.rules;
    if (r.mode === 'block') return !domainMatches(host, r.blocked);
    if (domainMatches(host, r.allowed)) return true;
    if (r.helpers && domainMatches(host, HELPER_DOMAINS)) return true;
    return false;
  }

  isDistraction(hostRaw) {
    return domainMatches(normalizeDomain(hostRaw), this.rules.blocked);
  }

  _cutDisallowed() {
    for (const t of this.tunnels) {
      if (!this.isAllowed(t.host)) { try { t.client.destroy(); t.upstream.destroy(); } catch (_) {} }
    }
  }

  start() {
    if (this.server) return Promise.resolve(this.port);
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._onRequest(req, res));
      server.on('connect', (req, socket, head) => this._onConnect(req, socket, head));
      server.on('connection', (s) => { this.sockets.add(s); s.on('close', () => this.sockets.delete(s)); });
      server.on('clientError', (err, socket) => { try { socket.destroy(); } catch (_) {} });
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        this.port = server.address().port;
        resolve(this.port);
      });
    });
  }

  stop() {
    if (!this.server) return;
    for (const s of this.sockets) { try { s.destroy(); } catch (_) {} }
    for (const t of this.tunnels) { try { t.upstream.destroy(); } catch (_) {} }
    this.tunnels.clear();
    try { this.server.close(); } catch (_) {}
    this.server = null;
    this.port = 0;
  }

  _blocked(host) {
    this.emit('blocked', normalizeDomain(host));
  }

  _onConnect(req, client, head) {
    const target = req.url || '';
    const m = target.match(/^\[?([^\]]+?)\]?:(\d+)$/);
    const host = m ? m[1] : target;
    const port = m ? Number(m[2]) : 443;
    client.on('error', () => {});
    if (!this.isAllowed(host)) {
      client.end('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nBlocked by LockIn - you are in Study Mode.');
      this._blocked(host);
      return;
    }
    const upstream = net.connect(port, host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\nProxy-agent: LockIn\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.setNoDelay(true);
    const tunnel = { host, client, upstream };
    this.tunnels.add(tunnel);
    const done = () => { this.tunnels.delete(tunnel); try { client.destroy(); } catch (_) {} try { upstream.destroy(); } catch (_) {} };
    upstream.on('error', () => {
      try { if (!client.destroyed) client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'); } catch (_) {}
      done();
    });
    upstream.on('close', done);
    client.on('close', done);
  }

  _onRequest(req, res) {
    let url;
    try { url = new URL(req.url); } catch (_) { url = null; }
    if (!url || !/^https?:$/.test(url.protocol)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(blockedPage('LockIn filter is running', 'This local filter keeps your session free of distractions.'));
      return;
    }
    if (!this.isAllowed(url.hostname)) {
      this._blocked(url.hostname);
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(blockedPage(`${normalizeDomain(url.hostname)} is blocked`, 'You’re in a LockIn session. This site opens again when the session ends.'));
      return;
    }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    const preq = http.request({
      host: url.hostname, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers
    }, (pres) => { res.writeHead(pres.statusCode || 502, pres.headers); pres.pipe(res); });
    preq.on('error', () => { try { if (!res.headersSent) res.writeHead(502); res.end(); } catch (_) {} });
    req.pipe(preq);
  }
}

function blockedPage(title, sub) {
  return `<!doctype html><meta charset="utf-8"><title>Blocked</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#08090a;font-family:Inter,Segoe UI,system-ui,sans-serif;color:#f7f8f8;-webkit-font-smoothing:antialiased">
<div style="position:fixed;inset:0;background:radial-gradient(ellipse 60% 40% at 50% -10%,rgba(124,123,255,.18),transparent)"></div>
<div style="position:relative;text-align:center;max-width:460px;padding:24px">
<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#8a8f98" stroke-width="1.6" stroke-linecap="round"><rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"/></svg>
<h1 style="margin:14px 0 6px;font-size:20px;font-weight:600;letter-spacing:-.02em">${title}</h1><p style="margin:0;color:#8a8f98;font-size:14px;line-height:1.5">${sub}</p></div></body>`;
}

// ---------- the app watcher ----------
class AppWatcher extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.active = false;
    this.rules = { mode: 'block', allowed: new Set(), blocked: new Set(), hardcore: false };
    this.attempts = new Map(); // pid -> { count, first }
    this.selfNames = new Set([path.basename(process.execPath).toLowerCase().replace(/\.exe$/, ''), 'electron', 'lockin']);
    this.ignorePids = new Set([process.pid]);
    this._buf = '';
    this._timer = null;
  }

  setRules(r) {
    this.rules = {
      mode: r.mode === 'allow' ? 'allow' : 'block',
      allowed: new Set((r.allowed || []).map(normalizeApp)),
      blocked: new Set((r.blocked || []).map(normalizeApp)),
      hardcore: !!r.hardcore
    };
  }

  shouldClose(name, windowed) {
    const n = normalizeApp(name);
    if (!n || this.selfNames.has(n)) return false;
    if (this.rules.hardcore && HARDCORE_KILL.includes(n)) return true;
    if (SAFE_APPS.has(n)) return false;
    if (this.rules.blocked.has(n)) return true;
    if (this.rules.mode === 'allow' && windowed && !this.rules.allowed.has(n)) return true;
    return false;
  }

  start() {
    this.active = true;
    if (this.proc || this._timer) return;
    if (IS_WIN) this._spawnWin();
    else this._timer = setInterval(() => this._scanPosix(), 1500);
  }

  stop() {
    this.active = false;
    if (this.proc) { try { this.proc.kill(); } catch (_) {} this.proc = null; }
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this.attempts.clear();
  }

  _spawnWin() {
    const script = `
while ($true) {
  $s = (Get-Process | ForEach-Object {
    $p = $_
    try { '{0},{1},{2}' -f $p.Id, $p.ProcessName, [int]($p.MainWindowHandle -ne [IntPtr]::Zero) } catch { '{0},{1},0' -f $p.Id, $p.ProcessName }
  }) -join ';'
  try { [Console]::Out.WriteLine('P|' + $s); [Console]::Out.Flush() } catch { exit }
  Start-Sleep -Milliseconds 1500
}`;
    let file;
    try { file = writeScript('lockin-app-watch', script); } catch (_) { return; }
    const p = spawn('powershell.exe', [...PS_ARGS, file], { windowsHide: true });
    this.proc = p;
    this.ignorePids.add(p.pid);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (chunk) => {
      this._buf += chunk;
      let i;
      while ((i = this._buf.indexOf('\n')) >= 0) {
        const line = this._buf.slice(0, i).trim();
        this._buf = this._buf.slice(i + 1);
        if (line.startsWith('P|')) this._handle(this._parse(line.slice(2)));
      }
    });
    p.on('error', () => {});
    p.on('exit', () => {
      if (this.proc === p) this.proc = null;
      if (this.active) setTimeout(() => { if (this.active && !this.proc) this._spawnWin(); }, 2000);
    });
  }

  _parse(s) {
    const out = [];
    for (const part of s.split(';')) {
      const [pid, name, w] = part.split(',');
      if (pid && name) out.push({ pid: Number(pid), name, windowed: w === '1' });
    }
    return out;
  }

  _scanPosix() {
    const r = spawnSync('ps', ['-eo', 'pid=,comm='], { encoding: 'utf8' });
    if (r.status !== 0) return;
    const list = r.stdout.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(\d+)\s+(.+)$/);
      return m ? { pid: Number(m[1]), name: path.basename(m[2]), windowed: false } : null;
    }).filter(Boolean);
    this._handle(list);
  }

  _handle(list) {
    if (!this.active) return;
    const seen = new Set();
    for (const p of list) {
      seen.add(p.pid);
      if (this.ignorePids.has(p.pid)) continue;
      if (!this.shouldClose(p.name, p.windowed)) continue;
      const a = this.attempts.get(p.pid) || { count: 0, first: Date.now() };
      a.count++;
      this.attempts.set(p.pid, a);
      if (a.count === 1 || a.count >= 3) this._close(p.pid, a.count >= 3);
      if (a.count === 1) this.emit('closed', normalizeApp(p.name));
    }
    for (const pid of this.attempts.keys()) if (!seen.has(pid)) this.attempts.delete(pid);
  }

  _close(pid, force) {
    if (IS_WIN) {
      const args = force ? ['/F', '/T', '/PID', String(pid)] : ['/PID', String(pid)];
      try { spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' }).on('error', () => {}); } catch (_) {}
    } else {
      try { process.kill(pid, force ? 'SIGKILL' : 'SIGTERM'); } catch (_) {}
    }
  }
}

// One-shot list of apps that currently have a visible window.
async function listOpenApps() {
  if (!IS_WIN) return [];
  const r = await runPS(`
$list = @()
foreach ($p in Get-Process) {
  try {
    if ($p.MainWindowHandle -eq [IntPtr]::Zero) { continue }
    $d = ''
    try { $d = $p.Description } catch {}
    $list += [pscustomobject]@{ name = $p.ProcessName; title = $p.MainWindowTitle; desc = $d }
  } catch {}
}
ConvertTo-Json -InputObject @($list) -Compress`, 20000, 'lockin-list-apps');
  let arr = [];
  try { arr = JSON.parse(r.stdout.trim() || '[]'); } catch (_) { arr = []; }
  if (!Array.isArray(arr)) arr = [arr];
  const map = new Map();
  for (const a of arr) {
    const n = normalizeApp(a && a.name);
    if (!n || map.has(n)) continue;
    map.set(n, { name: n, title: (a.desc || a.title || n).toString().slice(0, 60) });
  }
  return [...map.values()].sort((x, y) => x.name.localeCompare(y.name));
}

// ---------- system proxy (Windows) ----------
class SystemProxy {
  constructor(store) {
    this.store = store;
    this.lockFile = path.join(store.dir, 'proxy.lock');
  }

  get active() { return !!this.store.data.runtime.proxyActive; }

  async readCurrent() {
    const r = await runPS(`$p = Get-ItemProperty -Path ${psQuote(REG)}
[ordered]@{ ProxyEnable = $p.ProxyEnable; ProxyServer = $p.ProxyServer; ProxyOverride = $p.ProxyOverride; AutoConfigURL = $p.AutoConfigURL } | ConvertTo-Json -Compress`, 20000, 'lockin-read-proxy');
    try { return JSON.parse(r.stdout.trim()); } catch (_) { return { ProxyEnable: 0, ProxyServer: null, ProxyOverride: null, AutoConfigURL: null }; }
  }

  async enable(port) {
    if (!IS_WIN) return false;
    const rt = this.store.data.runtime;
    if (!rt.proxyActive) {
      let backup = await this.readCurrent();
      // A leftover LockIn proxy from an earlier crash is never worth restoring.
      if (backup && /^127\.0\.0\.1:\d+$/.test(String(backup.ProxyServer || '')) && rt.lastPort &&
          String(backup.ProxyServer).endsWith(':' + rt.lastPort)) {
        backup = { ProxyEnable: 0, ProxyServer: null, ProxyOverride: null, AutoConfigURL: null };
      }
      rt.proxyBackup = backup;
    }
    rt.proxyActive = true;
    rt.lastPort = port;
    this.store.flush();
    try { fs.writeFileSync(this.lockFile, String(process.pid)); } catch (_) {}
    await runPS(`$k = ${psQuote(REG)}
Set-ItemProperty -Path $k -Name ProxyEnable -Value 1 -Type DWord
Set-ItemProperty -Path $k -Name ProxyServer -Value ${psQuote('127.0.0.1:' + port)}
Set-ItemProperty -Path $k -Name ProxyOverride -Value '<local>;localhost;127.0.0.1;::1'
Remove-ItemProperty -Path $k -Name AutoConfigURL -ErrorAction SilentlyContinue
$cmd = 'powershell.exe -NoProfile -WindowStyle Hidden -Command "$k=''HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings''; if((Get-ItemProperty $k).ProxyServer -eq ''127.0.0.1:${port}''){Set-ItemProperty $k ProxyEnable 0}"'
New-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce' -Force | Out-Null
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce' -Name 'LockInRestoreInternet' -Value $cmd
${PS_REFRESH}`, 20000, 'lockin-proxy-on');
    this._launchGuardian(rt.proxyBackup);
    return true;
  }

  async disable() {
    const rt = this.store.data.runtime;
    if (!rt.proxyActive) return;
    try { fs.unlinkSync(this.lockFile); } catch (_) {}
    await runPS(restoreScript(rt.proxyBackup), 20000, 'lockin-proxy-off');
    rt.proxyActive = false;
    rt.proxyBackup = null;
    this.store.flush();
  }

  disableSync() {
    const rt = this.store.data.runtime;
    if (!rt.proxyActive) return;
    try { fs.unlinkSync(this.lockFile); } catch (_) {}
    runPSSync(restoreScript(rt.proxyBackup));
    rt.proxyActive = false;
    rt.proxyBackup = null;
    this.store.flush();
  }

  // Crash recovery on launch.
  async recover() {
    if (this.active) await this.disable();
  }

  // A tiny orphaned PowerShell that restores the proxy if LockIn dies unexpectedly.
  _launchGuardian(backup) {
    if (!IS_WIN) return;
    const self = path.basename(process.execPath, '.exe');
    const guardian = `$lock = ${psQuote(this.lockFile)}
while ($true) {
  Start-Sleep -Seconds 2
  if (-not (Test-Path -LiteralPath $lock)) { exit }
  $p = Get-Process -Id ${process.pid}
  if (-not $p -or $p.ProcessName -ne ${psQuote(self)}) {
${restoreScript(backup)}
    Remove-Item -LiteralPath $lock -Force
    exit
  }
}`;
    try {
      const file = writeScript('lockin-guardian', guardian);
      // Start-Process detaches the guardian from LockIn's process tree, so it survives if LockIn is force-closed.
      const launcher = `Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${psQuote('"' + file + '"')}`;
      const p = spawn('powershell.exe', [...PS_ARGS, writeScript('lockin-guardian-start', launcher)], { windowsHide: true, detached: true, stdio: 'ignore' });
      p.on('error', () => {});
      p.unref();
    } catch (_) {}
  }
}

module.exports = {
  FilterProxy, AppWatcher, SystemProxy, listOpenApps, normalizeDomain, normalizeApp, setScriptDir,
  HELPER_DOMAINS, SAFE_APPS, IS_WIN
};
