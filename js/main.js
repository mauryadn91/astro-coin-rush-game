/**
 * main.js: state manager, input, game rules and the main loop.
 */
(function (AR) {
  "use strict";

  const { Renderer, Backdrop, ParticleSystem, ScreenEffects } = AR.vfx;
  const { MAX_LIVES, Player, Coin, PowerUp, Asteroid, Drone, Laser, Boss } = AR.entities;

  // Longest step simulated in one frame, so a stall never causes a huge jump.
  const MAX_DT = 0.05;

  const RARE_DROP_CHANCE = 0.12; // weapon pod from a destroyed large rock
  // By weapon tier, starting at 1
  const WEAPON_NAMES = ["", "Twin shot!", "Triple shot!"];
  const ROCK_RATES = [1, 1.25, 1.5]; // a better gun has to face more rocks

  // Coins and pods appear at most this far to either side of the ship, so a
  // wide screen does not need more time than a phone.
  const REACH = 330;
  const PHONE_AREA = 450 * 800; // the world size the levels were balanced for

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
    [State.LEVEL_COMPLETE]: 0.7,
    [State.GAME_OVER]: 0.7,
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

  /* ---------- Input: keyboard, mouse and touch ---------- */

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
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const isFire = event.code === "Space";
        if (!isFire && !KEY_AXES[event.code]) return;
        this.held.add(event.code);
        // Stops arrows from scrolling. A fresh press of Space must still work on
        // a focused button, but one held since the fight must not click it.
        if (!isFire || event.repeat) event.preventDefault();
      });
      window.addEventListener("keyup", (event) => this.held.delete(event.code));

      const press = (event) => {
        if (this.pointerId !== null || event.button !== 0) return;
        this.pointerId = event.pointerId;
        lastX = event.clientX;
        lastY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
      };
      canvas.addEventListener("pointerdown", press);
      // A long press or right-click must not open a menu in the middle of a run.
      canvas.addEventListener("contextmenu", (event) => event.preventDefault());
      canvas.addEventListener("pointermove", (event) => {
        // With the right button also down, the browser reports presses and
        // releases of the left one as moves.
        const leftDown = (event.buttons & 1) === 1;
        if (leftDown) press(event);
        if (event.pointerId !== this.pointerId) return;
        if (!leftDown) {
          this.pointerId = null;
          return;
        }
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

    /** Key directions from -1 to 1, and whether the player is holding fire. */
    read() {
      const pressed = (axis, sign) =>
        [...this.held].some((code) => KEY_AXES[code]?.[axis] === sign) ? 1 : 0;
      return {
        x: pressed(0, 1) - pressed(0, -1),
        y: pressed(1, 1) - pressed(1, -1),
        firing: this.held.has("Space") || this.pointerId !== null,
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
  const shuffle = (items) => items
    .map((item) => [Math.random(), item])
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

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

  const isTouchDevice = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  const MANUAL_FIRE_HINT = isTouchDevice ? "Touch and Drag" : "Spacebar or Mouse Click";

  const HEART_SVG =
    '<svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15.5 2 12 2 8a5 5 0 0 1 10-1.5A5 5 0 0 1 22 8c0 4-3 7.5-10 13z"/></svg>';

  class Game {
    constructor() {
      this.ui = {
        hud: byId("hud"),
        level: byId("level"),
        lives: byId("lives"),
        weapon: byId("weapon"),
        weaponTier: byId("weapon-tier"),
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
      const savedAutoFire = storage.get("autoFire");
      this.setAutoFire(savedAutoFire === null ? isTouchDevice : savedAutoFire === "true");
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
      for (const toggle of document.querySelectorAll(".auto-fire")) {
        toggle.addEventListener("click", (event) => {
          this.setAutoFire(!this.autoFire);
          storage.set("autoFire", this.autoFire);
          // After a mouse click, Space should start or resume, not toggle again.
          if (event.detail > 0) this.screens[this.state.current].button.focus();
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

      // Only noted here and handled once in the next frame. The observer also
      // catches phones that report a rotation before the new size is ready.
      const noteResize = () => {
        this.needsResize = true;
      };
      window.addEventListener("resize", noteResize);
      window.addEventListener("orientationchange", noteResize);
      new ResizeObserver(noteResize).observe(canvas);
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
      AR.audio.setAmbience(next === State.PLAYING);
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
      this.bullets = [];
      this.hazards = []; // everything that hurts the ship
      this.timers = []; // repeating level events, run on game time
      this.rockRate = 1; // follows ROCK_RATES smoothly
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

      const { asteroids, drones, lasers, boss, powerUps, lifePod } = level;
      if (boss) this.spawnBoss(boss);
      this.spawnAsteroids(asteroids);
      this.every(asteroids.every, () => this.spawnAsteroids(asteroids), () => this.rockRate * this.crowd);
      if (drones) {
        this.spawnDrones(drones);
        this.every(drones.returnAfter, () => this.spawnDrones(drones));
      }
      if (lasers) this.every(lasers.every, () => this.spawnLaser(lasers));
      for (const powerUp of powerUps) {
        this.every(powerUp.every, () => this.dropPowerUp(powerUp));
      }
      this.lifePodDropped = false;
      if (lifePod) this.every(lifePod.every, () => this.dropLifePod());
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

    /**
     * Repeat an action every few seconds: a number, or a [min, max] range.
     * rate() can speed the timer up; 2 means twice as often.
     */
    every(interval, action, rate = () => 1) {
      const wait = () => (Array.isArray(interval) ? randomIn(interval) : interval);
      this.timers.push({ left: wait(), wait, action, rate });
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

    /** The start screen and the pause menu each have a switch and a hint. */
    setAutoFire(on) {
      this.autoFire = on;
      for (const toggle of document.querySelectorAll(".auto-fire")) {
        toggle.setAttribute("aria-checked", on);
        setText(toggle.querySelector("b"), on ? "ON" : "OFF");
      }
      for (const hint of document.querySelectorAll(".fire-hint")) {
        setText(hint, `Fire: ${on ? "Auto-Fire Active" : MANUAL_FIRE_HINT}`);
      }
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
      this.showWeapon();
    }

    showWeapon() {
      const { weaponTier, weaponTime } = this.player;
      this.ui.weapon.hidden = weaponTier === 1;
      setText(this.ui.weaponTier, `${weaponTier}X`);
      this.ui.weapon.classList.toggle("ending", weaponTime < 3);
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

    /** Highest spot for a coin: below the HUD, and far enough below the boss
     *  to leave time to dodge its shots. */
    coinTop() {
      if (this.boss) return this.boss.homeY + this.boss.radius * 0.5 + 150;
      return this.renderer.top + 25;
    }

    /** Everything keeps its relative place when the window or phone turns. */
    resize() {
      this.needsResize = false;
      const { width: oldWidth, height: oldHeight } = this.renderer;
      this.renderer.resize();
      AR.vfx.paintRocksAhead();
      this.measureHud();
      if (!this.player) return;

      const { width, height } = this.renderer;
      const ratioX = width / oldWidth;
      const ratioY = height / oldHeight;
      const { player, coins, powerUps, bullets, hazards } = this;
      for (const entity of [player, ...coins, ...powerUps, ...bullets, ...hazards]) {
        entity.x *= ratioX;
        entity.y *= ratioY;
      }
      for (const coin of coins) {
        coin.x = clamp(coin.x, 30, width - 30);
        coin.y = clamp(coin.y, this.coinTop(), height - 30);
      }
      player.keepInside(this.renderer);
      player.following = false; // the old drag target means nothing now
      // Turning a phone squeezes rocks toward the ship, so allow a moment.
      if (Math.abs(ratioX - 1) > 0.2) player.invincible = Math.max(player.invincible, 1);
    }

    /** How many times more rocks this screen needs than a portrait phone. */
    get crowd() {
      const { width, height } = this.renderer;
      return clamp((width * height) / PHONE_AREA, 1, 2.5);
    }

    /** Random x within reach of the ship, `margin` away from the edges. */
    columnNearShip(margin) {
      const { x } = this.player;
      return randomIn([
        Math.max(margin, x - REACH),
        Math.min(this.renderer.width - margin, x + REACH),
      ]);
    }

    /* ----- Spawning ----- */

    /** One group of rocks, sharing a direction so the gaps between them stay open. */
    spawnAsteroids({ most, group, radius, speed, sides }) {
      const onScreen = this.hazards.filter((hazard) => hazard instanceof Asteroid).length;
      const room = Math.max(0, Math.round(most * this.rockRate * this.crowd) - onScreen);
      const count = Math.min(Math.round(randomIn(group)), room);
      const pace = randomIn(speed);
      if (Math.random() < sides) this.spawnFromSide(count, radius, pace);
      else this.spawnFromTop(count, radius, pace);
    }

    /** At least four lanes and at most three rocks, so there is always a way through. */
    spawnFromTop(count, radius, pace) {
      const { width, top } = this.renderer;
      const nearHud = this.player.y < top + 200;
      const laneCount = Math.floor(width / 112);
      const lanes = shuffle(Array.from({ length: laneCount }, (_, i) => ((i + 0.5) / laneCount) * width))
        .filter((x) => !nearHud || Math.abs(x - this.player.x) > 120);
      const vx = randomIn([-0.3, 0.3]) * pace;

      for (const x of lanes.slice(0, count)) {
        const r = randomIn(radius);
        const y = -r - randomIn([0, 70]);
        this.hazards.push(new Asteroid(x + randomIn([-8, 8]), y, { radius: r, vx, vy: pace }));
      }
    }

    /** Enters on the side further from the ship, drifting gently downward. */
    spawnFromSide(count, radius, pace) {
      const { width, height } = this.renderer;
      const nearEdge = Math.min(this.player.x, width - this.player.x) < 150;
      const fromLeft = nearEdge ? this.player.x > width / 2 : Math.random() < 0.5;
      const angle = randomIn([0.2, 0.55]); // radians below horizontal
      const vx = Math.cos(angle) * pace * (fromLeft ? 1 : -1);
      const vy = Math.sin(angle) * pace;

      const first = this.coinTop() + 20;
      const last = Math.max(first, height * 0.6 - count * 110);
      const y = randomIn([first, last]);
      for (let i = 0; i < count; i++) {
        const r = randomIn(radius);
        const outside = r + randomIn([0, 60]);
        const x = fromLeft ? -outside : width + outside;
        this.hazards.push(new Asteroid(x, y + i * 110, { radius: r, vx, vy }));
      }
    }

    /** Tops up to `count`, so destroyed drones come back after a while. */
    spawnDrones({ count, speed }) {
      const { width } = this.renderer;
      const flanks = this.hazards.filter((hazard) => hazard instanceof Drone).map((d) => d.flank);
      for (const flank of [-1, 1].slice(0, count)) {
        if (flanks.includes(flank)) continue;
        const x = width * (0.5 + flank * 0.25);
        this.hazards.push(new Drone(x, -20, { speed: randomIn(speed), flank }));
      }
    }

    /** Aimed at where the ship is now; the warning gives time to move away. */
    spawnLaser({ warning, fire }) {
      const vertical = Math.random() < 0.5;
      this.hazards.push(new Laser(this.player.x, this.player.y, { vertical, warning, fire }));
      AR.audio.play("laserWarning");
    }

    spawnBoss({ radius, speed, fireEvery, charge, spread }) {
      this.boss = new Boss(this.renderer.width / 2, -radius, {
        radius,
        speed,
        charge,
        spread,
        homeY: this.bossHomeY(radius),
        hp: this.level.coins.goal, // each coin takes one point
      });
      this.hazards.push(this.boss);
      this.every(fireEvery, () => {
        this.boss.startCharge();
        AR.audio.play("bossCharge", charge);
      });
    }

    fireBoss() {
      this.hazards.push(...this.boss.shoot(this.player, this.level.boss.shotSpeed));
      AR.audio.play("bossShot", this.boss.attack);
    }

    destroyBoss() {
      this.particles.explode(this.boss.x, this.boss.y, this.boss.radius);
      // Its shots go with it.
      this.hazards = [];
      this.boss = null;
    }

    /** Falls from the top unless a position is given. */
    dropPowerUp(powerUp, x = this.columnNearShip(40), y = -20) {
      this.powerUps.push(new PowerUp(x, y, powerUp));
    }

    /** Once per level, and only when there is a lost life to give back. */
    dropLifePod() {
      if (this.lifePodDropped || this.player.lives === MAX_LIVES) return;
      this.lifePodDropped = true;
      this.dropPowerUp({ type: "life" });
    }

    /** Keep coins on screen, but never more than the level still needs. */
    fillCoins() {
      const { goal, count } = this.level.coins;
      while (this.coins.length < Math.min(count, goal - this.collected)) this.spawnCoin();
    }

    /** Random spot in reach, clear of the ship, other coins and every hazard. */
    spawnCoin() {
      const margin = 30;
      let best = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        const x = this.columnNearShip(margin);
        const y = randomIn([this.coinTop(), this.renderer.height - margin]);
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
        this.boss.hp -= 1; // the last coin wins the level, which destroys it
        this.particles.burst(this.boss.x, this.boss.y, "#ff8a3d", 10);
      }
      AR.audio.play("coin");
    }

    pickUp(powerUp) {
      powerUp.dead = true;
      this.player.applyPowerUp(powerUp);
      this.particles.burst(powerUp.x, powerUp.y, powerUp.color, 20);
      const label = {
        weapon: WEAPON_NAMES[this.player.weaponTier - 1],
        shield: "Shield!",
        speed: "Speed boost!",
        life: "+1 life",
      }[powerUp.type];
      this.particles.text(powerUp.x, powerUp.y - 24, label, powerUp.color);
      if (powerUp.type === "life") this.showLives();
      if (powerUp.type === "weapon") AR.audio.play("weaponUp", this.player.weaponTier);
      else AR.audio.play("powerUp");
    }

    fire() {
      const shots = this.player.fire();
      if (!shots.length) return;
      this.bullets.push(...shots);
      AR.audio.play("shoot", this.player.weaponTier);
    }

    moveBullets(dt) {
      for (const bullet of this.bullets) {
        bullet.update(dt, this.renderer);
        const target = this.hazards.find((hazard) =>
          hazard.stopsBullets && !hazard.dead && bullet.hits(hazard) && this.isStruck(hazard, bullet));
        if (!target) continue;
        bullet.dead = true;
        this.shootTarget(target, bullet);
      }
      this.bullets = this.bullets.filter((bullet) => !bullet.dead);
    }

    /** The boss is far from round, so only its hull stops bullets. */
    isStruck(hazard, bullet) {
      return hazard !== this.boss || hazard.collides(bullet);
    }

    shootTarget(target, bullet) {
      this.particles.impact(bullet.x, bullet.y, target === this.boss ? "#7fdcff" : "#ffb066");
      if (target === this.boss) return; // armoured
      target.hp -= 1;
      if (target.hp > 0) return;
      target.dead = true;
      this.score += target.value;
      this.breakApart(target);
      this.particles.text(target.x, target.y, `+${target.value}`, "#ffd9b0");
      if (target.isLarge && Math.random() < RARE_DROP_CHANCE) {
        const pod = this.level.powerUps.find((powerUp) => powerUp.type === "weapon");
        this.dropPowerUp(pod, target.x, target.y);
      }
    }

    breakApart(hazard) {
      if (hazard instanceof Asteroid) {
        this.particles.shatter(hazard);
        AR.audio.play("rockBreak", hazard.radius);
      } else if (hazard instanceof Drone) {
        this.particles.burst(hazard.x, hazard.y, "#c86bff", 22);
        AR.audio.play("droneBreak");
      }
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

      const input = this.input.read();
      player.update(dt, world, input);
      player.leaveTrail(this.particles, dt);
      if (this.autoFire || input.firing) this.fire();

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

      const rockRate = ROCK_RATES[player.weaponTier - 1];
      this.rockRate += (rockRate - this.rockRate) * (1 - Math.exp(-2 * dt));

      for (const timer of this.timers) {
        timer.left -= dt * timer.rate();
        if (timer.left <= 0) {
          timer.left += timer.wait();
          timer.action();
        }
      }

      this.moveBullets(dt);
      this.hazards = this.hazards.filter(alive);

      let struck = false;
      for (const hazard of this.hazards) {
        hazard.update(dt, world, player);
        hazard.leaveTrail(this.particles, dt);
        if (!hazard.collides(player)) continue;
        struck = true;
        if (hazard.breaksOnHit) {
          hazard.dead = true;
          this.breakApart(hazard);
        }
      }
      this.hazards = this.hazards.filter(alive);
      if (this.boss && this.boss.readyToFire) this.fireBoss();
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
      for (const entity of [...this.bullets, ...this.coins, ...this.powerUps, ...this.hazards]) {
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
        if (this.needsResize || window.devicePixelRatio !== this.renderer.dpr) this.resize();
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
