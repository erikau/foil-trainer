# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Three.js browser game that teaches foiling in two courses: Pump Foil Trainer (`src/games/pump/`) and Wing Foil Trainer (`src/games/wing/`). They are one product, but separate courses with their own lessons, progress and free ride. It runs on computers (keyboard) and on phones and tablets (touch), so changes to controls, HUD or layout must work on both. It is meant to be a realistic trainer, so the physics decides what works. No timing window is scripted into the simulation.

## Commands

```sh
npm run dev         # Vite dev server
npm test            # all tests, a few seconds
npm run typecheck
npm run build       # type-check, then build to dist/
npm run share       # build and serve to the home network on port 8080
npm run deploy      # test, build and publish to https://foil-trainer.pages.dev (Cloudflare Pages)

npx vitest run tests/physics.test.ts                       # one file
npx vitest run tests/lessons.test.ts -t "unlocks foils"    # one test by name

sh scripts/bots.sh            # bot plays every lesson on every foil: pass rate, stars, speed, stamina, fall causes
sh scripts/bots.sh 0.075      # the same with a sloppier player (timing jitter in seconds)
node scripts/sweep.ts 1600    # which pump periods and strengths sustain flight on one foil
node scripts/tune.ts          # the same kind of table for all foils

node scripts/wing-bots.ts            # the wing course: bot on every lesson and foil
node scripts/wing-bots.ts air 0.2 95 # one lesson (or all), sloppier player, rider weight in kg
node scripts/polar.ts 15 5 75        # speed on every course for this wind (knots), wing (m²) and rider (kg)
```

There is no linter. The type-check is strict and rejects unused locals and parameters.

After changing the physics, the rhythm or a lesson, run the tests, `scripts/bots.sh` and `scripts/wing-bots.ts`. The simulation is shared, so a change for one course can move the other. The tests only check minimum pass rates, while the bot table shows drift in stars, speed and effort.

## Node runs the TypeScript directly

The scripts run in plain `node` with type stripping, and most tests run without a DOM. This constrains the code:

- Relative imports need the `.ts` extension.
- `erasableSyntaxOnly` is on: no enums, namespaces or constructor parameter properties. Declare fields and assign them in the constructor.
- `src/sim/` and the headless game modules (pump: `lessons`, `run`, `rhythm`, `cue`, `bot`, `free`, `lab`, `bumps`; wing: `lessons`, `run`, `bot`, `free`, `coach`, `words`) must not import Three.js or touch the DOM at runtime. `lab.ts` uses `import type` for this reason.

## Architecture

Layers, from the bottom up:

1. **`src/sim/`**: pure physics. `FoilSim.step(controls)` advances exactly one `DT` (1/240 s) and mutates `sim.s`. Rider and foil are two masses joined by legs. `WaveField` supplies surface height and water velocity, `WindField` the wind with gusts that travel downwind, and `Wing` is a `ForceSource` for `FoilSim`.
2. **`src/engine/`**: rendering, input, sound and saving, shared by all games.
3. **`src/games/`**: `registry.ts` defines `GameModule`, `GameInstance` and `Host`. `main.ts` opens the course in the address (`#pump`, `#wing`), or the home screen without one. `host.open(id)` switches and `host.open(null)` goes home, each as a step in the browser history. `shell.ts` has the menu parts both courses use, `profile.ts` the rider's weight and sound setting (`foil-trainer/rider`), and `progress.ts` the saved stars and which lesson is next. New games go in through `GAMES`, not into an existing one.

The home screen (`home.ts`) gives both courses the same space. Each half runs its course's `show`, a bot in the real simulation, with no video files. Two `Stage`s share one renderer: `stage.twin` is the second, and `pane` says which part of the page each draws. CSS decides where the halves and words are, and `Home.fit` reads that every frame, so change the layout in `style.css`. Halves are side by side on wide screens and stacked on upright ones.

How a pump lesson runs:

