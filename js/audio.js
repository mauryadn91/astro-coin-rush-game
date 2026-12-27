/**
 * audio.js: retro sound effects made with the Web Audio API. No audio files.
 *
 * Browsers only allow sound after a user gesture, so nothing is created until
 * unlock() is called from a click or key press. play() is silent before that.
 */
(function (AR) {
  "use strict";

  const VOLUME = 0.55;

  let ctx = null;
  let master = null; // volume and mute
  let bus = null; // every sound plays through this; see stop()
  let noiseBuffer = null;
  let muted = false;

  /** Oscillator note. `to` slides the pitch; `at` delays the start (seconds). */
  function tone(from, { to = from, type = "square", length = 0.1, volume = 0.5, at = 0 } = {}) {
    const start = ctx.currentTime + at;
    const end = start + length;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, end);
    fade(gain, volume, start, end);
    osc.connect(gain).connect(bus);
    osc.start(start);
    osc.stop(end);
  }

  /** Filtered white noise. The filter sweeps from `from` to `to` Hz. */
  function noise({ from = 1200, to = 200, length = 0.3, volume = 0.6, at = 0 } = {}) {
    const start = ctx.currentTime + at;
    const end = start + length;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noiseBuffer;
    source.loop = true;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, end);
    fade(gain, volume, start, end);
    source.connect(filter).connect(gain).connect(bus);
    source.start(start);
    source.stop(end);
  }

  function openBus() {
    bus = ctx.createGain();
    bus.connect(master);
  }

  /** Quick attack and smooth release, so notes never click. */
  function fade(gain, volume, start, end) {
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
  }

  const melody = (notes, step, options) =>
    notes.forEach((note, i) => tone(note, { ...options, at: (options.at || 0) + i * step }));

  const SOUNDS = {
    start() {
      melody([262, 392, 523], 0.08, { length: 0.12, volume: 0.35 });
    },
    coin() {
      tone(988, { length: 0.07, volume: 0.35 });
      tone(1319, { length: 0.18, volume: 0.35, at: 0.06 });
    },
    powerUp() {
      melody([392, 523, 659, 784, 1047], 0.05, { type: "triangle", length: 0.14, volume: 0.7 });
    },
    shoot() {
      // Plays about six times a second, so it stays short and very quiet.
      tone(880, { to: 330, type: "triangle", length: 0.07, volume: 0.14 });
    },
    rockBreak() {
      noise({ from: 1400, to: 120, length: 0.28, volume: 0.6 });
      tone(150, { to: 45, type: "sine", length: 0.2, volume: 0.6 });
    },
    hit() {
      tone(260, { to: 50, type: "sawtooth", length: 0.35, volume: 1 });
      noise({ from: 3500, to: 300, length: 0.3, volume: 1 });
    },
    laserWarning() {
      melody([1175, 1175, 1175], 0.3, { type: "sine", length: 0.08, volume: 0.25 });
    },
    laser() {
      tone(1500, { to: 110, type: "sawtooth", length: 0.7, volume: 0.6 });
      noise({ from: 6000, to: 800, length: 0.7, volume: 0.45 });
    },
    bossShot() {
      tone(620, { to: 160, length: 0.18, volume: 0.4 });
    },
    levelComplete() {
      melody([523, 659, 784, 1047], 0.11, { length: 0.2, volume: 0.35 });
    },
    bossExplosion() {
      for (const at of [0, 0.2, 0.4]) noise({ from: 1800, to: 90, length: 0.45, volume: 0.7, at });
      noise({ from: 3500, to: 50, length: 1.3, volume: 0.9, at: 0.7 });
      tone(130, { to: 28, type: "sine", length: 1.3, volume: 0.9, at: 0.7 });
    },
    win() {
      melody([523, 659, 784, 1047, 784, 1047, 1319], 0.13, { length: 0.24, volume: 0.35, at: 1.5 });
    },
    gameOver() {
      noise({ from: 1600, to: 80, length: 0.6, volume: 0.5 });
      melody([440, 370, 311, 220], 0.18, { type: "triangle", length: 0.3, volume: 0.7, at: 0.1 });
    },
  };

  AR.audio = {
    /** Create or wake the audio engine. Call only from a user gesture. */
    unlock() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctx) {
        ctx = new AudioCtx();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        // Keeps overlapping sounds from distorting.
        master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
        openBus();

        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const samples = noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      if (ctx.state !== "running") ctx.resume().catch(() => {});
    },

    play(name) {
      if (ctx && !muted) SOUNDS[name]();
    },

    /** Cut everything, including notes scheduled for later. */
    stop() {
      if (!ctx) return;
      bus.disconnect();
      openBus();
    },

    get muted() {
      return muted;
    },

    /** Also silences sounds that are already playing. */
    setMuted(value) {
      muted = value;
      if (master) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.01);
    },
  };
})((window.AstroRush = window.AstroRush || {}));
