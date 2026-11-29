/* LockIn — main window */
(() => {
  const api = window.lockin;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style') el.setAttribute('style', v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  };
  const icon = (id) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', '#' + id);
    s.append(u);
    return s;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };

  let S = null;
  const memo = {};
  const changed = (key, value) => { const j = JSON.stringify(value); if (memo[key] === j) return false; memo[key] = j; return true; };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const saveSettings = (patch) => api.updateSettings(patch).then(apply);
  const saveSettingsSoon = debounce(saveSettings, 350);
  const sfx = (name) => { if (S && S.settings.chime) Sounds.play(name); };
  const sliderFill = (el) => el.style.setProperty('--v', `${(Number(el.value) - Number(el.min || 0)) / ((Number(el.max || 1) - Number(el.min || 0)) || 1) * 100}%`);

  // ------------------------------------------------------------ orbs
  const mainOrb = new Orb($('#mainOrb'));
  const bigOrb = new Orb($('#bigOrb'));
  const miniOrb = new Orb($('#miniOrb'), { eyes: false });
  const orbs = [mainOrb, bigOrb, miniOrb];
  document.addEventListener('mousemove', (e) => { mainOrb.lookAtPoint(e.clientX, e.clientY); bigOrb.lookAtPoint(e.clientX, e.clientY); });
  for (const [o, sel] of [[mainOrb, '#mainOrb'], [bigOrb, '#bigOrb']]) {
    $(sel).addEventListener('click', () => { o.react(Math.random() < 0.5 ? 'flare' : 'swirl'); api.buddy.poke(); });
  }

  // ------------------------------------------------------------ messages (caption + feed + chat)
  const messages = [];
  const timeStr = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function renderMsg(m) {
    const cls = m.who === 'me' ? 'fm me' : `fm${m.event ? ' event' : ''}${m.alert ? ' alert' : ''}`;
    const el = h('div', { class: cls }, m.who === 'me' ? null : h('time', {}, timeStr(m.at)), m.text, m.src ? h('span', { class: 'src' }, m.src) : null);
    return el;
  }
  function pushMsg(m) {
    m.at = m.at || Date.now();
    messages.push(m);
    if (messages.length > 120) messages.shift();
    for (const box of [$('#feed'), $('#chatLog')]) {
      box.append(renderMsg(m));
      while (box.children.length > 120) box.firstChild.remove();
      box.scrollTop = box.scrollHeight;
    }
  }

  let capTimer = null;
  function caption(text, ms) {
    const c = $('#caption');
    $('span', c).textContent = text;
    c.classList.add('show');
    clearTimeout(capTimer);
    capTimer = setTimeout(() => c.classList.remove('show'), ms);
  }

  function say(item) {
    if (!item || !item.text) return;
    const ms = item.ms || Math.min(9000, Math.max(3500, 2400 + item.text.length * 45));
    caption(item.text, ms);
    if (!item.ephemeral) pushMsg({ who: 'bot', text: item.text, event: true, alert: item.mood === 'alert', at: item.at });
    orbs.forEach((o) => { if (item.mood) o.flashMood(item.mood, Math.min(ms, 5000)); if (item.reaction) o.react(item.reaction); });
    mainOrb.speak(Math.min(ms, 3000));
  }

  // ------------------------------------------------------------ navigation
  const PAGES = ['focus', 'rules', 'stats', 'assistant', 'settings'];
  const TITLES = { focus: 'Focus', rules: 'Rules', stats: 'Progress', assistant: 'Assistant', settings: 'Settings' };
  function go(page) {
    $$('.nav button[data-page]').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
    $('#crumb').textContent = page === 'assistant' && S ? S.profile.botName : TITLES[page];
    if (page === 'assistant') setTimeout(() => { const l = $('#chatLog'); l.scrollTop = l.scrollHeight; }, 20);
  }
  $$('.nav button[data-page]').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
  $('#wMin').onclick = () => api.win.minimize();
  $('#wMax').onclick = () => api.win.maximize();
  $('#wClose').onclick = () => api.win.close();

  document.addEventListener('keydown', (e) => {
    if (typing() || e.ctrlKey || e.metaKey || e.altKey || !$('#modalRoot').hidden) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 5) { go(PAGES[n - 1]); e.preventDefault(); return; }
    if (!S) return;
    if (e.key === 'Enter' && S.timer.status === 'idle' && $('#page-focus').classList.contains('active')) { $('#btnStart').click(); e.preventDefault(); }
    if (e.key === ' ' && S.timer.status !== 'idle' && !S.timer.hardcore) { $('#btnPause').click(); e.preventDefault(); }
  });

  // ------------------------------------------------------------ timer
  const R = 136;
  const C = 2 * Math.PI * R;
  const ring = $('#ringProgress');
  ring.style.strokeDasharray = `${C}`;
  let lastKey = '';
  const fmt = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const fmtDur = (min) => { const hh = Math.floor(min / 60); const mm = Math.round(min % 60); return hh ? `${hh}h${mm ? ` ${mm}m` : ''}` : `${mm}m`; };
  const remaining = () => {
    const t = S.timer;
    if (t.status === 'running') return Math.max(0, t.endsAt - Date.now());
    if (t.status === 'paused' || t.status === 'ready') return t.remaining;
    return S.settings.focusMin * 60000;
  };
  const phaseName = (p) => (p === 'focus' ? 'Focus' : p === 'long' ? 'Long break' : 'Break');

  function renderTimer() {
    if (!S) return;
    const t = S.timer;
    const idle = t.status === 'idle';
    const dur = idle ? S.settings.focusMin * 60000 : t.duration;
    const rem = remaining();
    const frac = dur ? Math.min(1, Math.max(0, rem / dur)) : 1;
    const key = `${idle}-${t.phase}-${t.round}-${dur}`;
    if (key !== lastKey) {
      ring.style.transition = 'none';
      requestAnimationFrame(() => requestAnimationFrame(() => { ring.style.transition = ''; }));
      lastKey = key;
    }
    ring.style.strokeDashoffset = `${C * (1 - frac)}`;
    const ang = (-90 + 360 * frac) * Math.PI / 180;
    $('#ringDot').setAttribute('cx', (150 + R * Math.cos(ang)).toFixed(2));
    $('#ringDot').setAttribute('cy', (150 + R * Math.sin(ang)).toFixed(2));
    $('#ringTime').textContent = fmt(rem);

    let meta;
    if (idle) {
      const s = S.settings;
      const breaks = Array.from({ length: Math.max(0, s.rounds - 1) }, (_, i) => ((i + 1) % s.longEvery === 0 ? s.longMin : s.shortMin)).reduce((a, b) => a + b, 0);
      meta = ['Ready', `${s.rounds} round${s.rounds > 1 ? 's' : ''}`, `~${fmtDur(s.rounds * s.focusMin + breaks)}`];
    } else {
      const state = t.status === 'paused' ? 'Paused' : t.status === 'ready' ? (t.phase === 'focus' ? 'Up next: focus' : 'Up next: break') : phaseName(t.phase);
      const endAt = t.status === 'running' ? new Date(t.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
      meta = [state, `Round ${t.round} of ${t.rounds}`, endAt ? `Ends ${endAt}` : null].filter(Boolean);
    }
    $('#ringSub').innerHTML = meta.map(esc).join('<span class="sep">·</span>');

    const chip = $('#statusChip');
    if (idle) chip.innerHTML = '';
    else chip.innerHTML = `<span class="dot ${t.status !== 'running' ? '' : t.phase === 'focus' ? 'live' : 'brk'}"></span>${t.phase === 'focus' ? 'Locked in' : 'Break'}<span class="mono">${fmt(rem)}</span>`;

    const ss = $('#sideSession');
    if (idle) ss.innerHTML = '<div class="ss-top"><span class="dot"></span>No active session</div>';
    else ss.innerHTML = `<div class="ss-top"><span class="dot ${t.status !== 'running' ? '' : t.phase === 'focus' ? 'live' : 'brk'}"></span>${esc(t.status === 'paused' ? 'Paused' : phaseName(t.phase))}<span class="ss-time">${fmt(rem)}</span></div><div class="ss-task">${esc(t.task || 'Deep work')} · ${t.round}/${t.rounds}</div>`;
    document.title = idle ? 'LockIn' : `${fmt(rem)} · ${phaseName(t.phase)} — LockIn`;
  }
  setInterval(renderTimer, 250);

  // ------------------------------------------------------------ setup
  $$('#durPresets button').forEach((b) => b.addEventListener('click', () => {
    if (S.timer.status !== 'idle') return;
    $('#durCustom').value = '';
    saveSettings({ focusMin: Number(b.dataset.min) });
  }));
  $('#durCustom').addEventListener('input', (e) => { const v = Number(e.target.value); if (v >= 1 && v <= 240) saveSettingsSoon({ focusMin: v }); });
  $('#roundsMinus').onclick = () => saveSettings({ rounds: Math.max(1, S.settings.rounds - 1) });
  $('#roundsPlus').onclick = () => saveSettings({ rounds: Math.min(12, S.settings.rounds + 1) });
  $('#tSites').onchange = (e) => saveSettings({ blockSites: e.target.checked });
  $('#tApps').onchange = (e) => saveSettings({ blockApps: e.target.checked });
  $('#tHard').onchange = (e) => saveSettings({ hardcore: e.target.checked });
  $('#taskInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#btnStart').click(); } });

  $('#btnStart').onclick = async () => {
    Sounds.unlock();
    const s = S.settings;
    const opts = { task: $('#taskInput').value.trim(), focusMin: s.focusMin, rounds: s.rounds, blockSites: $('#tSites').checked, blockApps: $('#tApps').checked, hardcore: $('#tHard').checked };
    if (opts.hardcore) {
      const ok = await confirmModal({
        title: 'Start a strict session?',
        body: `<p>No pausing or skipping. Task Manager and Settings stay closed. Ending early requires typing your unlock phrase:</p><div class="phrase">${esc(s.emergencyPhrase)}</div>`,
        yes: 'Start strict session', no: 'Cancel'
      });
      if (!ok) return;
    }
    if (opts.blockApps && S.isWin) {
      $('#btnStart').disabled = true;
      const pv = await api.previewSession(opts).catch(() => ({ closing: [] }));
      $('#btnStart').disabled = false;
      if (pv.closing && pv.closing.length) {
        const choice = await closingModal(pv.closing);
        if (choice === 'cancel' || choice === null) return;
        if (choice === 'allow') {
          if (S.settings.appsMode === 'allow') await saveSettings({ allowedApps: [...S.settings.allowedApps, ...pv.closing.map((a) => a.name)] });
          else await saveSettings({ blockedApps: S.settings.blockedApps.filter((n) => !pv.closing.some((a) => a.name === n)) });
        }
      }
    }
    const res = await api.startSession(opts);
    if (res && res.ok) { sfx('start'); mainOrb.react('flare'); }
  };

  $('#btnPause').onclick = () => { if (S.timer.status === 'running') api.pause(); else api.resume(); };
  $('#btnSkip').onclick = () => api.skipBreak();

  const endBtn = $('#btnEnd');
  let holdTimer = null;
  const cancelHold = () => { clearTimeout(holdTimer); endBtn.classList.remove('holding'); };
  endBtn.addEventListener('pointerdown', () => {
    if (S.timer.hardcore) return;
    endBtn.classList.add('holding');
    mainOrb.flashMood('sad', 1800);
    holdTimer = setTimeout(async () => { endBtn.classList.remove('holding'); await api.stop(); }, 1600);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => endBtn.addEventListener(ev, cancelHold));
  endBtn.addEventListener('click', () => { if (S.timer.hardcore) phraseModal('end'); });

  // ------------------------------------------------------------ now playing
  const TRACKS = [
    { id: 'rain', title: 'Rain on glass', art: 'linear-gradient(135deg, #3a4a63, #1b2230 55%, #46607f)' },
    { id: 'waves', title: 'Ocean drift', art: 'linear-gradient(135deg, #0f4c5c, #0b2530 55%, #2a8a9a)' },
    { id: 'fire', title: 'Fireplace', art: 'linear-gradient(135deg, #7a2e12, #2a1209 55%, #c2571d)' },
    { id: 'brown', title: 'Brown noise', art: 'linear-gradient(135deg, #4a3b30, #1e1915 55%, #7a6352)' },
    { id: 'dreamy', title: 'Night drive', art: 'linear-gradient(135deg, #4b2a7a, #160f2a 55%, #b0408f)' }
  ];
  let trackIdx = 0;
  function renderPlayer() {
    const tr = TRACKS[trackIdx];
    const playing = Sounds.ambient === tr.id;
    $('#npTitle').textContent = tr.title;
    $('#npSub').textContent = playing ? 'Playing · generated live' : 'Ambient · paused';
    $('#npArt').style.setProperty('--art', tr.art);
    $('#player').classList.toggle('playing', playing);
    $('#npPlay').classList.toggle('playing', playing);
    $('#npPlay use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  }
  function playTrack(on) {
    const tr = TRACKS[trackIdx];
    if (on) Sounds.playAmbient(tr.id); else Sounds.stopAmbient();
    saveSettings({ ambient: on ? tr.id : null });
    renderPlayer();
  }
  $('#npPlay').onclick = () => { Sounds.unlock(); playTrack(Sounds.ambient !== TRACKS[trackIdx].id); };
  $('#npNext').onclick = () => { const was = !!Sounds.ambient; trackIdx = (trackIdx + 1) % TRACKS.length; if (was) playTrack(true); else renderPlayer(); };
  $('#npPrev').onclick = () => { const was = !!Sounds.ambient; trackIdx = (trackIdx + TRACKS.length - 1) % TRACKS.length; if (was) playTrack(true); else renderPlayer(); };
  $('#ambVol').addEventListener('input', (e) => { sliderFill(e.target); Sounds.setAmbientVolume(Number(e.target.value)); saveSettingsSoon({ ambientVolume: Number(e.target.value) }); });

  // ------------------------------------------------------------ chat
  async function sendChat(text) {
    if (!text.trim()) return;
    pushMsg({ who: 'me', text });
    const dots = () => h('div', { class: 'fm typing' }, h('i'), h('i'), h('i'));
    const t1 = dots(); const t2 = dots();
    $('#feed').append(t1); $('#chatLog').append(t2);
    $('#feed').scrollTop = 1e9; $('#chatLog').scrollTop = 1e9;
    orbs.forEach((o) => o.flashMood('thinking', 20000));
    const res = await api.chat(text).catch(() => ({ text: 'Something went wrong on my side. Try again?', source: 'offline' }));
    t1.remove(); t2.remove();
    orbs.forEach((o) => o.flashMood('happy', 2500));
    mainOrb.speak(2500);
    pushMsg({ who: 'bot', text: res.text, src: res.source === 'ai' ? 'Claude' : res.note ? `Offline · ${res.note}` : null });
  }
  $('#miniChat').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#miniChatInput').value; $('#miniChatInput').value = ''; sendChat(v); });
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#chatInput').value; $('#chatInput').value = ''; sendChat(v); });

  $('#saveKey').onclick = async () => {
    const key = $('#apiKey').value.trim();
    const model = $('#aiModel').value;
    const out = $('#keyResult');
    if (!key && !S.ai.hasKey) { out.textContent = 'Paste a key first.'; return; }
    out.textContent = 'Testing…';
    const r = await api.testAi(key || '', model);
    if (r.ok) {
      if (key) await api.setApiKey(key);
      await saveSettings({ aiModel: model });
      $('#apiKey').value = '';
      out.textContent = `Connected. Reply: “${r.text}”`;
      orbs.forEach((o) => o.react('flare'));
    } else out.textContent = r.error;
  };
  $('#removeKey').onclick = async () => { await api.setApiKey(''); $('#keyResult').textContent = 'Key removed. Using the offline brain.'; refresh(); };
  $('#aiModel').onchange = (e) => saveSettings({ aiModel: e.target.value });

  // ------------------------------------------------------------ rules
  const SITE_PRESETS = {
    allow: [
      ['Study essentials', ['wikipedia.org', 'khanacademy.org', 'quizlet.com', 'wolframalpha.com', 'desmos.com', 'britannica.com']],
      ['Google', ['google.com']],
      ['Microsoft 365', ['office.com', 'microsoft365.com', 'live.com', 'sharepoint.com', 'onedrive.com']],
      ['AI tools', ['claude.ai', 'chatgpt.com', 'perplexity.ai']],
      ['Coding', ['github.com', 'stackoverflow.com', 'developer.mozilla.org', 'w3schools.com']],
      ['Languages', ['duolingo.com', 'deepl.com', 'wordreference.com']]
    ],
    block: [
      ['Social', ['instagram.com', 'tiktok.com', 'facebook.com', 'twitter.com', 'x.com', 'snapchat.com', 'reddit.com', 'pinterest.com', 'tumblr.com', 'threads.net']],
      ['Video', ['youtube.com', 'netflix.com', 'twitch.tv', 'primevideo.com', 'disneyplus.com', 'max.com', 'kick.com']],
      ['Games', ['roblox.com', 'store.steampowered.com', 'epicgames.com', 'poki.com', 'crazygames.com', 'miniclip.com']],
      ['Shopping', ['amazon.com', 'bol.com', 'shein.com', 'temu.com', 'aliexpress.com']]
    ]
  };
  const rulesLocked = () => S.timer.status !== 'idle' && S.timer.hardcore;
  const hue = (s) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };

  function renderRows(el, list, onRemove, locked) {
    el.innerHTML = '';
    el.classList.toggle('locked', !!locked);
    for (const item of list) {
      el.append(h('div', { class: 'row-item' },
        h('span', { class: 'fav', style: `--h:${hue(item)}` }, item.replace(/^www\./, '')[0] || '?'),
        h('span', { class: 'name' }, item),
        h('button', { class: 'row-x', title: 'Remove', onclick: () => onRemove(item) }, icon('i-x'))));
    }
  }
  const siteKey = () => (S.settings.sitesMode === 'allow' ? 'allowedSites' : 'blockedSites');
  const appKey = () => (S.settings.appsMode === 'allow' ? 'allowedApps' : 'blockedApps');
  $$('#sitesMode button').forEach((b) => b.addEventListener('click', () => { if (!rulesLocked()) saveSettings({ sitesMode: b.dataset.mode }); }));
  $$('#appsMode button').forEach((b) => b.addEventListener('click', () => { if (!rulesLocked()) saveSettings({ appsMode: b.dataset.mode }); }));
  $('#siteAdd').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $('#siteInput').value.trim();
    if (!raw || rulesLocked()) return;
    const k = siteKey();
    saveSettings({ [k]: [...raw.split(/[\s,]+/).filter(Boolean), ...S.settings[k]] });
    $('#siteInput').value = '';
  });
  $('#appAdd').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $('#appInput').value.trim();
    if (!raw || rulesLocked()) return;
    const k = appKey();
    saveSettings({ [k]: [...raw.split(/[\s,]+/).filter(Boolean), ...S.settings[k]] });
    $('#appInput').value = '';
  });
  $('#smartHelpers').onchange = (e) => saveSettings({ smartHelpers: e.target.checked });
  $('#clearBlocked').onclick = () => api.clearBlocked().then(refresh);
  $('#pickApps').onclick = () => pickAppsModal();

  const ago = (ts) => { const s = Math.round((Date.now() - ts) / 1000); if (s < 60) return 'now'; if (s < 3600) return `${Math.round(s / 60)}m`; if (s < 86400) return `${Math.round(s / 3600)}h`; return `${Math.round(s / 86400)}d`; };
  const isDistraction = (host) => S.settings.blockedSites.some((d) => host === d || host.endsWith('.' + d));

  function renderRules() {
    const s = S.settings;
    const locked = rulesLocked();
    $('#rulesLocked').hidden = !locked;
    $$('#sitesMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.sitesMode));
    $$('#appsMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.appsMode));
    $('#sitesHint').textContent = s.sitesMode === 'allow' ? 'Only these sites and their subdomains open during focus. Everything else is blocked.' : 'These sites are blocked during focus. Everything else stays open.';
    $('#appsHint').textContent = s.appsMode === 'allow' ? 'Any app window not on this list is closed during focus. Browsers still follow your website rules.' : 'These apps are closed during focus. Everything else is fine.';
    $('#helpersRow').hidden = s.sitesMode !== 'allow';
    $('#smartHelpers').checked = s.smartHelpers;
    $('#siteInput').disabled = locked;
    $('#appInput').disabled = locked;
    $('#appsAlways').hidden = s.appsMode !== 'allow';

    const sk = siteKey();
    if (changed('sites', [sk, s[sk], locked])) {
      renderRows($('#siteChips'), s[sk], (item) => saveSettings({ [sk]: S.settings[sk].filter((x) => x !== item) }), locked);
      const pr = $('#sitePresets');
      pr.innerHTML = '';
      for (const [label, list] of SITE_PRESETS[s.sitesMode]) {
        const all = list.every((d) => s[sk].includes(d));
        pr.append(h('button', { class: `btn btn-ghost sm${all ? ' done' : ''}`, disabled: locked || all, onclick: () => saveSettings({ [sk]: [...S.settings[sk], ...list] }) }, all ? icon('i-check') : icon('i-plus'), label));
      }
    }
    const ak = appKey();
    if (changed('apps', [ak, s[ak], locked])) renderRows($('#appChips'), s[ak], (item) => saveSettings({ [ak]: S.settings[ak].filter((x) => x !== item) }), locked);
    if (changed('always', [s.blockedApps, locked])) renderRows($('#alwaysChips'), s.blockedApps, (item) => saveSettings({ blockedApps: S.settings.blockedApps.filter((x) => x !== item) }), locked);
    if (changed('recent', [S.recentBlocked, s.sitesMode, s.allowedSites, s.blockedSites, locked, Math.floor(Date.now() / 60000)])) {
      const list = $('#recentList');
      list.innerHTML = '';
      const allowMode = s.sitesMode === 'allow';
      for (const r of S.recentBlocked.slice(0, 25)) {
        list.append(h('div', { class: 'row-item' },
          h('span', { class: 'fav', style: `--h:${hue(r.host)}` }, r.host[0]),
          h('span', { class: 'name' }, r.host),
          isDistraction(r.host) ? h('span', { class: 'tag' }, 'distraction') : null,
          h('span', { class: 'meta' }, `${r.count}× · ${ago(r.at)}`),
          h('button', {
            class: 'row-act', disabled: locked,
            onclick: () => {
              if (allowMode) saveSettings({ allowedSites: [...S.settings.allowedSites, r.host] });
              else saveSettings({ blockedSites: S.settings.blockedSites.filter((d) => !(r.host === d || r.host.endsWith('.' + d))) });
            }
          }, allowMode ? 'Allow' : 'Unblock')));
      }
    }
  }

  // ------------------------------------------------------------ progress
  const tip = $('#chartTip');
  const showTip = (e, text) => { tip.textContent = text; tip.hidden = false; moveTip(e); };
  const moveTip = (e) => { tip.style.left = Math.min(innerWidth - tip.offsetWidth - 10, e.clientX + 12) + 'px'; tip.style.top = (e.clientY - 34) + 'px'; };
  const hideTip = () => { tip.hidden = true; };
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dlabel = (d) => d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const ACH_ICONS = { first: 'i-unlock', hour: 'i-zap', marathon: 'i-clock', plan: 'i-layers', zen: 'i-target', streak3: 'i-flame', streak7: 'i-trend', streak30: 'i-crown', bird: 'i-sunrise', owl: 'i-moon', wall: 'i-shield', hardcore: 'i-lock', ten: 'i-clock', fifty: 'i-book', chat: 'i-message', lvl5: 'i-star', lvl10: 'i-sparkles' };

  function lastDays(n) { const out = []; for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); out.push(d); } return out; }

  function renderStats() {
    const st = S.stats;
    $('#lvlBig').textContent = st.level;
    $('#lvlRingP').style.strokeDashoffset = `${119.4 * (1 - st.xpIn / st.xpNeed)}`;
    $('#xpBigText').textContent = `${st.xpIn} / ${st.xpNeed} XP`;
    const next = S.unlocks.find((u) => !u.unlocked);
    $('#nextUnlock').textContent = next ? `Next: ${next.name} at level ${next.level}` : 'Everything unlocked';
    $('#sTotal').textContent = fmtDur(st.totalMinutes);
    $('#sRounds').textContent = `${st.totalRounds} round${st.totalRounds === 1 ? '' : 's'}`;
    $('#sStreak').textContent = `${st.streak} day${st.streak === 1 ? '' : 's'}`;
    $('#sBest').textContent = `Best ${st.bestStreak}`;
    $('#sBlocked').textContent = st.totalBlocked;
    $('#sPlans').textContent = `${st.totalPlans} full session${st.totalPlans === 1 ? '' : 's'}`;

    if (changed('charts', [st.days, dkey(new Date())])) {
      const days = lastDays(7);
      const vals = days.map((d) => st.days[dkey(d)] || { m: 0, r: 0 });
      const max = Math.max(30, ...vals.map((v) => v.m));
      const maxIdx = vals.reduce((bi, v, i, a) => (v.m > a[bi].m ? i : bi), 0);
      const bars = $('#weekBars');
      bars.innerHTML = '';
      days.forEach((d, i) => {
        const v = vals[i];
        const today = i === 6;
        const col = h('div', { class: `bar-col${today ? ' today' : ''}` },
          today || (i === maxIdx && v.m > 0) ? h('em', {}, v.m) : null,
          h('i', { style: `height:${(v.m / max) * 100}%` }),
          h('span', {}, today ? 'Today' : DOW[d.getDay()]));
        col.addEventListener('mouseenter', (e) => showTip(e, `${dlabel(d)} · ${v.m} min · ${v.r} round${v.r === 1 ? '' : 's'}`));
        col.addEventListener('mousemove', moveTip);
        col.addEventListener('mouseleave', hideTip);
        bars.append(col);
      });
      // side sparkline
      const sp = $('#weekSpark');
      sp.innerHTML = '';
      vals.forEach((v, i) => sp.append(h('i', { class: i === 6 ? 'today' : v.m > 0 ? 'on' : '', style: `height:${Math.max(6, (v.m / max) * 100)}%`, title: `${dlabel(days[i])}: ${v.m} min` })));
      // heatmap
      const heat = $('#heatmap');
      heat.innerHTML = '';
      const now = new Date(); now.setHours(0, 0, 0, 0);
      const start = new Date(now); start.setDate(now.getDate() - ((now.getDay() + 6) % 7) - 19 * 7);
      for (let i = 0; i < 140; i++) {
        const d = new Date(start); d.setDate(start.getDate() + i);
        const v = st.days[dkey(d)] || { m: 0 };
        const lvl = v.m <= 0 ? 0 : v.m < 25 ? 1 : v.m < 60 ? 2 : v.m < 120 ? 3 : 4;
        const cell = h('i', { class: `l${lvl}${d > now ? ' future' : ''}` });
        if (d <= now) {
          cell.addEventListener('mouseenter', (e) => showTip(e, `${dlabel(d)} · ${v.m} min`));
          cell.addEventListener('mousemove', moveTip);
          cell.addEventListener('mouseleave', hideTip);
        }
        heat.append(cell);
      }
    }
    if (changed('ach', S.achievements.map((a) => a.unlocked))) {
      const grid = $('#achGrid');
      grid.innerHTML = '';
      $('#achCount').textContent = `${S.achievements.filter((a) => a.unlocked).length} of ${S.achievements.length}`;
      for (const a of S.achievements) {
        grid.append(h('div', { class: `ach ${a.unlocked ? 'unlocked' : 'locked'}`, title: a.unlocked ? `Unlocked ${new Date(a.at).toLocaleDateString()}` : 'Locked' },
          h('div', { class: 'ico' }, icon(ACH_ICONS[a.id] || 'i-star')), h('div', {}, h('b', {}, a.name), h('small', {}, a.desc))));
      }
    }
    const today = st.today;
    $('#todayMin').textContent = fmtDur(today.m);
    $('#todayRounds').textContent = today.r;
    $('#streakVal').textContent = `${st.streak}d`;
    $('#todayDate').textContent = new Date().toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    $('#sideLvl').textContent = st.level;
    $('#sideXp').textContent = `${st.xpIn} / ${st.xpNeed}`;
    $('#sideXpFill').style.width = `${(st.xpIn / st.xpNeed) * 100}%`;
  }

  // ------------------------------------------------------------ assistant
  $('#botName').addEventListener('input', debounce((e) => api.updateProfile({ botName: e.target.value }).then(apply), 400));
  $('#userName').addEventListener('input', debounce((e) => api.updateProfile({ userName: e.target.value }).then(apply), 400));

  function renderAssistant() {
    const p = S.profile;
    orbs.forEach((o) => o.setLook({ color: p.botColor, effect: p.accessory }));
    if (document.activeElement !== $('#botName')) $('#botName').value = p.botName;
    if (document.activeElement !== $('#userName')) $('#userName').value = p.userName;
    $('#feedName').textContent = p.botName;
    $('#chatTitle').textContent = `Chat with ${p.botName}`;
    $('#miniChatInput').placeholder = `Ask ${p.botName} anything…`;
    $('#wsUser').textContent = p.userName ? `${p.userName}'s workspace` : 'Study mode';
    if ($('#page-assistant').classList.contains('active')) $('#crumb').textContent = p.botName;
    if (changed('look', [S.unlocks, p.botColor, p.accessory])) {
      const sw = $('#colorSwatches');
      sw.innerHTML = '';
      for (const u of S.unlocks.filter((x) => x.type === 'color')) {
        const c = Orb.PALETTES[u.id] || ['#888', '#aaa', '#666'];
        sw.append(h('button', {
          class: `swatch${p.botColor === u.id ? ' on' : ''}${u.unlocked ? '' : ' locked'}`,
          style: `background: radial-gradient(circle at 30% 25%, rgba(255,255,255,.5), transparent 35%), linear-gradient(135deg, ${c[0]}, ${c[1]} 55%, ${c[2]})`,
          title: u.unlocked ? u.name : `${u.name} unlocks at level ${u.level}`, 'data-lvl': u.unlocked ? null : u.level,
          onclick: () => { if (u.unlocked) { api.updateProfile({ botColor: u.id }).then(apply); bigOrb.react('flare'); } }
        }));
      }
      const el = $('#accList');
      el.innerHTML = '';
      for (const u of S.unlocks.filter((x) => x.type === 'effect')) {
        el.append(h('button', {
          class: `effect-btn${p.accessory === u.id ? ' on' : ''}${u.unlocked ? '' : ' locked'}`,
          title: u.unlocked ? u.name : `Unlocks at level ${u.level}`,
          onclick: () => { if (u.unlocked) { api.updateProfile({ accessory: u.id }).then(apply); bigOrb.react('pulse'); } }
        }, u.unlocked ? null : icon('i-lock'), u.unlocked ? u.name : `Lv ${u.level}`));
      }
    }
    const ai = S.ai;
    const modelLabel = (ai.models.find((m) => m.id === ai.model) || {}).label || ai.model;
    $('#aiStatus').textContent = ai.hasKey ? modelLabel : 'Offline brain';
    $('#aiMode').textContent = ai.hasKey ? 'Claude' : 'offline';
    $('#aiMode').className = `badge${ai.hasKey ? ' on' : ''}`;
    $('#aiBadge').textContent = ai.hasKey ? 'connected' : 'not set';
    $('#aiBadge').className = `badge${ai.hasKey ? ' on' : ''}`;
    if (changed('models', ai.models)) { $('#aiModel').innerHTML = ''; for (const m of ai.models) $('#aiModel').append(h('option', { value: m.id }, m.label)); }
    if (document.activeElement !== $('#aiModel')) $('#aiModel').value = ai.model;
  }

  // ------------------------------------------------------------ settings
  $$('[data-set]').forEach((el) => {
    const key = el.dataset.set;
    const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number' || el.type === 'range') v = Number(el.value);
      else v = el.value;
      if (el.type === 'range') sliderFill(el);
      if (key === 'volume') Sounds.setVolume(v);
      if (el.type === 'checkbox' || el.tagName === 'SELECT') saveSettings({ [key]: v });
      else saveSettingsSoon({ [key]: v });
    });
  });
  $$('[data-theme-pick]').forEach((b) => b.addEventListener('click', () => { document.body.dataset.theme = b.dataset.themePick; saveSettings({ theme: b.dataset.themePick }); }));
  $('#fixInternet').onclick = async () => {
    const r = await api.fixInternet();
    if (r && r.ok) toast('i-refresh', 'Internet settings restored', 'The study filter is off.');
    else toast('i-lock', 'Not during a strict session', 'Finish or end the session first.');
  };
  $('#resetStats').onclick = async () => {
    const ok = await confirmModal({ title: 'Reset all progress?', body: '<p>XP, levels, streaks, achievements and history will be permanently deleted.</p>', yes: 'Reset progress', no: 'Cancel', danger: true });
    if (ok) { const r = await api.resetStats(); if (!r.ok) toast('i-clock', 'Finish your session first'); }
  };

  function renderSettings() {
    const s = S.settings;
    $$('[data-set]').forEach((el) => {
      if (document.activeElement === el) return;
      const v = s[el.dataset.set];
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v ?? '';
      if (el.type === 'range') sliderFill(el);
    });
    $$('[data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === s.theme));
    $('#fixInternet').disabled = rulesLocked();
    $('#versionLine').textContent = `LockIn ${S.version} · ${S.isWin ? 'Windows · full blocking' : 'blocking requires Windows'}`;
  }

  // ------------------------------------------------------------ focus render
  function renderFocus() {
    const s = S.settings;
    const t = S.timer;
    const idle = t.status === 'idle';
    $('#setup').hidden = !idle;
    $('#running').hidden = idle;
    document.body.classList.toggle('session', !idle);
    document.body.classList.toggle('locked', !idle && S.filtering);
    document.body.classList.toggle('paused', t.status === 'paused');
    const isPreset = [15, 25, 45, 60, 90].includes(s.focusMin);
    $$('#durPresets button').forEach((b) => b.classList.toggle('on', Number(b.dataset.min) === s.focusMin));
    if (document.activeElement !== $('#durCustom')) $('#durCustom').value = isPreset ? '' : s.focusMin;
    $('#durCustom').classList.toggle('on', !isPreset);
    $('#roundsVal').textContent = s.rounds;
    $('#tSites').checked = s.blockSites;
    $('#tApps').checked = s.blockApps;
    $('#tHard').checked = s.hardcore;
    $('#platformNote').hidden = S.isWin;
    if (!idle) {
      $('#taskDisplay').innerHTML = `<small>${t.phase === 'focus' ? 'Working on' : 'On a break from'}</small>${esc(t.task || 'Deep work')}`;
      const pause = $('#btnPause');
      const ready = t.status === 'ready';
      pause.hidden = t.hardcore && !ready;
      $('span', pause).textContent = ready ? (t.phase === 'focus' ? 'Start round' : 'Start break') : t.status === 'paused' ? 'Resume' : 'Pause';
      $('use', pause).setAttribute('href', t.status === 'running' ? '#i-pause' : '#i-play');
      $('#btnSkip').hidden = t.phase === 'focus' || t.hardcore;
      $('.hold-label', endBtn).textContent = t.hardcore ? 'Unlock early' : 'Hold to end';
      if (t.phase === 'focus' || !s.unlockDuringBreaks) {
        const bits = [t.blockSites && 'websites', t.blockApps && 'apps'].filter(Boolean);
        $('#shieldLine').innerHTML = bits.length
          ? `<svg><use href="#i-shield"/></svg>Blocking ${bits.join(' and ')} · <b>${t.blockedSession}</b> stopped`
          : '<svg><use href="#i-timer"/></svg>Timer only, no blocking';
      } else $('#shieldLine').innerHTML = '<svg><use href="#i-unlock"/></svg>Break: everything is unlocked';
    }
    const mood = idle ? 'idle' : t.status === 'paused' ? 'idle' : t.status === 'ready' ? 'happy' : t.phase === 'focus' ? 'focused' : 'sleepy';
    orbs.forEach((o) => o.setMood(mood));
  }

  function apply(state) {
    if (!state) return;
    S = state;
    if (document.body.dataset.theme !== S.settings.theme) document.body.dataset.theme = S.settings.theme;
    Sounds.setVolume(S.settings.volume);
    renderFocus();
    renderRules();
    renderStats();
    renderAssistant();
    renderSettings();
    renderTimer();
    if (document.activeElement !== $('#ambVol')) { $('#ambVol').value = S.settings.ambientVolume; sliderFill($('#ambVol')); }
  }
  const refresh = () => api.getState().then(apply);

  // ------------------------------------------------------------ modals
  const root = $('#modalRoot');
  function openModal(build) {
    return new Promise((resolve) => {
      root.innerHTML = '';
      root.hidden = false;
      const modal = h('div', { class: 'modal', role: 'dialog' });
      const close = (v) => { root.hidden = true; root.innerHTML = ''; document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape' && !modal.dataset.sticky) close(null); };
      document.addEventListener('keydown', onKey);
      build(modal, close);
      root.append(modal);
      const f = modal.querySelector('input, .btn-primary');
      if (f) setTimeout(() => f.focus(), 40);
      root.onclick = (e) => { if (e.target === root && !modal.dataset.sticky) close(null); };
    });
  }
  function confirmModal({ title, body, yes = 'OK', no = 'Cancel', danger = false }) {
    return openModal((m, close) => {
      m.append(h('h2', {}, title), h('div', { html: body }), h('div', { class: 'actions' },
        h('button', { class: 'btn btn-ghost', onclick: () => close(false) }, no),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => close(true) }, yes)));
    });
  }
  function closingModal(apps) {
    return openModal((m, close) => {
      m.append(h('h2', {}, `${apps.length} app${apps.length === 1 ? '' : 's'} will be closed`),
        h('p', {}, 'They aren’t on your study list. Save your work first.'),
        h('div', { class: 'list' }, apps.map((a) => h('label', {}, h('span', { class: 'fav', style: `--h:${hue(a.name)}` }, a.name[0]), a.name, h('small', {}, a.title)))),
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-ghost', onclick: () => close('cancel') }, 'Cancel'),
          h('button', { class: 'btn btn-secondary', onclick: () => close('allow') }, 'Allow them'),
          h('button', { class: 'btn btn-primary', onclick: () => close('close') }, 'Close and start')));
    });
  }
  function phraseModal(kind) {
    return openModal((m, close) => {
      m.dataset.sticky = '1';
      const input = h('input', { placeholder: 'Type the phrase', spellcheck: 'false', onpaste: (e) => e.preventDefault() });
      const err = h('div', { class: 'error' });
      const orbHost = h('div', { class: 'modal-orb' });
      const submit = async () => {
        const r = kind === 'quit' ? await api.quit(input.value) : await api.stop(input.value);
        if (r && r.ok) close(true);
        else { err.textContent = (r && r.error) || 'That doesn’t match.'; m.classList.remove('shake'); void m.offsetWidth; m.classList.add('shake'); }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      m.append(orbHost, h('h2', { class: 'center' }, kind === 'quit' ? 'Quit during a strict session?' : 'End this session early?'),
        h('p', { class: 'center' }, 'Type your unlock phrase to continue. Or finish the round, you’re closer than it feels.'),
        h('div', { class: 'phrase' }, S.settings.emergencyPhrase),
        h('div', { class: 'field', style: 'margin-top:10px' }, input), err,
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-ghost', onclick: submit }, kind === 'quit' ? 'Quit' : 'End session'),
          h('button', { class: 'btn btn-primary', onclick: () => close(false) }, 'Keep going')));
      const o = new Orb(orbHost);
      o.setLook({ color: S.profile.botColor, effect: S.profile.accessory });
      o.setMood('sad');
    });
  }
  async function pickAppsModal() {
    if (!S.isWin) { toast('i-grid', 'Windows only', 'You can still type app names.'); return; }
    const apps = await api.listApps();
    const key = appKey();
    const current = new Set(S.settings[key]);
    await openModal((m, close) => {
      const boxes = [];
      const list = h('div', { class: 'list' });
      if (!apps.length) list.append(h('label', {}, 'No open app windows found.'));
      for (const a of apps) {
        const cb = h('input', { type: 'checkbox' });
        cb.checked = current.has(a.name);
        boxes.push([cb, a.name]);
        list.append(h('label', {}, cb, a.name, h('small', {}, a.title)));
      }
      m.append(h('h2', {}, S.settings.appsMode === 'allow' ? 'Allowed apps' : 'Blocked apps'), h('p', {}, 'Apps with a window open right now.'), list,
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-ghost', onclick: () => close() }, 'Cancel'),
          h('button', { class: 'btn btn-primary', onclick: () => { const next = new Set(S.settings[key]); for (const [cb, n] of boxes) { if (cb.checked) next.add(n); else next.delete(n); } saveSettings({ [key]: [...next] }); close(); } }, 'Save')));
    });
  }
  function onboarding() {
    let step = 0;
    let theme = S.settings.theme;
    return openModal((m, close) => {
      m.dataset.sticky = '1';
      const render = () => {
        m.innerHTML = '';
        const orbHost = h('div', { class: 'modal-orb' });
        m.append(orbHost);
        const o = new Orb(orbHost);
        o.setLook({ color: S.profile.botColor, effect: S.profile.accessory });
        o.setMood(step === 2 ? 'happy' : 'idle');
        setTimeout(() => o.react('flare'), 250);
        if (step === 0) {
          const name = h('input', { placeholder: 'Your name', maxlength: 30, value: S.profile.userName || '', spellcheck: 'false' });
          const next = async () => { await api.updateProfile({ userName: name.value }).then(apply); step = 1; render(); };
          name.addEventListener('keydown', (e) => { if (e.key === 'Enter') next(); });
          m.append(h('h2', { class: 'center' }, 'Welcome to LockIn'),
            h('p', { class: 'center' }, `I’m ${S.profile.botName}. I keep distractions out, keep time, and keep you going. What should I call you?`),
            h('div', { class: 'field' }, name),
            h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', onclick: next }, 'Continue')));
          setTimeout(() => name.focus(), 50);
        } else if (step === 1) {
          const wrap = h('div', { class: 'themes' });
          for (const t of ['midnight', 'graphite', 'ember', 'glacier', 'rose', 'paper']) {
            wrap.append(h('button', { 'data-theme-pick': t, class: t === theme ? 'on' : '', onclick: () => { theme = t; document.body.dataset.theme = t; render(); } }, h('i'), h('span', {}, t[0].toUpperCase() + t.slice(1))));
          }
          m.append(h('h2', { class: 'center' }, 'Choose a theme'), h('p', { class: 'center' }, 'You can change this any time in Settings.'), wrap,
            h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', onclick: async () => { await saveSettings({ theme }); step = 2; render(); } }, 'Continue')));
        } else {
          m.append(h('h2', { class: 'center' }, S.profile.userName ? `You’re set, ${S.profile.userName}` : 'You’re set'),
            h('div', { class: 'how' },
              h('div', {}, icon('i-pencil'), 'Write down what you’re working on and pick a length.'),
              h('div', {}, icon('i-lock'), 'Start a session. Only your allowed sites and apps work.'),
              h('div', {}, icon('i-star'), 'Finish rounds to earn XP, keep your streak and unlock palettes.'),
              h('div', {}, icon('i-message'), `Ask ${S.profile.botName} for help or a push any time.`)),
            h('div', { class: 'actions' },
              h('button', { class: 'btn btn-ghost', onclick: async () => { await saveSettings({ onboarded: true }); close(); go('rules'); } }, 'Review rules'),
              h('button', { class: 'btn btn-primary', onclick: async () => { await saveSettings({ onboarded: true }); close(); api.greet(); $('#taskInput').focus(); } }, 'Start focusing')));
        }
        m.append(h('div', { class: 'steps' }, [0, 1, 2].map((i) => h('i', { class: i === step ? 'on' : '' }))));
      };
      render();
    });
  }

  // ------------------------------------------------------------ toasts
  function toast(ico, title, sub) {
    const t = h('div', { class: 'toast' }, h('span', { class: 'ico' }, icon(ico)), h('div', {}, title, sub ? h('small', {}, sub) : null));
    $('#toasts').append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 4500);
  }

  // ------------------------------------------------------------ events from main
  api.on('state', apply);
  api.on('bot:say', say);
  api.on('sound', (name) => sfx(name));
  api.on('blocked', () => { sfx('bonk'); });
  api.on('celebrate', (c) => {
    mainOrb.react('flare');
    Sparks.burst($('#mainOrb'), { count: c.big ? 90 : 50 });
    if (c.levelUp) { sfx('levelUp'); toast('i-star', `Level ${c.levelUp}`, 'New palette or effect may be unlocked.'); }
  });
  api.on('achievement', (a) => toast(ACH_ICONS[a.id] || 'i-star', a.name, a.desc));
  api.on('ui:hardcoreQuit', () => phraseModal('quit'));

  // ------------------------------------------------------------ boot
  refresh().then(() => {
    const amb = S.settings.ambient;
    const idx = TRACKS.findIndex((t) => t.id === amb);
    if (idx >= 0) trackIdx = idx;
    renderPlayer();
    if (amb) {
      const startAmb = () => { if (!Sounds.ambient && S.settings.ambient) { Sounds.playAmbient(S.settings.ambient); renderPlayer(); } document.removeEventListener('pointerdown', startAmb); };
      document.addEventListener('pointerdown', startAmb);
    }
    Sounds.setAmbientVolume(S.settings.ambientVolume);
    pushMsg({ who: 'bot', text: `Hi${S.profile.userName ? ` ${S.profile.userName}` : ''}. Ask me for an explanation, a study plan, or how long is left.` });
    if (S.lastSay && Date.now() - S.lastSay.at < 8000) say(S.lastSay);
    if (!S.settings.onboarded) onboarding();
    else api.greet();
  });
})();
