/**
 * Maze Race – deterministický engine bludiska (JS dvojča math/maze_race/maze_engine.py).
 * Obe implementácie musia byť bit-identické; overuje to `npm run verify`.
 *
 * Bity stien bunky: N=1, E=2, S=4, W=8 (nastavený bit = stena existuje).
 */

export const SIZE = 11;
export const ALGORITHMS = ['BFS', 'DFS', 'A*'];
export const MODES = ['bfs', 'dfs', 'astar'];
export const GAME_SALT = 0x4d415a45; // "MAZE"
export const CLEAR_MARGIN = 1.4;
export const DOMINATION_MARGIN = 2.0;

// [dx, dy, bit steny, opačný bit] v pevnom poradí N, E, S, W
export const DIRS = [
  [0, -1, 1, 4],
  [1, 0, 2, 8],
  [0, 1, 4, 1],
  [-1, 0, 8, 2],
];

/** Mulberry32 – rovnaká postupnosť ako v Pythone. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  const nextU32 = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  const random = () => nextU32() / 4294967296;
  return { nextU32, random, below: (n) => Math.floor(random() * n) };
}

/** Tri seedy bludísk (jeden pre každý valec / algoritmus) odvodené iba z čísla knihy. */
export function roundSeeds(simId) {
  const rng = mulberry32((GAME_SALT + simId) >>> 0);
  return [rng.nextU32(), rng.nextU32(), rng.nextU32()];
}

/** Recursive backtracker (dokonalé bludisko) + niekoľko otvorov navyše (slučky). */
export function generateMaze(seed, size = SIZE) {
  const rng = mulberry32(seed);
  const cells = size * size;
  const walls = new Array(cells).fill(15);
  const seen = new Uint8Array(cells);
  const stack = [0];
  seen[0] = 1;
  const inside = (x, y) => x >= 0 && x < size && y >= 0 && y < size;
  while (stack.length) {
    const u = stack[stack.length - 1];
    const x = u % size;
    const y = Math.floor(u / size);
    const options = DIRS.filter(([dx, dy]) => inside(x + dx, y + dy) && !seen[(y + dy) * size + x + dx]);
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [dx, dy, bit, opp] = options[rng.below(options.length)];
    const v = (y + dy) * size + x + dx;
    walls[u] &= ~bit;
    walls[v] &= ~opp;
    seen[v] = 1;
    stack.push(v);
  }
  const loops = Math.floor(size * size * (0.02 + rng.random() * 0.07));
  for (let k = 0; k < loops; k++) {
    const u = rng.below(cells);
    const x = u % size;
    const y = Math.floor(u / size);
    const options = DIRS.filter(([dx, dy]) => inside(x + dx, y + dy));
    const [dx, dy, bit, opp] = options[rng.below(options.length)];
    const v = (y + dy) * size + x + dx;
    walls[u] &= ~bit;
    walls[v] &= ~opp;
  }
  return { size, seed: seed >>> 0, walls, start: 0, goal: cells - 1 };
}

export const wallsToHex = (walls) => walls.map((w) => w.toString(16)).join('');

export function neighbors(maze, u) {
  const n = maze.size;
  const x = u % n;
  const y = Math.floor(u / n);
  const out = [];
  for (const [dx, dy, bit] of DIRS) {
    if (!(maze.walls[u] & bit) && x + dx >= 0 && x + dx < n && y + dy >= 0 && y + dy < n) out.push((y + dy) * n + x + dx);
  }
  return out;
}

/** Binárna halda s rovnakým poradím ako Python heapq nad (f, h, serial). */
class MinHeap {
  constructor() {
    this.items = [];
  }
  static less(a, b) {
    return a.f < b.f || (a.f === b.f && (a.h < b.h || (a.h === b.h && a.serial < b.serial)));
  }
  get length() {
    return this.items.length;
  }
  push(item) {
    const s = this.items;
    s.push(item);
    let i = s.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!MinHeap.less(s[i], s[p])) break;
      [s[i], s[p]] = [s[p], s[i]];
      i = p;
    }
  }
  pop() {
    const s = this.items;
    const top = s[0];
    const last = s.pop();
    if (s.length) {
      s[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let b = i;
        if (l < s.length && MinHeap.less(s[l], s[b])) b = l;
        if (r < s.length && MinHeap.less(s[r], s[b])) b = r;
        if (b === i) break;
        [s[i], s[b]] = [s[b], s[i]];
        i = b;
      }
    }
    return top;
  }
}

