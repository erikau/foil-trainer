# Pump Foil Trainer

**[Play it here: foil-trainer.pages.dev](https://foil-trainer.pages.dev)**

[![The home page: a rider pumps a foil past a whale, beside the list of lessons](docs/home.gif)](https://foil-trainer.pages.dev)

A Three.js game that teaches the timing of pump foiling, from a first glide to a 2 km downwind run.

    npm install
    npm run dev      # then open the address it prints
    npm test         # physics checks, and a scripted player on every lesson
    npm run build    # type-check and build to dist/
    npm run share    # let others on your home network play
    npm run deploy   # test, build and publish to https://foil-trainer.pages.dev

`npm run share` prints a Network address, such as `http://192.168.0.10:8080/`. Open it on any computer on the same router. Stop sharing with Ctrl+C. Progress is saved in each player's own browser. Run it again to publish changes.

## When to press

An orange ring closes in on the press button. Hold when it lands. A line then runs round the button: let go when it's all the way round. The word above the button says the same, then how that pump went.

## Controls

| Key | Action |
|---|---|
| Space | Hold to press down, release to go light |
| A / D | Back foot / front foot (↓ / ↑ also work) |
| ← / → | Lean to turn |
| R, C, M, Esc | Restart, camera, sound, pause |

On a phone or tablet: hold Press, or anywhere on the water, and use the on-screen buttons for feet and leaning.

## How it fits together

- `src/sim/`: the physics, with no graphics or browser code. Rider and foil are two masses joined by legs. Lift, drag, stall and wave motion produce the thrust. No timing window is scripted.
- `src/sim/foils.ts`: foil sizes. Add a line to add a foil.
- `src/engine/`: drawing, input, sound and saving, shared by all games.
- `src/games/pump/`: lessons, coach, HUD, foil lab and free ride. Lessons are data in `lessons.ts`.
- `src/games/registry.ts`: the list of games.
- `scripts/bots.sh`: plays every lesson on every foil and prints pass rates. Useful after changing the physics.

## Adding a wing foil game

1. Write a module that implements `GameModule` in `src/games/registry.ts` and add it to `GAMES`. A chooser appears once there are two games.
2. Pass `wind` and a `ForceSource` for the wing to `FoilSim`. It returns the forward pull and the lift the wing adds each step.

## What it is and isn't

The physics is tuned to published figures for speed, cadence and pump force, but it is a model. It trains timing, rhythm, height awareness and wave reading. It doesn't train balance or leg strength.

## License and contact

This is an open source trainer, made for fun and learning. It is provided as is, with no warranty. You are free to use, change and share it under the [GNU General Public License v3.0](LICENSE). If you share a changed version, share its source under the same license.

Copyright © 2026 Erik Tveitnes. Questions or ideas? Contact me [on LinkedIn](https://www.linkedin.com/in/erik-tveitnes/).
