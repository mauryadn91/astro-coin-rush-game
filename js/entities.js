/**
 * entities.js: everything that lives in the game world.
 *
 * Shared contract: update(dt, world, player) moves, draw(ctx, world) renders,
 * and setting `dead` asks the game to remove the entity. `world` provides
 * width, height and top, the lower edge of the HUD: nothing may hide behind
 * it, so ships and rocks stay below that line. emit(particles, dt) leaves a trail, if there is one. The
 * artwork itself lives in vfx.js.
 *
 * Two collision tests: hits() is a generous circle check for pickups, and
 * collides() uses hitCircles(), which sit inside the artwork, for damage.
 */
(function (AR) {
  "use strict";

  const TAU = Math.PI * 2;
  const { art, ASTEROID_VARIANTS } = AR.vfx;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  class Entity {
    constructor(x, y, radius) {
      this.x = x;
      this.y = y;
      this.radius = radius;
      this.dead = false;
    }

    hits(other) {
      const reach = this.radius + other.radius;
      const dx = this.x - other.x;
      const dy = this.y - other.y;
      return dx * dx + dy * dy < reach * reach;
    }

    /** Gap between a point and this entity's edge. */
    distanceTo(x, y) {
      return Math.hypot(x - this.x, y - this.y) - this.radius;
    }

    /** Circles that count for damage. Override for a closer fit. */
    hitCircles() {
      return [{ x: this.x, y: this.y, r: this.radius }];
    }

    collides(other) {
      const theirs = other.hitCircles();
      return this.hitCircles().some((a) =>
        theirs.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r));
    }

    update(dt, world, player) {}

    emit(particles, dt) {}

    draw(ctx, world) {}
  }

  const MAX_LIVES = 3;
  const INVINCIBLE_TIME = 1.5; // seconds of safety after a hit
  const BOOST_FACTOR = 1.5; // how much faster a speed boost makes the ship
  // Top speed while following a finger, relative to the keyboard speed. Without
  // a limit, a fast swipe would jump over coins and asteroids between frames.
  const DRAG_FACTOR = 2;
  const BLINK_RATE = 5; // blinks per second while invincible

  class Player extends Entity {
    constructor(x, y, lives = MAX_LIVES) {
      super(x, y, 18);
      this.lives = lives;
      // Seconds left on each effect. They count down with game time.
      this.invincible = 0;
      this.shield = 0;
      this.boost = 0;
      this.speed = 380; // units per second
      this.vx = 0;
      this.vy = 0;
      this.targetX = x; // where a drag wants the ship to be
      this.targetY = y;
      this.following = false; // heading for that target; any key press ends it
      this.time = 0;
    }

    get bank() {
      return (this.vx / this.speed) * 0.3; // lean into turns, in radians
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

    get blinkedOut() {
      return Math.floor(this.invincible * BLINK_RATE * 2) % 2 === 1;
    }

    /** Blue-white plasma from the engines, green while boosted. */
    emit(particles, dt) {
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

    applyPowerUp({ type, duration }) {
      if (type === "shield") this.shield = duration;
      if (type === "speed") this.boost = duration;
    }

    /** Lose a life. Returns false if the ship is protected. */
    takeHit() {
      if (this.invincible > 0 || this.shield > 0) return false;
      this.lives -= 1;
      this.invincible = INVINCIBLE_TIME;
      return true;
    }

    /** Move the drag target. Clamped so reversing direction responds at once. */
    dragBy(dx, dy, world) {
      this.targetX += dx;
      this.targetY += dy;
      this.following = true;
      this.clampTarget(world);
    }

    clampTarget(world) {
      this.targetX = clamp(this.targetX, this.radius, world.width - this.radius);
      this.targetY = clamp(this.targetY, world.top + this.radius, world.height - this.radius);
    }

    holdPosition() {
      this.targetX = this.x;
      this.targetY = this.y;
    }

    /** @param input {x, y}: key axes from -1 to 1. Drags arrive in dragBy(). */
    update(dt, world, input) {
      this.time += dt;
      this.invincible = Math.max(0, this.invincible - dt);
      this.shield = Math.max(0, this.shield - dt);
      this.boost = Math.max(0, this.boost - dt);
      if (input.x !== 0 || input.y !== 0) this.following = false;
      const speed = this.speed * (this.boost > 0 ? BOOST_FACTOR : 1);

      // Math.exp smoothing gives the same feel at any frame rate.
      if (this.following) {
        // Carries on after the finger lifts, so the ship ends exactly on target.
        this.clampTarget(world);
        let stepX = (this.targetX - this.x) * (1 - Math.exp(-22 * dt));
        let stepY = (this.targetY - this.y) * (1 - Math.exp(-22 * dt));
        const limit = (speed * DRAG_FACTOR * dt) / (Math.hypot(stepX, stepY) || 1);
        if (limit < 1) {
          stepX *= limit;
          stepY *= limit;
        }
        this.x += stepX;
        this.y += stepY;
        this.vx = clamp(stepX / dt, -this.speed, this.speed);
        this.vy = clamp(stepY / dt, -this.speed, this.speed);
      } else {
        const length = Math.hypot(input.x, input.y) || 1; // no faster diagonals
        const ease = 1 - Math.exp(-14 * dt);
        this.vx += ((input.x / length) * speed - this.vx) * ease;
        this.vy += ((input.y / length) * speed - this.vy) * ease;
        this.x += this.vx * dt;
        this.y += this.vy * dt;
      }

      const x = clamp(this.x, this.radius, world.width - this.radius);
      const y = clamp(this.y, world.top + this.radius, world.height - this.radius);
      if (x !== this.x) this.vx = 0;
      if (y !== this.y) this.vy = 0;
      this.x = x;
      this.y = y;

      if (!this.following) this.holdPosition();
    }

    draw(ctx) {
      art.player(ctx, this);
    }
  }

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

  /** Asteroid that bounces off the side walls, the floor and the HUD. */
  class Obstacle extends Entity {
    constructor(x, y, { radius = 24, vx = 60, vy = 140 } = {}) {
      super(x, y, radius);
      this.vx = vx;
      this.vy = vy;
      this.angle = Math.random() * TAU;
      this.spin = (Math.random() - 0.5) * 2;
      this.variant = Math.floor(Math.random() * ASTEROID_VARIANTS);
    }

    /** Fits inside even the flattest edge of the jagged outline. */
    hitCircles() {
      return [{ x: this.x, y: this.y, r: this.radius * 0.81 }];
    }

    update(dt, world) {
      const r = this.radius;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.angle += this.spin * dt;

      // Set the direction instead of flipping it, so it can never stick to a wall.
      if (this.x < r) this.vx = Math.abs(this.vx);
      if (this.x > world.width - r) this.vx = -Math.abs(this.vx);
      if (this.y < world.top + r) this.vy = Math.abs(this.vy);
      if (this.y > world.height - r) this.vy = -Math.abs(this.vy);
      this.x = clamp(this.x, r, world.width - r);
      this.y = clamp(this.y, world.top + r, world.height - r);
    }

    /** Fire streaming off the side it is moving away from. */
    emit(particles, dt) {
      const speed = Math.hypot(this.vx, this.vy) || 1;
      const backX = -this.vx / speed;
      const backY = -this.vy / speed;
      particles.stream(dt, 26, () => {
        const spread = (Math.random() - 0.5) * this.radius * 1.3;
        return {
          x: this.x + backX * this.radius * 0.8 - backY * spread,
          y: this.y + backY * this.radius * 0.8 + backX * spread,
          vx: backX * 45,
          vy: backY * 45,
          color: Math.random() < 0.5 ? "#ff8a1f" : "#ff4a12",
          size: 2.2 + Math.random() * 2.4,
          life: 0.35 + Math.random() * 0.35,
        };
      });
    }

    draw(ctx) {
      art.obstacle(ctx, this);
    }
  }

  /** Purple drone that steers slowly toward the ship. */
  class Drone extends Entity {
    /** @param flank -1 or 1: which side it approaches from, so pairs spread out */
    constructor(x, y, { speed = 90, flank = 1 } = {}) {
      super(x, y, 16);
      this.speed = speed;
      this.flank = flank;
      this.vx = 0;
      this.vy = 0;
      this.time = 0;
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
      this.y = clamp(this.y + this.vy * dt, world.top + this.radius, world.height - this.radius);
    }

    draw(ctx) {
      art.drone(ctx, this);
    }
  }

  /** Full-screen beam: a harmless flashing sightline, then a damaging laser. */
  class Laser extends Entity {
    /** Crosses the screen through (x, y), vertically or horizontally. */
    constructor(x, y, { vertical = true, warning = 1, fire = 0.8 } = {}) {
      super(x, y, 9); // radius is half the beam's width
      this.vertical = vertical;
      this.warning = warning;
      this.fire = fire;
      this.age = 0;
    }

    get firing() {
      return this.age >= this.warning && !this.dead;
    }

    /** Gap between a point and the beam. */
    distanceTo(x, y) {
      return Math.abs(this.vertical ? x - this.x : y - this.y) - this.radius;
    }

    collides(other) {
      if (!this.firing) return false;
      return other.hitCircles().some((c) => this.distanceTo(c.x, c.y) < c.r);
    }

    update(dt) {
      const wasFiring = this.firing;
      this.age += dt;
      if (this.firing && !wasFiring) this.cue = "laser"; // sound for the game to play
      if (this.age >= this.warning + this.fire) this.dead = true;
    }

    draw(ctx, world) {
      art.laser(ctx, this, world);
    }
  }

  const POWER_UPS = {
    shield: {
      label: "Shield!",
      color: "#4d8dff",
      icon: [[0, -8], [7, -5], [6, 3], [0, 9], [-6, 3], [-7, -5]],
    },
    speed: {
      label: "Speed boost!",
      color: "#4dff88",
      icon: [[2, -9], [-6, 2], [-1, 2], [-2, 9], [6, -2], [1, -2]],
    },
  };

  /** Falling pickup. Player.applyPowerUp decides what each type does. */
  class PowerUp extends Entity {
    constructor(x, y, { type = "shield", duration = 5, speed = 100 } = {}) {
      super(x, y, 18);
      this.type = type;
      this.duration = duration;
      this.speed = speed;
      this.color = POWER_UPS[type].color;
      this.label = POWER_UPS[type].label;
      this.icon = POWER_UPS[type].icon;
    }

    update(dt, world) {
      this.y += this.speed * dt;
      if (this.y - this.radius > world.height) this.dead = true;
    }

    draw(ctx) {
      art.powerUp(ctx, this);
    }
  }

  /** Mothership: flies in from above, then sweeps side to side. */
  class Boss extends Entity {
    constructor(x, y, { radius = 80, speed = 110, homeY = 150, hp = 20 } = {}) {
      super(x, y, radius);
      this.speed = speed;
      this.homeY = homeY;
      this.hp = hp;
      this.maxHp = hp;
      this.turret = 1;
      this.direction = 1;
      this.time = 0;
    }

    hitCircles() {
      const r = this.radius;
      return [
        { x: this.x, y: this.y, r: r * 0.34 },
        { x: this.x - r * 0.52, y: this.y + r * 0.02, r: r * 0.2 },
        { x: this.x + r * 0.52, y: this.y + r * 0.02, r: r * 0.2 },
      ];
    }

    takeDamage(amount) {
      this.hp = Math.max(0, this.hp - amount);
      if (this.hp === 0) this.dead = true;
    }

    /** Fires from the left and right turrets in turn. */
    shoot(speed) {
      this.turret = -this.turret;
      return new Projectile(
        this.x + this.turret * this.radius * 0.5,
        this.y + this.radius * 0.5,
        { vy: speed }
      );
    }

    update(dt, world) {
      this.time += dt;
      const entry = 200 * dt;
      this.y += clamp(this.homeY - this.y, -entry, entry);
      this.x += this.speed * this.direction * dt;
      if (this.x < this.radius) this.direction = 1;
      if (this.x > world.width - this.radius) this.direction = -1;
    }

    draw(ctx) {
      art.boss(ctx, this);
    }
  }

  /** Red boss shot. Used up when it touches the ship. */
  class Projectile extends Entity {
    constructor(x, y, { vx = 0, vy = 280 } = {}) {
      super(x, y, 7);
      this.vx = vx;
      this.vy = vy;
      this.breaksOnHit = true;
    }

    hitCircles() {
      return [{ x: this.x, y: this.y, r: 6 }];
    }

    update(dt, world) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.y - this.radius > world.height) this.dead = true;
    }

    draw(ctx) {
      art.projectile(ctx, this);
    }
  }

  AR.entities = { MAX_LIVES, Entity, Player, Coin, Obstacle, Drone, Laser, PowerUp, Boss, Projectile };
})((window.AstroRush = window.AstroRush || {}));
