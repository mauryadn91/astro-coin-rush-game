/**
 * levels.js: level data only, no logic. Add a level by adding an object.
 * The last level in the list is the final one: finishing it wins the game.
 *
 *   name, twist    shown on the overlay before the level starts
 *   time           seconds on the clock
 *   starSpeed      background scroll multiplier (1 = normal)
 *   nebula         three #rrggbb colours for the background clouds
 *   coins          goal: coins needed, count: on screen at once, value: points
 *
 * Optional. Leave out what a level does not use. [min, max] is a random range,
 * speeds are units per second and all times are seconds.
 *   extraLife      true: finishing the level gives back one lost life
 *   asteroids      { count, radius: [min, max], speed: [min, max] }
 *   drones         { count, speed: [min, max] }        home in on the ship
 *   lasers         { every, warning, fire }            sightline, then beam
 *   powerUps       [{ type, every, duration }]         type: "shield" or "speed"
 *   boss           { radius, speed, fireEvery, shotSpeed }
 */
(function (AR) {
  "use strict";

  AR.levels = [
    {
      name: "Asteroid Belt",
      twist: "Dodge the drifting asteroids.",
      time: 30,
      starSpeed: 1,
      nebula: ["#2f5bff", "#5a35d6", "#1f93b8"], // deep blue
      coins: { goal: 10, count: 1, value: 10 },
      extraLife: true,
      asteroids: { count: 3, radius: [20, 28], speed: [70, 100] },
    },
    {
      name: "Meteor Shower",
      twist: "More rocks, moving faster. Grab the blue shield for 5 seconds of safety.",
      time: 35,
      starSpeed: 1.6,
      nebula: ["#9a3dff", "#5636e0", "#c23dd6"], // cosmic purple
      coins: { goal: 12, count: 1, value: 10 },
      extraLife: true,
      asteroids: { count: 5, radius: [18, 26], speed: [95, 130] },
      powerUps: [{ type: "shield", every: 10, duration: 5 }],
    },
    {
      name: "Gravity Storm",
      twist: "Two purple drones are hunting you. Keep moving.",
      time: 35,
      starSpeed: 2,
      nebula: ["#14c9a0", "#1a86c4", "#2fd68a"], // emerald teal
      coins: { goal: 15, count: 1, value: 10 },
      extraLife: true,
      asteroids: { count: 4, radius: [18, 26], speed: [85, 115] },
      drones: { count: 2, speed: [50, 65] },
    },
    {
      name: "Laser Zone",
      twist: "A thin red line means a laser is about to fire there. Grab the green bolt for a speed boost.",
      time: 40,
      starSpeed: 2.4,
      nebula: ["#ff9430", "#dc552f", "#a83f78"], // fiery amber
      coins: { goal: 18, count: 1, value: 10 },
      asteroids: { count: 4, radius: [18, 26], speed: [85, 115] },
      lasers: { every: 4, warning: 1, fire: 0.8 },
      powerUps: [{ type: "speed", every: 10, duration: 5 }],
    },
    {
      name: "Mothership Boss",
      twist: "Every coin damages the Mothership. Collect all 20 to destroy it.",
      time: 50,
      starSpeed: 3,
      nebula: ["#ff2f4f", "#b01f50", "#7a1f9c"], // dark crimson
      coins: { goal: 20, count: 1, value: 10 },
      boss: { radius: 80, speed: 160, fireEvery: 1.5, shotSpeed: 420 },
    },
  ];
})((window.AstroRush = window.AstroRush || {}));
