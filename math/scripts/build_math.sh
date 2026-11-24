#!/usr/bin/env bash
# Celý matematický pipeline Maze Race:
#   1. stiahne math-sdk (pevný commit), vytvorí Python venv a zostaví Rust optimalizátor,
#   2. pripojí hru math/maze_race do math-sdk/games,
#   3. simuluje knihy, optimalizuje váhy na RTP 96 %, vypíše štatistiky a RGS kontroly,
#   4. všetko overí a exportuje pre web (public/math/) a do math/output/.
# Použitie: math/scripts/build_math.sh [počet simulácií na režim, predvolene 20000]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SDK="${MATH_SDK_DIR:-$ROOT/math/.sdk}"
COMMIT="141b4e89065ac4400769709a919259a923430c4d"
SIMS="${1:-20000}"

if [ ! -d "$SDK/.git" ]; then
  git clone https://github.com/engineio/math-sdk "$SDK"
fi
git -C "$SDK" fetch --quiet origin "$COMMIT" || true
git -C "$SDK" checkout --quiet "$COMMIT"

if [ ! -x "$SDK/env/bin/python" ]; then
  python3 -m venv "$SDK/env"
  "$SDK/env/bin/pip" install --quiet --upgrade pip
  # requirements.txt v SDK pripína staršie verzie bez kolies pre nový Python – inštalujeme aktuálne
  "$SDK/env/bin/pip" install --quiet numpy zstandard toml matplotlib xlsxwriter boto3 python-dotenv pytest
  "$SDK/env/bin/pip" install --quiet -e "$SDK" --no-deps
fi
(cd "$SDK/optimization_program" && cargo build --release --quiet)

ln -sfn "$ROOT/math/maze_race" "$SDK/games/maze_race"
(cd "$SDK" && env/bin/python games/maze_race/run.py "$SIMS")
"$SDK/env/bin/python" "$ROOT/math/scripts/export_web.py" "$SDK"
(cd "$ROOT" && node scripts/verify.mjs)
