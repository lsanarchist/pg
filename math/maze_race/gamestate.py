"""One simulated Maze Race round = one book."""

from game_override import GameStateOverride
from maze_engine import ALGORITHMS, MODE_TO_ALGO, PAYTABLE, SIZE, classify, play_round, walls_to_hex


class GameState(GameStateOverride):
    def run_spin(self, sim, simulation_seed=None):
        self.reset_seed(sim)
        self.repeat = True
        while self.repeat:
            self.reset_book()
            rnd = play_round(sim)
            pick = MODE_TO_ALGO[self.betmode]
            tier, margin = classify(rnd["results"], pick)
            payout = PAYTABLE[self.betmode].get(tier, 0.0)

            self.book.add_event(
                {
                    "index": len(self.book.events),
                    "type": "reveal",
                    "size": SIZE,
                    "reels": [
                        {"algorithm": ALGORITHMS[i], "seed": rnd["seeds"][i], "walls": walls_to_hex(rnd["mazes"][i])}
                        for i in range(3)
                    ],
                }
            )
            self.book.add_event(
                {
                    "index": len(self.book.events),
                    "type": "race",
                    "expansions": [r["expansions"] for r in rnd["results"]],
                    "pathLengths": [r["path_length"] for r in rnd["results"]],
                    "winner": ALGORITHMS[rnd["winner"]] if rnd["winner"] >= 0 else None,
                }
            )
            self.book.add_event(
                {
                    "index": len(self.book.events),
                    "type": "winInfo",
                    "pick": ALGORITHMS[pick],
                    "tier": tier,
                    "margin": int(round(margin * 100)),
                    "totalWin": int(round(payout * 100)),
                }
            )
            if tier != "lose":
                self.record({"tier": tier, "pick": ALGORITHMS[pick]})

            self.win_manager.update_spinwin(payout)
            self.win_manager.update_gametype_wins(self.gametype)
            self.evaluate_finalwin()
            self.check_repeat()

        self.imprint_wins()

    def run_freespin(self):
        pass
