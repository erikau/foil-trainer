// How fast the wing pulls each foil on every course, with perfect trim. Angles are from the wind.
// node scripts/polar.ts [wind in knots] [wing in m²] [rider in kg]
import { FOILS, stallSpeed } from '../src/sim/foils.ts';
import { FoilSim } from '../src/sim/sim.ts';
import { KNOT, WindField } from '../src/sim/wind.ts';
import { Wing } from '../src/sim/wing.ts';
const [kn, area, kg] = [+(process.argv[2] ?? 15), +(process.argv[3] ?? 5), +(process.argv[4] ?? 75)];
console.log(`${kn} knots, ${area} m², ${kg} kg. Knots on the foil, "-" where it can't stay up, then the sideways pull as a share of body weight.`);
console.log('foil  stall ' + [45, 50, 60, 75, 90, 110, 130, 150, 170].map((a) => `${a}°`.padStart(9)).join(''));
for (const foil of FOILS) {
  const row = [45, 50, 60, 75, 90, 110, 130, 150, 170].map((a) => {
    const wing = new Wing({ area, riderMass: kg, auto: true }), from = Math.PI / 2;
    const sim = new FoilSim({ foil, riderMass: kg, wind: new WindField({ speed: kn * KNOT, from }), forces: [wing.source], floats: true, trimDepth: -0.4 }, { speed: stallSpeed(foil, kg) * 1.6, heading: from - (a * Math.PI) / 180, depth: -0.4 });
    let side = 0;
    const src = wing.source; sim.forces[0] = (s, w) => { const f = src(s, w); side = f.side ?? 0; return f; };
    const aim = sim.s.heading;
    while (sim.s.t < 40 && !sim.s.fallen) sim.step({ press: false, foot: 0, lean: Math.max(-1, Math.min(1, (aim - sim.s.heading) * 4)) });
    return sim.s.fallen || sim.s.wet || sim.s.touchdowns ? '-' : `${(sim.s.speed / KNOT).toFixed(1)}/${(Math.abs(side) / kg / 9.81).toFixed(2)}`;
  });
  console.log(foil.id.padEnd(6) + (stallSpeed(foil, kg) / KNOT).toFixed(1).padStart(5) + ' ' + row.map((x) => x.padStart(9)).join(''));
}
