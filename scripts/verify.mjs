// Overí, že JS engine (src/core/maze.js) je bit-identický s Python enginom math-sdk hry:
//  - steny prvých 500 kôl sa zhodujú s knihami (math/output/walls_sample.json),
//  - počty expanzií všetkých kôl a úrovne výhier všetkých režimov sa zhodujú s exportom,
//  - RTP každého režimu prepočítané z lookup váh je v pásme 94–98 %.
import { readFileSync } from 'node:fs';
import { MODES, classify, playRound, wallsToHex } from '../src/core/maze.js';
import { MathModel } from '../src/core/rgs.js';
import { NATURAL_WIN, edgeKey, isSolvable, toggleWall } from '../src/core/skill.js';

const data = JSON.parse(readFileSync(new URL('../public/math/maze_race.json', import.meta.url)));
const walls = JSON.parse(readFileSync(new URL('../math/output/walls_sample.json', import.meta.url)));
const model = new MathModel(data);
let failures = 0;
const fail = (msg) => {
  if (failures++ < 10) console.error('✗', msg);
};

walls.forEach((triple, id) => {
  const round = playRound(id);
  triple.forEach((hex, i) => hex === wallsToHex(round.mazes[i].walls) || fail(`steny kola ${id}, valec ${i}`));
});

for (let id = 0; id < data.rounds; id++) {
  const round = playRound(id);
  round.results.forEach((r, i) => r.expansions === data.expansions[id * 3 + i] || fail(`expanzie kola ${id}, ${r.algorithm}`));
  MODES.forEach((mode, pick) => {
    const { tier } = classify(round.results, pick);
    if (data.tierCodes[tier] !== data.modes[mode].tiers[id]) fail(`úroveň kola ${id} v režime ${mode}`);
  });
}

for (const mode of MODES) {
  const rtp = model.rtp(mode);
  const [lo, hi] = data.rtpRange;
  console.log(`${mode.padEnd(5)} RTP ${(rtp * 100).toFixed(4)} %  (math-sdk: ${(data.modes[mode].stats.rtp * 100).toFixed(4)} %)`);
  if (!(rtp >= lo && rtp <= hi)) fail(`RTP ${mode} mimo pásma`);
}

// Skill režimy: frekvencie víťazstiev v náhodných kolách (podklad pre bonusy bodov) a úpravy stien
{
  const N = 20000;
  const wins = [0, 0, 0];
  for (let k = 0; k < N; k++) {
    const r = playRound(10_000_000 + k);
    if (r.winner >= 0) wins[r.winner] += 1;
  }
  const freq = wins.map((w) => w / N);
  console.log(`skill  víťazstvá BFS/DFS/A* ${freq.map((f) => (f * 100).toFixed(1)).join(' / ')} %  (NATURAL_WIN ${NATURAL_WIN.join(' / ')})`);
  freq.forEach((f, i) => Math.abs(f - NATURAL_WIN[i]) < 0.02 || fail(`NATURAL_WIN[${i}] sa líši od simulácie`));

  const maze = playRound(7).mazes[0];
  const before = maze.walls.slice();
  toggleWall(maze, { u: 12, dir: 'E' });
  toggleWall(maze, { u: 12, dir: 'E' });
  maze.walls.every((w, i) => w === before[i]) || fail('toggleWall nie je involúcia');
  isSolvable(maze) || fail('pôvodné bludisko musí byť priechodné');
  new Set([0, 1, 11, 12].flatMap((u) => ['E', 'S'].map((dir) => edgeKey({ u, dir })))).size === 8 || fail('kľúče hrán sa opakujú');
}

if (failures) {
  console.error(`\n${failures} nezhôd`);
  process.exit(1);
}
console.log(`\n✓ ${walls.length} bludísk bit po bite, ${data.rounds} kôl × 3 algoritmy a 3 režimy sa zhodujú s math-sdk`);
