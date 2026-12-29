import './style.css';
import { Input } from './engine/input.ts';
import { Sound } from './engine/audio.ts';
import { Stage } from './engine/stage.ts';
import { GAMES, type GameInstance, type Host } from './games/registry.ts';

const ui = document.getElementById('ui')!;
let stage: Stage | null = null;
try { stage = new Stage(document.getElementById('scene')!); } catch (e) {
  console.error(e);
  ui.innerHTML = '<div class="overlay"><div class="card"><h2>3D graphics aren’t available</h2><p>This game needs WebGL. Turn on hardware acceleration in your browser settings, then reload.</p></div></div>';
}
if (stage) {
  let game: GameInstance | null = null;
  const LAST = 'foil-trainer/course', known = (id: string | null) => GAMES.find((g) => g.id === id);
  const open = (id: string) => {
    const g = known(id) ?? GAMES[0];
    game?.dispose();
    try { localStorage.setItem(LAST, g.id); } catch { /* storage unavailable */ }
    // A link to #wing opens that course. The first one keeps the plain address.
    history.replaceState(null, '', g === GAMES[0] ? location.pathname + location.search : `#${g.id}`);
    document.title = `${g.title}: learn ${g.course.toLowerCase()} in a free browser game`;
    game = g.start(host);
  };
  const host: Host = { ui, stage, input: new Input(), sound: new Sound(), courses: GAMES.map((g) => ({ id: g.id, name: g.course })), open };
  let recent: string | null = null;
  try { recent = localStorage.getItem(LAST); } catch { /* storage unavailable */ }
  const wanted = location.hash.slice(1);
  open(known(wanted) ? wanted : recent ?? '');
  addEventListener('hashchange', () => { if (known(location.hash.slice(1))) open(location.hash.slice(1)); });
  let last = performance.now();
  host.stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    game?.frame(dt, t / 1000);
  });
}