/**
 * Skutočné prehľadávanie. Jedna expanzia (uzol vybraný z otvoreného zoznamu) = jeden takt pretekov.
 * Vracia poradie expanzií, objavené uzly v každom takte a nájdenú cestu.
 */
export function solve(maze, algorithm) {
  const n = maze.size;
  const count = n * n;
  const { start, goal } = maze;
  const gx = goal % n;
  const gy = Math.floor(goal / n);
  const h = (u) => Math.abs((u % n) - gx) + Math.abs(Math.floor(u / n) - gy);
  const parent = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const seen = new Uint8Array(count);
  const order = [];
  const discovered = [];
  seen[start] = 1;

  if (algorithm === 'A*') {
    const g = new Array(count).fill(1e9);
    g[start] = 0;
    let serial = 0;
    const heap = new MinHeap();
    heap.push({ f: h(start), h: h(start), serial, u: start });
    while (heap.length) {
      const { u } = heap.pop();
      if (closed[u]) continue;
      closed[u] = 1;
      order.push(u);
      const found = [];
      discovered.push(found);
      if (u === goal) break;
      for (const v of neighbors(maze, u)) {
        if (closed[v]) continue;
        const cost = g[u] + 1;
        if (cost < g[v]) {
          g[v] = cost;
          parent[v] = u;
          serial += 1;
          heap.push({ f: cost + h(v), h: h(v), serial, u: v });
          if (!seen[v]) {
            seen[v] = 1;
            found.push(v);
          }
        }
      }
    }
  } else {
    const frontier = [start];
    let head = 0;
    const bfs = algorithm === 'BFS';
    while (bfs ? head < frontier.length : frontier.length) {
      const u = bfs ? frontier[head++] : frontier.pop();
      if (closed[u]) continue;
      closed[u] = 1;
      order.push(u);
      const found = [];
      discovered.push(found);
      if (u === goal) break;
      const ns = neighbors(maze, u);
      if (!bfs) ns.reverse();
      for (const v of ns) {
        if (!seen[v]) {
          seen[v] = 1;
          parent[v] = u;
          frontier.push(v);
          found.push(v);
        }
      }
    }
  }

  const path = [];
  for (let v = goal; v !== -1; v = parent[v]) path.push(v);
  path.reverse();
  return { algorithm, expansions: order.length, pathLength: path.length, order, discovered, path };
}

/** Úroveň výhry pre vsadený algoritmus. margin = expanzie druhého / expanzie víťaza. */
export function classify(results, pick) {
  const steps = results.map((r) => r.expansions);
  const best = Math.min(...steps);
  if (steps[pick] !== best) return { tier: 'lose', margin: 0 };
  if (steps.filter((s) => s === best).length > 1) return { tier: 'tie', margin: 1 };
  const runnerUp = Math.min(...steps.filter((_, i) => i !== pick));
  const margin = runnerUp / best;
  if (results[pick].expansions === results[pick].pathLength) return { tier: 'perfect', margin };
  if (margin >= DOMINATION_MARGIN) return { tier: 'domination', margin };
  if (margin >= CLEAR_MARGIN) return { tier: 'clear', margin };
  return { tier: 'photo', margin };
}

/** Kompletné kolo podľa čísla knihy: tri bludiská a tri skutočné behy algoritmov. */
export function playRound(simId) {
  const seeds = roundSeeds(simId);
  const mazes = seeds.map((s) => generateMaze(s));
  const results = mazes.map((m, i) => solve(m, ALGORITHMS[i]));
  const steps = results.map((r) => r.expansions);
  const best = Math.min(...steps);
  const winners = steps.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
  return { id: simId, seeds, mazes, results, winners, winner: winners.length === 1 ? winners[0] : -1, finishTick: best };
}
