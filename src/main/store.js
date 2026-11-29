// Tiny JSON store with debounced writes + deep-merged defaults.
const fs = require('fs');
const path = require('path');

const DEFAULT_ALLOWED_SITES = [
  'google.com', 'wikipedia.org', 'khanacademy.org', 'quizlet.com', 'wolframalpha.com',
  'desmos.com', 'office.com', 'microsoft365.com', 'notion.so', 'duolingo.com',
  'chatgpt.com', 'claude.ai', 'coursera.org', 'edx.org', 'github.com', 'stackoverflow.com'
];

const DEFAULT_BLOCKED_SITES = [
  'youtube.com', 'tiktok.com', 'instagram.com', 'facebook.com', 'twitter.com', 'x.com',
  'reddit.com', 'netflix.com', 'twitch.tv', 'discord.com', 'snapchat.com', 'pinterest.com',
  'roblox.com', '9gag.com', 'primevideo.com', 'disneyplus.com', 'tumblr.com', 'store.steampowered.com'
];

const DEFAULT_ALLOWED_APPS = [
  'chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi',
  'winword', 'excel', 'powerpnt', 'onenote', 'onenoteim', 'outlook',
  'notepad', 'notepad++', 'code', 'notion', 'obsidian', 'acrobat', 'acrord32',
  'sumatrapdf', 'calculatorapp', 'calc', 'mspaint', 'anki', 'teams', 'ms-teams', 'zoom'
];

const DEFAULT_BLOCKED_APPS = [
  'discord', 'steam', 'steamwebhelper', 'epicgameslauncher', 'battle.net', 'riotclientservices',
  'leagueclient', 'valorant', 'minecraft', 'minecraftlauncher', 'robloxplayerbeta', 'spotify',
  'telegram', 'whatsapp', 'netflix', 'tiktok', 'instagram', 'xboxapp', 'gamebar'
];

const DEFAULTS = {
  version: 1,
  settings: {
    focusMin: 25,
    shortMin: 5,
    longMin: 15,
    rounds: 4,
    longEvery: 4,
    autoStartBreaks: true,
    autoStartFocus: true,
    unlockDuringBreaks: true,
    blockSites: true,
    blockApps: true,
    hardcore: false,
    sitesMode: 'allow',
    allowedSites: DEFAULT_ALLOWED_SITES,
    blockedSites: DEFAULT_BLOCKED_SITES,
    smartHelpers: true,
    appsMode: 'allow',
    allowedApps: DEFAULT_ALLOWED_APPS,
    blockedApps: DEFAULT_BLOCKED_APPS,
    theme: 'midnight',
    chime: true,
    volume: 0.6,
    ambient: null,
    ambientVolume: 0.35,
    buddyMode: 'always', // always | session | never
    chattiness: 'normal', // quiet | normal | chatty
    notifications: true,
    openAtLogin: false,
    emergencyPhrase: 'I choose my future over distractions',
    aiModel: 'claude-opus-5-5',
    onboarded: false
  },
  profile: {
    userName: '',
    botName: 'Nova',
    botColor: 'indigo',
    accessory: 'none'
  },
  stats: {
    xp: 0,
    totalMinutes: 0,
    totalRounds: 0,
    totalBlocked: 0,
    totalPlans: 0,
    chats: 0,
    bestStreak: 0,
    days: {},
    achievements: {}
  },
  secure: {
    apiKeyEnc: '',
    apiKeyPlain: ''
  },
  runtime: {
    proxyBackup: null,
    proxyActive: false,
    buddyPos: null,
    recentBlocked: []
  }
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

function merge(defaults, saved) {
  if (!isObj(defaults)) return saved === undefined ? defaults : saved;
  const out = {};
  const keys = new Set([...Object.keys(defaults), ...Object.keys(saved || {})]);
  for (const k of keys) {
    const d = defaults[k];
    const s = saved ? saved[k] : undefined;
    if (isObj(d) && Object.keys(d).length > 0) out[k] = merge(d, isObj(s) ? s : {});
    else out[k] = s === undefined ? (Array.isArray(d) ? [...d] : (isObj(d) ? { ...d } : d)) : s;
  }
  return out;
}

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'lockin-data.json');
    this.dir = dir;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { saved = {}; }
    this.data = merge(DEFAULTS, saved);
    this._timer = null;
  }
  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 400);
  }
  flush() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('store write failed', e); }
  }
}

module.exports = { Store, DEFAULTS, DEFAULT_ALLOWED_SITES, DEFAULT_BLOCKED_SITES, DEFAULT_ALLOWED_APPS, DEFAULT_BLOCKED_APPS };
