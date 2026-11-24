"""Optimizer (Rust "PigFarm") setup for Maze Race.

Every paying tier gets its own fixed-payout fence. Its hit-rate is the natural frequency measured
from the simulated (unweighted) lookup table, multiplied by one common factor

    lambda = TARGET_RTP / natural RTP          (about 0.98 - 1.00)

so the relative odds of the tiers stay exactly natural and only the overall win frequency is
nudged until the mode returns TARGET_RTP. The "0" fence (backed algorithm loses) takes the rest.
The optimizer then builds the weighted lookup table that the RGS / web client samples from.

Fence order matters (books go to the first fence that matches their payout).
"basegame" is the tie (dead heat) refund; the name must match the distribution criteria.
"""

import csv
import math
import os

from optimization_program.optimization_config import (
    ConstructConditions,
    ConstructParameters,
    ConstructScaling,
    verify_optimization_input,
)
from maze_engine import PAYTABLE

FENCES = (("perfect", "perfect"), ("domination", "domination"), ("clear", "clear"), ("photo", "photo"),
          ("basegame", "tie"))


def natural_rates(game_config, mode):
    """Natural probability of every tier (unweighted simulated books)."""
    path = os.path.join(game_config.library_path, "lookup_tables", f"lookUpTable_{mode}.csv")
    by_cents = {int(round(pay * 100)): tier for tier, pay in PAYTABLE[mode].items()}
    counts = {tier: 0 for tier in PAYTABLE[mode]}
    total = 0
    with open(path, newline="", encoding="utf-8") as f:
        for _id, weight, payout in csv.reader(f):
            w, p = int(weight), int(payout)
            total += w
            if p:
                counts[by_cents[p]] += w
    return {tier: c / total for tier, c in counts.items()}


def exact_pair(payout, rtp):
    """(rtp, hr) with hr * rtp == payout in f64 (the Rust optimizer recomputes avg_win = hr * rtp).

    rtp may move by a few ulps; that never changes its 5-decimal value used in the RTP sum check.
    """
    r = rtp
    for _ in range(512):
        hr = payout / r
        for cand in (hr, math.nextafter(hr, math.inf), math.nextafter(hr, -math.inf)):
            if cand * r == payout:
                return r, cand
        r = math.nextafter(r, math.inf)
    raise ValueError(f"cannot represent fence payout {payout} exactly")


def tier_conditions(mode, target, rates):
    """Return {fence: (payout, rtp, hr)} with the rtp values summing exactly to target (5 dp)."""
    pay = PAYTABLE[mode]
    natural_rtp = sum(pay[t] * p for t, p in rates.items())
    lam = target / natural_rtp
    rtps = {fence: round(pay[tier] * rates[tier] * lam, 5) for fence, tier in FENCES}
    # put the 5-dp rounding residue into the biggest fence so the sum is exactly the target
    biggest = max(rtps, key=rtps.get)
    rtps[biggest] = round(target - sum(v for k, v in rtps.items() if k != biggest), 5)
    out = {}
    for fence, tier in FENCES:
        rtp, hr = exact_pair(pay[tier], rtps[fence])
        out[fence] = (pay[tier], rtp, hr)
    assert sum(1 / hr for _, _, hr in out.values()) < 1
    return out, lam, natural_rtp


class OptimizationSetup:
    def __init__(self, game_config):
        self.game_config = game_config
        target = game_config.rtp
        game_config.opt_params = {}
        game_config.opt_summary = {}
        for bm in game_config.bet_modes:
            mode = bm.get_name()
            rates = natural_rates(game_config, mode)
            fences, lam, natural_rtp = tier_conditions(mode, target, rates)
            game_config.opt_summary[mode] = {"lambda": lam, "natural_rtp": natural_rtp, "natural": rates}
            conditions = {}
            for name, (payout, rtp, hr) in fences.items():
                if name == "basegame":
                    conditions["0"] = ConstructConditions(rtp=0, av_win=0, search_conditions=0).return_dict()
                conditions[name] = ConstructConditions(
                    rtp=rtp, av_win=payout, hr=hr, search_conditions=payout
                ).return_dict()
            game_config.opt_params[mode] = {
                "conditions": conditions,
                "scaling": ConstructScaling([]).return_dict(),
                "parameters": ConstructParameters(
                    num_show=500,
                    num_per_fence=500,
                    min_m2m=0.1,
                    max_m2m=50,
                    pmb_rtp=1.0,
                    sim_trials=500,
                    test_spins=[50, 100, 200],
                    test_weights=[0.3, 0.4, 0.3],
                    score_type="rtp",
                ).return_dict(),
            }
        verify_optimization_input(game_config, game_config.opt_params)
