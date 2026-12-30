/**
 * entities.js: everything that lives in the game world.
 *
 * update() moves an entity, draw() paints it (the artwork is in vfx.js), and
 * setting `dead` tells the game to remove it. `world` has width, height and
 * top, the lower edge of the HUD.
 */
(function (AR) {
  "use strict";

  const TAU = Math.PI * 2;
  const { art, ROCK_VARIANTS } = AR.vfx;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  class Entity {
    constructor(x, y, radius) {
      this.x = x;
      this.y = y;
      this.radius = radius;
      this.dead = false;
    }

    /** Generous test, for picking things up and for shots hitting rocks. */
    hits(other) {
      return Math.hypot(this.x - other.x, this.y - other.y) < this.radius + other.radius;
    }

    /** Strict test, for anything that costs a life. */
    collides(other) {
      const theirs = other.hitCircles();
      return this.hitCircles().some((a) =>
        theirs.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r));
    }

    /** Circles used by collides(). They sit inside the artwork. */
    hitCircles() {
      return [{ x: this.x, y: this.y, r: this.radius }];
    }

    /** Gap between a point and this entity's edge. */
    distanceTo(x, y) {
      return Math.hypot(x - this.x, y - this.y) - this.radius;
    }

    leaveTrail() {} // most things leave none
  }

  /* ---------- Player and bullets ---------- */

  const MAX_LIVES = 3;
  const INVINCIBLE_TIME = 1.5;
  const BOOST_FACTOR = 1.5;
  // Following a finger may go faster than the keys, but not unlimited: a fast
  // swipe would jump over coins and rocks between two frames.
  const DRAG_FACTOR = 2;

  // By tier: seconds between shots, and the [offset, speed] sideways of each
  // bullet. Tier 2 fires 20% faster than tier 1, and tier 3 fires 44% faster.
  const WEAPONS = [
    { every: 0.18, bullets: [[0, 0]] },
    { every: 0.15, bullets: [[-9, 0], [9, 0]] },
    { every: 0.125, bullets: [[-9, -110], [0, 0], [9, 110]] },
  ];

  class Player extends Entity {
    constructor(x, y, lives = MAX_LIVES) {
      super(x, y, 18);
      this.lives = lives;
      this.speed = 380;
      this.vx = 0;
      this.vy = 0;
      this.targetX = x; // where a drag wants the ship to be
      this.targetY = y;
      this.following = false; // heading for that target; any arrow key ends it
      this.time = 0;

      // Seconds left on each effect
      this.invincible = 0;
      this.shield = 0;
      this.boost = 0;
      this.weaponTime = 0;
      this.weaponTier = 1;
      this.reload = 0;
    }

    /** Lean into turns, in radians. */
    get bank() {
      return (this.vx / this.speed) * 0.3;
    }

    /** 1 right after a shot, down to 0 halfway to the next one. */
    get muzzleFlash() {
      return Math.max(0, (this.reload / WEAPONS[this.weaponTier - 1].every) * 2 - 1);
    }

    get blinkedOut() {
      return Math.floor(this.invincible * 10) % 2 === 1;
    }

    /** One circle for the nose and one for the body; wing tips are safe. */
    hitCircles() {
      const sin = Math.sin(this.bank);
      const cos = Math.cos(this.bank);
      return [
        { x: this.x + 12 * sin, y: this.y - 12 * cos, r: 5 },
        { x: this.x - 5 * sin, y: this.y + 5 * cos, r: 9 },
      ];
    }

    applyPowerUp({ type, duration }) {
      if (type === "shield") this.shield = duration;
      if (type === "speed") this.boost = duration;
      if (type === "life") this.lives = Math.min(this.lives + 1, MAX_LIVES);
      if (type === "weapon") {
        this.weaponTier = Math.min(this.weaponTier + 1, WEAPONS.length);
        this.weaponTime = duration;
      }
    }

    /** New bullets, or none while the gun is reloading. */
    fire() {
      if (this.reload > 0) return [];
      const { every, bullets } = WEAPONS[this.weaponTier - 1];
      this.reload += every;
      return bullets.map(([offset, vx]) => new Bullet(this.x + offset, this.y - 20, vx));
    }

    /** Lose a life and the weapon upgrade. Returns false if protected. */
    takeHit() {
      if (this.invincible > 0 || this.shield > 0) return false;
      this.lives -= 1;
      this.invincible = INVINCIBLE_TIME;
      this.weaponTime = 0;
      this.weaponTier = 1;
      return true;
    }

    dragBy(dx, dy, world) {
      this.targetX += dx;
      this.targetY += dy;
      this.following = true;
      this.keepTargetInside(world);
    }

    keepTargetInside(world) {
      this.targetX = clamp(this.targetX, this.radius, world.width - this.radius);
      this.targetY = clamp(this.targetY, world.top + this.radius, world.height - this.radius);
    }

    /** Stops at the edges of the screen, below the HUD. */
    keepInside(world) {
      const x = clamp(this.x, this.radius, world.width - this.radius);
      const y = clamp(this.y, world.top + this.radius, world.height - this.radius);
      if (x !== this.x) this.vx = 0;
      if (y !== this.y) this.vy = 0;
      this.x = x;
      this.y = y;
    }

    /** input.x and input.y are key directions from -1 to 1. */
    update(dt, world, input) {
      this.time += dt;
      for (const timer of ["invincible", "shield", "boost", "weaponTime"]) {
        this[timer] = Math.max(0, this[timer] - dt);
      }
      // May end up to one frame below zero. That part counts toward the next
      // shot, so the fire rate is exact at any frame rate.
      this.reload = Math.max(-dt, this.reload - dt);
      if (this.weaponTime === 0) this.weaponTier = 1;
      if (input.x || input.y) this.following = false;

      const speed = this.speed * (this.boost > 0 ? BOOST_FACTOR : 1);
      if (this.following) this.followTarget(dt, world, speed * DRAG_FACTOR);
      else this.steer(dt, input, speed);

      this.keepInside(world);
      if (!this.following) {
        this.targetX = this.x;
        this.targetY = this.y;
      }
    }

    /** Carries on after the finger lifts, so the ship ends exactly on target. */
    followTarget(dt, world, maxSpeed) {
      this.keepTargetInside(world);
      const ease = 1 - Math.exp(-22 * dt); // feels the same at any frame rate
      let stepX = (this.targetX - this.x) * ease;
      let stepY = (this.targetY - this.y) * ease;
      const limit = (maxSpeed * dt) / (Math.hypot(stepX, stepY) || 1);
      if (limit < 1) {
        stepX *= limit;
        stepY *= limit;
      }
      this.x += stepX;
      this.y += stepY;
      this.vx = clamp(stepX / dt, -this.speed, this.speed);
      this.vy = clamp(stepY / dt, -this.speed, this.speed);
    }

    steer(dt, input, speed) {
      const length = Math.hypot(input.x, input.y) || 1; // no faster diagonals
      const ease = 1 - Math.exp(-14 * dt);
      this.vx += ((input.x / length) * speed - this.vx) * ease;
      this.vy += ((input.y / length) * speed - this.vy) * ease;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    leaveTrail(particles, dt) {
      const boosted = this.boost > 0;
      particles.stream(dt, boosted ? 110 : 70, () => ({
        x: this.x - 16 * Math.sin(this.bank) + (Math.random() - 0.5) * 9,
        y: this.y + 18 * Math.cos(this.bank),
        vx: (Math.random() - 0.5) * 40,
        vy: 110 + Math.random() * 110,
        color: boosted ? "#4dff88" : Math.random() < 0.35 ? "#d6f1ff" : "#4da6ff",
        size: 1.6 + Math.random() * 1.4,
        life: 0.2 + Math.random() * 0.2,
      }));
    }

    draw(ctx) {
      art.player(ctx, this);
    }
  }

  class Bullet extends Entity {
    constructor(x, y, vx) {
      super(x, y, 5);
      this.vx = vx;
      this.vy = -620;
    }

    update(dt, world) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.y < world.top) this.dead = true;
    }

    draw(ctx) {
      art.bullet(ctx, this);
    }
  }

  /* ---------- Pickups ---------- */

  class Coin extends Entity {
    constructor(x, y, value) {
      super(x, y, 14);
      this.value = value;
      this.age = 0;
      this.phase = Math.random() * TAU;
    }

    update(dt) {
      this.age += dt;
    }

    draw(ctx) {
      art.coin(ctx, this);
    }
  }

  const POWER_UP_COLORS = { weapon: "#ff9d2e", shield: "#4d8dff", speed: "#4dff88", life: "#ff8fa8" };

  class PowerUp extends Entity {
    constructor(x, y, { type, duration }) {
      super(x, y, 20);
      this.type = type;
      this.duration = duration;
      this.color = POWER_UP_COLORS[type];
      this.time = 0;
    }

    update(dt, world) {
      this.time += dt;
      this.y += 100 * dt;
      if (this.y - this.radius > world.height) this.dead = true;
    }

    draw(ctx) {
      art.powerUp(ctx, this);
    }
  }

  /* ---------- Hazards ---------- */

  /** Drifts across the screen. Bigger rocks take more shots to break. */
  class Asteroid extends Entity {
    constructor(x, y, { radius, vx, vy }) {
      super(x, y, radius);
      this.vx = vx;
      this.vy = vy;
      this.isLarge = radius >= 25;
      this.toughness = this.isLarge ? 3 : radius >= 21 ? 2 : 1;
      this.hp = this.toughness;
      this.value = this.isLarge ? 25 : 10;
      this.stopsBullets = true;
      this.breaksOnHit = true;
      this.angle = Math.random() * TAU;
      this.spin = (Math.random() - 0.5) * 0.8;
      this.variant = Math.floor(Math.random() * ROCK_VARIANTS);
    }

    /** Fits inside even the flattest edge of the uneven outline. */
    hitCircles() {
      return [{ x: this.x, y: this.y, r: this.radius * 0.81 }];
    }

    update(dt, world) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.angle += this.spin * dt;
      // Rocks start off screen, so only the side they are heading for counts.
      const r = this.radius;
      const gone = this.vx < 0 ? this.x < -r : this.x > world.width + r;
      if (gone || this.y > world.height + r) this.dead = true;
    }

    /** Faint dust, or smoke and embers once the rock has cracked. */
    leaveTrail(particles, dt) {
      const cracked = this.hp < this.toughness;
      particles.stream(dt, cracked ? 24 : 6, () => {
        const ember = cracked && Math.random() < 0.55;
        const smoke = cracked ? 5 : 0; // thicker than plain dust
        return {
          kind: ember ? "spark" : "dust",
          x: this.x + (Math.random() - 0.5) * this.radius * 1.2,
          y: this.y + (Math.random() - 0.5) * this.radius * 1.2,
          vx: -this.vx * 0.2,
          vy: -this.vy * 0.2,
          color: ember ? "#ff9a4a" : cracked ? "#8a8079" : "#b08e6c",
          size: ember ? 1.4 + Math.random() : 6 + smoke + Math.random() * 5,
          life: 0.5 + smoke * 0.06 + Math.random() * 0.4,
        };
      });
    }

    draw(ctx) {
      art.asteroid(ctx, this);
    }
  }

  /** Steers slowly toward the ship. */
  class Drone extends Entity {
    /** flank is -1 or 1: the side it approaches from, so pairs spread out. */
    constructor(x, y, { speed, flank }) {
      super(x, y, 16);
      this.speed = speed;
      this.flank = flank;
      this.vx = 0;
      this.vy = 0;
      this.time = 0;
      this.hp = 3;
      this.value = 25;
      this.stopsBullets = true;
    }

    hitCircles() {
      return [{ x: this.x, y: this.y, r: 10 }];
    }

    update(dt, world, target) {
      this.time += dt;
      const dx = target.x - this.x;
      const dy = target.y - this.y;
      const distance = Math.hypot(dx, dy) || 1;

      // Aim beside the ship when far away and straight at it when close.
      const swing = this.flank * 0.45 * Math.min(1, distance / 200);
      const aimX = dx / distance - (dy / distance) * swing;
      const aimY = dy / distance + (dx / distance) * swing;
      const length = Math.hypot(aimX, aimY);

      const ease = 1 - Math.exp(-2.5 * dt); // slow turns, so it can be dodged
      this.vx += ((aimX / length) * this.speed - this.vx) * ease;
      this.vy += ((aimY / length) * this.speed - this.vy) * ease;
      this.x = clamp(this.x + this.vx * dt, this.radius, world.width - this.radius);
      this.y = Math.min(this.y + this.vy * dt, world.height - this.radius);
    }

    draw(ctx) {
      art.drone(ctx, this);
    }
  }

  /** Full-screen beam: a harmless flashing line first, then the real laser. */
  class Laser extends Entity {
    constructor(x, y, { vertical, warning, fire }) {
      super(x, y, 9); // radius is half the beam's width
      this.vertical = vertical;
      this.warning = warning;
      this.fire = fire;
      this.age = 0;
    }

    get firing() {
      return this.age >= this.warning && !this.dead;
    }

    distanceTo(x, y) {
      return Math.abs(this.vertical ? x - this.x : y - this.y) - this.radius;
    }

    collides(other) {
      return this.firing && other.hitCircles().some((c) => this.distanceTo(c.x, c.y) < c.r);
    }

    update(dt) {
      const wasFiring = this.firing;
      this.age += dt;
      if (this.firing && !wasFiring) AR.audio.play("laser");
      if (this.age >= this.warning + this.fire) this.dead = true;
    }

    draw(ctx, world) {
      art.laser(ctx, this, world);
    }
  }

  const MAX_AIM = 1.3; // the cannons cannot turn further, in radians from straight down

  /** Flies in from above, then sweeps side to side. Only coins hurt it. */
  class Boss extends Entity {
    constructor(x, y, { radius, speed, homeY, hp, charge, spread }) {
      super(x, y, radius);
      this.speed = speed;
      this.homeY = homeY;
      this.hp = hp;
      this.maxHp = hp;
      this.stopsBullets = true;
      this.direction = 1;
      this.time = 0;

      this.attack = "spread"; // the last one; "aimed" comes next
      this.cannon = 1; // -1 left, 1 right
      this.spread = spread; // angle between two bolts of a volley, in radians
      this.chargeTime = charge;
      this.chargeLeft = 0;
      this.readyToFire = false;
    }

    /** 0 when idle, then up to 1 as the glowing cannon is about to fire. */
    get chargeLevel() {
      return this.chargeLeft > 0 ? 1 - this.chargeLeft / this.chargeTime : 0;
    }

    hitCircles() {
      const r = this.radius;
      return [
        { x: this.x, y: this.y, r: r * 0.34 },
        { x: this.x - r * 0.52, y: this.y + r * 0.02, r: r * 0.2 },
        { x: this.x + r * 0.52, y: this.y + r * 0.02, r: r * 0.2 },
      ];
    }

    /** Attacks alternate, and each cannon does one of both before the other. */
    startCharge() {
      this.attack = this.attack === "aimed" ? "spread" : "aimed";
      if (this.attack === "aimed") this.cannon = -this.cannon;
      this.chargeLeft = this.chargeTime;
    }

    /** One bolt at the ship, or three spread out below the cannon. */
    shoot(target, speed) {
      this.readyToFire = false;
      const x = this.x + this.cannon * this.radius * 0.5;
      const y = this.y + this.radius * 0.5;
      const aim = clamp(Math.atan2(target.x - x, target.y - y), -MAX_AIM, MAX_AIM);
      const angles = this.attack === "aimed" ? [aim] : [-this.spread, 0, this.spread];
      return angles.map((angle) => new BossShot(x, y, { angle, speed, kind: this.attack }));
    }

    update(dt, world) {
      this.time += dt;
      if (this.chargeLeft > 0) {
        this.chargeLeft = Math.max(0, this.chargeLeft - dt);
        this.readyToFire = this.chargeLeft === 0;
      }
      const entry = 200 * dt;
      this.y += clamp(this.homeY - this.y, -entry, entry);
      // Quicker on a wide screen, or it would take forever to cross.
      const pace = this.speed * Math.min(world.width / 450, 2);
      this.x += pace * this.direction * dt;
      if (this.x < this.radius) this.direction = 1;
      if (this.x > world.width - this.radius) this.direction = -1;
    }

    draw(ctx) {
      art.boss(ctx, this);
    }
  }

  class BossShot extends Entity {
    /** angle is in radians from straight down. */
    constructor(x, y, { angle, speed, kind }) {
      super(x, y, 7);
      this.angle = angle;
      this.vx = Math.sin(angle) * speed;
      this.vy = Math.cos(angle) * speed;
      this.kind = kind; // "aimed" or "spread"
      this.breaksOnHit = true;
    }

    hitCircles() {
      return [{ x: this.x, y: this.y, r: 5.5 }];
    }

    update(dt, world) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      const reach = 20; // the longer spread bolts must be fully out of sight
      if (this.x < -reach || this.x > world.width + reach || this.y > world.height + reach) {
        this.dead = true;
      }
    }

    leaveTrail(particles, dt) {
      particles.stream(dt, 26, () => ({
        x: this.x + (Math.random() - 0.5) * 6,
        y: this.y + (Math.random() - 0.5) * 6,
        color: this.kind === "aimed" ? "#ff4d5e" : "#ff5cc8",
        size: 1.6 + Math.random(),
        life: 0.25,
      }));
    }

    draw(ctx) {
      art.bossShot(ctx, this);
    }
  }

  AR.entities = { MAX_LIVES, Player, Bullet, Coin, PowerUp, Asteroid, Drone, Laser, Boss, BossShot };
})((window.AstroRush = window.AstroRush || {}));
