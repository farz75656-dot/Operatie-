const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, Notification, session, safeStorage, shell } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { FilterProxy, AppWatcher, SystemProxy, listOpenApps, normalizeDomain, normalizeApp, setScriptDir, IS_WIN } = require('./blocker');
const { Brain, MODELS } = require('./ai');
const { say } = require('./lines');
const { levelInfo, UNLOCKS, ACHIEVEMENTS, dayKey, streakOf } = require('./progress');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets');
const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', 'renderer');

if (process.env.LOCKIN_DATA_DIR) app.setPath('userData', process.env.LOCKIN_DATA_DIR);
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('app.lockin.study');

let store, proxy, watcher, sysProxy, brain;
let mainWin = null, buddyWin = null, tray = null;
let allowQuit = false;
let cursorTimer = null;
let lastSay = null;
const MIN = 60 * 1000;

// ---------------------------------------------------------------- timer state
const timer = {
  status: 'idle', // idle | running | paused | ready
  phase: 'focus', // focus | short | long
  round: 1, rounds: 4,
  duration: 0, endsAt: 0, remaining: 0,
  task: '', hardcore: false, blockSites: true, blockApps: true,
  blockedRound: 0, blockedSession: 0, startedAt: 0,
  flags: {}, nextEncourageAt: 0
};

const S = () => store.data.settings;
const P = () => store.data.profile;
const ST = () => store.data.stats;

function phaseMinutes(phase) {
  const s = S();
  if (phase === 'focus') return s.focusMin;
  if (phase === 'long') return s.longMin;
  return s.shortMin;
}

function remainingMs() {
  if (timer.status === 'running') return Math.max(0, timer.endsAt - Date.now());
  if (timer.status === 'paused' || timer.status === 'ready') return timer.remaining;
  return 0;
}

function today() {
  const k = dayKey();
  const days = ST().days;
  if (!days[k]) days[k] = { m: 0, r: 0, b: 0 };
  return days[k];
}

// ---------------------------------------------------------------- public state
function publicState() {
  const s = { ...S() };
  const st = ST();
  const lvl = levelInfo(st.xp);
  const streak = streakOf(st.days);
  const keys = Object.keys(st.days).sort().slice(-200);
  const days = {};
  for (const k of keys) days[k] = st.days[k];
  return {
    platform: process.platform,
    isWin: IS_WIN,
    version: app.getVersion(),
    settings: s,
    profile: { ...P() },
    stats: {
      xp: st.xp, level: lvl.level, xpIn: lvl.xpIn, xpNeed: lvl.xpNeed,
      totalMinutes: st.totalMinutes, totalRounds: st.totalRounds, totalBlocked: st.totalBlocked,
      totalPlans: st.totalPlans, chats: st.chats, streak, bestStreak: Math.max(st.bestStreak, streak),
      today: today(), days
    },
    unlocks: UNLOCKS.map((u) => ({ ...u, unlocked: lvl.level >= u.level })),
    achievements: ACHIEVEMENTS.map((a) => ({ ...a, unlocked: !!st.achievements[a.id], at: st.achievements[a.id] || null })),
    timer: { ...timer, flags: undefined, remaining: remainingMs(), now: Date.now() },
    lockActive: timer.status !== 'idle',
    filtering: timer.status !== 'idle' && isFocusLocked(),
    ai: { hasKey: !!getApiKey(), model: s.aiModel, models: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label })) },
    recentBlocked: store.data.runtime.recentBlocked.slice(0, 30),
    lastSay
  };
}

let broadcastQueued = false;
function broadcast() {
  if (broadcastQueued) return;
  broadcastQueued = true;
  setImmediate(() => {
    broadcastQueued = false;
    const st = publicState();
    for (const w of [mainWin, buddyWin]) if (w && !w.isDestroyed()) w.webContents.send('state', st);
    updateTray();
    updateBuddyVisibility();
  });
}

