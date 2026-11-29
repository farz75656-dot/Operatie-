/* Floating desktop assistant */
(() => {
  const api = window.lockin;
  const $ = (s) => document.querySelector(s);
  const orb = new Orb($('#bot'));
  let S = null;

  // ---------- click-through for the transparent parts of the window ----------
  let ignoring = true;
  let dragging = false;
  const chatOpen = () => !$('#chat').hidden;
  function setIgnore(v) { if (v !== ignoring) { ignoring = v; api.buddy.ignoreMouse(v); } }
  document.addEventListener('mousemove', (e) => { if (!dragging) setIgnore(!e.target.closest('.hit')); });
  document.addEventListener('mouseleave', () => { if (!dragging && !chatOpen()) setIgnore(true); });

  // ---------- messages ----------
  const queue = [];
  let speaking = false;
  let hideTimer = null;
  let shownAt = 0;
  const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function enqueue(item) {
    if (!item || !item.text) return;
    queue.push(item);
    if (queue.length > 3) queue.splice(0, queue.length - 3);
    if (!speaking) { next(); return; }
    clearTimeout(hideTimer);
    hideTimer = setTimeout(endLine, Math.max(0, 1400 - (Date.now() - shownAt)));
  }
  function endLine() { $('#bubble').classList.remove('show'); hideTimer = setTimeout(next, 280); }
  function next() {
    const item = queue.shift();
    const b = $('#bubble');
    if (!item) { speaking = false; b.classList.remove('show'); return; }
    speaking = true;
    shownAt = Date.now();
    $('#bubbleText').textContent = item.text;
    $('#msgTime').textContent = now();
    b.classList.toggle('alert', item.mood === 'alert');
    b.classList.remove('typing');
    b.classList.add('show');
    const ms = item.ms || Math.min(9000, Math.max(3500, 2400 + item.text.length * 45));
    if (item.mood) orb.flashMood(item.mood, Math.min(ms, 5000));
    if (item.reaction) orb.react(item.reaction);
    orb.speak(Math.min(ms, 3000));
    clearTimeout(hideTimer);
    hideTimer = setTimeout(endLine, queue.length ? Math.min(ms, 3500) : ms);
  }
  $('#bubble').addEventListener('click', () => { clearTimeout(hideTimer); endLine(); });

  // ---------- chat ----------
  function toggleChat(open) {
    $('#chat').hidden = !open;
    $('.stage').classList.toggle('chatting', open);
    if (open) { api.buddy.focus(); setTimeout(() => $('#chatInput').focus(), 30); }
  }
  $('#chatInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleChat(false); });
  $('#chatInput').addEventListener('blur', () => setTimeout(() => { if (!$('#chatInput').value && document.activeElement !== $('#chatInput')) toggleChat(false); }, 200));
  $('#chat').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#chatInput').value.trim();
    if (!text) return;
    $('#chatInput').value = '';
    const b = $('#bubble');
    clearTimeout(hideTimer);
    queue.length = 0;
    speaking = true;
    $('#bubbleText').textContent = 'Thinking';
    $('#msgTime').textContent = now();
    b.classList.remove('alert');
    b.classList.add('show', 'typing');
    orb.flashMood('thinking', 20000);
    const res = await api.chat(text).catch(() => ({ text: 'Something went wrong. Try again?' }));
    b.classList.remove('typing');
    speaking = false;
    orb.flashMood('happy', 2000);
    enqueue({ text: res.text, ms: Math.min(16000, 3000 + res.text.length * 55) });
  });

  // ---------- drag & click ----------
  const dock = $('#buddy');
  let start = null;
  let moved = 0;
  dock.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tools')) return;
    start = { x: e.screenX, y: e.screenY };
    moved = 0;
    dragging = true;
    dock.setPointerCapture(e.pointerId);
  });
  dock.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.screenX - start.x;
    const dy = e.screenY - start.y;
    if (!dx && !dy) return;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) { api.buddy.moveBy(dx, dy); start = { x: e.screenX, y: e.screenY }; }
  });
  dock.addEventListener('pointerup', (e) => {
    const wasDrag = moved > 4;
    start = null;
    dragging = false;
    try { dock.releasePointerCapture(e.pointerId); } catch (_) {}
    if (wasDrag) { api.buddy.moved(); return; }
    if (e.target.closest('.tools')) return;
    orb.react('flare');
    toggleChat(!chatOpen());
  });
  dock.addEventListener('dblclick', () => api.buddy.openMain());
  $('#openMain').addEventListener('click', () => api.buddy.openMain());
  $('#hideBuddy').addEventListener('click', () => api.buddy.hide());

  // ---------- eyes follow the cursor anywhere on screen ----------
  api.on('cursor', ({ x, y }) => {
    const r = $('#bot').getBoundingClientRect();
    orb.look((x - (r.left + r.width / 2)) / 260, (y - (r.top + r.height / 2)) / 260);
  });

  // ---------- state ----------
  const fmt = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  function renderPill() {
    if (!S) return;
    const t = S.timer;
    const pill = $('#pill');
    if (t.status === 'idle') { pill.className = 'pill'; pill.innerHTML = ''; return; }
    const rem = t.status === 'running' ? Math.max(0, t.endsAt - Date.now()) : t.remaining;
    pill.className = `pill ${t.status !== 'running' ? '' : t.phase === 'focus' ? 'focus' : 'brk'}`;
    pill.innerHTML = `<span class="d"></span>${fmt(rem)}`;
  }
  setInterval(renderPill, 500);

  function apply(state) {
    S = state;
    document.body.dataset.theme = S.settings.theme;
    orb.setLook({ color: S.profile.botColor, effect: S.profile.accessory });
    const t = S.timer;
    orb.setMood(t.status === 'idle' || t.status === 'paused' ? 'idle' : t.status === 'ready' ? 'happy' : t.phase === 'focus' ? 'focused' : 'sleepy');
    $('#hideBuddy').disabled = t.status !== 'idle' && t.hardcore;
    $('#msgName').textContent = S.profile.botName;
    $('#chatInput').placeholder = `Ask ${S.profile.botName} anything…`;
    renderPill();
  }

  api.on('state', apply);
  api.on('bot:say', enqueue);
  api.on('celebrate', () => orb.react('flare'));
  api.getState().then((s) => { apply(s); if (s.lastSay && Date.now() - s.lastSay.at < 8000) enqueue(s.lastSay); });
})();