- A **`Lesson`** (`lessons.ts`) is data plus two factories: `setup` returns simulation options and the start state, and `tracker` returns the goal logic. Each step the tracker returns a **`TrackerView`**, which is the channel to everything else: progress, target heading, height band, tow speed, coach lines, hidden cues, pass or fail.
- **The menu** shows a lesson's `goal` and `steps` (two or three short lines) inside the opened row. The longer `briefing` is folded under "More about this lesson", so anything the player must know, safety included, belongs in `steps`. The logo is `src/brand/logo.svg`; `touch-icon.png` is the same drawing for phone home screens.
- **`LessonRun`** (`run.ts`) is one attempt with no graphics. It owns the sim, the `Rhythm`, the tracker, the dock start (a separate timeline before the sim takes over) and the `outcome`.
- **`Rhythm`** (`rhythm.ts`) is the coach's beat. It plans beats ahead, slides them smoothly towards the player, judges each press, and calls a glide when there is speed or lift to spare. It reads the sim but never drives it, except that `LessonRun` lets a coach-demonstrated beat press for the player.
- **The press cue** sits on the press button itself. `cue.ts` turns the beat into a ring and one word, with no graphics: the ring closes in and lands when it is time to press, then a line runs round and is full when it is time to let go. `dial.ts` draws it around the button, outside the thumb. On touch the dial is the press button, and on a keyboard it sits in the deck. In lessons that switch between pumping and resting, `PumpMode` says which, as a Glide or Pump tag on the coach line, the look of the button and a sound. The lane (`hud.ts`) is only for what a ring can't show: the dock steps, the glide speed, the place on a wave and the map of bumps.
- **`PumpGame`** (`index.ts`) holds the menu, modes and progress. `Stepper` turns frame time into fixed steps, and drawing extrapolates by the leftover time. Gameplay logic belongs in the step, not in `frame()`, or results will depend on frame rate.
- **`Bot`** (`bot.ts`) plays through the same `Controls` as a person, with seeded timing errors. It powers the lesson tests, `scripts/bots.ts`, the in-game demos and the rider behind the menu. It steers by the `TrackerView` and the beats, so a new kind of goal may need bot support before its lesson can be tested or demonstrated.

Free ride is a `Lesson` built from options. Its waves reuse the lessons' trackers without an end: `linkBumps` for downwind, `holdSwell` for swell, and its own `beachLoop`, where waves shrink towards the beach through `WaveField.size`. It fills in three fields of the `TrackerView` that no lesson uses: `chart` (the larger map), `zone` (a wave carries you now) and `meet` (where the next bump will be at its best). `engine/marks.ts` draws the last two on the water. `tests/free.test.ts` checks that no wave can be ridden without pumping or steering. The foil lab bypasses `LessonRun` and steps two sims itself.

How the wing course differs (research and reasoning in `docs/wing-foiling.md`):

- Same shape: `lessons.ts` (data, `setup`, `tracker`), `run.ts` (`WingRun`, one attempt without graphics), `bot.ts`, `hud.ts`, `index.ts` (`WingGame`). There is no rhythm. The tracker's `want` says what to do now, and both the buttons and the bot follow it.
- The controls are the board's plus `sheet` (W in, S out) and `lift` (E, wing overhead). The wing can only change sides overhead (`Wing.step`), which is what makes tacks and jibes a matter of when to raise and lower it.
- Gusts are one pattern, `GUST_WAVES` in `sim/wind.ts`, and `water.ts` writes the same numbers into its shader. `stage.wind` turns them on, and `clearProps` turns them off again.
- `dial.ts` draws rider, wing and wind from above, with gusts moving over it like rain on a radar. On a keyboard it sits bottom left; on touch it moves to the top, because thumbs need the bottom.
- `FoilSim` options `floats`, `depthRange` and `jumps` exist for this course. Without them the pump course must behave exactly as before.
- The rider changes feet by themselves after a turn. That is a simplification, and the lessons say so.

## Conventions and traps

