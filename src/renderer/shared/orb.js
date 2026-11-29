// The assistant: a living gradient orb with minimal eyes. Moods, reactions, blinking, eyes that follow you.
(function () {
  const PALETTES = {
    indigo: ['#6f6bff', '#b48cff', '#36c8ff'],
    mono: ['#8c929c', '#f0f1f3', '#4f545e'],
    ember: ['#ff6a3d', '#ffb347', '#ff3d71'],
    glacier: ['#3fc1f0', '#4361ee', '#b8f2ff'],
    rose: ['#f472b6', '#c084fc', '#fb7185'],
    verdant: ['#2fcf94', '#a3e635', '#22d3ee'],
    solar: ['#fbbf24', '#f97316', '#fde68a'],
    nebula: ['#8b5cf6', '#ec4899', '#06b6d4'],
    aurora: ['#22d3ee', '#a78bfa', '#34d399']
  };

  const MOOD_MAP = { love: 'happy', excited: 'happy', neutral: 'idle' };
  const REACT_MAP = { jump: 'flare', wave: 'pulse', wiggle: 'pulse', spin: 'swirl', shake: 'shake' };

  class Orb {
    constructor(el, opts = {}) {
      this.el = el;
      el.innerHTML = `
        <div class="orb" data-mood="idle">
          <div class="orb-glow"></div>
          <div class="orb-fx orb-fx-halo"></div>
          <div class="orb-fx orb-fx-prism"></div>
          <div class="orb-core">
            <i class="b1"></i><i class="b2"></i><i class="b3"></i>
            <div class="orb-tint"></div>
            <div class="orb-gloss"></div>
            ${opts.eyes === false ? '' : '<div class="orb-eyes"><span class="eye"></span><span class="eye"></span></div>'}
          </div>
          <div class="orb-fx orb-fx-ring"><span></span></div>
          <div class="orb-fx orb-fx-orbit"><span></span></div>
          <div class="orb-wave"></div>
        </div>`;
      this.orb = el.querySelector('.orb');
      this.baseMood = 'idle';
      this.tempMood = null;
      this._t = null;
      this._r = null;
      this._s = null;
      this.setLook({});
      this._blinkLoop();
    }

    setLook({ color, effect } = {}) {
      const p = PALETTES[color] || PALETTES.indigo;
      this.orb.style.setProperty('--o1', p[0]);
      this.orb.style.setProperty('--o2', p[1]);
      this.orb.style.setProperty('--o3', p[2]);
      this.orb.dataset.effect = effect || 'none';
    }

    _apply() { this.orb.dataset.mood = this.tempMood || this.baseMood; }

    setMood(mood) {
      this.baseMood = MOOD_MAP[mood] || mood || 'idle';
      this._apply();
    }

    flashMood(mood, ms = 3500) {
      if (!mood) return;
      clearTimeout(this._t);
      this.tempMood = MOOD_MAP[mood] || mood;
      this._apply();
      this._t = setTimeout(() => { this.tempMood = null; this._apply(); }, ms);
    }

    react(name) {
      const r = REACT_MAP[name] || name;
      if (!r) return;
      this.orb.classList.remove('r-flare', 'r-pulse', 'r-swirl', 'r-shake');
      void this.orb.offsetWidth;
      this.orb.classList.add('r-' + r);
      clearTimeout(this._r);
      this._r = setTimeout(() => this.orb.classList.remove('r-' + r), 1400);
    }

    speak(ms = 2500) {
      this.orb.classList.add('speaking');
      clearTimeout(this._s);
      this._s = setTimeout(() => this.orb.classList.remove('speaking'), ms);
    }

    look(dx, dy) {
      const x = Math.max(-1, Math.min(1, dx));
      const y = Math.max(-1, Math.min(1, dy));
      this.orb.style.setProperty('--lx', (x * 0.09).toFixed(3));
      this.orb.style.setProperty('--ly', (y * 0.07).toFixed(3));
    }

    lookAtPoint(clientX, clientY) {
      const r = this.orb.getBoundingClientRect();
      if (!r.width) return;
      const range = Math.max(220, r.width * 2.2);
      this.look((clientX - (r.left + r.width / 2)) / range, (clientY - (r.top + r.height / 2)) / range);
    }

    _blinkLoop() {
      setTimeout(() => {
        this.orb.classList.add('blink');
        setTimeout(() => this.orb.classList.remove('blink'), 140);
        if (Math.random() < 0.2) setTimeout(() => { this.orb.classList.add('blink'); setTimeout(() => this.orb.classList.remove('blink'), 120); }, 300);
        this._blinkLoop();
      }, 2600 + Math.random() * 4400);
    }
  }

  Orb.PALETTES = PALETTES;
  window.Orb = Orb;
})();
