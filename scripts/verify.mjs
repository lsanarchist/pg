// Overí, že JS engine (src/core/maze.js) je bit-identický s Python enginom math-sdk hry:
//  - steny prvých 500 kôl sa zhodujú s knihami (math/output/walls_sample.json),
//  - počty expanzií všetkých kôl a úrovne výhier všetkých režimov sa zhodujú s exportom,
//  - RTP každého režimu prepočítané z lookup váh je v pásme 94–98 %.
import { readFileSync } from 'node:fs';
import { MODES, classify, playRound, wallsToHex } from '../src/core/maze.js';
import { MathModel } from '../src/core/rgs.js';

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

if (failures) {
  console.error(`\n${failures} nezhôd`);
  process.exit(1);
}
console.log(`\n✓ ${walls.length} bludísk bit po bite, ${data.rounds} kôl × 3 algoritmy a 3 režimy sa zhodujú s math-sdk`);
