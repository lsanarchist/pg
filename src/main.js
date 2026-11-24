import WebGL from 'three/addons/capabilities/WebGL.js';
import { MathModel } from './core/rgs.js';
import { World } from './scene/World.js';
import { Sfx } from './audio/Sfx.js';
import { Game } from './game/Game.js';

async function start() {
  const stage = document.getElementById('stage');
  const loadingText = document.getElementById('loading-text');

  if (!WebGL.isWebGL2Available()) {
    loadingText.textContent = 'Tento prehliadač nepodporuje WebGL 2, ktorý hra potrebuje.';
    return;
  }

  try {
    const sfx = new Sfx();
    const model = await MathModel.load(`${import.meta.env.BASE_URL}math/maze_race.json`);
    const world = new World(stage, { sfx });
    await world.loadRunner();
    const game = new Game({ model, world, sfx });
    game.hud.doneLoading();
    world.intro();
    // pre ladenie v konzole
    Object.assign(window, { mazeRace: { model, world, game } });
  } catch (err) {
    console.error(err);
    loadingText.textContent = `Hru sa nepodarilo spustiť: ${err.message}`;
  }
}

start();
