/**
 * main.js: state manager, input, game rules and the main loop.
 */
(function (AR) {
  "use strict";

  const { Renderer, Backdrop, ParticleSystem, ScreenEffects } = AR.vfx;
  const { MAX_LIVES, Player, Coin, Obstacle, Drone, Laser, PowerUp, Boss } = AR.entities;

  // Longest step simulated in one frame, so a stall never causes a huge jump.
  const MAX_DT = 0.05;

  /* ---------- State manager ---------- */

  const State = {
    MENU: "menu",
    PLAYING: "playing",
    PAUSED: "paused",
    LEVEL_COMPLETE: "levelcomplete",
    GAME_OVER: "gameover",
    WIN: "win",
  };

  const TRANSITIONS = {
    [State.MENU]: [State.PLAYING],
    [State.PLAYING]: [State.PAUSED, State.LEVEL_COMPLETE, State.GAME_OVER, State.WIN],
    [State.PAUSED]: [State.PLAYING, State.MENU],
    [State.LEVEL_COMPLETE]: [State.PLAYING],
    [State.GAME_OVER]: [State.PLAYING],
    [State.WIN]: [State.PLAYING],
  };

  // Seconds before a screen's button works, so a tap or key press meant for the
  // game cannot skip it. The win screen itself only appears after 1.4 seconds.
  const BUTTON_DELAY = {
    [State.LEVEL_COMPLETE]: 0.4,
    [State.GAME_OVER]: 0.4,
    [State.WIN]: 1.5,
  };

  class StateManager {
    constructor(initial, onChange) {
      this.current = initial;
      this.onChange = onChange;
    }

    is(state) {
      return this.current === state;
    }

    /** Returns false, changing nothing, if the move is not allowed. */
    go(next) {
      if (!TRANSITIONS[this.current].includes(next)) return false;
      const previous = this.current;
      this.current = next;
      this.onChange(next, previous);
      return true;
    }
  }

  /* ---------- Input: keyboard plus mouse/touch drag ---------- */

  const KEY_AXES = {
    ArrowLeft: [-1, 0], KeyA: [-1, 0],
    ArrowRight: [1, 0], KeyD: [1, 0],
    ArrowUp: [0, -1], KeyW: [0, -1],
    ArrowDown: [0, 1], KeyS: [0, 1],
  };

  class Input {
    /** onDrag(dx, dy) receives movement in CSS pixels. */
    constructor(canvas, onDrag) {
      this.held = new Set();
      this.pointerId = null;
      let lastX = 0;
      let lastY = 0;

      window.addEventListener("keydown", (event) => {
        if (!KEY_AXES[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault(); // stop arrow keys scrolling the page
        this.held.add(event.code);
      });
      window.addEventListener("keyup", (event) => this.held.delete(event.code));

      canvas.addEventListener("pointerdown", (event) => {
        if (this.pointerId !== null || event.button !== 0) return;
        this.pointerId = event.pointerId;
        lastX = event.clientX;
        lastY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
      });
      // A long press or right-click must not open a menu in the middle of a run.
      canvas.addEventListener("contextmenu", (event) => event.preventDefault());
      canvas.addEventListener("pointermove", (event) => {
        if (event.pointerId !== this.pointerId) return;
        onDrag(event.clientX - lastX, event.clientY - lastY);
        lastX = event.clientX;
        lastY = event.clientY;
      });
      const release = (event) => {
        if (event.pointerId === this.pointerId) this.pointerId = null;
      };
      canvas.addEventListener("pointerup", release);
      canvas.addEventListener("pointercancel", release);
      canvas.addEventListener("lostpointercapture", release);
    }

    /** Current key axes, each from -1 to 1. */
    read() {
      const pressed = (axis, sign) =>
        [...this.held].some((code) => KEY_AXES[code][axis] === sign) ? 1 : 0;
      return {
        x: pressed(0, 1) - pressed(0, -1),
        y: pressed(1, 1) - pressed(1, -1),
      };
    }

    reset() {
      this.held.clear();
      this.pointerId = null;
    }
  }

  /* ---------- Game ---------- */

  const byId = (id) => document.getElementById(id);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const randomIn = ([min, max]) => min + Math.random() * (max - min);
  const randomSign = () => (Math.random() < 0.5 ? -1 : 1);

  const describeGoal = (level) =>
    `Collect ${level.coins.goal} coins in ${level.time} seconds.`;

  /** Touches the page only when the text really changed. */
  const setText = (element, value) => {
    const text = String(value);
    if (element.textContent !== text) element.textContent = text;
  };

  /** localStorage that shrugs off private mode and blocked storage. */
  const storage = {
    get(key) {
      try {
        return localStorage.getItem(`astroCoinRush.${key}`);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(`astroCoinRush.${key}`, String(value));
      } catch {
        // Not saved; the game still works for this visit.
      }
    },
  };

  const HEART_SVG =
    '<svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15.5 2 12 2 8a5 5 0 0 1 10-1.5A5 5 0 0 1 22 8c0 4-3 7.5-10 13z"/></svg>';

  class Game {
    constructor() {
      this.ui = {
        hud: byId("hud"),
        level: byId("level"),
        lives: byId("lives"),
        coins: byId("coins"),
        progress: byId("progress"),
        score: byId("score"),
        time: byId("time"),
        pause: byId("pause-btn"),
        mute: byId("mute-btn"),
      };
      this.ui.lives.innerHTML = HEART_SVG.repeat(MAX_LIVES);

      // Overlay shown in each state, and the button that gets focus with it.
      this.screens = {
        [State.MENU]: { overlay: byId("menu"), button: byId("start-btn") },
        [State.PAUSED]: { overlay: byId("pause"), button: byId("resume-btn") },
        [State.LEVEL_COMPLETE]: { overlay: byId("levelcomplete"), button: byId("next-btn") },
        [State.GAME_OVER]: { overlay: byId("gameover"), button: byId("restart-btn") },
        [State.WIN]: { overlay: byId("win"), button: byId("again-btn") },
      };

      const canvas = byId("game");
      this.renderer = new Renderer(canvas); // also the "world": width and height
      this.backdrop = new Backdrop(AR.levels[0].nebula);
      this.effects = new ScreenEffects();
      this.particles = new ParticleSystem();
      this.state = new StateManager(State.MENU, (next, prev) => this.onState(next, prev));
      this.input = new Input(canvas, (dx, dy) => {
        if (!this.state.is(State.PLAYING)) return;
        const scale = this.renderer.scale;
        this.player.dragBy(dx / scale, dy / scale, this.renderer);
      });

      this.levelIndex = 0;
      this.level = AR.levels[0];
      this.score = 0;
      this.highScore = Number(storage.get("highScore")) || 0;
      this.scoreToBeat = this.highScore; // high score when this run began
      this.collected = 0;
      this.timeLeft = 0;
      this.lastTime = 0;
      this.buttonsReadyAt = 0; // performance.now() time; see BUTTON_DELAY

      this.player = null;
      this.clearLevel();

      this.showScores();
      this.setMuted(storage.get("muted") === "true");
      this.bindUi(canvas);
    }

    bindUi(canvas) {
      const play = () => {
        AR.audio.unlock();
        this.state.go(State.PLAYING);
      };
      const pause = () => this.state.go(State.PAUSED);

      for (const { button } of Object.values(this.screens)) {
        button.addEventListener("click", () => {
          if (performance.now() >= this.buttonsReadyAt) play();
        });
      }
      const togglePause = () => {
        if (this.state.is(State.PLAYING)) pause();
        else if (this.state.is(State.PAUSED)) play();
      };
      const toggleMute = () => {
        AR.audio.unlock();
        this.setMuted(!AR.audio.muted);
        storage.set("muted", AR.audio.muted);
      };

      for (const [button, action] of [[this.ui.pause, togglePause], [this.ui.mute, toggleMute]]) {
        button.addEventListener("click", (event) => {
          // Drop focus after a mouse click or tap (detail > 0), or the next
          // press of Space would click the button again in the middle of play.
          if (event.detail > 0) button.blur();
          action();
        });
      }
      byId("quit-btn").addEventListener("click", () => this.state.go(State.MENU));
      byId("pause-restart-btn").addEventListener("click", () => {
        this.state.go(State.MENU); // ends this run properly, then starts another
        play();
      });

      window.addEventListener("keydown", (event) => {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.code === "Escape" || event.code === "KeyP") togglePause();
        if (event.code === "KeyM") toggleMute();
      });

      window.addEventListener("blur", pause);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) pause();
      });

      new ResizeObserver(() => this.resize()).observe(canvas);
      // Late web fonts or a long level name can change the height of the HUD.
      new ResizeObserver(() => this.measureHud()).observe(this.ui.hud);
    }

    onState(next, previous) {
      for (const [state, { overlay }] of Object.entries(this.screens)) {
        overlay.hidden = state !== next;
      }
      const paused = next === State.PAUSED;
      this.ui.hud.hidden = next !== State.PLAYING && !paused;
      this.ui.pause.setAttribute("aria-label", paused ? "Resume" : "Pause");
      this.ui.pause.classList.toggle("on", paused);
      this.input.reset();
      this.buttonsReadyAt = performance.now() + (BUTTON_DELAY[next] || 0) * 1000;
      if (next !== State.PLAYING) this.saveHighScore();

      if (next === State.PLAYING) {
        if (previous === State.LEVEL_COMPLETE) this.startLevel(this.levelIndex + 1);
        else if (previous !== State.PAUSED) this.startRun();
      } else {
        this.screens[next].button.focus();
      }
      if (paused) AR.audio.stop();
      if (next === State.MENU) this.clearLevel();
    }

    /* ----- Levels ----- */

    /** New game from level 1. Used by every start and restart button. */
    startRun() {
      AR.audio.stop(); // the end of a long fanfare must not play into a new run
      this.score = 0;
      this.scoreToBeat = this.highScore;
      this.player = null;
      this.startLevel(0);
      AR.audio.play("start");
    }

    isLastLevel() {
      return this.levelIndex === AR.levels.length - 1;
    }

    /** Removes everything a level owns. */
    clearLevel() {
      this.boss = null; // also in hazards
      this.coins = [];
      this.powerUps = [];
      this.hazards = []; // everything that hurts the ship
      this.timers = []; // repeating level events, run on game time
      this.particles.clear();
      this.effects.reset();
    }

    /** Only score and lives carry over; a new Player has no active effects. */
    startLevel(index) {
      const { width, height } = this.renderer;
      const level = AR.levels[index];
      this.levelIndex = index;
      this.level = level;
      this.collected = 0;
      this.timeLeft = level.time;
      this.backdrop.setTint(level.nebula);

      this.player = new Player(width / 2, height * 0.78, this.player ? this.player.lives : MAX_LIVES);
      this.clearLevel();

      this.updateHud();
      this.showLives();
      this.measureHud();

      if (level.asteroids) this.spawnAsteroids(level.asteroids);
      if (level.drones) this.spawnDrones(level.drones);
      if (level.boss) this.spawnBoss(level.boss);
      if (level.lasers) this.every(level.lasers.every, () => this.spawnLaser(level.lasers));
      for (const config of level.powerUps || []) {
        this.every(config.every, () => this.spawnPowerUp(config));
      }
      this.fillCoins();
    }

    completeLevel() {
      if (this.isLastLevel()) {
        if (this.boss) this.destroyBoss();
        AR.audio.play("bossExplosion");
        AR.audio.play("win"); // starts after the explosion
        this.state.go(State.WIN);
        return;
      }

      const healed = Boolean(this.level.extraLife) && this.player.lives < MAX_LIVES;
      if (healed) this.player.lives += 1;
      byId("level-life").hidden = !healed;

      const next = AR.levels[this.levelIndex + 1];
      setText(byId("next-number"), this.levelIndex + 2);
      setText(byId("next-name"), next.name);
      setText(byId("next-goal"), describeGoal(next));
      setText(byId("next-twist"), next.twist);
      AR.audio.play("levelComplete");
      this.state.go(State.LEVEL_COMPLETE);
    }

    gameOver(reason) {
      setText(byId("over-reason"), reason);
      AR.audio.play("gameOver");
      this.state.go(State.GAME_OVER);
    }

    /** Repeat an action on game time, so pausing and restarting just work. */
    every(seconds, action) {
      this.timers.push({ seconds, left: seconds, action });
    }

    /* ----- HUD and layout ----- */

    saveHighScore() {
      if (this.score > this.highScore) {
        this.highScore = this.score;
        storage.set("highScore", this.highScore);
      }
      this.showScores();
    }

    /** Fills in the scores on every screen, and the "new record" badges. */
    showScores() {
      for (const element of document.querySelectorAll(".run-score")) {
        setText(element, this.score);
      }
      for (const element of document.querySelectorAll(".high-score")) {
        setText(element, this.highScore);
      }
      for (const badge of document.querySelectorAll(".record")) {
        badge.hidden = this.score <= this.scoreToBeat;
      }
    }

    setMuted(muted) {
      AR.audio.setMuted(muted);
      this.ui.mute.classList.toggle("on", muted);
      this.ui.mute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    }

    updateHud() {
      const seconds = Math.ceil(this.timeLeft);
      setText(this.ui.level, `${this.levelIndex + 1}. ${this.level.name}`);
      const { goal } = this.level.coins;
      setText(this.ui.coins, `${this.collected}/${goal}`);
      this.ui.progress.style.transform = `scaleX(${this.collected / goal})`;
      setText(this.ui.score, this.score);
      setText(this.ui.time, `${seconds}s`);
      this.ui.time.classList.toggle("low", seconds <= 5);
    }

    showLives() {
      const { lives } = this.player;
      [...this.ui.lives.children].forEach((heart, i) => {
        heart.classList.toggle("lost", i >= lives);
      });
      this.ui.lives.setAttribute("aria-label", `Lives: ${lives} of ${MAX_LIVES}`);
    }

    measureHud() {
      // The HUD has no size while hidden, so keep the last real measurement.
      const { offsetTop, offsetHeight } = this.ui.hud;
      if (offsetHeight) this.renderer.top = (offsetTop + offsetHeight) / this.renderer.scale;
      if (this.boss) this.boss.homeY = this.bossHomeY(this.boss.radius);
    }

    bossHomeY(radius) {
      return this.renderer.top + radius * 0.7;
    }

    /** Highest spot for a coin: below the HUD, and below the boss if any. */
    coinTop() {
      if (this.boss) return this.boss.homeY + this.boss.radius * 0.5 + 45;
      return this.renderer.top + 25;
    }

    resize() {
      const oldHeight = this.renderer.height;
      this.renderer.resize();
      this.measureHud();
      // Keep coins reachable when the world changes height (phone rotation).
      const ratio = this.renderer.height / oldHeight;
      for (const coin of this.coins) {
        coin.y = clamp(coin.y * ratio, this.coinTop(), this.renderer.height - 30);
      }
      this.draw(); // resizing clears the canvas, so repaint before the next frame
    }

    /* ----- Spawning ----- */

    /** Asteroids start spread across the top, well away from the ship. */
    spawnAsteroids({ count, radius, speed }) {
      const { width, height, top } = this.renderer;
      // On short screens, squeeze the band rather than start next to the ship.
      const depth = clamp(this.player.y - 260 - top, 0, height * 0.3);
      for (let i = 0; i < count; i++) {
        const r = randomIn(radius);
        const pace = randomIn(speed);
        const angle = randomIn([0.35, 0.85]); // radians away from vertical
        this.hazards.push(new Obstacle(
          r + ((i + Math.random()) / count) * (width - r * 2),
          top + r + Math.random() * depth,
          { radius: r, vx: Math.sin(angle) * pace * randomSign(), vy: Math.cos(angle) * pace }
        ));
      }
    }

    spawnDrones({ count, speed }) {
      const { width, top } = this.renderer;
      for (let i = 0; i < count; i++) {
        this.hazards.push(new Drone(
          ((i + 0.5) / count) * width,
          top + 30,
          { speed: randomIn(speed), flank: i % 2 ? 1 : -1 }
        ));
      }
    }

    /** Aimed at where the ship is now; the warning gives time to move away. */
    spawnLaser({ warning, fire }) {
      const vertical = Math.random() < 0.5;
      this.hazards.push(new Laser(this.player.x, this.player.y, { vertical, warning, fire }));
      AR.audio.play("laserWarning");
    }

    spawnBoss({ radius, speed, fireEvery, shotSpeed }) {
      this.boss = new Boss(this.renderer.width / 2, -radius, {
        radius,
        speed,
        homeY: this.bossHomeY(radius),
        hp: this.level.coins.goal, // each coin takes one point
      });
      this.hazards.push(this.boss);
      this.every(fireEvery, () => {
        this.hazards.push(this.boss.shoot(shotSpeed));
        AR.audio.play("bossShot");
      });
    }

    destroyBoss() {
      this.particles.explode(this.boss.x, this.boss.y, this.boss.radius);
      // Its shots go with it.
      this.hazards = [];
      this.boss = null;
    }

    spawnPowerUp({ type, duration }) {
      const x = randomIn([40, this.renderer.width - 40]);
      this.powerUps.push(new PowerUp(x, this.renderer.top - 20, { type, duration }));
    }

    /** Keep coins on screen, but never more than the level still needs. */
    fillCoins() {
      const { goal, count } = this.level.coins;
      while (this.coins.length < Math.min(count, goal - this.collected)) this.spawnCoin();
    }

    /** Random spot in reach, clear of the ship, other coins and every hazard. */
    spawnCoin() {
      const { width, height } = this.renderer;
      const margin = 30;
      let best = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        const x = randomIn([margin, width - margin]);
        const y = randomIn([this.coinTop(), height - margin]);
        // Space to spare around the spot; 0 or more means it is good.
        const room = Math.min(
          this.player.distanceTo(x, y) - 85,
          ...this.coins.map((coin) => coin.distanceTo(x, y) - 45),
          ...this.hazards.map((hazard) => hazard.distanceTo(x, y) - 50)
        );
        if (!best || room > best.room) best = { x, y, room };
        if (room >= 0) break;
      }
      this.coins.push(new Coin(best.x, best.y, this.level.coins.value));
    }

    /* ----- Rules ----- */

    collect(coin) {
      coin.dead = true;
      this.collected += 1;
      this.score += coin.value;
      this.particles.burst(coin.x, coin.y, "#ffc21f", 16);
      this.particles.text(coin.x, coin.y - 20, `+${coin.value}`, "#fff3b8");
      if (this.boss) {
        this.boss.takeDamage(1);
        this.particles.burst(this.boss.x, this.boss.y, "#ff8a3d", 10);
      }
      AR.audio.play("coin");
    }

    pickUp(powerUp) {
      powerUp.dead = true;
      this.player.applyPowerUp(powerUp);
      this.particles.burst(powerUp.x, powerUp.y, powerUp.color, 20);
      this.particles.text(powerUp.x, powerUp.y - 24, powerUp.label, powerUp.color);
      AR.audio.play("powerUp");
    }

    hitPlayer() {
      if (!this.player.takeHit()) return;
      this.showLives();
      this.effects.damage();
      const isLast = this.player.lives === 0;
      this.particles.burst(this.player.x, this.player.y, "#ff4d5e", isLast ? 50 : 20);
      if (isLast) this.gameOver("Your ship was destroyed.");
      else AR.audio.play("hit");
    }

    /* ----- Frame ----- */

    update(dt) {
      if (this.state.is(State.PAUSED)) return;
      this.effects.update(dt);
      if (this.state.is(State.MENU)) {
        this.backdrop.update(dt, this.renderer.height);
      } else if (this.state.is(State.PLAYING)) {
        this.backdrop.update(dt, this.renderer.height, this.level.starSpeed);
        this.particles.update(dt);
        this.updatePlay(dt);
      } else {
        this.particles.update(dt); // all frozen except the last explosion
      }
    }

    /** Coins count before hazards and the clock, so close calls favour the player. */
    updatePlay(dt) {
      const world = this.renderer;
      const { player } = this;
      const alive = (entity) => !entity.dead;

      player.update(dt, world, this.input.read());
      player.emit(this.particles, dt);

      for (const coin of this.coins) {
        coin.update(dt);
        if (coin.hits(player)) this.collect(coin);
      }
      this.coins = this.coins.filter(alive);
      if (this.collected >= this.level.coins.goal) {
        this.completeLevel();
        return;
      }
      this.fillCoins();

      for (const powerUp of this.powerUps) {
        powerUp.update(dt, world);
        if (powerUp.hits(player)) this.pickUp(powerUp);
      }
      this.powerUps = this.powerUps.filter(alive);

      for (const timer of this.timers) {
        timer.left -= dt;
        if (timer.left <= 0) {
          timer.left += timer.seconds;
          timer.action();
        }
      }

      let struck = false;
      for (const hazard of this.hazards) {
        hazard.update(dt, world, player);
        hazard.emit(this.particles, dt);
        if (hazard.cue) {
          AR.audio.play(hazard.cue);
          hazard.cue = null;
        }
        if (!hazard.collides(player)) continue;
        struck = true;
        if (hazard.breaksOnHit) hazard.dead = true;
      }
      this.hazards = this.hazards.filter(alive);
      if (struck) this.hitPlayer();
      if (!this.state.is(State.PLAYING)) return;

      this.timeLeft = Math.max(0, this.timeLeft - dt);
      this.updateHud();
      if (this.timeLeft === 0) this.gameOver("Time ran out.");
    }

    draw() {
      const { ctx, width, height } = this.renderer;
      this.renderer.clear();
      ctx.save();
      this.effects.applyShake(ctx);
      this.backdrop.draw(ctx, width, height);
      if (!this.state.is(State.MENU)) this.drawWorld(ctx);
      ctx.restore();
      this.effects.drawFlash(this.renderer);
    }

    drawWorld(ctx) {
      this.particles.drawSparks(ctx);
      for (const entity of [...this.coins, ...this.powerUps, ...this.hazards]) {
        entity.draw(ctx, this.renderer);
      }
      if (this.player.lives > 0) this.player.draw(ctx);
      this.particles.drawText(ctx);
    }

    start() {
      const frame = (now) => {
        const dt = Math.min((now - this.lastTime) / 1000, MAX_DT);
        this.lastTime = now;
        // The pixel ratio changes when the window moves to another monitor.
        if (window.devicePixelRatio !== this.renderer.dpr) this.resize();
        if (dt > 0) this.update(dt);
        this.draw();
        requestAnimationFrame(frame);
      };
      requestAnimationFrame((now) => {
        this.lastTime = now;
        frame(now);
      });
    }
  }

  AR.game = new Game(); // reachable from the console as AstroRush.game
  AR.game.start();
})((window.AstroRush = window.AstroRush || {}));
