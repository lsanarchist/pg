# Maze Race – PAR sheet

Vygenerované nástrojom [math-sdk](https://github.com/engineio/math-sdk) (commit `141b4e8906`), 20000 simulovaných kôl na režim. RTP je vypočítané presne (zlomkami) z optimalizovanej lookup tabuľky `publish_files/lookUpTable_<mode>_0.csv`.

| Režim | Algoritmus | RTP | RTP bez váh (simulácia) | Hit rate | Výhra > vklad | Smer. odchýlka | Max. výhra |
|---|---|---|---|---|---|---|---|
| `bfs` | BFS | **96.0000 %** | 94.15 % | 19.14 % | 18.28 % | 2.487 | 40× |
| `dfs` | DFS | **96.0000 %** | 96.86 % | 33.63 % | 32.58 % | 1.467 | 5× |
| `astar` | A* | **96.0000 %** | 97.87 % | 47.90 % | 46.76 % | 1.128 | 4× |

## Výplatná tabuľka a pravdepodobnosti

### BFS (`bfs`)

| Výsledok | Výplata | Pravdepodobnosť (váhy) | Prirodzená početnosť | Príspevok k RTP |
|---|---|---|---|---|
| Perfektný beh | 40× | 0.133 % | 0.130 % | 5.302 % |
| Dominancia | 10× | 1.356 % | 1.330 % | 13.561 % |
| Jasná výhra | 6× | 5.134 % | 5.035 % | 30.803 % |
| Fotofiniš | 3.9× | 11.659 % | 11.435 % | 45.472 % |
| Mŕtvy dostih (vrátenie) | 1× | 0.862 % | 0.845 % | 0.862 % |
| Prehra | 0× | 80.856 % | 81.225 % | 0.000 % |

### DFS (`dfs`)

| Výsledok | Výplata | Pravdepodobnosť (váhy) | Prirodzená početnosť | Príspevok k RTP |
|---|---|---|---|---|
| Perfektný beh | 5× | 4.019 % | 4.055 % | 20.096 % |
| Dominancia | 4× | 3.201 % | 3.230 % | 12.806 % |
| Jasná výhra | 2.9× | 8.935 % | 9.015 % | 25.912 % |
| Fotofiniš | 2.2× | 16.423 % | 16.570 % | 36.130 % |
| Mŕtvy dostih (vrátenie) | 1× | 1.056 % | 1.065 % | 1.056 % |
| Prehra | 0× | 66.365 % | 66.065 % | 0.000 % |

### A* (`astar`)

| Výsledok | Výplata | Pravdepodobnosť (váhy) | Prirodzená početnosť | Príspevok k RTP |
|---|---|---|---|---|
| Perfektný beh | 4× | 4.664 % | 4.755 % | 18.656 % |
| Dominancia | 2.5× | 7.410 % | 7.555 % | 18.526 % |
| Jasná výhra | 1.9× | 14.109 % | 14.385 % | 26.808 % |
| Fotofiniš | 1.5× | 20.578 % | 20.980 % | 30.867 % |
| Mŕtvy dostih (vrátenie) | 1× | 1.143 % | 1.165 % | 1.143 % |
| Prehra | 0× | 52.095 % | 51.160 % | 0.000 % |

