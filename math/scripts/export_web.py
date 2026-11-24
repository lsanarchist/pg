"""Verify the math-sdk output of Maze Race and export it for the web client.

    python math/scripts/export_web.py <math-sdk root>

1. Re-plays every book with maze_engine.py and checks walls, expansions, tier and payout.
2. Computes the exact RTP of every mode from the optimised lookup table (fractions, no floats).
3. Writes public/math/maze_race.json (data for the browser), math/output/ (RGS publish files,
   configs, SDK statistics) and math/output/PAR.md (human readable PAR sheet).
"""

import csv
import io
import json
import math
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

import zstandard

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "math" / "maze_race"))
from maze_engine import (  # noqa: E402
    ALGORITHMS, CLEAR_MARGIN, DOMINATION_MARGIN, GAME_SALT, MODE_TO_ALGO, PAYTABLE, SIZE, TIERS,
    classify, play_round, walls_to_hex,
)

RTP_MIN, RTP_MAX = Fraction(94, 100), Fraction(98, 100)
TIER_CODE = {"lose": "L", "tie": "T", "photo": "P", "clear": "C", "domination": "D", "perfect": "X"}
TIER_NAMES = {
    "lose": "Prehra", "tie": "Mŕtvy dostih (vrátenie)", "photo": "Fotofiniš", "clear": "Jasná výhra",
    "domination": "Dominancia", "perfect": "Perfektný beh",
}


def read_books(path):
    with open(path, "rb") as fh:
        reader = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(fh), encoding="utf-8")
        for line in reader:
            if line.strip():
                yield json.loads(line)


def read_lut(path):
    with open(path, newline="", encoding="utf-8") as fh:
        return [(int(i), int(w), int(p)) for i, w, p in csv.reader(fh)]


def sdk_commit(sdk_root):
    try:
        return subprocess.check_output(["git", "-C", str(sdk_root), "rev-parse", "HEAD"], text=True).strip()
    except Exception:  # noqa: BLE001
        return "unknown"


def main(sdk_root):
    sdk_root = Path(sdk_root).resolve()
    library = sdk_root / "games" / "maze_race" / "library"
    publish = library / "publish_files"
    index = json.loads((publish / "index.json").read_text())
    modes = [m["name"] for m in index["modes"]]
    assert modes == list(MODE_TO_ALGO), modes

    # ---- 1. replay every book ------------------------------------------------------------------
    rounds = None
    expansions, path_lengths, tiers, walls_sample = [], [], {m: [] for m in modes}, []
    for mode in modes:
        pick = MODE_TO_ALGO[mode]
        for n, book in enumerate(read_books(publish / f"books_{mode}.jsonl.zst")):
            assert book["id"] == n, f"{mode}: unexpected book id {book['id']}"
            ev = {e["type"]: e for e in book["events"]}
            if mode == modes[0]:
                rnd = play_round(n)
                for i, reel in enumerate(ev["reveal"]["reels"]):
                    assert reel["seed"] == rnd["seeds"][i] and reel["walls"] == walls_to_hex(rnd["mazes"][i]), n
                expansions.append([r["expansions"] for r in rnd["results"]])
                if n < 500:
                    walls_sample.append([reel["walls"] for reel in ev["reveal"]["reels"]])
                path_lengths.append([r["path_length"] for r in rnd["results"]])
                results = rnd["results"]
            else:
                results = [{"expansions": e, "path_length": p} for e, p in zip(expansions[n], path_lengths[n])]
            assert ev["race"]["expansions"] == expansions[n], (mode, n)
            tier, _ = classify(results, pick)
            assert ev["winInfo"]["tier"] == tier, (mode, n)
            cents = int(round(PAYTABLE[mode].get(tier, 0) * 100))
            assert book["payoutMultiplier"] == cents == ev["finalWin"]["amount"], (mode, n)
            tiers[mode].append(tier)
        rounds = rounds or len(tiers[mode])
        assert len(tiers[mode]) == rounds
    print(f"replayed {rounds} rounds x {len(modes)} modes: walls, searches, tiers and payouts match")

    # ---- 2. exact RTP and PAR data -------------------------------------------------------------
    export_modes, par = {}, {}
    for spec in index["modes"]:
        mode = spec["name"]
        lut = read_lut(publish / spec["weights"])
        assert [r[0] for r in lut] == list(range(rounds)), f"{mode}: LUT ids"
        weight_by_tier, total_w, ret, ret_sq = {}, 0, Fraction(0), Fraction(0)
        tier_w = {t: 0 for t in TIERS}
        for (book_id, w, cents), tier in zip(lut, tiers[mode]):
            assert cents == int(round(PAYTABLE[mode].get(tier, 0) * 100)), (mode, book_id)
            if weight_by_tier.setdefault(tier, w) != w:
                raise SystemExit(f"{mode}: weights are not constant per tier; export full weight arrays instead")
            total_w += w
            tier_w[tier] += w
            ret += Fraction(w * cents, 100)
            ret_sq += Fraction(w * cents * cents, 10000)
        cost = Fraction(spec["cost"]).limit_denominator()
        rtp = ret / total_w / cost
        mean = ret / total_w
        variance = ret_sq / total_w - mean * mean
        natural = {t: Fraction(tiers[mode].count(t), rounds) for t in TIERS}
        natural_rtp = sum(natural[t] * Fraction(PAYTABLE[mode].get(t, 0)).limit_denominator() for t in TIERS)
        assert RTP_MIN <= rtp <= RTP_MAX, f"{mode}: RTP {float(rtp):.6%} out of range"
        prob = {t: Fraction(tier_w[t], total_w) for t in TIERS}
        par[mode] = {
            "rtp": rtp, "natural_rtp": natural_rtp, "prob": prob, "natural": natural,
            "sd": math.sqrt(variance), "hit": 1 - prob["lose"], "win": 1 - prob["lose"] - prob["tie"],
        }
        export_modes[mode] = {
            "algorithm": ALGORITHMS[MODE_TO_ALGO[mode]],
            "cost": spec["cost"],
            "paytable": PAYTABLE[mode],
            "weightByTier": {t: str(w) for t, w in weight_by_tier.items()},
            "tiers": "".join(TIER_CODE[t] for t in tiers[mode]),
            "stats": {
                "rtp": float(rtp),
                "naturalRtp": float(natural_rtp),
                "hitRate": float(par[mode]["hit"]),
                "winRate": float(par[mode]["win"]),
                "stdDev": par[mode]["sd"],
                "maxWin": max(PAYTABLE[mode].values()),
                "tierProbability": {t: float(p) for t, p in prob.items()},
                "naturalTierProbability": {t: float(p) for t, p in natural.items()},
            },
        }
        print(f"{mode:>5}: RTP {float(rtp):.6%} (unweighted simulation {float(natural_rtp):.4%}), "
              f"hit rate {float(par[mode]['hit']):.2%}, sd {par[mode]['sd']:.3f}")

    # ---- 3. write files ------------------------------------------------------------------------
    commit = sdk_commit(sdk_root)
    web = {
        "game": "maze_race",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sdk": {"repo": "https://github.com/engineio/math-sdk", "commit": commit},
        "size": SIZE,
        "salt": GAME_SALT,
        "rounds": rounds,
        "targetRtp": target_rtp(library),
        "rtpRange": [float(RTP_MIN), float(RTP_MAX)],
        "margins": {"clear": CLEAR_MARGIN, "domination": DOMINATION_MARGIN},
        "algorithms": list(ALGORITHMS),
        "tierCodes": TIER_CODE,
        "expansions": [e for row in expansions for e in row],
        "modes": export_modes,
    }
    out_web = ROOT / "public" / "math" / "maze_race.json"
    out_web.parent.mkdir(parents=True, exist_ok=True)
    out_web.write_text(json.dumps(web, separators=(",", ":")))
    print("wrote", out_web.relative_to(ROOT), f"({out_web.stat().st_size // 1024} kB)")

    out = ROOT / "math" / "output"
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(publish, out / "publish_files")
    (out / "configs").mkdir(parents=True)
    for name in ("config.json", "math_config.json"):
        shutil.copy(library / "configs" / name, out / "configs" / name)
    if (library / "statistics_summary.json").exists():
        shutil.copy(library / "statistics_summary.json", out / "statistics_summary.json")
    (out / "walls_sample.json").write_text(json.dumps(walls_sample))
    (out / "PAR.md").write_text(par_markdown(par, rounds, commit), encoding="utf-8")
    print("wrote", (out / "PAR.md").relative_to(ROOT))


