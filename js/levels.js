/**
 * levels.js: difficulty settings, no logic. The last level is the final one.
 *
 * [min, max] means "pick a random value in this range". Times are in seconds,
 * speeds in world units per second (a portrait phone is 450 units wide).
 *
 *   coins       goal: needed to finish, count: on screen at once, value: points
 *   extraLife   finishing the level gives back one lost life
 *   asteroids   a new group every few seconds, never more than `most` at once
 *               (both are for a portrait phone; a bigger screen gets more);
 *               `sides` is the chance (0 to 1) that a group enters from the
 *               left or right instead of the top
 *   drones      hunt the ship; a destroyed one is replaced after `returnAfter`
 *   lasers      `warning` seconds of thin red line, then `fire` seconds of beam
 *   powerUps    type: "weapon", "shield" or "speed"
 *   lifePod     one heart per level; `every` is how often the game checks
 *               whether a life is missing, and drops it if so
 *   boss        charges a cannon every `fireEvery`, then shoots after `charge`
 */
(function (AR) {
  "use strict";

  const weaponPod = { type: "weapon", every: [7, 11], duration: 12 };

  AR.levels = [
    {
      name: "Asteroid Belt",
      twist: "Shoot the rocks, grab the coins.",
      time: 30,
      starSpeed: 1,
      nebula: ["#2f5bff", "#5a35d6", "#1f93b8"], // deep blue
      coins: { goal: 10, count: 1, value: 10 },
      extraLife: true,
      asteroids: { most: 4, every: 2.6, group: [1, 2], radius: [18, 28], speed: [70, 95], sides: 0.3 },
      powerUps: [weaponPod],
    },
    {
      name: "Meteor Shower",
      twist: "More rocks, from every side. The blue shield keeps you safe for 5 seconds.",
      time: 35,
      starSpeed: 1.6,
      nebula: ["#9a3dff", "#5636e0", "#c23dd6"], // cosmic purple
      coins: { goal: 12, count: 1, value: 10 },
      extraLife: true,
      asteroids: { most: 6, every: 2.2, group: [1, 3], radius: [18, 30], speed: [80, 110], sides: 0.4 },
      powerUps: [weaponPod, { type: "shield", every: 10, duration: 5 }],
    },
    {
      name: "Gravity Storm",
      twist: "Two purple drones are hunting you. Shoot them down, but they will be back.",
      time: 35,
      starSpeed: 2,
      nebula: ["#14c9a0", "#1a86c4", "#2fd68a"], // emerald teal
      coins: { goal: 15, count: 1, value: 10 },
      extraLife: true,
      asteroids: { most: 6, every: 2.1, group: [1, 3], radius: [18, 30], speed: [85, 115], sides: 0.45 },
      drones: { count: 2, speed: [60, 75], returnAfter: 6 },
      powerUps: [weaponPod],
    },
    {
      name: "Laser Zone",
      twist: "A thin red line means a laser is about to fire there. The green bolt makes you faster.",
      time: 40,
      starSpeed: 2.4,
      nebula: ["#ff9430", "#dc552f", "#a83f78"], // fiery amber
      coins: { goal: 18, count: 1, value: 10 },
      asteroids: { most: 7, every: 2, group: [1, 3], radius: [18, 30], speed: [90, 120], sides: 0.5 },
      lasers: { every: 4, warning: 1, fire: 0.8 },
      powerUps: [weaponPod, { type: "speed", every: 10, duration: 5 }],
      lifePod: { every: [6, 9] },
    },
    {
      name: "Mothership Boss",
      twist: "A glowing cannon is about to fire. Only coins hurt the boss: collect all 20.",
      time: 50,
      starSpeed: 3,
      nebula: ["#ff2f4f", "#b01f50", "#7a1f9c"], // dark crimson
      coins: { goal: 20, count: 1, value: 10 },
      // Fewer but faster rocks, since the boss is firing too. They come only
      // from the sides because the Mothership fills the top of the screen.
      asteroids: { most: 3, every: 2.8, group: [1, 2], radius: [18, 28], speed: [95, 125], sides: 1 },
      boss: { radius: 80, speed: 130, fireEvery: 1.5, charge: 0.4, shotSpeed: 420, spread: 0.6 },
      powerUps: [weaponPod],
      lifePod: { every: [6, 9] },
    },
  ];
})((window.AstroRush = window.AstroRush || {}));