function send(channel, payload) {
  for (const w of [mainWin, buddyWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// ---------------------------------------------------------------- buddy speech
function botSay(text, opts = {}) {
  lastSay = { text, mood: opts.mood || null, reaction: opts.reaction || null, at: Date.now(), ms: opts.ms || null, ephemeral: !!opts.ephemeral };
  send('bot:say', lastSay);
}

function sayKey(key, vars = {}, opts = {}) {
  botSay(say(key, { name: P().userName, ...vars }), opts);
}

function notify(title, body) {
  if (!S().notifications || !Notification.isSupported()) return;
  if (mainWin && mainWin.isVisible() && mainWin.isFocused()) return;
  try { new Notification({ title, body, icon: nativeImage.createFromPath(path.join(ASSETS, 'icon.png')), silent: true }).show(); } catch (_) {}
}

// ---------------------------------------------------------------- XP + achievements
function unlockAchievement(id) {
  const st = ST();
  if (st.achievements[id]) return;
  st.achievements[id] = Date.now();
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (a) {
    sayKey('achievement', { item: a.name }, { mood: 'happy', reaction: 'jump' });
    send('achievement', a);
  }
}

function addXP(n) {
  const st = ST();
  const before = levelInfo(st.xp).level;
  st.xp += Math.max(0, Math.round(n));
  const after = levelInfo(st.xp).level;
  if (after > before) {
    sayKey('levelUp', { level: after }, { mood: 'love', reaction: 'jump' });
    send('celebrate', { big: true, levelUp: after });
    for (const u of UNLOCKS) {
      if (u.level > before && u.level <= after) sayKey('unlock', { item: `${u.name} ${u.type === 'color' ? 'palette' : 'effect'}` }, { mood: 'happy' });
    }
    if (after >= 5) unlockAchievement('lvl5');
    if (after >= 10) unlockAchievement('lvl10');
  }
}

function checkAchievements(ctx = {}) {
  const st = ST();
  const d = today();
  const streak = streakOf(st.days);
  if (streak > st.bestStreak) st.bestStreak = streak;
  if (st.totalRounds >= 1) unlockAchievement('first');
  if (d.m >= 60) unlockAchievement('hour');
  if (d.m >= 180) unlockAchievement('marathon');
  if (streak >= 3) unlockAchievement('streak3');
  if (streak >= 7) unlockAchievement('streak7');
  if (streak >= 30) unlockAchievement('streak30');
  if (st.totalBlocked >= 25) unlockAchievement('wall');
  if (st.totalMinutes >= 600) unlockAchievement('ten');
  if (st.totalMinutes >= 3000) unlockAchievement('fifty');
  if (st.chats >= 10) unlockAchievement('chat');
  if (ctx.roundDone) {
    const h = new Date().getHours();
    if (h < 8 && h >= 4) unlockAchievement('bird');
    if (h >= 22 || h < 4) unlockAchievement('owl');
    if (timer.hardcore) unlockAchievement('hardcore');
  }
  if (ctx.planDone) {
    if (timer.rounds >= 2) unlockAchievement('plan');
    if (timer.rounds >= 3 && timer.blockedSession === 0) unlockAchievement('zen');
  }
}

function creditFocus(minutes, roundDone) {
  if (minutes <= 0 && !roundDone) return;
  const st = ST();
  const d = today();
  d.m += minutes;
  st.totalMinutes += minutes;
  if (roundDone) { d.r += 1; st.totalRounds += 1; }
}

// ---------------------------------------------------------------- restrictions
function isFocusLocked() {
  if (timer.status === 'idle') return false;
  if (timer.phase !== 'focus' && S().unlockDuringBreaks) return false;
  return true;
}

function siteRules() {
  const s = S();
  return { mode: s.sitesMode, allowed: s.allowedSites, blocked: s.blockedSites, helpers: s.smartHelpers };
}

function appRules(over = {}) {
  const s = S();
  return { mode: s.appsMode, allowed: s.allowedApps, blocked: s.blockedApps, hardcore: over.hardcore ?? timer.hardcore };
}

async function engageRestrictions() {
  proxy.setRules(siteRules());
  watcher.setRules(appRules());
  if (timer.blockSites) {
    try {
      const port = await proxy.start();
      await sysProxy.enable(port);
    } catch (e) { console.error('proxy start failed', e); }
  }
  applyPhaseRestrictions();
}

function applyPhaseRestrictions() {
  const locked = isFocusLocked();
  proxy.setFiltering(locked);
  if (locked && timer.blockApps) watcher.start();
  else watcher.stop();
}

async function disengageRestrictions() {
  watcher.stop();
  try { await sysProxy.disable(); } catch (e) { console.error(e); }
  proxy.stop();
}

function registerDistraction() {
  timer.blockedRound++;
  timer.blockedSession++;
  ST().totalBlocked++;
  today().b++;
  checkAchievements();
  store.save();
  broadcast();
}

const lastBlockedSay = new Map();
function onSiteBlocked(host) {
  const rt = store.data.runtime;
  const list = rt.recentBlocked;
  const i = list.findIndex((x) => x.host === host);
  const entry = i >= 0 ? list.splice(i, 1)[0] : { host, count: 0 };
  entry.count++;
  entry.at = Date.now();
  list.unshift(entry);
  if (list.length > 40) list.length = 40;
  store.save();
  if (!isFocusLocked() || !proxy.isDistraction(host)) { broadcast(); return; }
  const last = lastBlockedSay.get(host) || 0;
  if (Date.now() - last < 20000) return;
  lastBlockedSay.set(host, Date.now());
  registerDistraction();
  sayKey('blockedSite', { site: host, task: timer.task }, { mood: 'alert', reaction: 'shake' });
  send('blocked', { kind: 'site', name: host });
}

const lastClosedSay = new Map();
function onAppClosed(name) {
  const last = lastClosedSay.get(name) || 0;
  if (Date.now() - last < 20000) return;
  lastClosedSay.set(name, Date.now());
  registerDistraction();
  const pretty = name.charAt(0).toUpperCase() + name.slice(1);
  sayKey('closedApp', { app: pretty }, { mood: 'alert', reaction: 'shake' });
  send('blocked', { kind: 'app', name: pretty });
}

// ---------------------------------------------------------------- timer engine
function chattyGap() {
  const c = S().chattiness;
  if (c === 'quiet') return null;
  const [lo, hi] = c === 'chatty' ? [4, 7] : [8, 13];
  return (lo + Math.random() * (hi - lo)) * MIN;
}

function loadPhase(phase) {
  timer.phase = phase;
  timer.duration = phaseMinutes(phase) * MIN;
  timer.remaining = timer.duration;
  timer.flags = {};
  if (phase === 'focus') timer.blockedRound = 0;
}

function beginPhase(phase) {
  loadPhase(phase);
  timer.status = 'running';
  timer.endsAt = Date.now() + timer.duration;
  const gap = chattyGap();
  timer.nextEncourageAt = gap ? Date.now() + gap : Infinity;
  applyPhaseRestrictions();
  if (phase !== 'focus') {
    setTimeout(() => { if (timer.status === 'running' && timer.phase === phase) sayKey('breakTips', {}, { mood: 'sleepy' }); }, 9000);
  }
  broadcast();
}

async function startSession(opts = {}) {
  if (timer.status !== 'idle') return { ok: false, error: 'A session is already running.' };
  const s = S();
  if (opts.focusMin) s.focusMin = clamp(Math.round(opts.focusMin), 1, 240);
  if (opts.rounds) s.rounds = clamp(Math.round(opts.rounds), 1, 12);
  if (typeof opts.blockSites === 'boolean') s.blockSites = opts.blockSites;
  if (typeof opts.blockApps === 'boolean') s.blockApps = opts.blockApps;
  if (typeof opts.hardcore === 'boolean') s.hardcore = opts.hardcore;
  Object.assign(timer, {
    round: 1, rounds: s.rounds, task: String(opts.task || '').slice(0, 80), hardcore: s.hardcore,
    blockSites: s.blockSites, blockApps: s.blockApps, blockedSession: 0, startedAt: Date.now()
  });
  store.save();
  beginPhase('focus');
  await engageRestrictions();
  if (timer.hardcore) sayKey('hardcoreStart', {}, { mood: 'focused', reaction: 'jump' });
  else if (timer.task) sayKey('start', { min: s.focusMin, task: timer.task }, { mood: 'excited', reaction: 'jump' });
  else sayKey('startNoTask', { min: s.focusMin }, { mood: 'excited', reaction: 'jump' });
  broadcast();
  return { ok: true };
}

function completePhase() {
  if (timer.phase === 'focus') {
    const minutes = Math.round(timer.duration / MIN);
    creditFocus(minutes, true);
    let xp = minutes + 10;
    if (timer.blockedRound === 0) xp += 5;
    if (timer.hardcore) xp += 5;
    addXP(xp);
    checkAchievements({ roundDone: true });
    send('sound', 'complete');
    if (timer.round >= timer.rounds) { finishPlan(xp); return; }
    sayKey('roundDone', { xp }, { mood: 'love', reaction: 'jump' });
    send('celebrate', { big: false, xp });
    notify('Round complete', `+${xp} XP. Take a break.`);
    const next = timer.round % S().longEvery === 0 ? 'long' : 'short';
    if (S().autoStartBreaks) beginPhase(next);
    else { loadPhase(next); timer.status = 'ready'; applyPhaseRestrictions(); }
  } else {
    timer.round++;
    send('sound', 'breakOver');
    if (S().autoStartFocus) {
      beginPhase('focus');
      sayKey('breakOver', { round: timer.round, rounds: timer.rounds }, { mood: 'excited', reaction: 'jump' });
    } else {
      loadPhase('focus');
      timer.status = 'ready';
      applyPhaseRestrictions();
      sayKey('breakOverManual', { round: timer.round }, { mood: 'happy' });
    }
    notify('Break is over', `Round ${timer.round} of ${timer.rounds}.`);
  }
  store.save();
  broadcast();
}

async function finishPlan(lastXp) {
  const st = ST();
  st.totalPlans++;
  if (timer.rounds >= 2) addXP(25);
  checkAchievements({ planDone: true });
  const minutes = today().m;
  sayKey('planDone', { minutes }, { mood: 'love', reaction: 'jump', ms: 9000 });
  send('celebrate', { big: true, xp: lastXp + (timer.rounds >= 2 ? 25 : 0), done: true });
  notify('Session complete', `${minutes} focused minutes today.`);
  await endSession(false);
}

async function endSession(early) {
  if (timer.status === 'idle') return;
  if (early && timer.phase === 'focus' && timer.status !== 'ready') {
    const done = Math.floor((timer.duration - remainingMs()) / MIN);
    if (done > 0) { creditFocus(done, false); addXP(done); checkAchievements(); }
    sayKey(done > 0 ? 'endedEarly' : 'endedEarlyZero', { min: done }, { mood: 'sad' });
  }
  timer.status = 'idle';
  timer.phase = 'focus';
  timer.flags = {};
  await disengageRestrictions();
  store.save();
  broadcast();
}

function tick() {
  if (timer.status !== 'running') return;
  const now = Date.now();
  const rem = timer.endsAt - now;
  const f = timer.flags;
  if (rem <= 0) { completePhase(); return; }
  if (timer.phase === 'focus') {
    const left = Math.ceil(rem / MIN);
    if (timer.duration >= 10 * MIN && !f.half && rem <= timer.duration / 2 && rem > 5.5 * MIN) { f.half = true; sayKey('half', { left }, { mood: 'excited', reaction: 'wiggle' }); timer.nextEncourageAt = Math.max(timer.nextEncourageAt, now + 3 * MIN); }
    if (timer.duration >= 10 * MIN && !f.five && rem <= 5 * MIN) { f.five = true; sayKey('five', {}, { mood: 'focused', reaction: 'wiggle' }); }
    if (timer.duration >= 3 * MIN && !f.one && rem <= 60 * 1000) { f.one = true; sayKey('one', {}, { mood: 'focused' }); }
    if (now >= timer.nextEncourageAt && rem > 2 * MIN) {
      sayKey('encourage', {}, { mood: 'happy' });
      const gap = chattyGap();
      timer.nextEncourageAt = gap ? now + gap : Infinity;
    }
  } else if (!f.soon && rem <= 30 * 1000 && timer.duration > MIN) {
    f.soon = true;
    sayKey('breakEndsSoon', {}, { mood: 'happy', reaction: 'wiggle' });
  }
}

function pauseSession() {
  if (timer.status !== 'running' || timer.hardcore) return { ok: false };
  timer.remaining = remainingMs();
  timer.status = 'paused';
  sayKey('paused', {}, { mood: 'neutral' });
  broadcast();
  return { ok: true };
}

function resumeSession() {
  if (timer.status !== 'paused' && timer.status !== 'ready') return { ok: false };
  const wasReady = timer.status === 'ready';
  timer.status = 'running';
  timer.endsAt = Date.now() + timer.remaining;
  if (wasReady) {
    const gap = chattyGap();
    timer.nextEncourageAt = gap ? Date.now() + gap : Infinity;
    if (timer.phase === 'focus') sayKey('breakOver', { round: timer.round, rounds: timer.rounds }, { mood: 'excited', reaction: 'jump' });
  } else sayKey('resumed', {}, { mood: 'excited' });
  applyPhaseRestrictions();
  broadcast();
  return { ok: true };
}

function phraseOk(phrase) {
  const want = String(S().emergencyPhrase || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const got = String(phrase || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return want.length > 0 && got === want;
}

// ---------------------------------------------------------------- API key storage
function getApiKey() {
  const sec = store.data.secure;
  if (sec.apiKeyEnc && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(sec.apiKeyEnc, 'base64')); } catch (_) { return ''; }
  }
  return sec.apiKeyPlain || process.env.ANTHROPIC_API_KEY || '';
}

function setApiKey(key) {
  const sec = store.data.secure;
  const k = String(key || '').trim();
  sec.apiKeyEnc = '';
  sec.apiKeyPlain = '';
  if (k) {
    if (safeStorage.isEncryptionAvailable()) sec.apiKeyEnc = safeStorage.encryptString(k).toString('base64');
    else sec.apiKeyPlain = k;
  }
  brain.reset();
  store.flush();
}

// ---------------------------------------------------------------- windows
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function iconPath(name = 'icon.png') { return path.join(ASSETS, name); }

function createMainWindow(showNow) {
  mainWin = new BrowserWindow({
    width: 1200, height: 800, minWidth: 980, minHeight: 680,
    frame: false, show: false, backgroundColor: '#08090a', title: 'LockIn',
    icon: iconPath(), autoHideMenuBar: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  mainWin.loadFile(path.join(RENDERER, 'index.html'));
  mainWin.once('ready-to-show', () => { if (showNow) mainWin.show(); });
  mainWin.on('close', (e) => {
    if (!allowQuit) {
      e.preventDefault();
      mainWin.hide();
      if (!store.data.runtime.toldTray) {
        store.data.runtime.toldTray = true;
        store.save();
        notify('LockIn is still running', 'It lives in the system tray. Right-click the icon to quit.');
      }
    }
  });
  for (const ev of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore']) mainWin.on(ev, () => updateBuddyVisibility());
  mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  mainWin.on('session-end', () => { allowQuit = true; cleanupSync(); });
}

function buddyDefaultPos() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - 300 - 12, y: wa.y + wa.height - 360 - 4 };
}

function createBuddyWindow() {
  let pos = store.data.runtime.buddyPos || buddyDefaultPos();
  const onScreen = screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return pos.x > b.x - 200 && pos.x < b.x + b.width - 60 && pos.y > b.y - 200 && pos.y < b.y + b.height - 60;
  });
  if (!onScreen) pos = buddyDefaultPos();
  buddyWin = new BrowserWindow({
    width: 300, height: 360, x: pos.x, y: pos.y,
    transparent: true, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    hasShadow: false, show: false, maximizable: false, minimizable: false, fullscreenable: false,
    backgroundColor: '#00000000', title: 'LockIn Buddy',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  buddyWin.setAlwaysOnTop(true, 'floating');
  buddyWin.setIgnoreMouseEvents(true, { forward: true });
  buddyWin.loadFile(path.join(RENDERER, 'buddy.html'));
  buddyWin.once('ready-to-show', () => updateBuddyVisibility());
  buddyWin.on('closed', () => { buddyWin = null; });
}

function wantBuddy() {
  const mode = S().buddyMode;
  if (mode === 'never' && !timer.hardcore) return false;
  if (mode === 'session' && timer.status === 'idle') return false;
  if (mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && !mainWin.isMinimized() && mainWin.isFocused()) return false;
  return true;
}

function updateBuddyVisibility() {
  if (!buddyWin || buddyWin.isDestroyed()) return;
  const want = wantBuddy();
  if (want && !buddyWin.isVisible()) {
    buddyWin.showInactive();
    buddyWin.setAlwaysOnTop(true, 'floating');
    startCursorTracking();
  } else if (!want && buddyWin.isVisible() && !buddyWin.isFocused()) {
    buddyWin.hide();
    stopCursorTracking();
  }
}

function startCursorTracking() {
  if (cursorTimer) return;
  let last = '';
  cursorTimer = setInterval(() => {
    if (!buddyWin || buddyWin.isDestroyed() || !buddyWin.isVisible()) return;
    const pt = screen.getCursorScreenPoint();
    const b = buddyWin.getBounds();
    const key = `${pt.x - b.x},${pt.y - b.y}`;
    if (key === last) return;
    last = key;
    buddyWin.webContents.send('cursor', { x: pt.x - b.x, y: pt.y - b.y });
  }, 70);
}

function stopCursorTracking() { clearInterval(cursorTimer); cursorTimer = null; }

function showMain() {
  if (!mainWin || mainWin.isDestroyed()) createMainWindow(true);
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

function fmt(ms) {
  const t = Math.ceil(ms / 1000);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

function updateTray() {
  if (!tray) return;
  const active = timer.status !== 'idle';
  const label = active ? `${timer.phase === 'focus' ? 'Focus' : 'Break'} · ${fmt(remainingMs())}` : 'LockIn: ready to study';
  tray.setToolTip(label);
  const menu = Menu.buildFromTemplate([
    { label, enabled: false },
    { type: 'separator' },
    { label: 'Open LockIn', click: showMain },
    { label: 'Show assistant', click: () => { if (S().buddyMode === 'never') S().buddyMode = 'always'; if (buddyWin) { buddyWin.showInactive(); startCursorTracking(); } broadcast(); } },
    { label: 'Restore normal internet now', enabled: !active || !timer.hardcore, click: () => fixInternet() },
    { type: 'separator' },
    { label: active && timer.hardcore ? 'Quit (needs unlock phrase)' : 'Quit LockIn', click: () => requestQuit() }
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  const img = nativeImage.createFromPath(iconPath(process.platform === 'win32' ? 'tray.png' : 'tray.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', showMain);
  updateTray();
  setInterval(() => { if (timer.status !== 'idle') updateTray(); }, 15000);
}

function requestQuit() {
  if (timer.status !== 'idle' && timer.hardcore) {
    showMain();
    send('ui:hardcoreQuit', true);
    return;
  }
  allowQuit = true;
  app.quit();
}

async function fixInternet() {
  if (timer.status !== 'idle') await endSession(true);
  await sysProxy.disable();
  proxy.stop();
}

let cleaned = false;
function cleanupSync() {
  if (cleaned) return;
  cleaned = true;
  try { watcher.stop(); } catch (_) {}
  try { sysProxy.disableSync(); } catch (_) {}
  try { proxy.stop(); } catch (_) {}
  try { store.flush(); } catch (_) {}
}

// ---------------------------------------------------------------- IPC
function sanitizeSettings(patch) {
  const s = S();
  const out = {};
  const locked = timer.status !== 'idle' && timer.hardcore;
  const ruleKeys = ['sitesMode', 'allowedSites', 'blockedSites', 'smartHelpers', 'appsMode', 'allowedApps', 'blockedApps', 'unlockDuringBreaks', 'emergencyPhrase'];
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in s)) continue;
    if (locked && ruleKeys.includes(k)) continue;
    if (['allowedSites', 'blockedSites'].includes(k)) out[k] = [...new Set((Array.isArray(v) ? v : []).map(normalizeDomain).filter(Boolean))].slice(0, 300);
    else if (['allowedApps', 'blockedApps'].includes(k)) out[k] = [...new Set((Array.isArray(v) ? v : []).map(normalizeApp).filter(Boolean))].slice(0, 300);
    else if (['focusMin', 'shortMin', 'longMin'].includes(k)) out[k] = clamp(Math.round(Number(v) || 1), 1, 240);
    else if (k === 'rounds') out[k] = clamp(Math.round(Number(v) || 1), 1, 12);
    else if (k === 'longEvery') out[k] = clamp(Math.round(Number(v) || 4), 2, 12);
    else if (['volume', 'ambientVolume'].includes(k)) out[k] = clamp(Number(v) || 0, 0, 1);
    else if (k === 'emergencyPhrase') { const p = String(v || '').trim().slice(0, 120); if (p.length >= 6) out[k] = p; }
    else out[k] = v;
  }
  return out;
}

function registerIpc() {
  ipcMain.handle('state:get', () => publicState());

  ipcMain.handle('settings:update', (_e, patch) => {
    const clean = sanitizeSettings(patch);
    Object.assign(S(), clean);
    if ('openAtLogin' in clean) {
      try { app.setLoginItemSettings({ openAtLogin: !!clean.openAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] }); } catch (_) {}
    }
    if (timer.status !== 'idle') {
      proxy.setRules(siteRules());
      watcher.setRules(appRules());
      applyPhaseRestrictions();
    }
    store.save();
    broadcast();
    return publicState();
  });

  ipcMain.handle('profile:update', (_e, patch) => {
    const p = P();
    const lvl = levelInfo(ST().xp).level;
    const ok = (id, type) => UNLOCKS.some((u) => u.id === id && u.type === type && u.level <= lvl);
    if (patch.userName !== undefined) p.userName = String(patch.userName).slice(0, 30).trim();
    if (patch.botName !== undefined) p.botName = String(patch.botName).slice(0, 20).trim() || 'Nova';
    if (patch.botColor && ok(patch.botColor, 'color')) p.botColor = patch.botColor;
    if (patch.accessory && ok(patch.accessory, 'effect')) p.accessory = patch.accessory;
    store.save();
    broadcast();
    return publicState();
  });

  ipcMain.handle('session:preview', async (_e, opts = {}) => {
    const blockApps = opts.blockApps ?? S().blockApps;
    if (!blockApps || !IS_WIN) return { closing: [] };
    const apps = await listOpenApps();
    const probe = new AppWatcher();
    probe.setRules(appRules({ hardcore: opts.hardcore ?? S().hardcore }));
    return { closing: apps.filter((a) => probe.shouldClose(a.name, true)) };
  });

  ipcMain.handle('session:start', (_e, opts) => startSession(opts));
  ipcMain.handle('session:pause', () => pauseSession());
  ipcMain.handle('session:resume', () => resumeSession());
  ipcMain.handle('session:skipBreak', () => {
    if (timer.status === 'idle' || timer.phase === 'focus' || timer.hardcore) return { ok: false };
    if (timer.status === 'ready') timer.status = 'running';
    completePhase();
    return { ok: true };
  });
  ipcMain.handle('session:stop', async (_e, { phrase } = {}) => {
    if (timer.status === 'idle') return { ok: true };
    if (timer.hardcore && !phraseOk(phrase)) return { ok: false, error: 'That doesn’t match your unlock phrase.' };
    await endSession(true);
    return { ok: true };
  });

  ipcMain.handle('apps:list', () => listOpenApps());

  ipcMain.handle('chat:send', async (_e, text) => {
    const msg = String(text || '').slice(0, 2000).trim();
    if (!msg) return { text: '', source: 'offline' };
    const st = ST();
    st.chats++;
    checkAchievements();
    store.save();
    const lvl = levelInfo(st.xp);
    const rem = remainingMs();
    const ctx = {
      userName: P().userName,
      status: timer.status === 'idle' ? 'not studying right now' : timer.status,
      phase: timer.status === 'idle' ? null : (timer.phase === 'focus' ? 'focus' : 'break'),
      task: timer.status === 'idle' ? '' : timer.task,
      minutesLeft: timer.status === 'idle' ? null : Math.ceil(rem / MIN),
      round: timer.status === 'idle' ? null : timer.round,
      rounds: timer.rounds,
      todayMinutes: today().m,
      streak: streakOf(st.days),
      level: lvl.level,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    const res = await brain.ask({ apiKey: getApiKey(), model: S().aiModel, botName: P().botName, message: msg, ctx });
    broadcast();
    return res;
  });

  ipcMain.handle('ai:setKey', (_e, key) => { setApiKey(key); broadcast(); return publicState(); });
  ipcMain.handle('ai:test', async (_e, { key, model } = {}) => brain.test({ apiKey: String(key || getApiKey() || '').trim(), model: model || S().aiModel }));

  ipcMain.on('buddy:ignoreMouse', (_e, ignore) => {
    if (buddyWin && !buddyWin.isDestroyed()) buddyWin.setIgnoreMouseEvents(!!ignore, { forward: true });
  });
  ipcMain.on('buddy:moveBy', (_e, { dx, dy }) => {
    if (!buddyWin || buddyWin.isDestroyed()) return;
    const [x, y] = buddyWin.getPosition();
    buddyWin.setPosition(Math.round(x + dx), Math.round(y + dy));
  });
  ipcMain.on('buddy:moved', () => {
    if (!buddyWin || buddyWin.isDestroyed()) return;
    const [x, y] = buddyWin.getPosition();
    store.data.runtime.buddyPos = { x, y };
    store.save();
  });
  ipcMain.on('buddy:focus', () => { if (buddyWin && !buddyWin.isDestroyed()) buddyWin.focus(); });
  ipcMain.on('buddy:poke', () => sayKey('poke', {}, { mood: 'happy', ephemeral: true, ms: 2200 }));
  ipcMain.on('buddy:hide', () => {
    if (timer.hardcore && timer.status !== 'idle') return;
    S().buddyMode = 'never';
    store.save();
    if (buddyWin) buddyWin.hide();
    broadcast();
  });
  ipcMain.on('app:showMain', () => showMain());

  ipcMain.on('win:minimize', () => mainWin && mainWin.minimize());
  ipcMain.on('win:maximize', () => { if (!mainWin) return; if (mainWin.isMaximized()) mainWin.unmaximize(); else mainWin.maximize(); });
  ipcMain.on('win:close', () => mainWin && mainWin.close());

  ipcMain.handle('app:quit', (_e, { phrase } = {}) => {
    if (timer.status !== 'idle' && timer.hardcore && !phraseOk(phrase)) return { ok: false, error: 'That phrase doesn’t match.' };
    allowQuit = true;
    setTimeout(() => app.quit(), 50);
    return { ok: true };
  });

  ipcMain.handle('blocked:clear', () => { store.data.runtime.recentBlocked = []; store.save(); broadcast(); return true; });
  ipcMain.handle('internet:fix', async () => { if (timer.hardcore && timer.status !== 'idle') return { ok: false }; await fixInternet(); broadcast(); return { ok: true }; });
  ipcMain.handle('stats:reset', () => {
    if (timer.status !== 'idle') return { ok: false };
    store.data.stats = { xp: 0, totalMinutes: 0, totalRounds: 0, totalBlocked: 0, totalPlans: 0, chats: 0, bestStreak: 0, days: {}, achievements: {} };
    const p = P();
    p.botColor = 'indigo';
    p.accessory = 'none';
    store.flush();
    broadcast();
    return { ok: true };
  });
  ipcMain.handle('greet', () => {
    const h = new Date().getHours();
    const key = h < 5 ? 'greetNight' : h < 12 ? 'greetMorning' : h < 18 ? 'greetDay' : h < 23 ? 'greetEvening' : 'greetNight';
    if (!lastSay || Date.now() - lastSay.at > 60000) sayKey(key, {}, { mood: 'happy', reaction: 'wave' });
    return true;
  });
}

// Older versions used a cartoon buddy and other theme names.
function migrateLook() {
  const st = store.data.settings;
  const p = store.data.profile;
  if (!['midnight', 'graphite', 'ember', 'glacier', 'rose', 'paper'].includes(st.theme)) st.theme = 'midnight';
  if (!UNLOCKS.some((u) => u.type === 'color' && u.id === p.botColor)) p.botColor = 'indigo';
  if (!UNLOCKS.some((u) => u.type === 'effect' && u.id === p.accessory)) p.accessory = 'none';
  if (p.botName === 'Pip') p.botName = 'Nova';
  store.save();
}

// ---------------------------------------------------------------- lifecycle
app.on('second-instance', () => showMain());

app.whenReady().then(async () => {
  store = new Store(app.getPath('userData'));
  setScriptDir(path.join(app.getPath('userData'), 'scripts'));
  migrateLook();
  proxy = new FilterProxy();
  watcher = new AppWatcher();
  sysProxy = new SystemProxy(store);
  brain = new Brain();
  proxy.on('blocked', onSiteBlocked);
  watcher.on('closed', onAppClosed);

  // LockIn's own traffic (the AI buddy) never goes through the study filter.
  try { await session.defaultSession.setProxy({ mode: 'direct' }); } catch (_) {}
  // If LockIn crashed during a session last time, put the internet settings back.
  try { await sysProxy.recover(); } catch (_) {}

  registerIpc();
  if (process.env.LOCKIN_DEBUG) global.__lockinDebug = { timer, completePhase: () => completePhase(), proxy: () => proxy, watcher: () => watcher, store: () => store };
  const hidden = process.argv.includes('--hidden');
  createMainWindow(!hidden);
  createBuddyWindow();
  createTray();
  setInterval(tick, 1000);

  // Gentle nudge when idle for a long time.
  let idleSince = Date.now();
  setInterval(() => {
    if (timer.status !== 'idle') { idleSince = Date.now(); return; }
    if (S().chattiness === 'quiet') return;
    if (Date.now() - idleSince > 45 * MIN) { idleSince = Date.now(); sayKey('idle', {}, { mood: 'happy', reaction: 'wave' }); }
  }, 60000);
});

app.on('before-quit', (e) => {
  if (timer.status !== 'idle' && timer.hardcore && !allowQuit) {
    e.preventDefault();
    showMain();
    send('ui:hardcoreQuit', true);
    return;
  }
  allowQuit = true;
  cleanupSync();
});

app.on('window-all-closed', () => { /* keep running in the tray */ });

process.on('uncaughtException', (err) => { console.error('uncaught', err); });
