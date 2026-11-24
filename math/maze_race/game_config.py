"""Maze Race (bludisko) - math-sdk game configuration.

Three bet modes = the algorithm the player backs. Every mode costs 1x the bet.
All modes share the same simulated rounds (the round depends only on the book id),
only the payout differs, so the web client can rebuild any round from its id.
"""

from src.config.config import Config
from src.config.distributions import Distribution
from src.config.config import BetMode

from maze_engine import PAYTABLE

TARGET_RTP = 0.96


class GameConfig(Config):
    def __init__(self):
        super().__init__()
        self.game_id = "maze_race"
        self.provider_number = 0
        self.working_name = "Maze Race - bludisko"
        self.wincap = max(max(p.values()) for p in PAYTABLE.values())
        self.win_type = "other"
        self.rtp = TARGET_RTP
        self.construct_paths()

        # Not a reel game: no board, symbols or free spins.
        self.num_reels = 0
        self.num_rows = [0] * self.num_reels
        self.paytable = {}
        self.include_padding = False
        self.special_symbols = {"wild": [], "scatter": [], "multiplier": []}
        self.freespin_triggers = {self.basegame_type: {}, self.freegame_type: {}}
        self.anticipation_triggers = {self.basegame_type: 0, self.freegame_type: 0}

        self.bet_modes = []
        for mode in ("bfs", "dfs", "astar"):
            self.bet_modes.append(
                BetMode(
                    name=mode,
                    cost=1.0,
                    rtp=self.rtp,
                    max_win=max(PAYTABLE[mode].values()),
                    auto_close_disabled=False,
                    is_feature=False,
                    is_buybonus=False,
                    distributions=[
                        # One natural distribution: no forced outcomes, the optimizer only re-weights.
                        Distribution(
                            criteria="basegame",
                            quota=1.0,
                            conditions={
                                "reel_weights": {},
                                "force_wincap": False,
                                "force_freegame": False,
                            },
                        ),
                    ],
                )
            )
