"""Maze Race - deterministic maze engine shared by the math model and the web client.

The JavaScript twin lives in src/core/maze.js. Both files must stay bit-identical:
`npm run verify` regenerates every published round in Node and compares it with the books.

Wall bits per cell: N=1, E=2, S=4, W=8 (a set bit means the wall is present).
"""

import heapq
from collections import deque

SIZE = 11
ALGORITHMS = ("BFS", "DFS", "A*")
MODE_TO_ALGO = {"bfs": 0, "dfs": 1, "astar": 2}
GAME_SALT = 0x4D415A45  # "MAZE"
M32 = 0xFFFFFFFF

# (dx, dy, wall bit, opposite bit) in fixed order N, E, S, W
DIRS = ((0, -1, 1, 4), (1, 0, 2, 8), (0, 1, 4, 1), (-1, 0, 8, 2))


def _imul(a: int, b: int) -> int:
    return (a * b) & M32


class Mulberry32:
    """Small 32-bit PRNG; identical sequence to the JS version (floats are exact dyadic numbers)."""

    def __init__(self, seed: int):
        self.state = seed & M32

    def next_u32(self) -> int:
        self.state = (self.state + 0x6D2B79F5) & M32
        t = self.state
        t = _imul(t ^ (t >> 15), t | 1)
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & M32
        return (t ^ (t >> 14)) & M32

    def random(self) -> float:
        return self.next_u32() / 4294967296

    def below(self, n: int) -> int:
        return int(self.random() * n)


def round_seeds(sim_id: int) -> list:
    """Three maze seeds (one per reel/algorithm) derived only from the book id."""
    rng = Mulberry32((GAME_SALT + sim_id) & M32)
    return [rng.next_u32() for _ in range(3)]


def generate_maze(seed: int, size: int = SIZE) -> list:
    """Recursive backtracker (perfect maze) followed by a few extra openings (loops)."""
    rng = Mulberry32(seed)
    cells = size * size
    walls = [15] * cells
    seen = [False] * cells
    stack = [0]
    seen[0] = True
    while stack:
        u = stack[-1]
        x, y = u % size, u // size
        options = [
            d for d in DIRS
            if 0 <= x + d[0] < size and 0 <= y + d[1] < size and not seen[(y + d[1]) * size + x + d[0]]
        ]
        if not options:
            stack.pop()
            continue
        dx, dy, bit, opp = options[rng.below(len(options))]
        v = (y + dy) * size + x + dx
        walls[u] &= ~bit
        walls[v] &= ~opp
        seen[v] = True
        stack.append(v)

    loops = int(size * size * (0.02 + rng.random() * 0.07))
    for _ in range(loops):
        u = rng.below(cells)
        x, y = u % size, u // size
        options = [d for d in DIRS if 0 <= x + d[0] < size and 0 <= y + d[1] < size]
        dx, dy, bit, opp = options[rng.below(len(options))]
        v = (y + dy) * size + x + dx
        walls[u] &= ~bit
        walls[v] &= ~opp
    return walls


def walls_to_hex(walls: list) -> str:
    return "".join("0123456789abcdef"[w] for w in walls)


def neighbors(walls: list, u: int, size: int = SIZE) -> list:
    x, y = u % size, u // size
    out = []
    for dx, dy, bit, _ in DIRS:
        if not walls[u] & bit and 0 <= x + dx < size and 0 <= y + dy < size:
            out.append((y + dy) * size + x + dx)
    return out


def solve(walls: list, algorithm: str, size: int = SIZE) -> dict:
    """Run a real search. One expansion (node taken from the open list) = one tick of the race."""
    start, goal = 0, size * size - 1
    gx, gy = goal % size, goal // size

    def h(u):
        return abs(u % size - gx) + abs(u // size - gy)

    parent = [-1] * (size * size)
    closed = [False] * (size * size)
    seen = [False] * (size * size)
    order = []
    seen[start] = True

    if algorithm == "A*":
        g = [10**9] * (size * size)
        g[start] = 0
        serial = 0
        heap = [(h(start), h(start), serial, start)]
        while heap:
            _, _, _, u = heapq.heappop(heap)
            if closed[u]:
                continue
            closed[u] = True
            order.append(u)
            if u == goal:
                break
            for v in neighbors(walls, u, size):
                if closed[v]:
                    continue
                cost = g[u] + 1
                if cost < g[v]:
                    g[v] = cost
                    parent[v] = u
                    serial += 1
                    heapq.heappush(heap, (cost + h(v), h(v), serial, v))
    else:
        frontier = deque([start])
        while frontier:
            u = frontier.popleft() if algorithm == "BFS" else frontier.pop()
            if closed[u]:
                continue
            closed[u] = True
            order.append(u)
            if u == goal:
                break
            ns = neighbors(walls, u, size)
            if algorithm == "DFS":
                ns.reverse()  # stack: the first direction in DIRS is popped first
            for v in ns:
                if not seen[v]:
                    seen[v] = True
                    parent[v] = u
                    frontier.append(v)

    path = []
    v = goal
    while v != -1:
        path.append(v)
        v = parent[v]
    path.reverse()
    return {"algorithm": algorithm, "expansions": len(order), "path_length": len(path), "order": order}


# ---------------------------------------------------------------- paytable
TIERS = ("lose", "tie", "photo", "clear", "domination", "perfect")

# Payout multipliers (stake included). Rarer winners pay more.
PAYTABLE = {
    "bfs": {"tie": 1.0, "photo": 3.9, "clear": 6.0, "domination": 10.0, "perfect": 40.0},
    "dfs": {"tie": 1.0, "photo": 2.2, "clear": 2.9, "domination": 4.0, "perfect": 5.0},
    "astar": {"tie": 1.0, "photo": 1.5, "clear": 1.9, "domination": 2.5, "perfect": 4.0},
}
CLEAR_MARGIN = 1.4
DOMINATION_MARGIN = 2.0


def classify(results: list, pick: int) -> tuple:
    """Return (tier, margin) for the picked algorithm. margin = runner-up expansions / winner expansions."""
    steps = [r["expansions"] for r in results]
    best = min(steps)
    if steps[pick] != best:
        return "lose", 0.0
    if steps.count(best) > 1:
        return "tie", 1.0
    runner_up = min(s for i, s in enumerate(steps) if i != pick)
    margin = runner_up / best
    if results[pick]["expansions"] == results[pick]["path_length"]:
        return "perfect", margin
    if margin >= DOMINATION_MARGIN:
        return "domination", margin
    if margin >= CLEAR_MARGIN:
        return "clear", margin
    return "photo", margin


def play_round(sim_id: int) -> dict:
    seeds = round_seeds(sim_id)
    mazes = [generate_maze(s) for s in seeds]
    results = [solve(mazes[i], ALGORITHMS[i]) for i in range(3)]
    steps = [r["expansions"] for r in results]
    best = min(steps)
    winner = steps.index(best) if steps.count(best) == 1 else -1
    return {"seeds": seeds, "mazes": mazes, "results": results, "winner": winner}
