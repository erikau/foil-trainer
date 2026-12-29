import './style.css';
import { Input } from './engine/input.ts';
import { Sound } from './engine/audio.ts';
import { Stage } from './engine/stage.ts';
import { Home } from './games/home.ts';
import { GAMES, type GameInstance, type Host } from './games/registry.ts';

const HOME_TITLE = document.title;
const ui = document.getElementById('ui')!;
let stage: Stage | null = null;
try { stage = new Stage(document.getElementById('scene')!); } catch (e) {
  console.error(e);
  ui.innerHTML = '<div class="overlay"><div class="card"><h2>3D graphics aren’t available</h2><p>This game needs WebGL. Turn on hardware acceleration in your browser settings, then reload.</p></div></div>';
}
if (stage) {
  let screen: GameInstance | null = null, at: string | null = null;
  const show = (id: string | null, free = false) => {
    const g = GAMES.find((x) => x.id === id);
    screen?.dispose();
    document.title = g ? `${g.title}: learn ${g.course.toLowerCase()} in a free browser game` : HOME_TITLE;
    screen = g ? g.start(host, free) : new Home(host, at);
    at = g?.id ?? null;
  };
  const host: Host = {
    ui, stage, input: new Input(), sound: new Sound(),
    open(id, free) {
      // Its own step in the history, so the browser's back button leads to the home screen too.
      if (id !== at) history.pushState(null, '', id ? `#${id}` : location.pathname + location.search);
      show(id, free);
    },
  };
  // A link to #wing opens that course. The plain address is the home screen.
  show(location.hash.slice(1));
  addEventListener('hashchange', () => show(location.hash.slice(1)));
  let last = performance.now();
  host.stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    screen?.frame(dt, t / 1000);
  });
}
