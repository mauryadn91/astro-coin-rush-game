# Astro Coin Rush

A neon space arcade game in plain HTML5, CSS3 and JavaScript, with no libraries and no build step.

**Play online:** https://mauryadn91.github.io/astro-coin-rush-game/

Collect enough coins before the time runs out to clear each of the 5 levels. You start with 3 lives, and clearing level 1, 2 or 3 gives back one lost life. After a hit, the ship blinks and cannot be hurt for 1.5 seconds.

| Level | Goal | Twist |
| --- | --- | --- |
| 1. Asteroid Belt | 10 coins in 30s | Slow rocks, up to 4 at once |
| 2. Meteor Shower | 12 coins in 35s | Up to 6 rocks, blue shield power-up |
| 3. Gravity Storm | 15 coins in 35s | Faster rocks, 2 homing drones that return when destroyed |
| 4. Laser Zone | 18 coins in 40s | Up to 7 rocks, lasers, green speed boost |
| 5. Mothership Boss | 20 coins in 50s | Fewer but faster rocks from both sides, and a boss that only coins can damage |

Shoot rocks for extra points: +10 for a small or medium one, +25 for a large one or a drone. Bigger rocks need more shots. An orange **2X** pod upgrades your gun to a twin shot, and a second one to a triple spread. The upgrade lasts 12 seconds or until you are hit.

## Features

- Five levels with breakable asteroids, homing drones, lasers with a warning line, and a boss
- Plasma gun with twin and triple shot upgrades
- HUD with lives, score, timer and a coin progress bar
- Shield and speed boost power-ups
- Deep-space parallax background with twinkling stars, drawn planets, and nebulae whose colour changes with each level
- Particles, screen shake and glow effects
- Sound effects generated in code with the Web Audio API
- High score and mute setting saved in the browser
- Keyboard, mouse and touch controls, with layouts for desktop and for phones in portrait or landscape

There are no image or audio files: all art and sound is made in code. The Orbitron and Rajdhani fonts load from Google Fonts, and system fonts take over when offline.

## Controls

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Move | Arrow keys or WASD | Drag anywhere; the ship copies your movement |
| Fire | Hold Space | Automatic while dragging |
| Pause / resume | P or Esc | Pause button |
| Mute / unmute | M | Speaker button |

The pause screen also has Restart Game and Quit to Menu. The game pauses by itself when its window loses focus.

## Run locally

Open `index.html` in a modern browser.

## Architecture

| File | Purpose |
| --- | --- |
| `index.html` | Page, HUD and menus |
| `css/style.css` | Neon theme and responsive layout |
| `js/audio.js` | Synthesized sound effects |
| `js/vfx.js` | High-DPI renderer, backdrop, particles, screen effects, all artwork |
| `js/levels.js` | Level data only: change difficulty here |
| `js/entities.js` | Player, Bullet, Coin, PowerUp, Asteroid, Drone, Laser, Boss, BossShot |
| `js/main.js` | Game loop, state manager, input, rules |

- **Scripts:** classic `<script>` files share one global, `AstroRush`, so the game also runs straight from disk. Their order in `index.html` matters.
- **States:** menu, playing, paused, level complete, game over and win. A table in `main.js` lists the allowed moves between them.
- **Time:** every timer counts game time, so pausing freezes everything and speed does not depend on the frame rate.
- **Resets:** `clearLevel()` empties everything a level owns. Each level also gets a new `Player`, so no shield, boost or invincibility carries over.
- **World size:** always 450 units wide. It is 800 units tall in the 9:16 desktop frame and grows to fill phone screens. Use `world.width`, `world.height` and `world.top` (the lower edge of the HUD) rather than fixed numbers.
- **Collisions:** hazards use small circles inside their artwork, so near misses are forgiven. Pickups use a larger, generous circle.
- **Fair waves:** rocks in a group share one direction and leave open lanes, and they never enter right next to the ship.
- **Natural textures:** rocks, planets and nebulae get their rough look from layered noise, made once at startup.
- **Performance:** glowing artwork is painted once and reused as sprites, and particles are capped at 260.

## Deploy to GitHub Pages

1. Push these files to a GitHub repository, with `index.html` at the top level.
2. In the repository, open **Settings > Pages** and choose **Deploy from a branch**.
3. Select your branch and the `/ (root)` folder, then save.
