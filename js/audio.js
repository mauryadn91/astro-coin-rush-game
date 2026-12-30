/**
 * audio.js: layered arcade sounds made with the Web Audio API. No audio files.
 *
 * Browsers only allow sound after a user gesture, so nothing is created until
 * unlock() is called from a click or key press. play() is silent before that.
 *
 * Most sounds stack three layers: a sharp start, a body that slides in pitch,
 * and a low thump that gives it weight.
 */
(function (AR) {
  "use strict";

  const VOLUME = 0.55;
  const AMBIENCE_VOLUME = 0.018;
  const HEADROOM = 0.78; // the compressor boosts its output; this keeps it from clipping

  let ctx = null;
  let master = null; // volume and mute
  let bus = null; // every sound effect plays through this; see stop()
  let ambience = null; // volume of the background hum
  let noiseBuffer = null;
  let muted = false;

  /** Quick attack and smooth release, so sounds never click. `hold` keeps full
   *  volume a little longer, which low notes need before they can be heard. */
  function envelope({ volume, attack = 0.005, hold = 0 }, start, end) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.setValueAtTime(volume, start + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.connect(bus);
    return gain;
  }

  function filter(type, from, to, start, end) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.setValueAtTime(from, start);
    node.frequency.exponentialRampToValueAtTime(to, end);
    return node;
  }

  /**
   * One note. `to` slides the pitch, `at` delays the start (seconds), and
   * `cutoff` rounds off the harsh top end of square and sawtooth waves; it can
   * slide as well, to `cutoffTo`.
   */
  function tone(from, options) {
    const { to = from, type = "triangle", length, at = 0, cutoff, cutoffTo = cutoff } = options;
    const start = ctx.currentTime + at;
    const end = start + length;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, end);
    const out = envelope(options, start, end);
    if (cutoff) osc.connect(filter("lowpass", cutoff, cutoffTo, start, end)).connect(out);
    else osc.connect(out);
    osc.start(start);
    osc.stop(end);
  }

  /** Filtered white noise. The filter sweeps from `from` to `to` Hz. */
  function noise(options) {
    const { from, to = from, type = "lowpass", length, at = 0 } = options;
    const start = ctx.currentTime + at;
    const end = start + length;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    source.connect(filter(type, from, to, start, end)).connect(envelope(options, start, end));
    source.start(start, Math.random()); // a different piece of noise every time
    source.stop(end);
  }

  /** The low end of every impact. */
  const thump = (from, volume, length, at = 0) =>
    tone(from, { to: from * 0.3, type: "sine", length, volume, at });

  const melody = (notes, step, options) =>
    notes.forEach((note, i) => tone(note, { ...options, at: (options.at || 0) + i * step }));

  /** A few percent up or down, so repeated sounds do not turn into a buzz. */
  const vary = (value, amount = 0.05) => value * (1 + (Math.random() * 2 - 1) * amount);

  const FANFARE = { type: "square", cutoff: 2200, volume: 0.38 };

  const SOUNDS = {
    start() {
      melody([262, 392, 523], 0.08, { ...FANFARE, length: 0.14 });
      tone(65, { to: 131, type: "sawtooth", cutoff: 500, length: 0.45, volume: 0.35, attack: 0.1 });
    },

    coin() {
      melody([988, 1319], 0.06, { length: 0.2, volume: 0.42 });
      tone(2637, { type: "sine", length: 0.25, volume: 0.1, at: 0.06 }); // sparkle
    },

    /**
     * Plasma cannon: a bass kick, a growl and a short mechanical click. Up to
     * eight a second, so each shot is over before the next one starts.
     */
    shoot(tier) {
      const pitch = vary(1, 0.04);
      const length = [0.15, 0.14, 0.12][tier - 1]; // the last third is only a faint tail
      const detune = [1.01, 1.02, 1.03][tier - 1]; // wider for the bigger guns

      // A triangle, because phone speakers can only play its overtones.
      tone(180 * pitch, { to: 45 * pitch, length, volume: 0.34, attack: 0.003, hold: 0.04 });
      const growl = { type: "sawtooth", cutoff: 1100, cutoffTo: 180, length, attack: 0.003, hold: 0.03 };
      tone(150 * pitch, { ...growl, to: 60, volume: 0.24 });
      tone(150 * pitch * detune, { ...growl, to: 60 * detune, volume: 0.24 });
      noise({ from: 1500, to: 700, type: "bandpass", length: 0.02, volume: 0.45, attack: 0.002 });
    },

    /** Bigger rocks sound deeper and longer. */
    rockBreak(radius) {
      const size = radius / 24;
      noise({ from: 3200, to: 900, type: "bandpass", length: 0.08, volume: 0.9 });
      noise({ from: vary(1300 / size, 0.15), to: 90, length: 0.42 * size, volume: 1 });
      thump(vary(125 / size), 1.1, 0.36 * size);
    },

    droneBreak() {
      tone(vary(620), { to: 70, type: "sawtooth", cutoff: 1800, length: 0.25, volume: 0.45 });
      noise({ from: 2600, to: 120, length: 0.45, volume: 1 });
      thump(110, 1.1, 0.4);
    },

    powerUp() {
      melody([392, 523, 659, 784, 1047], 0.05, { length: 0.16, volume: 0.6 });
    },

    /** Rising sweep under a chime. The second upgrade climbs higher. */
    weaponUp(tier) {
      const root = tier === 3 ? 523 : 392;
      tone(root / 4, { to: root * 1.5, type: "sawtooth", cutoff: 1400, length: 0.42, volume: 0.28, attack: 0.2 });
      const chime = [1, 1.25, 1.5, 2, ...(tier === 3 ? [2.5, 3] : [])].map((step) => root * step);
      melody(chime, 0.055, { length: 0.3, volume: 0.4 });
      melody(chime.map((note) => note * 2), 0.055, { type: "sine", length: 0.35, volume: 0.1, at: 0.02 });
    },

    hit() {
      noise({ from: 4000, to: 250, length: 0.35, volume: 1.2 });
      tone(280, { to: 45, type: "sawtooth", cutoff: 1500, length: 0.45, volume: 1.1 });
      thump(120, 1.2, 0.45);
    },

    laserWarning() {
      melody([1175, 1175, 1175], 0.3, { type: "sine", length: 0.1, volume: 0.25 });
    },

    laser() {
      tone(900, { to: 90, type: "sawtooth", cutoff: 2400, length: 0.7, volume: 0.45 });
      tone(910, { to: 86, type: "sawtooth", cutoff: 2400, length: 0.7, volume: 0.35 });
      noise({ from: 4500, to: 700, length: 0.7, volume: 0.35 });
      thump(100, 0.6, 0.4);
    },

    /** Swells for as long as the cannon glows. */
    bossCharge(length) {
      tone(55, { to: 220, type: "sawtooth", cutoff: 900, length, volume: 0.22, attack: length * 0.85 });
      tone(165, { to: 660, type: "sine", length, volume: 0.09, attack: length * 0.85 });
    },

    bossShot(attack) {
      if (attack === "aimed") {
        tone(360, { to: 48, type: "sawtooth", cutoff: 1300, length: 0.45, volume: 1 });
      } else {
        for (const [i, pitch] of [620, 540, 470].entries()) {
          tone(pitch, { to: 75, type: "sawtooth", cutoff: 1900, length: 0.32, volume: 0.5, at: i * 0.025 });
        }
      }
      noise({ from: 2000, to: 200, length: 0.2, volume: 0.6 });
      thump(95, 1.1, 0.42);
    },

    levelComplete() {
      melody([523, 659, 784, 1047], 0.11, { ...FANFARE, length: 0.24 });
      melody([262, 330, 392, 523], 0.11, { length: 0.3, volume: 0.35 });
    },

    /** In step with the visible blasts: three on the hull, then the big one. */
    bossExplosion() {
      for (const at of [0, 0.2, 0.4]) {
        noise({ from: vary(2200, 0.2), to: 90, length: 0.45, volume: 0.65, at });
        thump(vary(130, 0.15), 0.7, 0.35, at);
      }
      noise({ from: 5000, to: 1500, type: "bandpass", length: 0.12, volume: 0.6, at: 0.7 });
      noise({ from: 3000, to: 45, length: 1.6, volume: 0.9, at: 0.7 });
      thump(105, 1, 1.5, 0.7);
      noise({ from: 160, to: 40, length: 2.4, volume: 0.9, at: 0.8, attack: 0.2 }); // rumble
    },

    win() {
      const tune = [523, 659, 784, 1047, 784, 1047, 1319];
      melody(tune, 0.13, { ...FANFARE, length: 0.26, at: 1.5 });
      melody(tune.map((note) => note / 2), 0.13, { length: 0.3, volume: 0.35, at: 1.5 });
    },

    gameOver() {
      noise({ from: 1600, to: 70, length: 0.8, volume: 0.6 });
      thump(100, 0.8, 0.7);
      melody([440, 370, 311, 220], 0.18, { length: 0.34, volume: 0.6, at: 0.1 });
    },
  };

  /** Two low notes that slowly drift against each other, and a breath of noise. */
  function startAmbience() {
    ambience = ctx.createGain();
    ambience.gain.value = 0;
    ambience.connect(master); // not the bus: stop() must not cut it off for good
    for (const pitch of [55, 55.3, 82.5]) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = pitch;
      osc.connect(ambience);
      osc.start();
    }
    const wind = ctx.createBufferSource();
    const lowpass = ctx.createBiquadFilter();
    wind.buffer = noiseBuffer;
    wind.loop = true;
    lowpass.frequency.value = 220;
    wind.connect(lowpass).connect(ambience);
    wind.start();
  }

  function openBus() {
    bus = ctx.createGain();
    bus.connect(master);
  }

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
        const output = ctx.createGain();
        output.gain.value = HEADROOM;
        master.connect(ctx.createDynamicsCompressor()).connect(output).connect(ctx.destination);
        openBus();

        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const samples = noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        startAmbience();
      }
      if (ctx.state !== "running") ctx.resume().catch(() => {});
    },

    /** Extra details go to the sound, such as the weapon tier for "shoot". */
    play(name, detail) {
      if (ctx && !muted) SOUNDS[name](detail);
    },

    /** Cut every sound effect, including notes scheduled for later. */
    stop() {
      if (!ctx) return;
      bus.disconnect();
      openBus();
    },

    /** The quiet hum during play: fades in slowly and out quickly. */
    setAmbience(on) {
      if (!ctx) return;
      ambience.gain.setTargetAtTime(on ? AMBIENCE_VOLUME : 0, ctx.currentTime, on ? 0.8 : 0.03);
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
