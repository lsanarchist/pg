/**
 * Spoločné jadro skill režimov (Prognóza, Architekt): náhodné preteky mimo kníh math-sdk,
 * bodovanie, úpravy stien a priebežné štatistiky hráča v localStorage.
 *
 * Skill režimy nemajú stávku ani RTP – mince sa v nich iba zarábajú (body / 10).
 */
import { ALGORITHMS, SIZE, classify, neighbors, playRound, solve } from './maze.js';

/** Body za úroveň víťazstva (rovnaké úrovne ako výplatná tabuľka slotu). */
export const TIER_POINTS = { perfect: 500, domination: 350, clear: 200, photo: 120, tie: 40, lose: 0 };

/**
 * Ako často jednotlivé algoritmy vyhrávajú náhodné kolo (simulácia 20 000 kôl, `npm run verify`).
 * Bonus k bodom je približne opačný pomer: odvážny a správny tip na BFS má väčšiu cenu ako tip na A*.
 */
export const NATURAL_WIN = [0.18, 0.33, 0.47];
export const ALGO_BONUS = [2.5, 1.5, 1];

/** Kolo mimo publikovaných kníh – v skill režimoch nejde o peniaze, takže nemusí byť z lookup tabuľky. */
export function randomRace() {
  const id = 10_000_000 + Math.floor(Math.random() * 1e9);
  return playRound(id);
}

/** Preteky nad danými (napr. upravenými) bludiskami. */
export function raceFromMazes(mazes) {
  const results = mazes.map((m, i) => solve(m, ALGORITHMS[i]));
  const steps = results.map((r) => r.expansions);
  const best = Math.min(...steps);
  const winners = steps.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
  return { mazes, results, winners, winner: winners.length === 1 ? winners[0] : -1, finishTick: best };
}

export function judge(results, pick) {
  if (pick < 0) return { tier: 'lose', margin: 0 };
  return classify(results, pick);
}

export const cloneMaze = (m) => ({ ...m, walls: m.walls.slice() });

// ------------------------------------------------------------------ hrany bludiska
/**
 * Hrana medzi dvoma susednými bunkami: { u, dir } kde dir 'E' (u ↔ u+1) alebo 'S' (u ↔ u+N).
 * Kľúč hrany je u*2 (+1 pre 'S') – tak má každá vnútorná hrana práve jeden kľúč.
 */
export const edgeKey = (e) => e.u * 2 + (e.dir === 'S' ? 1 : 0);

export function edgeCells(e, n = SIZE) {
  return e.dir === 'E' ? { u: e.u, v: e.u + 1, bit: 2, opp: 8 } : { u: e.u, v: e.u + n, bit: 4, opp: 1 };
}

export const hasWall = (maze, e) => Boolean(maze.walls[e.u] & edgeCells(e, maze.size).bit);

export function toggleWall(maze, e) {
  const { u, v, bit, opp } = edgeCells(e, maze.size);
  maze.walls[u] ^= bit;
  maze.walls[v] ^= opp;
}

/** Je cieľ dosiahnuteľný zo štartu? (BFS nad grafom bludiska) */
export function isSolvable(maze) {
  const seen = new Uint8Array(maze.size * maze.size);
  const queue = [maze.start];
  seen[maze.start] = 1;
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head];
    if (u === maze.goal) return true;
    for (const v of neighbors(maze, u)) {
      if (!seen[v]) {
        seen[v] = 1;
        queue.push(v);
      }
    }
  }
  return false;
}

// ------------------------------------------------------------------ štatistiky
const fresh = () => ({ version: 1, total: 0, rounds: 0, hits: 0, picks: [0, 0, 0], streak: 0, bestStreak: 0, bestRound: 0, history: [] });

export class SkillLog {
  constructor(key, storage = globalThis.localStorage) {
    this.key = key;
    this.storage = storage;
    try {
      const s = JSON.parse(storage?.getItem(key) ?? 'null');
      const ok =
        s?.version === 1 &&
        ['total', 'rounds', 'hits', 'streak', 'bestStreak', 'bestRound'].every((k) => Number.isSafeInteger(s[k]) && s[k] >= 0) &&
        Array.isArray(s.history) &&
        Array.isArray(s.picks) &&
        s.picks.length === 3;
      this.state = ok ? s : fresh();
    } catch {
      this.state = fresh();
    }
  }

  record({ pick, tier, points, ...extra }) {
    const s = this.state;
    const hit = tier !== 'lose';
    s.rounds += 1;
    s.total += points;
    if (pick >= 0) s.picks[pick] += 1;
    if (hit) s.hits += 1;
    s.streak = hit ? s.streak + 1 : 0;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    s.bestRound = Math.max(s.bestRound, points);
    s.history = [{ n: s.rounds, pick, tier, points, ...extra }, ...s.history].slice(0, 12);
    try {
      this.storage?.setItem(this.key, JSON.stringify(s));
    } catch {
      /* súkromný režim – bez uloženia */
    }
  }

  get accuracy() {
    return this.state.rounds ? this.state.hits / this.state.rounds : 0;
  }
}
