# Bumper Arena

Knock seven bot bumpers off a shrinking platform. Every knock-out makes you heavier.

**Play:** https://zach-shirley.github.io/bumper-arena/

**The twist: the grapple.** Hold it to plant an anchor and swing around it, building speed. Let go to fling yourself into someone: a dashed line shows who you are about to hit. It also holds you up if you are sliding off the edge.

## Controls
- **Phone:** drag anywhere to roll, hold the GRAPPLE button to swing.
- **Desktop:** steer with the mouse or WASD / arrows, hold click or `Space` to swing.
- `P` / `Esc` pause, `M` mute, `R` restart.

Three bot levels: Easy, Normal, Hard. Your record is saved on your device.

## Code
Plain JavaScript and canvas, no dependencies and no build step. Sound is synthesised in code.

- `js/sim.js` physics, rules and bots (runs headless)
- `js/main.js` drawing, input, screens
- `npm test` rules tests, `npm run balance` headless balance report

All rights reserved; source is public to read.
