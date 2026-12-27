/**
 * vfx.js: all rendering. High-DPI canvas, backdrop, particles, screen effects
 * and the artwork for every entity.
 *
 * Everything draws in world units. The world is always 450 units wide, and
 * its height follows the shape of the canvas (800 in the desktop frame).
 *
 * shadowBlur is far too slow to run on every shape in every frame, so glowing
 * art is painted once into a cached sprite at the screen's exact resolution
 * and then copied. Only use neon() inside a drawSprite() painter.
 */
(function (AR) {
  "use strict";

  const WORLD_WIDTH = 450;
  const MAX_DPR = 3; // Beyond 3x the extra pixels cost speed and are not visible.
  const TAU = Math.PI * 2;
  const FONT = 'Orbitron, "Trebuchet MS", "Segoe UI", sans-serif';

  /* ---------- Sprite cache ---------- */

  const sprites = new Map();
  let spriteScale = 1; // physical pixels per world unit

  /** Cached canvas for some art; paint(c) runs only the first time. */
  function getSprite(key, halfWidth, halfHeight, paint) {
    let canvas = sprites.get(key);
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = Math.ceil(halfWidth * 2 * spriteScale);
      canvas.height = Math.ceil(halfHeight * 2 * spriteScale);
      const c = canvas.getContext("2d");
      c.translate(canvas.width / 2, canvas.height / 2);
      c.scale(spriteScale, spriteScale);
      c.lineJoin = "round";
      c.lineCap = "round";
      paint(c);
      sprites.set(key, canvas);
    }
    return canvas;
  }

  /** Draw cached art centred on the origin. */
  function drawSprite(ctx, key, halfWidth, halfHeight, paint) {
    const canvas = getSprite(key, halfWidth, halfHeight, paint);
    const width = canvas.width / spriteScale;
    const height = canvas.height / spriteScale;
    ctx.drawImage(canvas, -width / 2, -height / 2, width, height);
  }

  /** Turn on glow for what is drawn next. shadowBlur ignores the transform. */
  function neon(c, color, blur) {
    c.shadowColor = color;
    c.shadowBlur = blur * spriteScale;
  }

  function polygon(c, points) {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.closePath();
  }

  function circle(c, x, y, radius) {
    c.beginPath();
    c.arc(x, y, radius, 0, TAU);
  }

  /** Right-hand outline points plus their mirror image. */
  const mirrored = (half) => [...half, ...half.map(([x, y]) => [-x, y]).reverse()];

  function linear(c, x0, y0, x1, y1, stops) {
    const gradient = c.createLinearGradient(x0, y0, x1, y1);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    return gradient;
  }

  function radial(c, x, y, radius, stops, inner = 0) {
    const gradient = c.createRadialGradient(x, y, inner, x, y, radius);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    return gradient;
  }

  /* ---------- Renderer ---------- */

  /** Owns the canvas and maps world units to physical pixels. */
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.width = WORLD_WIDTH;
      this.height = 800;
      this.top = 0; // lower edge of the HUD; the game keeps this up to date
      this.scale = 1; // CSS pixels per world unit
      this.dpr = 0;
      this.resize();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      this.dpr = window.devicePixelRatio || 1;
      const ratio = Math.min(this.dpr, MAX_DPR);
      this.scale = rect.width / WORLD_WIDTH;
      this.height = rect.height / this.scale;

      // Setting canvas.width also resets the context, transform included.
      this.canvas.width = Math.round(rect.width * ratio);
      this.canvas.height = Math.round(rect.height * ratio);
      this.ctx.setTransform(
        this.canvas.width / this.width, 0,
        0, this.canvas.height / this.height,
        0, 0
      );

      // Art must be repainted at the new resolution to stay sharp.
      spriteScale = this.canvas.width / this.width;
      sprites.clear();

      const x = this.width / 2;
      const y = this.height / 2;
      const reach = Math.hypot(x, y);
      this.background = radial(this.ctx, x, y, reach, [[0, "#0d1326"], [1, "#050816"]]);
      this.vignette = radial(this.ctx, x, y, reach, [
        [0, "rgb(255 30 60 / 0%)"],
        [1, "rgb(255 30 60 / 45%)"],
      ], reach * 0.6);
    }

    clear() {
      this.ctx.fillStyle = this.background;
      this.ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  /* ---------- Planet artwork ---------- */

  // Planets are painted lit from the upper left, then dimmed with this haze so
  // they sit far behind the action and never compete with it.
  const HAZE = "rgb(7 11 30 / 60%)";

  /** Run paint(c) clipped to a disc of the given radius. */
  function onDisc(c, radius, paint) {
    c.save();
    circle(c, 0, 0, radius);
    c.clip();
    paint(c);
    c.restore();
  }

  /** Night side, haze and the bright atmospheric rim on the lit edge. */
  function shadePlanet(c, r, rim) {
    onDisc(c, r, () => {
      c.fillStyle = radial(c, -r * 0.45, -r * 0.5, r * 1.75, [
        [0, "rgb(2 4 14 / 0%)"], [0.45, "rgb(2 4 14 / 25%)"], [0.8, "rgb(2 4 14 / 88%)"], [1, "rgb(2 4 14 / 96%)"],
      ]);
      c.fillRect(-r, -r, r * 2, r * 2);
      c.fillStyle = HAZE;
      c.fillRect(-r, -r, r * 2, r * 2);
      // Rim: a ring of light that fades toward the night side
      c.fillStyle = radial(c, r * 0.1, r * 0.12, r * 1.16, [
        [0, rim + "00"], [0.8, rim + "00"], [1, rim + "78"],
      ]);
      c.fillRect(-r, -r, r * 2, r * 2);
    });
  }

  /** Soft halo of atmosphere outside the disc. */
  function paintAtmosphere(c, r, color, reach) {
    c.fillStyle = radial(c, -r * 0.06, -r * 0.06, r * reach, [
      [0, color + "38"], [0.92 / reach, color + "38"], [1, color + "00"],
    ]);
    circle(c, 0, 0, r * (reach + 0.1));
    c.fill();
  }

  /** Curved horizontal bands: [y, thickness, colour], as fractions of r. */
  function paintBands(c, r, bands) {
    for (const [y, thickness, color] of bands) {
      c.strokeStyle = color;
      c.lineWidth = thickness * r;
      c.beginPath();
      c.moveTo(-r * 1.1, y * r);
      c.quadraticCurveTo(0, (y + 0.22) * r, r * 1.1, y * r);
      c.stroke();
    }
  }

  function paintGasGiant(c, r) {
    const rings = [
      [1.42, 0.10, "rgb(150 140 190 / 20%)"],
      [1.58, 0.15, "rgb(205 180 190 / 32%)"],
      [1.78, 0.13, "rgb(170 150 200 / 25%)"],
      [1.98, 0.05, "rgb(150 190 230 / 21%)"],
    ];
    const drawRings = (front) => {
      c.save();
      c.beginPath(); // only the half in front of, or behind, the planet
      c.rect(-r * 2.3, front ? 0 : -r * 2.3, r * 4.6, r * 2.3);
      c.clip();
      for (const [reach, width, color] of rings) {
        c.strokeStyle = color;
        c.lineWidth = width * r;
        c.save();
        c.scale(1, 0.26);
        circle(c, 0, 0, reach * r);
        c.restore();
        c.stroke();
      }
      c.restore();
    };

    paintAtmosphere(c, r, "#8f7bd0", 1.25);
    c.rotate(-0.36);
    drawRings(false);
    onDisc(c, r, () => {
      c.fillStyle = "#a98a92";
      c.fillRect(-r, -r, r * 2, r * 2);
      paintBands(c, r, [
        [-0.95, 0.24, "#7d6c92"], [-0.7, 0.14, "#c0a09a"], [-0.52, 0.12, "#8d7389"],
        [-0.34, 0.16, "#c9ada2"], [-0.14, 0.08, "#97788a"], [0.02, 0.14, "#b8968f"],
        [0.2, 0.1, "#80698a"], [0.38, 0.16, "#b39490"], [0.58, 0.12, "#7f6788"], [0.8, 0.22, "#665a82"],
      ]);
      // Storm
      c.fillStyle = "rgb(214 170 150 / 70%)";
      c.beginPath();
      c.ellipse(-r * 0.3, r * 0.36, r * 0.15, r * 0.07, 0.1, 0, TAU);
      c.fill();
      // Shadow the rings cast on the clouds
      c.strokeStyle = "rgb(10 8 28 / 50%)";
      c.lineWidth = r * 0.1;
      c.beginPath();
      c.ellipse(0, -r * 0.06, r * 1.3, r * 0.34, 0, 0, Math.PI);
      c.stroke();
    });
    // The light stays at the upper left even though the planet is tilted.
    c.save();
    c.rotate(0.36);
    shadePlanet(c, r, "#c9b8ff");
    c.restore();
    drawRings(true);
  }

  function paintMoon(c, r) {
    paintAtmosphere(c, r, "#7f9fd0", 1.14);
    onDisc(c, r, () => {
      c.fillStyle = "#93a5c2";
      c.fillRect(-r, -r, r * 2, r * 2);

      // Dark plains
      for (const [x, y, size] of [[-0.35, -0.1, 0.5], [0.3, -0.45, 0.38], [0.15, 0.45, 0.45]]) {
        c.fillStyle = radial(c, x * r, y * r, size * r, [
          [0, "rgb(84 100 132 / 75%)"], [0.7, "rgb(84 100 132 / 45%)"], [1, "rgb(84 100 132 / 0%)"],
        ]);
        circle(c, x * r, y * r, size * r);
        c.fill();
      }

      // Craters: shadow on the side near the light, sunlit wall on the far side
      for (const [x, y, size] of [
        [-0.42, -0.42, 0.17], [0.05, -0.18, 0.22], [-0.55, 0.12, 0.12], [-0.18, 0.34, 0.16],
        [0.42, 0.12, 0.13], [0.1, -0.66, 0.1], [-0.12, -0.52, 0.06], [0.3, 0.55, 0.12],
        [-0.42, 0.62, 0.08], [-0.75, -0.2, 0.08], [0.34, -0.3, 0.06], [-0.28, 0.02, 0.05],
      ]) {
        const [cx, cy, cr] = [x * r, y * r, size * r];
        c.fillStyle = linear(c, cx - cr, cy - cr, cx + cr, cy + cr, [
          [0, "#4c5b7a"], [0.55, "#7488a8"], [1, "#a9bad4"],
        ]);
        circle(c, cx, cy, cr);
        c.fill();
        c.strokeStyle = "rgb(214 226 245 / 65%)";
        c.lineWidth = Math.max(0.5, cr * 0.14);
        c.beginPath();
        c.arc(cx, cy, cr, -0.5, 2.1);
        c.stroke();
      }
    });
    shadePlanet(c, r, "#cfe2ff");
  }

  function paintMoltenPlanet(c, r) {
    paintAtmosphere(c, r, "#d8553a", 1.42);
    onDisc(c, r, () => {
      c.fillStyle = radial(c, -r * 0.3, -r * 0.35, r * 1.5, [
        [0, "#b4573f"], [0.5, "#8a3433"], [1, "#4a1a2a"],
      ]);
      c.fillRect(-r, -r, r * 2, r * 2);

      // Cooled crust
      for (const [x, y, w, h, tilt] of [
        [-0.5, -0.45, 0.36, 0.2, 0.4], [0.15, -0.55, 0.34, 0.16, -0.3], [-0.2, 0.0, 0.42, 0.2, -0.2],
        [0.48, -0.05, 0.28, 0.2, 0.7], [-0.55, 0.42, 0.28, 0.18, -0.6], [0.12, 0.5, 0.4, 0.2, 0.25],
      ]) {
        c.fillStyle = "rgb(62 22 36 / 62%)";
        c.beginPath();
        c.ellipse(x * r, y * r, w * r, h * r, tilt, 0, TAU);
        c.fill();
      }

      // Lava rivers between the plates
      neon(c, "#ff7a3d", 4);
      c.strokeStyle = "#e8894f";
      c.lineWidth = r * 0.028;
      c.lineJoin = "round";
      c.beginPath();
      for (const line of [
        [[-0.95, -0.2], [-0.62, -0.18], [-0.4, -0.26], [-0.1, -0.3], [0.12, -0.34], [0.5, -0.36], [0.9, -0.5]],
        [[-0.1, -0.3], [-0.14, -0.6], [-0.05, -0.95]],
        [[-0.72, 0.18], [-0.35, 0.26], [0.02, 0.24], [0.26, 0.14], [0.22, -0.1], [0.12, -0.34]],
        [[0.02, 0.24], [-0.24, 0.52], [-0.2, 0.9]],
        [[0.26, 0.14], [0.6, 0.28], [0.85, 0.24]],
      ]) {
        line.forEach(([x, y], n) => (n ? c.lineTo(x * r, y * r) : c.moveTo(x * r, y * r)));
      }
      c.stroke();
      c.shadowBlur = 0;
    });
    shadePlanet(c, r, "#ff9a78");
  }

  function paintIcePlanet(c, r) {
    paintAtmosphere(c, r, "#4fb8c9", 1.3);
    onDisc(c, r, () => {
      c.fillStyle = "#3d7f98";
      c.fillRect(-r, -r, r * 2, r * 2);
      c.rotate(0.3);
      paintBands(c, r, [
        [-0.98, 0.3, "#b9dbe4"], [-0.6, 0.08, "#5c9db2"], [-0.3, 0.18, "#2f6c8a"],
        [-0.02, 0.07, "#8cc3cf"], [0.28, 0.16, "#2c6484"], [0.55, 0.06, "#6fb0c0"], [0.88, 0.24, "#9cc8d6"],
      ]);
    });
    shadePlanet(c, r, "#a8f0ff");
  }

  /* ---------- Backdrop: nebulae, planets and parallax stars ---------- */

  /** Far stars are small, dim and slow; near ones the opposite. */
  const STAR_LAYERS = [
    { count: 80, size: 0.7, speed: 18, alpha: 0.4, color: "#8fa8ff" },
    { count: 40, size: 1.2, speed: 48, alpha: 0.45, color: "#bfe9ff" },
    { count: 14, size: 1.8, speed: 110, alpha: 0.45, color: "#ffffff" },
  ];

  const PLANET_SPEED = 0.15 * 110; // 0.15x the nearest stars
  const PLANET_REACH = 140; // no planet, rings included, extends further than this

  /** x and y are 0..1 fractions. y runs along a loop twice the screen height. */
  const PLANETS = [
    { key: "gas-giant", radius: 56, halfSize: 126, x: 0.8, y: 0.47, paint: paintGasGiant },
    { key: "molten", radius: 46, halfSize: 70, x: 0.14, y: 0.86, paint: paintMoltenPlanet },
    { key: "ice", radius: 24, halfSize: 34, x: 0.72, y: 0.04, paint: paintIcePlanet },
    { key: "moon", radius: 34, halfSize: 42, x: 0.2, y: 0.29, paint: paintMoon },
  ];

  const NEBULA_SPEED = 5;
  const NEBULA_FADE = 1.5; // seconds to blend from one level's colours to the next
  const NEBULA_TEXTURE = 256; // soft enough that a small texture looks the same
  const NEBULAE = [
    { size: 330, x: 0.2, y: 0.42, alpha: 0.28 },
    { size: 290, x: 0.85, y: 0.72, alpha: 0.26 },
    { size: 310, x: 0.6, y: 0.08, alpha: 0.25 },
  ].map((cloud) => ({
    ...cloud,
    // Each cloud is a random cluster of soft puffs: x, y, radius, strength.
    puffs: Array.from({ length: 16 }, () => {
      const angle = Math.random() * TAU;
      const distance = Math.random() * 0.55;
      return [
        Math.cos(angle) * distance,
        Math.sin(angle) * distance * 0.7,
        0.16 + Math.random() * 0.28,
        0.25 + Math.random() * 0.4,
      ];
    }),
  }));

  // Kept apart from the sprites: these do not depend on the screen resolution.
  const nebulaTextures = new Map();

  function nebulaTexture(index, color) {
    const key = index + color;
    if (!nebulaTextures.has(key)) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = NEBULA_TEXTURE;
      const c = canvas.getContext("2d");
      c.translate(NEBULA_TEXTURE / 2, NEBULA_TEXTURE / 2);
      c.scale(NEBULA_TEXTURE / 2, NEBULA_TEXTURE / 2);
      const puff = (x, y, radius, strength) => {
        c.globalAlpha = strength;
        c.fillStyle = radial(c, x, y, radius, [[0, color], [0.5, color + "73"], [1, color + "00"]]);
        circle(c, x, y, radius);
        c.fill();
      };
      puff(0, 0, 0.95, 0.55);
      for (const values of NEBULAE[index].puffs) puff(...values);
      nebulaTextures.set(key, canvas);
    }
    return nebulaTextures.get(key);
  }

  class Backdrop {
    /** @param tint three #rrggbb nebula colours */
    constructor(tint) {
      this.tint = tint;
      this.oldTint = tint;
      this.fade = 1; // 0..1, how far the blend from oldTint has got
      this.nebulae = NEBULAE.map((cloud) => ({ ...cloud }));
      this.planets = PLANETS.map((planet) => ({ ...planet }));
      // Positions are 0..1 fractions so a resize never leaves empty areas.
      this.layers = STAR_LAYERS.map((config) => ({
        ...config,
        stars: Array.from({ length: config.count }, () => ({
          x: Math.random(),
          y: Math.random(),
        })),
      }));
    }

    setTint(tint) {
      if (tint === this.tint) return;
      this.oldTint = this.tint;
      this.tint = tint;
      this.fade = 0;
    }

    update(dt, height, speedScale = 1) {
      this.fade = Math.min(1, this.fade + dt / NEBULA_FADE);

      for (const cloud of this.nebulae) {
        cloud.y = (cloud.y + (NEBULA_SPEED * speedScale * dt) / (height + cloud.size * 2)) % 1;
      }
      for (const planet of this.planets) {
        planet.y += (PLANET_SPEED * speedScale * dt) / (height * 2);
        if (planet.y > 1) {
          planet.y %= 1;
          // Come back near an edge, which keeps the middle of the screen calm.
          const edge = 0.08 + Math.random() * 0.2;
          planet.x = Math.random() < 0.5 ? edge : 1 - edge;
        }
      }
      for (const layer of this.layers) {
        const step = (layer.speed * speedScale * dt) / height;
        for (const star of layer.stars) {
          star.y += step;
          if (star.y > 1) {
            star.y %= 1;
            star.x = Math.random();
          }
        }
      }
    }

    draw(ctx, width, height) {
      const [far, middle, near] = this.layers;
      if (this.fade < 1) this.drawNebulae(ctx, width, height, this.oldTint, 1 - this.fade);
      this.drawNebulae(ctx, width, height, this.tint, this.fade);
      this.drawStars(ctx, width, height, far);
      this.drawStars(ctx, width, height, middle);
      this.drawPlanets(ctx, width, height);
      this.drawStars(ctx, width, height, near);
    }

    drawNebulae(ctx, width, height, tint, strength) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      this.nebulae.forEach(({ size, x, y, alpha }, i) => {
        ctx.globalAlpha = alpha * strength;
        const top = y * (height + size * 2) - size * 2;
        ctx.drawImage(nebulaTexture(i, tint[i]), x * width - size, top, size * 2, size * 2);
      });
      ctx.restore();
    }

    /** Off-screen planets are drawn too, so all are painted before they appear. */
    drawPlanets(ctx, width, height) {
      for (const { key, radius, halfSize, x, y, paint } of this.planets) {
        ctx.save();
        ctx.translate(x * width, y * height * 2 - height + PLANET_REACH);
        drawSprite(ctx, key, halfSize, halfSize, (c) => paint(c, radius));
        ctx.restore();
      }
    }

    drawStars(ctx, width, height, layer) {
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      for (const star of layer.stars) {
        const x = star.x * width;
        // Overshoot by the star's size so it slides on and off screen.
        const y = star.y * (height + layer.size * 2) - layer.size;
        ctx.moveTo(x + layer.size, y);
        ctx.arc(x, y, layer.size, 0, TAU);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  /* ---------- Particles ---------- */

  const sparkSprite = (color) => getSprite(color, 10, 10, (c) => {
    c.fillStyle = radial(c, 0, 0, 10, [
      [0, "#ffffff"], [0.18, color], [0.4, color + "66"], [1, color + "00"],
    ]);
    c.fillRect(-10, -10, 20, 20);
  });

  const MAX_PARTICLES = 260;
  // Trails stop here, which leaves room for bursts and explosions.
  const MAX_TRAIL_PARTICLES = 130;

  /** Sparks, shockwave rings and floating text. A negative age is a delay. */
  class ParticleSystem {
    constructor() {
      this.items = [];
    }

    add(particle) {
      if (this.items.length < MAX_PARTICLES) {
        this.items.push({ kind: "spark", age: 0, vx: 0, vy: 0, drag: 2.5, ...particle });
      }
    }

    /** Steady trail: about `rate` particles per second at any frame rate. */
    stream(dt, rate, make) {
      let count = Math.floor(rate * dt + Math.random());
      while (count-- > 0 && this.items.length < MAX_TRAIL_PARTICLES) this.add(make());
    }

    burst(x, y, color, count = 14, { speed = 240, delay = 0, size = 2.4 } = {}) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * TAU;
        const pace = speed * (0.25 + Math.random() * 0.75);
        this.add({
          x, y, color,
          vx: Math.cos(angle) * pace,
          vy: Math.sin(angle) * pace,
          size: size * (0.6 + Math.random() * 0.8),
          life: 0.4 + Math.random() * 0.4,
          age: -delay,
        });
      }
    }

    ring(x, y, color, radius, delay = 0) {
      this.add({ kind: "ring", x, y, color, size: radius, life: 0.6, age: -delay });
    }

    text(x, y, text, color) {
      this.add({ kind: "text", x, y, text, color, vy: -80, drag: 1.5, size: 18, life: 0.9 });
    }

    /** Boss explosion: blasts across the hull, then one big final wave. */
    explode(x, y, radius) {
      this.items = []; // make room for all of it
      const waves = [
        [0, 0, "#ff3dbb", 0],
        [-0.6, 0.1, "#ff8a3d", 0.2],
        [0.6, -0.1, "#ffd23f", 0.4],
      ];
      for (const [offsetX, offsetY, color, delay] of waves) {
        const waveX = x + offsetX * radius;
        const waveY = y + offsetY * radius;
        this.ring(waveX, waveY, color, radius, delay);
        this.burst(waveX, waveY, color, 45, { speed: 330, delay, size: 3.2 });
      }
      this.ring(x, y, "#ffffff", radius * 2.6, 0.7);
      this.burst(x, y, "#ffffff", 40, { speed: 520, delay: 0.7, size: 3.6 });
      this.burst(x, y, "#ff3dbb", 50, { speed: 420, delay: 0.7, size: 3.6 });
    }

    update(dt) {
      for (const p of this.items) {
        p.age += dt;
        if (p.age < 0) continue;
        const drag = Math.exp(-p.drag * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= drag;
        p.vy *= drag;
      }
      this.items = this.items.filter((p) => p.age < p.life);
    }

    /** Sparks and rings, drawn under the ships. */
    drawSparks(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const p of this.items) {
        if (p.age < 0 || p.kind === "text") continue;
        const left = 1 - p.age / p.life;
        ctx.globalAlpha = left;
        if (p.kind === "ring") {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1 + left * 6;
          circle(ctx, p.x, p.y, p.size * (1 - left * left));
          ctx.stroke();
        } else {
          // Direct copy, no save/translate/scale: this runs hundreds of times.
          const half = p.size * (0.4 + left * 0.6) * 3.3;
          ctx.drawImage(sparkSprite(p.color), p.x - half, p.y - half, half * 2, half * 2);
        }
      }
      ctx.restore();
    }

    /** Floating text, drawn over everything. */
    drawText(ctx) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const p of this.items) {
        if (p.kind !== "text") continue;
        ctx.globalAlpha = Math.min(1, (1 - p.age / p.life) * 1.8); // hold, then fade
        ctx.fillStyle = p.color;
        ctx.font = `700 ${p.size}px ${FONT}`;
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.restore();
    }

    clear() {
      this.items = [];
    }
  }

  /* ---------- Screen effects ---------- */

  const SHAKE_TIME = 0.15;
  const FLASH_TIME = 0.35;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** Camera shake and the red damage flash. */
  class ScreenEffects {
    constructor() {
      this.reset();
    }

    reset() {
      this.shakeLeft = 0;
      this.flashLeft = 0;
    }

    damage() {
      this.shakeLeft = SHAKE_TIME;
      this.flashLeft = FLASH_TIME;
    }

    update(dt) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      this.flashLeft = Math.max(0, this.flashLeft - dt);
    }

    applyShake(ctx) {
      if (this.shakeLeft === 0 || reducedMotion.matches) return;
      const strength = 2 + 4 * (this.shakeLeft / SHAKE_TIME);
      const angle = Math.random() * TAU;
      ctx.translate(Math.cos(angle) * strength, Math.sin(angle) * strength);
    }

    drawFlash(renderer) {
      if (this.flashLeft === 0) return;
      const { ctx, width, height, vignette } = renderer;
      ctx.save();
      ctx.globalAlpha = this.flashLeft / FLASH_TIME;
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  /* ---------- Entity artwork ---------- */

  const HEXAGON = Array.from({ length: 6 }, (_, i) => [
    Math.cos((i / 6) * TAU), Math.sin((i / 6) * TAU),
  ]);
  const scaled = (points, size) => points.map(([x, y]) => [x * size, y * size]);

  const WINGS = mirrored([[0, -7], [21, 12], [21, 17], [7, 12]]);
  const FINS = mirrored([[3, 4], [9, 14], [8, 18], [3, 14]]);

  function paintShip(c) {
    // Swept wings
    neon(c, "#3df2ff", 9);
    c.fillStyle = linear(c, 0, -7, 0, 17, [[0, "#1fb6d9"], [1, "#083a5c"]]);
    c.strokeStyle = "#3df2ff";
    c.lineWidth = 1.4;
    polygon(c, WINGS);
    c.fill();
    c.stroke();

    // Wing tip lights
    neon(c, "#ff3dbb", 5);
    c.strokeStyle = "#ff7ad3";
    c.lineWidth = 2;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(side * 21, 9);
      c.lineTo(side * 21, 17);
      c.stroke();
    }

    // Tail fins
    neon(c, "#3df2ff", 4);
    c.fillStyle = "#0e6f96";
    polygon(c, FINS);
    c.fill();

    // Hull
    neon(c, "#3df2ff", 6);
    c.fillStyle = linear(c, -8, 0, 8, 0, [
      [0, "#0f86ad"], [0.45, "#e8fdff"], [0.6, "#a8f4ff"], [1, "#0c6b8e"],
    ]);
    c.strokeStyle = "#a8f7ff";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -23);
    c.quadraticCurveTo(10, -6, 7, 14);
    c.lineTo(-7, 14);
    c.quadraticCurveTo(-10, -6, 0, -23);
    c.fill();
    c.stroke();
    c.shadowBlur = 0;

    // Panel lines
    c.strokeStyle = "rgb(8 58 92 / 70%)";
    c.lineWidth = 0.8;
    c.beginPath();
    c.moveTo(-6.5, 6);
    c.lineTo(0, 9);
    c.lineTo(6.5, 6);
    c.stroke();

    // Canopy
    c.fillStyle = linear(c, 0, -13, 0, 2, [[0, "#7fd4ff"], [0.5, "#1c4fd6"], [1, "#0a1c5c"]]);
    c.beginPath();
    c.ellipse(0, -5, 3.4, 7, 0, 0, TAU);
    c.fill();
    c.fillStyle = "rgb(255 255 255 / 85%)";
    c.beginPath();
    c.ellipse(-1.2, -8, 0.9, 2.4, 0.2, 0, TAU);
    c.fill();
  }

  /** Flame pointing down from the origin, 20 units long. */
  function paintFlame(c, color) {
    neon(c, color, 6);
    c.fillStyle = linear(c, 0, 0, 0, 20, [[0, "#ffffff"], [0.35, color], [1, color + "00"]]);
    polygon(c, [[-5, 0], [5, 0], [0, 20]]);
    c.fill();
  }

  const ASTEROID_VARIANTS = 5;
  const ASTEROID_POINTS = 10;
  // Outline radius per point, 0.86 to 1.06. The hitbox relies on that minimum.
  const ASTEROIDS = Array.from({ length: ASTEROID_VARIANTS }, () =>
    Array.from({ length: ASTEROID_POINTS }, () => 0.86 + Math.random() * 0.2));

  /** Unit-sized rock, painted at radius 30 so it only ever scales down. */
  function paintAsteroid(c, shape) {
    const size = 30;
    const outline = shape.map((reach, i) => {
      const angle = (i / shape.length) * TAU;
      return [Math.cos(angle) * reach * size, Math.sin(angle) * reach * size];
    });
    neon(c, "#ff6a1a", 9);
    c.fillStyle = radial(c, -6, -8, size * 1.3, [
      [0, "#ff9a3d"], [0.45, "#c8430f"], [1, "#4a1206"],
    ]);
    c.strokeStyle = "#ffa14d";
    c.lineWidth = 2;
    polygon(c, outline);
    c.fill();
    c.stroke();

    // Facets give it a cut-rock look
    c.shadowBlur = 0;
    c.strokeStyle = "rgb(60 14 4 / 55%)";
    c.lineWidth = 1.5;
    c.beginPath();
    for (let i = 0; i < outline.length; i += 2) {
      const [x, y] = outline[i];
      c.moveTo(x * 0.92, y * 0.92);
      c.lineTo(x * 0.4, y * 0.4);
    }
    c.stroke();

    // Molten cracks
    neon(c, "#ffd23f", 5);
    c.strokeStyle = "#ffe08a";
    c.lineWidth = 1.6;
    c.beginPath();
    for (const line of [
      [[-17, -6], [-7, -2], [-3, 8], [5, 16]],
      [[-7, -2], [3, -9], [13, -10]],
      [[-3, 8], [9, 4], [17, 7]],
    ]) {
      line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    }
    c.stroke();
  }

  function paintCoin(c) {
    c.fillStyle = "#8a5200";
    circle(c, 0, 0, 13.5);
    c.fill();
    c.fillStyle = linear(c, -9, -10, 9, 10, [
      [0, "#fff6c2"], [0.3, "#ffd23f"], [0.7, "#f0a400"], [1, "#b87400"],
    ]);
    circle(c, 0, 0, 12.4);
    c.fill();
    c.strokeStyle = "#a86a00";
    c.lineWidth = 1.4;
    circle(c, 0, 0, 9);
    c.stroke();

    // Star emblem
    c.fillStyle = "#fff0a8";
    polygon(c, Array.from({ length: 10 }, (_, i) => {
      const reach = i % 2 ? 2.8 : 6.4;
      const angle = (i / 10) * TAU - Math.PI / 2;
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    }));
    c.fill();

    // Specular rim light
    c.strokeStyle = "rgb(255 255 255 / 90%)";
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, 10.8, Math.PI * 1.08, Math.PI * 1.45);
    c.stroke();
  }

  const DIAMOND = [[0, -19], [14, 0], [0, 19], [-14, 0]];

  function paintDrone(c) {
    neon(c, "#b026ff", 12);
    c.fillStyle = linear(c, 0, -19, 0, 19, [[0, "#d98cff"], [0.5, "#7a14c9"], [1, "#2c0652"]]);
    c.strokeStyle = "#e2a6ff";
    c.lineWidth = 1.8;
    polygon(c, DIAMOND);
    c.fill();
    c.stroke();
    c.shadowBlur = 0;
    c.strokeStyle = "rgb(240 210 255 / 55%)";
    c.lineWidth = 1;
    polygon(c, scaled(DIAMOND, 0.62));
    c.stroke();
    neon(c, "#ffffff", 6);
    c.fillStyle = "#ffffff";
    polygon(c, scaled(DIAMOND, 0.24));
    c.fill();
  }

  function paintPowerUp(c, color, icon) {
    neon(c, color, 11);
    c.fillStyle = "#0a1230";
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    circle(c, 0, 0, 16.5);
    c.fill();
    c.stroke();
    c.shadowBlur = 0;
    c.fillStyle = radial(c, 0, 0, 15, [[0, color + "66"], [1, color + "00"]]);
    circle(c, 0, 0, 15);
    c.fill();
    neon(c, color, 5);
    c.fillStyle = "#ffffff";
    polygon(c, icon);
    c.fill();
  }

  function paintShot(c) {
    neon(c, "#ff1744", 10);
    c.fillStyle = "#ff1744";
    circle(c, 0, 0, 7);
    c.fill();
    c.fill(); // twice for a stronger glow
    c.shadowBlur = 0;
    c.fillStyle = "#ffffff";
    circle(c, 0, 0, 3.2);
    c.fill();
  }

  // Right half of the hull in units of the boss radius. The hitbox fits inside.
  const HULL = mirrored([
    [0, -0.36], [0.32, -0.32], [0.62, -0.18], [1, -0.02], [0.88, 0.16], [0.5, 0.3], [0.2, 0.4],
  ]);

  function paintBoss(c, r) {
    // Twin turrets, partly behind the hull
    neon(c, "#ff3dbb", 8);
    c.strokeStyle = "#ff7ad3";
    c.lineWidth = 1.6;
    for (const side of [-1, 1]) {
      const x = side * 0.5 * r;
      c.fillStyle = "#5c1450";
      c.fillRect(x - 0.05 * r, 0.24 * r, 0.1 * r, 0.27 * r);
      c.strokeRect(x - 0.05 * r, 0.24 * r, 0.1 * r, 0.27 * r);
      c.fillStyle = "#ff1744";
      c.fillRect(x - 0.05 * r, 0.46 * r, 0.1 * r, 0.05 * r);
    }

    // Command dome
    c.fillStyle = linear(c, 0, -0.6 * r, 0, -0.2 * r, [[0, "#ffb3e6"], [0.5, "#c2268c"], [1, "#4a0f45"]]);
    c.beginPath();
    c.ellipse(0, -0.28 * r, 0.3 * r, 0.3 * r, 0, Math.PI, 0);
    c.fill();
    c.stroke();

    // Hull
    neon(c, "#ff3dbb", 14);
    c.fillStyle = linear(c, 0, -0.36 * r, 0, 0.4 * r, [[0, "#8a1f73"], [0.5, "#4a1052"], [1, "#1a0524"]]);
    c.strokeStyle = "#ff3dbb";
    c.lineWidth = 2.5;
    polygon(c, scaled(HULL, r));
    c.fill();
    c.stroke();
    c.shadowBlur = 0;

    // Armour plates
    c.strokeStyle = "rgb(255 150 220 / 45%)";
    c.lineWidth = 1.2;
    c.beginPath();
    for (const side of [-1, 1]) {
      c.moveTo(side * 0.32 * r, -0.32 * r);
      c.lineTo(side * 0.4 * r, 0);
      c.lineTo(side * 0.3 * r, 0.36 * r);
      c.moveTo(side * 0.62 * r, -0.18 * r);
      c.lineTo(side * 0.66 * r, 0.02 * r);
      c.lineTo(side * 0.6 * r, 0.26 * r);
      c.moveTo(side * 0.4 * r, 0);
      c.lineTo(side * 0.96 * r, 0);
    }
    c.stroke();

    // Reactor vents
    neon(c, "#3df2ff", 5);
    c.strokeStyle = "#3df2ff";
    c.lineWidth = 2;
    c.beginPath();
    for (const side of [-1, 1]) {
      c.moveTo(side * 0.72 * r, -0.07 * r);
      c.lineTo(side * 0.86 * r, -0.04 * r);
    }
    c.stroke();
  }

  /** One function per entity: art.coin(ctx, coin) and so on. */
  const art = {
    player(ctx, ship) {
      const { bank, boost, shield, time } = ship;
      const flame = boost > 0 ? "#4dff88" : "#6db8ff";
      const length = (boost > 0 ? 1.5 : 0.95) + Math.sin(time * 40) * 0.15 - (ship.vy / ship.speed) * 0.3;

      ctx.save();
      ctx.translate(ship.x, ship.y);
      if (ship.blinkedOut) ctx.globalAlpha = 0.35;

      ctx.save();
      ctx.rotate(bank);
      ctx.scale(1 - Math.abs(bank) * 0.6, 1); // narrower while rolled into a turn
      for (const x of [-3.5, 3.5]) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.translate(x, 13);
        ctx.scale(0.7, length);
        drawSprite(ctx, `flame${flame}`, 14, 30, (c) => paintFlame(c, flame));
        ctx.restore();
      }
      drawSprite(ctx, "ship", 34, 36, paintShip);
      ctx.restore();

      // Shield: pulses, and flickers during its last second
      if (shield > 1 || Math.floor(shield * 8) % 2 === 1) {
        const pulse = 1 + Math.sin(time * 7) * 0.05;
        ctx.rotate(time * 0.6);
        ctx.scale(pulse, pulse);
        drawSprite(ctx, "shield", 52, 52, (c) => {
          neon(c, "#4d8dff", 12);
          c.fillStyle = radial(c, 0, 0, 36, [
            [0, "rgb(77 141 255 / 5%)"], [1, "rgb(77 200 255 / 38%)"],
          ]);
          c.strokeStyle = "#9fd0ff";
          c.lineWidth = 2.2;
          polygon(c, scaled(HEXAGON, 36));
          c.fill();
          c.stroke();
          c.shadowBlur = 0;
          c.strokeStyle = "rgb(159 208 255 / 35%)";
          c.lineWidth = 1;
          polygon(c, scaled(HEXAGON, 28));
          c.stroke();
        });
      }
      ctx.restore();
    },

    coin(ctx, coin) {
      const pop = Math.min(1, coin.age / 0.2); // grow in when spawned
      const turn = Math.cos(coin.age * 2.6 + coin.phase);

      ctx.save();
      ctx.translate(coin.x, coin.y);
      ctx.scale(pop, pop);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      drawSprite(ctx, "coin-glow", 34, 34, (c) => {
        c.fillStyle = radial(c, 0, 0, 34, [[0, "#ffd23f80"], [1, "#ffd23f00"]]);
        c.fillRect(-34, -34, 68, 68);
      });
      ctx.restore();
      ctx.save();
      ctx.scale(Math.max(0.16, Math.abs(turn)), 1);
      drawSprite(ctx, "coin", 15, 15, paintCoin);
      ctx.restore();

      // Glint as the face swings toward the viewer
      ctx.globalAlpha = Math.abs(turn) ** 12;
      ctx.translate(-5, -7);
      drawSprite(ctx, "glint", 14, 14, (c) => {
        neon(c, "#ffffff", 4);
        c.fillStyle = "#ffffff";
        polygon(c, Array.from({ length: 8 }, (_, i) => {
          const reach = i % 2 ? 1.3 : 8;
          return [Math.cos((i / 8) * TAU) * reach, Math.sin((i / 8) * TAU) * reach];
        }));
        c.fill();
      });
      ctx.restore();
    },

    obstacle(ctx, rock) {
      const size = rock.radius / 30;
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      ctx.scale(size, size);
      drawSprite(ctx, `asteroid${rock.variant}`, 46, 46, (c) =>
        paintAsteroid(c, ASTEROIDS[rock.variant]));
      ctx.restore();
    },

    drone(ctx, drone) {
      const pulse = 1 + Math.sin(drone.time * 8) * 0.04;
      ctx.save();
      ctx.translate(drone.x, drone.y);
      ctx.rotate((drone.vx / drone.speed) * 0.35); // lean into its heading
      ctx.scale(pulse, pulse);
      drawSprite(ctx, "drone", 36, 40, paintDrone);
      ctx.restore();
    },

    laser(ctx, laser, world) {
      const { vertical, radius } = laser;
      ctx.save();
      if (vertical) {
        ctx.translate(laser.x, 0);
      } else {
        ctx.translate(0, laser.y);
        ctx.rotate(-Math.PI / 2); // so the beam can always be drawn pointing down
      }
      const length = vertical ? world.height : world.width;

      if (laser.firing) {
        ctx.globalCompositeOperation = "lighter";
        const halo = radius * (3 + Math.sin(laser.age * 60) * 0.3);
        const edge = 0.5 * (radius / halo); // solid beam edge as a gradient stop
        ctx.fillStyle = linear(ctx, -halo, 0, halo, 0, [
          [0, "rgb(255 23 68 / 0%)"],
          [0.5 - edge, "rgb(255 23 68 / 55%)"],
          [0.5 - edge, "#ff1744"],
          [0.5 - edge * 0.45, "#ffffff"],
          [0.5 + edge * 0.45, "#ffffff"],
          [0.5 + edge, "#ff1744"],
          [0.5 + edge, "rgb(255 23 68 / 55%)"],
          [1, "rgb(255 23 68 / 0%)"],
        ]);
        ctx.fillRect(-halo, 0, halo * 2, length);
      } else {
        const bright = Math.floor(laser.age * 6) % 2 === 0;
        ctx.globalAlpha = bright ? 0.95 : 0.3;
        ctx.fillStyle = "#ff1744";
        ctx.fillRect(-1, 0, 2, length);
      }
      ctx.restore();
    },

    powerUp(ctx, item) {
      ctx.save();
      ctx.translate(item.x, item.y);
      drawSprite(ctx, `powerup-${item.type}`, 34, 34, (c) => paintPowerUp(c, item.color, item.icon));
      ctx.restore();
    },

    boss(ctx, boss) {
      const r = boss.radius;
      ctx.save();
      ctx.translate(boss.x, boss.y);
      drawSprite(ctx, `boss${r}`, r * 1.3, r * 0.9, (c) => paintBoss(c, r));

      // Pulsing core
      const pulse = 0.75 + Math.sin(boss.time * 5) * 0.25;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.translate(0, -r * 0.1);
      drawSprite(ctx, "boss-core", 26, 26, (c) => {
        c.fillStyle = radial(c, 0, 0, 26, [
          [0, "#ffffff"], [0.22, "#ff9be0"], [0.45, "#ff3dbb99"], [1, "#ff3dbb00"],
        ]);
        c.fillRect(-26, -26, 52, 52);
      });
      ctx.restore();

      // Coin progress, built into the hull: one gold cell per coin
      const width = r * 1.0;
      const cell = width / boss.maxHp;
      const collected = boss.maxHp - boss.hp;
      ctx.fillStyle = "#12041a";
      ctx.fillRect(-width / 2 - 2, r * 0.13, width + 4, r * 0.11);
      for (let i = 0; i < boss.maxHp; i++) {
        ctx.fillStyle = i < collected ? "#ffd23f" : "#5a2560";
        ctx.fillRect(-width / 2 + i * cell + 0.5, r * 0.13 + 2, cell - 1, r * 0.11 - 4);
      }
      ctx.restore();
    },

    projectile(ctx, shot) {
      ctx.save();
      ctx.translate(shot.x, shot.y);
      drawSprite(ctx, "shot", 24, 24, paintShot);
      ctx.restore();
    },
  };

  AR.vfx = {
    Renderer, Backdrop, ParticleSystem, ScreenEffects, art,
    ASTEROID_VARIANTS, MAX_PARTICLES,
  };
})((window.AstroRush = window.AstroRush || {}));
