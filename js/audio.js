(function (global) {
  'use strict';
  var ac = null;
  var master = null;
  var sfxBus = null;
  var bgmBus = null;
  var noiseBuf = null;
  var enabled = true;
  var bgmEnabled = true;
  var sdkAllowed = true;
  var pageVisible = true;
  var listenersBound = false;
  var bgmTimer = 0;
  var bgmStep = 0;

  // Warm calming ambient pentatonic progression (Cmaj9 -> Am9 -> Fmaj9 -> G6)
  var BGM_CHORDS = [
    [261.63, 329.63, 392.00, 493.88, 587.33],
    [220.00, 261.63, 329.63, 392.00, 493.88],
    [174.61, 220.00, 261.63, 329.63, 392.00],
    [196.00, 246.94, 293.66, 329.63, 440.00]
  ];
  var ARP_PATTERN = [0, 2, 4, 2, 1, 3, 4, 2];

  function buildNoiseBuffer(ctx) {
    if (noiseBuf) return noiseBuf;
    var len = ctx.sampleRate * 1.0;
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var ch = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0;
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.35) * 0.7));
    }
    noiseBuf = buf;
    return buf;
  }

  function ensure() {
    if (!ac) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      try { ac = new AC(); } catch (e) { return null; }
      master = ac.createGain();
      master.gain.value = (enabled && sdkAllowed && pageVisible) ? 0.95 : 0;
      master.connect(ac.destination);

      sfxBus = ac.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(master);

      bgmBus = ac.createGain();
      bgmBus.gain.value = bgmEnabled ? 0.22 : 0;
      bgmBus.connect(master);

      buildNoiseBuffer(ac);
    }
    if (ac.state === 'suspended' && enabled && sdkAllowed && pageVisible) {
      try { ac.resume().catch(function () {}); } catch (e) {}
    }
    return ac;
  }

  function updateGain() {
    if (!master || !ac) return;
    var active = enabled && sdkAllowed && pageVisible;
    try {
      master.gain.setTargetAtTime(active ? 0.95 : 0, ac.currentTime, 0.03);
      if (bgmBus) bgmBus.gain.setTargetAtTime(bgmEnabled ? 0.22 : 0, ac.currentTime, 0.08);
    } catch (e) {
      master.gain.value = active ? 0.95 : 0;
      if (bgmBus) bgmBus.gain.value = bgmEnabled ? 0.22 : 0;
    }
  }

  function scheduleBgmStep() {
    if (!ac || ac.state !== 'running' || !enabled || !sdkAllowed || !bgmEnabled || !pageVisible) return;
    var bar = Math.floor(bgmStep / 8) % BGM_CHORDS.length;
    var beat = bgmStep % 8;
    var chord = BGM_CHORDS[bar];
    var now = ac.currentTime;

    // Soft warm pad on downbeat of each bar (lowpass filtered sine+triangle)
    if (beat === 0) {
      [chord[0] * 0.5, chord[1], chord[2]].forEach(function (f, idx) {
        var o = ac.createOscillator();
        var flt = ac.createBiquadFilter();
        var g = ac.createGain();
        o.type = idx === 0 ? 'sine' : 'triangle';
        o.frequency.setValueAtTime(f, now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(520, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.075, now + 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);
        o.connect(flt);
        flt.connect(g);
        g.connect(bgmBus);
        o.start(now);
        o.stop(now + 3.85);
      });
    }

    // Gentle kalimba/marimba pluck every 0.45s (calm, non-intrusive pulse)
    if (beat !== 3 && beat !== 7) {
      var noteFreq = chord[ARP_PATTERN[beat] % chord.length];
      var o2 = ac.createOscillator();
      var flt2 = ac.createBiquadFilter();
      var g2 = ac.createGain();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(noteFreq, now);
      flt2.type = 'lowpass';
      flt2.frequency.setValueAtTime(1100, now);
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(0.11, now + 0.02);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
      o2.connect(flt2);
      flt2.connect(g2);
      g2.connect(bgmBus);
      o2.start(now);
      o2.stop(now + 1.2);
    }

    bgmStep++;
  }

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(scheduleBgmStep, 460);
  }

  function stopBgmLoop() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = 0;
    }
  }

  function bindGlobalUnlock() {
    if (listenersBound || typeof document === 'undefined') return;
    listenersBound = true;
    var unlock = function () {
      var ctx = ensure();
      if (ctx && enabled && sdkAllowed && pageVisible) {
        if (ctx.state === 'suspended') {
          try {
            ctx.resume().then(function () {
              updateGain();
              startBgmLoop();
            }).catch(function () {});
          } catch (e) {}
        } else {
          startBgmLoop();
        }
      }
    };
    ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown'].forEach(function (ev) {
      document.addEventListener(ev, unlock, { capture: true, passive: true });
    });

    document.addEventListener('visibilitychange', function () {
      pageVisible = !document.hidden;
      if (!pageVisible) {
        if (ac && ac.state === 'running') try { ac.suspend(); } catch (e) {}
      } else if (enabled && sdkAllowed && ac && ac.state === 'suspended') {
        ac.resume().catch(function () {});
      }
      updateGain();
    });
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('pagehide', function () {
        stopBgmLoop();
        if (ac && ac.state === 'running') try { ac.suspend(); } catch (e) {}
      });
    }
  }
  bindGlobalUnlock();

  function withRunningAudio(fn) {
    if (!enabled || !sdkAllowed) return;
    var ctx = ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().then(function () {
        if (enabled && sdkAllowed) {
          startBgmLoop();
          fn(ctx);
        }
      }).catch(function () {});
    } else {
      startBgmLoop();
      fn(ctx);
    }
  }

  function tone(ctx, freq, dur, type, vol, endFreq, delay, attack) {
    var t = ctx.currentTime + (delay || 0);
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq && endFreq > 0) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    }
    var a = Math.min(dur * 0.4, attack || 0.005);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol || 0.18, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(sfxBus || master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noiseBurst(ctx, dur, filterType, freq, q, vol, delay, endFreq) {
    if (!noiseBuf) buildNoiseBuffer(ctx);
    var t = ctx.currentTime + (delay || 0);
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var flt = ctx.createBiquadFilter();
    flt.type = filterType || 'bandpass';
    flt.frequency.setValueAtTime(freq || 1200, t);
    if (endFreq) flt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    flt.Q.value = q || 2.0;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol || 0.18, t + Math.min(0.006, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(sfxBus || master);
    src.start(t, Math.random() * 0.35, dur + 0.02);
  }

  global.Snd = {
    init: function () {
      bindGlobalUnlock();
      var ctx = ensure();
      if (ctx && ctx.state === 'running') startBgmLoop();
    },
    setEnabled: function (v) {
      enabled = !!v;
      if (!enabled && master) master.gain.value = 0;
      if (enabled && sdkAllowed && pageVisible && ac && ac.state === 'suspended') {
        ac.resume().catch(function () {});
      }
      updateGain();
    },
    isEnabled: function () { return enabled; },
    setBgmEnabled: function (v) {
      bgmEnabled = !!v;
      if (!bgmEnabled && bgmBus) bgmBus.gain.value = 0;
      updateGain();
    },
    isBgmEnabled: function () { return bgmEnabled; },
    setSdkAllowed: function (v) {
      sdkAllowed = !!v;
      if (!sdkAllowed) {
        if (master) master.gain.value = 0;
        if (ac && ac.state === 'running') {
          try { ac.suspend(); } catch (e) {}
        }
      } else if (sdkAllowed && enabled && pageVisible && ac && ac.state === 'suspended') {
        ac.resume().catch(function () {});
      }
      updateGain();
    },
    pause: function () {
      if (master) master.gain.value = 0;
      if (ac && ac.state === 'running') try { ac.suspend(); } catch (e) {}
    },
    resume: function () {
      if (enabled && sdkAllowed && pageVisible && ac && ac.state === 'suspended') {
        ac.resume().catch(function () {});
      }
      updateGain();
    },

    unscrew: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.028, 'bandpass', 2800, 3.2, 0.24, 0);
        tone(ctx, 420, 0.04, 'triangle', 0.14, 240, 0, 0.003);
        for (var i = 0; i < 5; i++) {
          var d = 0.025 + i * 0.046;
          var base = 520 + i * 95;
          noiseBurst(ctx, 0.036, 'bandpass', 1800 + i * 280, 3.6, 0.19, d, 2400 + i * 320);
          tone(ctx, base, 0.042, 'triangle', 0.15, base * 1.28, d, 0.003);
          tone(ctx, base * 2.4, 0.022, 'sine', 0.07, base * 2.8, d + 0.008, 0.002);
        }
        tone(ctx, 680, 0.065, 'sine', 0.19, 1180, 0.245, 0.004);
        noiseBurst(ctx, 0.045, 'highpass', 2200, 1.4, 0.13, 0.245);
      });
    },

    screwIn: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.032, 'bandpass', 2600, 4.0, 0.22, 0);
        tone(ctx, 185, 0.075, 'sine', 0.24, 92, 0, 0.002);
        tone(ctx, 1120, 0.08, 'triangle', 0.16, 860, 0.004, 0.002);
        tone(ctx, 1680, 0.055, 'sine', 0.09, 1340, 0.015, 0.002);
      });
    },

    boxClose: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.055, 'lowpass', 900, 1.5, 0.28, 0);
        tone(ctx, 155, 0.09, 'sine', 0.26, 75, 0, 0.003);
        tone(ctx, 523.25, 0.14, 'triangle', 0.16, 0, 0.03, 0.005);
        tone(ctx, 659.25, 0.14, 'triangle', 0.16, 0, 0.085, 0.005);
        tone(ctx, 783.99, 0.20, 'triangle', 0.18, 0, 0.14, 0.005);
        tone(ctx, 1046.5, 0.24, 'sine', 0.12, 0, 0.19, 0.005);
      });
    },

    plateSwing: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.07, 'bandpass', 620, 4.5, 0.14, 0, 420);
        tone(ctx, 210, 0.08, 'triangle', 0.09, 145, 0.01, 0.006);
      });
    },

    plateDrop: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.11, 'bandpass', 950, 1.2, 0.16, 0, 320);
        tone(ctx, 220, 0.14, 'sine', 0.25, 64, 0.05, 0.003);
        noiseBurst(ctx, 0.08, 'lowpass', 720, 1.8, 0.26, 0.06);
        tone(ctx, 140, 0.08, 'triangle', 0.16, 58, 0.14, 0.004);
      });
    },

    blocked: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.035, 'bandpass', 1100, 3.0, 0.18, 0);
        tone(ctx, 165, 0.075, 'sawtooth', 0.11, 105, 0, 0.003);
        tone(ctx, 130, 0.075, 'triangle', 0.14, 92, 0.045, 0.003);
      });
    },

    iceCrack: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.09, 'highpass', 3200, 1.8, 0.28, 0, 1600);
        tone(ctx, 2200, 0.05, 'sine', 0.14, 1450, 0, 0.002);
        tone(ctx, 3100, 0.045, 'triangle', 0.11, 2400, 0.025, 0.002);
        tone(ctx, 1750, 0.06, 'sine', 0.10, 1100, 0.05, 0.002);
      });
    },

    keyUnlock: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.03, 'bandpass', 3400, 4.0, 0.18, 0);
        tone(ctx, 880, 0.11, 'sine', 0.16, 0, 0, 0.003);
        tone(ctx, 1318.5, 0.18, 'triangle', 0.16, 0, 0.06, 0.003);
      });
    },

    mysteryReveal: function () {
      withRunningAudio(function (ctx) {
        tone(ctx, 480, 0.07, 'sine', 0.14, 920, 0, 0.003);
        noiseBurst(ctx, 0.025, 'bandpass', 2400, 2.5, 0.12, 0);
      });
    },

    powerup: function () {
      withRunningAudio(function (ctx) {
        tone(ctx, 440, 0.09, 'triangle', 0.16, 660, 0, 0.004);
        tone(ctx, 660, 0.12, 'triangle', 0.16, 990, 0.07, 0.004);
        noiseBurst(ctx, 0.06, 'bandpass', 2200, 2.0, 0.14, 0.04);
      });
    },

    uiTap: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.018, 'bandpass', 2200, 2.5, 0.12, 0);
        tone(ctx, 560, 0.03, 'sine', 0.09, 420, 0, 0.002);
      });
    },

    win: function () {
      withRunningAudio(function (ctx) {
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
          tone(ctx, f, 0.26, 'triangle', 0.18, 0, i * 0.068, 0.005);
        });
      });
    },

    fail: function () {
      withRunningAudio(function (ctx) {
        noiseBurst(ctx, 0.08, 'lowpass', 500, 1.5, 0.18, 0);
        tone(ctx, 290, 0.20, 'sawtooth', 0.13, 145, 0, 0.004);
        tone(ctx, 195, 0.28, 'sawtooth', 0.13, 98, 0.13, 0.004);
      });
    }
  };
})(typeof window !== 'undefined' ? window : global);
