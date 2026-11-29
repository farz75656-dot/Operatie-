// Subtle celebration: a soft burst of tiny glowing particles that drift and fade.
(function () {
  let canvas, ctx, parts = [], raf = 0;

  function setup() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 9999 });
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    const resize = () => { canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio; };
    resize();
    addEventListener('resize', resize);
  }

  // origin: element or {x, y} in CSS px
  function burst(origin, { count = 46, colors } = {}) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) count = 12;
    setup();
    let x = innerWidth / 2, y = innerHeight / 2;
    if (origin && origin.getBoundingClientRect) { const r = origin.getBoundingClientRect(); if (r.width) { x = r.left + r.width / 2; y = r.top + r.height / 2; } else { y = innerHeight * 0.4; } }
    else if (origin && typeof origin.x === 'number') ({ x, y } = origin);
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#7c7bff';
    const cols = colors || [accent, '#ffffff', '#ffffff', accent];
    const dpr = devicePixelRatio;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 0.6 + Math.random() * 2.6;
      parts.push({
        x: x * dpr, y: y * dpr,
        vx: Math.cos(a) * v * dpr, vy: Math.sin(a) * v * dpr - 0.6 * dpr,
        r: (0.8 + Math.random() * 1.8) * dpr,
        c: cols[i % cols.length], life: 0, max: 70 + Math.random() * 70
      });
    }
    if (!raf) raf = requestAnimationFrame(step);
  }

  function step() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    parts = parts.filter((p) => p.life < p.max);
    ctx.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      p.life++;
      p.vx *= 0.965; p.vy = p.vy * 0.965 - 0.012 * devicePixelRatio;
      p.x += p.vx; p.y += p.vy;
      const t = p.life / p.max;
      ctx.globalAlpha = Math.max(0, (1 - t) * (t < 0.1 ? t * 10 : 1));
      ctx.shadowBlur = 8 * devicePixelRatio;
      ctx.shadowColor = p.c;
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (parts.length) raf = requestAnimationFrame(step);
    else { raf = 0; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }

  window.Sparks = { burst };
})();