- In wing lessons the wind blows from +z (`WIND_FROM`), so a rider heading +x has it from the right and the side view shows their back, with the wing beyond. Angles are measured from the wind: 90 is across, above that is downwind. Speeds are shown in knots.
- `WingBot` corrects its course from 0.2 radians off, the same point where the HUD shows the arrow. Tighter, and a late bot weaves, which looks like a lesson that is too hard. Keep the two equal.
- Wing sizes in lessons are for 75 kg. `areaFor` scales them with weight, and free ride undoes that because the player picks the size.
- `tests/wing-lessons.test.ts` also checks that no lesson passes by itself and that tacks, jibes and long jumps fail without the wing overhead. Keep those true when tuning.
- `x` is forward, `y` is up, and heading 0 is +x. `depth` is the front wing's height relative to the local surface, so it is negative under water; `y` is relative to still water. Units are SI. Speeds in lessons are usually multiples of `stallSpeed(foil, mass)`, so they scale with foil and rider weight.
- `foot` is +1 for the front foot (nose down, D) and -1 for the back foot (nose up, A).
- Section drag (`profileDrag`) and lift delay (`liftLag`) in `foils.ts` come from published data, with the source beside each. Tune lessons and waves around them, not the other way round. Drag climbs steeply at high lift, so the 900 and 600 react most to small changes in speed or wave height.
- `LIGHT_TIME` exists twice with different meanings: in `sim.ts` it is how long the rider stays light after a release, and in `rhythm.ts` it is the coached pause between presses.
- The wave maths exists twice: in `sim/waves.ts` and as GLSL in `engine/water.ts`. Change both together. The shader handles at most 5 wave trains and 4 rough patches.
- Lesson and foil ids are the keys for saved stars in `localStorage` (`foil-trainer/pump`), so renaming one loses progress. The ids `glide` and `free` also have special cases: `glide` in `index.ts`, `hud.ts` and `bot.ts`, `free` in `index.ts` and `hud.ts`.
- `connect` rides a sea of crossing wave trains (`patchwork`), where bumps are the places the first three trains line up. `bumps.ts` finds them from the phases, so those three must come first and in that order. Tune it against a rider who reacts late, not only the bot: the bot steers well enough to hide an arrow that people can't follow.
- `downwind` uses the same sea and the same `linkBumps`, in stretches with less help each time (`hideMap`, `hideArrow`). For the flat lulls between them `WaveField.size` goes to 0, and `freshBump` moves the wave clock while nothing shows, so the bumps come back with a new one under the rider. `WaveField.pace` holds that one back until the rider is up to speed; without it, slow riders fall after every lull. The last stretch must stay passable by turning to the side with more green, and not by ignoring the water: `tests/downwind.test.ts` checks both.
- `engine/sealife.ts` is decoration for the side view only. Keep it below the foil, hazed into the water, one visitor at a time, and never orange (the press cue) or tied to anything in a lesson.
- In the wing course, name a control in words with its key in brackets, like "Pull in (W)": `forFingers` just drops the brackets on touch. Pump text is written for the keyboard, and its `forFingers` in `words.ts` rewrites it by exact phrase. New text that names a key usually needs a new entry in `SWAPS`; `tests/words.test.ts` catches misses.
- `tests/lessons-a`, `-b` and `-c` split the lessons by index with `combos(from, to)` so they run in parallel. When adding a lesson, extend the last range or it won't be covered. The 1600 is the foil everyone starts on and must pass with all 8 bot seeds; other foils need 4.
- Space must never click a button during or just after a ride. `input.capture` swallows game keys while riding, and overlays focus the card, not a button.

## Extending

- **Foil:** add a line to `FOILS` in `src/sim/foils.ts`, then its id to the `foils` lists in `lessons.ts`. The unlock order is in `nextFoil`.
- **Course:** write a `GameModule`, with a `show` for the home screen, and add it to `GAMES`. The home screen has room for two. For anything that pulls on the rider, pass a `ForceSource` to `FoilSim`: it returns the forward pull, the lift and the sideways pull each step. `sim/wing.ts` and the tow rope in `run.ts` are examples.
