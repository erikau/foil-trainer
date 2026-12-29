# Foil Trainer

**[Play it here: foil-trainer.pages.dev](https://foil-trainer.pages.dev)**

[![The home screen: a rider pumping a foil on the left and a rider jibing with a wing on the right, each with a button to start the course](docs/home.gif)](https://foil-trainer.pages.dev)

A Three.js game that teaches foiling, in two courses:

- **Pump foiling**: the timing of the pump, from a first glide to a 2 km downwind run.
- **Wing foiling**: holding the wing, standing up, flying, gusts, upwind and downwind, tacks, jibes and jumps, and one ride that combines it all.

The home screen shows both side by side, each with a rider playing live. Pick one to open its lessons or free ride, and use **Change course** to come back. Link straight to a course with `#pump` or `#wing`. Each keeps its own lessons and stars. Your weight and sound setting are shared.

    npm install
    npm run dev      # then open the address it prints
    npm test         # physics checks, and a scripted player on every lesson
    npm run build    # type-check and build to dist/
    npm run share    # let others on your home network play
    npm run deploy   # test, build and publish to https://foil-trainer.pages.dev

`npm run share` prints a Network address, such as `http://192.168.0.10:8080/`. Open it on any computer on the same router. Stop sharing with Ctrl+C. Progress is saved in each player's own browser. Run it again to publish changes.

## When to press (pump course)

An orange ring closes in on the press button. Hold when it lands. A line then runs round the button: let go when it's all the way round. The word above the button says the same, then how that pump went.

## Controls

| Key | Action |
|---|---|
| Space | Hold to press down, release to go light |
| A / D | Back foot / front foot (↓ / ↑ also work) |
| ← / → | Lean to turn |
| W / S | Wing course: pull the back hand in / let it out |
| E | Wing course: hold the wing overhead |
| R, C, M, Esc | Restart, camera, sound, pause |

On a phone or tablet: hold Press, or anywhere on the water, and use the on-screen buttons for feet and leaning. The wing course has a button for each control the lesson uses.

## How it fits together

- `src/sim/`: the physics, with no graphics or browser code. Rider and foil are two masses joined by legs. Lift, drag, stall and wave motion produce the thrust. No timing window is scripted.
- `src/sim/foils.ts`: foil sizes. Add a line to add a foil.
- `src/engine/`: drawing, input, sound and saving, shared by all games.
- `src/games/pump/`: lessons, coach, HUD, foil lab and free ride. Lessons are data in `lessons.ts`.
- `src/sim/wind.ts`, `src/sim/wing.ts`: wind with travelling gusts, and the hand-held wing.
- `src/games/wing/`: the wing course, built the same way as the pump course.
- `src/games/registry.ts`: the list of courses. `home.ts` is the home screen. `shell.ts`, `profile.ts` and `progress.ts` hold what the courses share.
- `scripts/bots.sh`: plays every lesson on every foil and prints pass rates. Useful after changing the physics.
- `scripts/wing-bots.ts`: the same for the wing course. `scripts/polar.ts` prints how fast a wing pulls each foil on every course.

The research and the reasoning behind the wing course are in [docs/wing-foiling.md](docs/wing-foiling.md).

## Adding a course

1. Write a module that implements `GameModule` in `src/games/registry.ts` and add it to `GAMES`. Its `show` is the rider on the home screen, which has room for two courses.
2. For anything that pulls on the rider, pass a `ForceSource` to `FoilSim`. It returns the forward pull, the lift and the sideways pull each step. `src/sim/wing.ts` is an example.

## What it is and isn't

The physics is tuned to published figures for speed, cadence and pump force, but it is a model. It trains timing, rhythm, height awareness and wave reading, and in the wing course the order of the moves and how the wing reacts to the wind. It doesn't train balance or strength.

It doesn't replace a lesson on the water either. Wing foiling needs a helmet, an impact vest, leashes, and someone who knows the spot.

## License and contact

This is an open source trainer, made for fun and learning. It is provided as is, with no warranty. You are free to use, change and share it under the [GNU General Public License v3.0](LICENSE). If you share a changed version, share its source under the same license.

Copyright © 2026 Erik Tveitnes. Questions or ideas? Contact me [on LinkedIn](https://www.linkedin.com/in/erik-tveitnes/).
