"""Maze Race - generate books, optimise weights to the target RTP and print statistics.

Run from the math-sdk root:  python games/maze_race/run.py   (see math/scripts/build_math.sh)
"""

import sys

from gamestate import GameState
from game_config import GameConfig
from game_optimization import OptimizationSetup
from optimization_program.run_script import OptimizationExecution
from utils.game_analytics.retrieve_game_information import GameInformation
from utils.game_analytics.print_all_results import PrintJSON
from utils.rgs_verification import execute_all_tests
from src.state.run_sims import create_books
from src.write_data.write_configs import generate_configs

if __name__ == "__main__":
    num_threads = 4
    rust_threads = 8
    batching_size = 5000
    compression = True
    profiling = False

    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    num_sims = int(args[0]) if args else 20_000
    num_sim_args = {"bfs": num_sims, "dfs": num_sims, "astar": num_sims}

    run_conditions = {
        "run_sims": "--skip-sims" not in sys.argv,
        "run_optimization": True,
        "run_analysis": True,
        "run_format_checks": True,
    }
    target_modes = list(num_sim_args.keys())

    config = GameConfig()
    gamestate = GameState(config)

    if run_conditions["run_sims"]:
        create_books(gamestate, config, num_sim_args, batching_size, num_threads, compression, profiling)

    if run_conditions["run_optimization"] or run_conditions["run_analysis"]:
        OptimizationSetup(config)  # needs the simulated lookup tables

    generate_configs(gamestate)

    if run_conditions["run_optimization"]:
        OptimizationExecution().run_all_modes(config, target_modes, rust_threads)
        generate_configs(gamestate)

    if run_conditions["run_analysis"]:
        # math-sdk statistics_summary.json. The XLSX PAR sheet of the SDK assumes reel symbols,
        # so for this symbol-less game the full PAR table comes from math/scripts/export_web.py.
        PrintJSON(GameInformation(gamestate, custom_keys=[{"tier": "perfect"}]))

    if run_conditions["run_format_checks"]:
        execute_all_tests(config)