def target_rtp(library):
    """config.json stores the RTP in percent for the RGS (96.0); the web client wants a fraction."""
    rtp = json.loads((library / "configs" / "config.json").read_text())["rtp"]
    return rtp / 100 if rtp > 1 else rtp


def pct(x, digits=2):
    return f"{float(x) * 100:.{digits}f} %"


def par_markdown(par, rounds, commit):
    lines = [
        "# Maze Race – PAR sheet",
        "",
        f"Vygenerované nástrojom [math-sdk](https://github.com/engineio/math-sdk) (commit `{commit[:10]}`), "
        f"{rounds} simulovaných kôl na režim. RTP je vypočítané presne (zlomkami) z optimalizovanej "
        "lookup tabuľky `publish_files/lookUpTable_<mode>_0.csv`.",
        "",
        "| Režim | Algoritmus | RTP | RTP bez váh (simulácia) | Hit rate | Výhra > vklad | Smer. odchýlka | Max. výhra |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for mode, p in par.items():
        lines.append(
            f"| `{mode}` | {ALGORITHMS[MODE_TO_ALGO[mode]]} | **{pct(p['rtp'], 4)}** | {pct(p['natural_rtp'])} | "
            f"{pct(p['hit'])} | {pct(p['win'])} | {p['sd']:.3f} | {max(PAYTABLE[mode].values()):g}× |"
        )
    lines += ["", "## Výplatná tabuľka a pravdepodobnosti", ""]
    for mode, p in par.items():
        lines += [
            f"### {ALGORITHMS[MODE_TO_ALGO[mode]]} (`{mode}`)",
            "",
            "| Výsledok | Výplata | Pravdepodobnosť (váhy) | Prirodzená početnosť | Príspevok k RTP |",
            "|---|---|---|---|---|",
        ]
        for t in reversed(TIERS):
            pay = PAYTABLE[mode].get(t, 0)
            lines.append(
                f"| {TIER_NAMES[t]} | {pay:g}× | {pct(p['prob'][t], 3)} | {pct(p['natural'][t], 3)} | "
                f"{pct(p['prob'][t] * Fraction(pay).limit_denominator(), 3)} |"
            )
        lines.append("")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
