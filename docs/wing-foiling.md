# The wing foiling course

Why the course teaches what it does, how wind and wing work in the engine, and what is simplified. For anyone changing the lessons or the physics.

## What the teaching sources say

**Handling the wing.** Learners start on land with their back to the wind. Held by the front handle alone, the wing behaves like a flag. The back hand is the throttle: in for power, out to lose it. Never hang on by the back hand alone. [North / Mackite][1], [Mackite][2]

**Getting going.** Start on the knees, across or slightly down the wind. Fill the wing, then front foot, then back foot, with bent knees and a light pull. Pull too hard and you fall over backwards. 10 to 15 knots suits a beginner, with a helmet, an impact vest and a leash. [Mackite][2], [first session][3]

**Tack.** Carry speed in. The wing goes up and forward before you point into the wind, and isn't pulled in again until you are through. A wing left behind you drags your weight back. Look where you want to end up. [Sailing World][4], [Sroka][5], [Tonic][6]

**Jibe.** Enter with speed, on a curve neither too tight nor too wide. Keep the wing neutral until you are past straight downwind. Never move wing and feet at the same time. A wing pulled low pushes the nose down. [Sailing World][7], [Sroka][8], [Surf Magazin][9]

**Jump.** Around 20 knots and full speed. Push the foil down with the front foot and legs bent, then spring off the back foot. Hold the wing overhead like an umbrella until you have landed. [Sroka][10], [Gong][11], [Surf Magazin][12]

Two things the sources disagree on or leave out:

- Sroka lands slightly nose up, Gong slightly nose down. The simulation accepts both within limits, because either works if the foil enters close to its direction of travel.
- None of them gives speeds, angles or durations. Those come from the physics, not from a source.

## The order of the lessons

| # | Lesson | New control | What makes it hard |
|---|---|---|---|
| 1 | Hold the wing (beach) | Back hand, wing overhead | Finding full between flutter and stall |
| 2 | Off on your knees | Steering | Trim changes with every course |
| 3 | Stand up | Feet | Speed and steady pull first |
| 4 | First flight | | Easing onto the front foot before the foil breaches |
| 5 | Ride the gusts | | Letting out in time |
| 6 | Every direction | | Upwind: too close and it all stops |
| 7 | Tack | Wing overhead in a turn | When to raise it and when to lower it |
| 8 | Jibe | | Carrying speed round with no pull |
| 9 | Up and back | Back hand, wing and steering together | Zigzagging to an upwind buoy and back |
| 10 | Leave the water | Press | Spring, then level the board |
| 11 | Hang in the air | Wing overhead in a jump | Keeping it up until the foil is back in |
| 12 | All together | All of it, except jumps | Lift-off, height, gusts, tacks and jibes in one ride |

Tack comes first in the list, but Tonic calls being able to jibe a prerequisite. So both open at the same time, and the text says that either order is fine.

In lessons 7, 8, 10 and 11 the back hand trims itself, so there is one new thing to think about. Lesson 9 hands it back, but the board still holds its own height and the wind is even. Lesson 12 takes those two away as well.

"All together" opens after lesson 9, so nobody has to master jumps first. Its buoys below the top one lie in a slalom, so each needs a turn. Touching down costs stars but doesn't end the ride. The coach sends a slow rider across the wind and holds that course until there is speed to spare. Turning upwind as soon as the board came free put riders straight back in the water, and a course that changed with every loss of speed was worse, because each change needs a new trim.

## Wind and wing in the engine

- **`src/sim/wind.ts`**: a mean speed and direction, plus gusts that travel downwind at the speed of the wind. That is why a gust can be seen coming. `GUST` says when the pattern counts as one, and the coach, the water, the dial and the countdown all use it. On the water a gust is a dark, ruffled patch with arrows that run with the wind (`engine/water.ts`), `engine/breeze.ts` adds streaks in the air, and the dial shows the patches within 60 m of the rider, like rain on a radar.
- **`src/sim/wing.ts`**: lift and drag from the apparent wind, which is the true wind minus the rider's own speed. With too little angle the canopy flutters, around 15 degrees it pulls best, and beyond about 23 it stalls.
- **Leaning.** The sideways part of the pull has to be held by body weight. Above 60% of it for 0.9 seconds, the rider is pulled over.
- **Changing sides.** The wing can only swap sides overhead. If the wind gets behind it while it is down, it is backwinded, and after a second the rider falls. Nothing else forces the timing of a tack or a jibe.
- **Overhead** the wing hardly pulls. Tilted, it carries part of your weight, which is what makes a long jump land softly.
- **`FoilSim`** gained a sideways force, a board that floats (`floats`), and a jump with a landing (`jumps`). A landing fails if the nose points too far under the way down, the tail slaps, or it comes in too fast.

`node scripts/polar.ts` prints the resulting speeds. With 15 knots, 5 m² and 75 kg, the 1600 does about 12 knots at 50 degrees from the wind and 20 across it.

## Jumps and body weight

Heavier riders on smaller foils fly faster, and speed is what turns into height. So two targets follow weight and foil: how long a jump must last in "Hang in the air" (0.6 to 0.8 seconds), and how deep to dive in "Leave the water". Both were set from bot runs from 45 to 120 kg. A long jump also counts only if the wing is overhead at the landing, because light riders would otherwise pass without it.

## What is simplified

- Steering is by leaning. Real riders also steer by moving the wing towards the nose or the tail.
- The hands swap by themselves, and the rider changes feet by themselves after a turn. Toeside riding isn't taught.
- The wing doesn't touch the water, and there is no water start or self-rescue.
- Balance isn't trained.

## Sources

[1]: https://www.mackiteboarding.com/news/the-north-learntofoil-program-step-1-wing-handling-mastery/
[2]: https://www.mackiteboarding.com/news/what-is-wing-foiling-a-stepbystep-guide-for-beginners/
[3]: https://www.mackiteboarding.com/news/wing-surfing-first-water-session/
[4]: https://sailingworld.com/how-to/steps-to-better-wingfoil-tacks
[5]: https://srokacompany.com/en/blog/how-to-tack-tack-in-wingfoil/
[6]: https://www.tonicmag.com/technique/wing-foil/the-toe-to-heel-tack
[7]: https://www.sailingworld.com/how-to/three-ways-to-master-your-first-wingfoil-jibe/
[8]: https://srokacompany.com/en/blogs/news/how-to-successfully-perform-a-jibe-in-wing-foil
[9]: https://www.surf-magazin.de/en/wingsurfing/how-to/tutorials/riding-technique-wingfoil-jibe-these-are-the-3-most-common-mistakes/
[10]: https://srokacompany.com/en/blogs/news/how-to-jump-correctly-on-a-wing-foil-level-1
[11]: https://www.gong-galaxy.com/en/blogs/how-to/jump
[12]: https://www.surf-magazin.de/en/wingsurfing/how-to/tutorials/tutorial-jumping-while-wingfoiling-the-best-tips-in-the-video/

1. [North LearnToFoil, step 1: wing handling][1]
2. [Mackite: what is wing foiling, step by step][2]
3. [Mackite: first water session][3]
4. [Sailing World: better wingfoil tacks][4]
5. [Sroka: how to tack][5]
6. [Tonic: the toe to heel tack][6]
7. [Sailing World: your first wingfoil jibe][7]
8. [Sroka: how to jibe][8]
9. [Surf Magazin: the 3 most common jibe mistakes][9]
10. [Sroka: how to jump, level 1][10]
11. [Gong: jump][11]
12. [Surf Magazin: jumping while wingfoiling][12]
