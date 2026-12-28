import './style.css';
import { Input } from './engine/input.ts';
import { Sound } from './engine/audio.ts';
import { Stage } from './engine/stage.ts';
import { GAMES, type GameInstance, type GameModule } from './games/registry.ts';

const ui = document.getElementById('ui')!;
let stage: Stage | null = null;
try { stage = new Stage(document.getElementById('scene')!); } catch (e) {
  console.error(e);
  ui.innerHTML = '<div class="overlay"><div class="card"><h2>3D graphics aren’t available</h2><p>This game needs WebGL. Turn on hardware acceleration in your browser settings, then reload.</p></div></div>';
}
if (stage) {
  const host = { ui, stage, input: new Input(), sound: new Sound() };
  let game: GameInstance | null = null;
  const start = (g: GameModule) => { game = g.start(host); };
  if (GAMES.length === 1) start(GAMES[0]);
  else {
    const list = document.createElement('div');
    list.className = 'overlay';
    for (const g of GAMES) { const b = document.createElement('button'); b.textContent = g.title; b.onclick = () => start(g); list.append(b); }
    ui.replaceChildren(list);
  }
  let last = performance.now();
  host.stage.renderer.setAnimationLoop((t: number) => {
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    game?.frame(dt, t / 1000);
  });
}
