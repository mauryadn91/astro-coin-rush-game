# Astro Coin Rush

A neon space arcade game in plain HTML5, CSS3 and JavaScript, with no libraries and no build step.

**Play online:** `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/` *(placeholder: replace it after deploying)*

Collect enough coins before the time runs out to clear each of the 5 levels. You start with 3 lives, and clearing level 1, 2 or 3 gives back one lost life. After a hit, the ship blinks and cannot be hurt for 1.5 seconds.

| Level | Goal | Twist |
| --- | --- | --- |
| 1. Asteroid Belt | 10 coins in 30s | 3 slow asteroids |
| 2. Meteor Shower | 12 coins in 35s | 5 faster asteroids, blue shield power-up |
| 3. Gravity Storm | 15 coins in 35s | 4 asteroids, 2 homing drones |
| 4. Laser Zone | 18 coins in 40s | 4 asteroids, lasers, green speed boost |
| 5. Mothership Boss | 20 coins in 50s | Every coin damages the boss |

## Features

- Five levels with asteroids, homing drones, lasers with a warning line, and a boss
- Shield and speed boost power-ups
- Deep-space parallax background with drawn planets, and nebula colours that change with each level
- Particles, screen shake and glow effects
- Sound effects generated in code with the Web Audio API
- High score and mute setting saved in the browser
- Keyboard, mouse and touch controls, with layouts for desktop and for phones in portrait or landscape

There are no image or audio files: all art and sound is made in code. The Orbitron and Rajdhani fonts load from Google Fonts, and system fonts take over when offline.

## Controls

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Move | Arrow keys or WASD | Drag anywhere; the ship copies your movement |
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
| `js/entities.js` | Player, Coin, Obstacle, Drone, Laser, PowerUp, Boss, Projectile |
| `js/main.js` | Game loop, state manager, input, rules |

- **Scripts:** classic `<script>` files share one global, `AstroRush`, so the game also runs straight from disk. Their order in `index.html` matters.
- **States:** menu, playing, paused, level complete, game over and win. A table in `main.js` lists the allowed moves between them.
- **Time:** every timer counts game time, so pausing freezes everything and speed does not depend on the frame rate.
- **Resets:** `clearLevel()` empties everything a level owns. Each level also gets a new `Player`, so no shield, boost or invincibility carries over.
- **World size:** always 450 units wide. It is 780 units tall in the desktop frame and grows to fill phone screens. Use `world.width`, `world.height` and `world.top` (the lower edge of the HUD) rather than fixed numbers.
- **Collisions:** hazards use small circles inside their artwork, so near misses are forgiven. Pickups use a larger, generous circle.
- **Performance:** glowing artwork is painted once and reused as sprites, and particles are capped at 260.

## Deploy to GitHub Pages

1. Push these files to a GitHub repository, with `index.html` at the top level.
2. In the repository, open **Settings > Pages** and choose **Deploy from a branch**.
3. Select your branch and the `/ (root)` folder, then save.
4. Put the live address in the **Play online** line above.
