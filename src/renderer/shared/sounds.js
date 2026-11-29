// All sounds are synthesized live with WebAudio, so there are no audio files to ship.
(function () {
  let ctx = null;
  let master = null;
  let fxGain = null;
  let ambGain = null;
  let current = null; // { id, stop() }
  let volume = 0.6;
  let ambientVolume = 0.35;

  function ensure() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
      fxGain = ctx.createGain();
      fxGain.gain.value = volume;
      fxGain.connect(master);
      ambGain = ctx.createGain();
      ambGain.gain.value = ambientVolume;
      ambGain.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, { type = 'sine', gain = 0.25, attack = 0.01, dest } = {}) {
    const c = ensure();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(dest || fxGain);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  function bell(freq, t, dur = 1.4, gain = 0.18) {
    tone(freq, t, dur, { type: 'sine', gain });
    tone(freq * 2, t, dur * 0.6, { type: 'sine', gain: gain * 0.25 });
    tone(freq / 2, t, dur * 0.8, { type: 'triangle', gain: gain * 0.2 });
  }

  const FX = {
    pop() { const c = ensure(); const t = c.currentTime; const o = c.createOscillator(); const g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(980, t + 0.07); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); o.connect(g); g.connect(fxGain); o.start(t); o.stop(t + 0.15); },
    start() { const t = ensure().currentTime; [523.25, 783.99, 1046.5].forEach((f, i) => bell(f, t + i * 0.09, 0.9, 0.16)); },
    complete() { const t = ensure().currentTime; [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, t + i * 0.13, 1.6, 0.17)); [523.25, 659.25, 783.99].forEach((f) => bell(f, t + 0.65, 2.2, 0.08)); },
    breakOver() { const t = ensure().currentTime; bell(783.99, t, 1.2, 0.18); bell(1046.5, t + 0.22, 1.6, 0.18); },
    levelUp() { const t = ensure().currentTime; [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(f, t + i * 0.07, 0.9, 0.13)); },
    bonk() { const c = ensure(); const t = c.currentTime; const o = c.createOscillator(); const g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.18); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); o.connect(g); g.connect(fxGain); o.start(t); o.stop(t + 0.3); },
    blip() { const t = ensure().currentTime; tone(1320, t, 0.08, { gain: 0.06 }); }
  };

  // ---------- ambient ----------
  function noiseBuffer(kind, seconds = 6) {
    const c = ensure();
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
        else if (kind === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else d[i] = w * 0.5;
      }
      // crossfade the loop seam
      const fade = Math.floor(c.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[len - fade + i] * (1 - k); }
    }
    return buf;
  }

  function loopSource(buf) { const s = ensure().createBufferSource(); s.buffer = buf; s.loop = true; return s; }

  function lfo(freq, depth, target, offset) {
    const c = ensure();
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq;
    g.gain.value = depth;
    o.connect(g);
    g.connect(target);
    if (offset !== undefined) target.value = offset;
    o.start();
    return o;
  }

  const AMBIENT = {
    rain(out) {
      const c = ensure();
      const src = loopSource(noiseBuffer('pink'));
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      const g = c.createGain(); g.gain.value = 0.9;
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out);
      const l = lfo(0.13, 0.12, g.gain, 0.85);
      src.start();
      let alive = true;
      const drops = () => {
        if (!alive) return;
        const t = c.currentTime;
        const f = 1800 + Math.random() * 3000;
        tone(f, t, 0.03 + Math.random() * 0.04, { gain: 0.015 + Math.random() * 0.03, dest: out });
        setTimeout(drops, 40 + Math.random() * 160);
      };
      drops();
      return () => { alive = false; src.stop(); l.stop(); };
    },
    brown(out) {
      const c = ensure();
      const src = loopSource(noiseBuffer('brown'));
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = c.createGain(); g.gain.value = 0.9;
      src.connect(lp); lp.connect(g); g.connect(out);
      src.start();
      return () => src.stop();
    },
    waves(out) {
      const c = ensure();
      const src = loopSource(noiseBuffer('brown', 8));
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const g = c.createGain();
      src.connect(lp); lp.connect(g); g.connect(out);
      const l1 = lfo(0.085, 0.45, g.gain, 0.55);
      const l2 = lfo(0.085, 350, lp.frequency, 750);
      src.start();
      return () => { src.stop(); l1.stop(); l2.stop(); };
    },
    fire(out) {
      const c = ensure();
      const src = loopSource(noiseBuffer('brown'));
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = c.createGain(); g.gain.value = 0.75;
      src.connect(lp); lp.connect(g); g.connect(out);
      src.start();
      const crackleBuf = noiseBuffer('white', 1);
      let alive = true;
      const crackle = () => {
        if (!alive) return;
        const t = c.currentTime;
        const s = c.createBufferSource(); s.buffer = crackleBuf;
        const hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1500 + Math.random() * 3500; hp.Q.value = 1.5;
        const cg = c.createGain();
        const dur = 0.008 + Math.random() * 0.03;
        cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.25 + Math.random() * 0.6, t + 0.002); cg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(hp); hp.connect(cg); cg.connect(out);
        s.start(t, Math.random() * 0.8, dur + 0.02);
        setTimeout(crackle, 30 + Math.random() * (Math.random() < 0.2 ? 600 : 180));
      };
      crackle();
      return () => { alive = false; src.stop(); };
    },
    dreamy(out) {
      const c = ensure();
      const chords = [
        [130.81, 196.0, 246.94, 329.63, 392.0], // Cmaj9
        [110.0, 164.81, 196.0, 261.63, 329.63], // Am9
        [87.31, 130.81, 164.81, 220.0, 261.63], // Fmaj9
        [98.0, 146.83, 196.0, 246.94, 293.66] // G6
      ];
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7;
      const g = c.createGain(); g.gain.value = 0.0001;
      lp.connect(g); g.connect(out);
      g.gain.exponentialRampToValueAtTime(0.5, c.currentTime + 3);
      const l = lfo(0.05, 400, lp.frequency, 1000);
      const voices = chords[0].map((f, i) => {
        const o = c.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 12;
        const vg = c.createGain(); vg.gain.value = 0.11;
        o.connect(vg); vg.connect(lp); o.start();
        const trem = lfo(0.1 + i * 0.03, 0.04, vg.gain, 0.11);
        return { o, trem };
      });
      let idx = 0;
      const iv = setInterval(() => {
        idx = (idx + 1) % chords.length;
        voices.forEach((v, i) => v.o.frequency.setTargetAtTime(chords[idx][i], c.currentTime, 1.6));
      }, 12000);
      return () => { clearInterval(iv); l.stop(); voices.forEach((v) => { v.o.stop(); v.trem.stop(); }); };
    }
  };

  function playAmbient(id) {
    stopAmbient();
    if (!id || !AMBIENT[id]) return;
    const c = ensure();
    const out = c.createGain();
    out.gain.value = 0.0001;
    out.connect(ambGain);
    out.gain.exponentialRampToValueAtTime(1, c.currentTime + 1.5);
    const stop = AMBIENT[id](out);
    current = { id, stop, out };
  }

  function stopAmbient() {
    if (!current) return;
    const { stop, out } = current;
    current = null;
    try {
      out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
      setTimeout(() => { try { stop(); out.disconnect(); } catch (_) {} }, 1500);
    } catch (_) { try { stop(); } catch (_) {} }
  }

  window.Sounds = {
    play(name) { try { if (FX[name]) FX[name](); } catch (_) {} },
    setVolume(v) { volume = v; if (fxGain) fxGain.gain.value = v; },
    setAmbientVolume(v) { ambientVolume = v; if (ambGain) ambGain.gain.setTargetAtTime(v, ctx.currentTime, 0.1); },
    playAmbient,
    stopAmbient,
    get ambient() { return current ? current.id : null; },
    unlock() { ensure(); }
  };
})();
