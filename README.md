# Maze Race – preteky algoritmov v bludisku

Semestrálny projekt z predmetu **Počítačová grafika 1** (FEI TU v Košiciach), téma **bludisko**.

Hráč stavia virtuálne mince na jeden z troch algoritmov – **BFS**, **DFS** alebo **A\*** – a sleduje,
ktorý z nich ako prvý prehľadá svoje náhodné bludisko 11 × 11. Tri bludiská sú tri „valce“ automatu:
po potiahnutí páky sa zdvihnú, roztočia a odhalia nové bludiská. Potom prebehnú preteky, v ktorých
každý algoritmus urobí v každom takte presne jednu expanziu uzla. Výplata závisí od toho, ako
presvedčivo vsadený algoritmus vyhral. Matematika automatu (RTP **96 %**) je vygenerovaná a overená
nástrojom [Stake Engine math-sdk](https://github.com/engineio/math-sdk).

> Hrá sa výhradne s virtuálnymi mincami bez akejkoľvek hodnoty – bez vkladov, nákupov a výberov.

## Tri režimy: od náhody k skillu

Vo všetkých režimoch sa vyberá jeden z troch algoritmov a pretekajú sa tie isté skutočné behy BFS, DFS a A\*.
Líšia sa tým, **čo hráč vie pred rozhodnutím** – a tým aj tým, čo rozhoduje o výsledku:

| Režim | Čo hráč vie | Čo rozhoduje | Odmena |
|---|---|---|---|
| **Slot** | nič – bludiská sa odhalia až po stávke | vyžrebovaná kniha math-sdk (náhoda) | výplata × vklad, RTP 96 % |
| **Prognóza** | vidí všetky tri bludiská, 20 s na tip | schopnosť prečítať bludisko | body, séria trafených tipov |
| **Architekt** | vidí bludiská a smie prestavať 3 hrany | pochopenie, ako algoritmy prehľadávajú | body podľa presvedčivosti víťazstva |

**Prečo je slot hazard.** Výsledok kola je určený v momente stávky (kniha vybraná podľa váh lookup
tabuľky), bludiská hráč nevidí, takže jeho rozhodnutie výsledok nijako neovplyvní. Prognóza je presne
tá istá hra s otvorenými kartami – a ukazuje, že znalosť bludísk zvyšuje presnosť nad náhodných 33 %
aj nad stratégiu „stále A\*“ (47 %). Panel to počíta priebežne.

**Prognóza.** Valce odhalia bludiská, hráč má 20 s na tip. Body = úroveň víťazstva (120 – 500)
× bonus algoritmu × séria (+25 % za každý trafený tip za sebou, max ×3) + 2 body za ušetrenú sekundu.
Bonus algoritmu (BFS ×2,5, DFS ×1,5, A\* ×1) je približne opačný pomer k tomu, ako často algoritmus
v náhodných kolách vyhráva (18 / 33 / 47 %, overuje `npm run verify`) – slepé „stále A\*“ sa neoplatí.

**Architekt.** Hráč vyberie šampióna, potom klikaním na hrany medzi bunkami (na ľubovoľnej doske)
prerazí stenu alebo postaví novú – najviac 3 úpravy, cieľ musí ostať dosiahnuteľný. Počty expanzií vidí
až v pretekoch; po nich hra ukáže, ako by kolo dopadlo bez úprav. Body = úroveň víťazstva × bonus
algoritmu + 60 za každú nevyužitú úpravu.

Body zo skill režimov sa menia na mince (10 bodov = 1 minca) v tej istej pokladnici.

## Spustenie

Požiadavky: Node.js 20.19+ alebo 24 LTS, prehliadač s WebGL 2.

```bash
npm ci          # three 0.186.1, vite 8.3.4 (rovnaké verzie ako na cvičeniach)
npm run dev     # vývojový server → http://localhost:5173/
npm run build   # produkčná verzia do dist/ (funguje z ľubovoľného priečinka na serveri)
npm run verify  # overí JS engine voči knihám math-sdk a RTP všetkých režimov
```

HTML neotvárajte cez `file://` – hra načítava `public/math/maze_race.json` a OBJ model cez HTTP.

## Ovládanie

| Vstup | Akcia |
|---|---|
| záložky Slot / Prognóza / Architekt | prepnutie režimu (nie počas kola) |
| klik na kartu / **klik na valec** / `1` `2` `3` | výber algoritmu (Raycaster) |
| tlačidlo, **klik na páku** alebo `Medzera` | Slot: stávka a točenie · Prognóza: odhaliť bludiská · Architekt: odhaliť / spustiť preteky |
| **klik na hranu medzi bunkami** (Architekt) | stena ↔ priechod; `Ctrl` `Z` vráti poslednú úpravu |
| drž `Medzera` počas pretekov | 4× zrýchlenie |
| myš (OrbitControls) | otáčanie, približovanie a posun kamery |
| `←` `→` / `A` `D`, `W` `S` / `↑` `↓` | otáčanie a približovanie kamery z klávesnice |
| `C` | zapnutie / vypnutie automatickej kamery |
| klik na pokladnicu / `T` | priblíženie pokladnice (druhý klik vráti kameru) |
| `+` `−` | vklad |

## Použité techniky Three.js (r186)

| Cvičenie | Technika | Kde v projekte |
|---|---|---|
| C05 | `Scene`, `PerspectiveCamera`, `WebGLRenderer`, Mesh = Geometry + Material, `OrbitControls`, **skybox** (`CubeTexture` zo 6 plátien) | [src/scene/World.js](src/scene/World.js), [src/scene/textures.js](src/scene/textures.js) |
| C06 | stav klávesnice v štýle THREEx (`KeyboardState.pressed()`), `update(delta)`, pohyb kamery vektormi (`Spherical`) | [src/input/KeyboardState.js](src/input/KeyboardState.js), `World.updateKeyboard()` |
| C07 | `Raycaster`, prevod kurzora do NDC, zvýraznenie objektu pod kurzorom, klik | `World.updatePicking()` – valce a páka; Architekt: neviditeľné sloty hrán (`InstancedMesh`, `instanceId` → hrana, `MazeReel.pickEdge()`) |
| C08 | `AmbientLight`, `HemisphereLight`, `DirectionalLight`, `SpotLight` (reflektor nad víťazom), `PointLight` (hľadače, neóny); `MeshBasic/Lambert/Phong/Standard/Physical` materiály | `World.buildLights()`, [src/scene/MazeReel.js](src/scene/MazeReel.js), [src/scene/Cabinet.js](src/scene/Cabinet.js) |
| C09 | import **OBJ + MTL** (`MTLLoader`, `OBJLoader`), `CatmullRomCurve3`, pohyb po krivke (`getPointAt`, `getTangentAt`), `TubeGeometry` | `World.loadRunner()`, `MazeReel.showPath()` / `runAlongPath()` |
| C10 | tiene (`PCFShadowMap`, `castShadow` / `receiveShadow`), hmla (`Fog`) | steny vrhajú tiene do bludiska, mince a bežci na podlahu |
| pokladnica | `LatheGeometry` (poháre), deformovaná `SphereGeometry` (kopa zlata), `InstancedMesh` (mince, tehly, drahokamy), `Points` (iskry, prach), dynamická `CanvasTexture` (počítadlo), `PointLight` v truhlici, interpolácia farieb materiálov | [src/scene/Treasury.js](src/scene/Treasury.js), `World.applyWealth()` |
| Architekt | priesvitný náhľad steny (`MeshBasicMaterial`, `depthWrite: false`), `setColorAt` na `InstancedMesh` stien, ďalší `InstancedMesh` pre prerazené priechody, prepočet grafu a overenie priechodnosti | [src/game/ArchitectMode.js](src/game/ArchitectMode.js), `MazeReel.showGhost()` / `markEdits()` |
| navyše | `InstancedMesh` (dlaždice, steny, žiarovky, mince), `CanvasTexture` (všetky textúry procedurálne), `CSS2DRenderer` (popisky), tone mapping, environment mapa, `THREE.Timer` | |

**Pokladnica.** Zostatok mincí je v scéne viditeľný ako poklad pred automatom. Bohatstvo
w = log₁₀(mince) na škále 20 … 60 000 (štart 1 000 mincí ≈ stred) riadi veľkosť kopy zlata,
stĺpce mincí, pyramídu tehiel, otváranie truhlice, poháre, drahokamy a korunu; tabuľa ukazuje
počítadlo a hodnosť (od *Bankrot* po *Zlatý kráľ*). Pri vysokom w sa pozlátia steny bludísk,
podstavce, skriňa aj podlaha a svetlo sa oteplí, pri nízkom w prevládne prach, hrdza a šero.

`THREE.Clock` je od r183 označený ako zastaraný, preto slučka používa `THREE.Timer`
(`timer.update()` + `getDelta()`), ktorý funguje rovnako. Vlastný model bežca
([public/models/runner/](public/models/runner/)) generuje skript `npm run model`.

## Štruktúra

```
index.html                 HTML rozhranie (tiket, dialógy)
src/
  main.js                  štart: WebGL 2 kontrola, načítanie modelu a scény
  core/maze.js             generátor bludiska, BFS / DFS / A*, výplatné úrovne (dvojča Python enginu)
  core/rgs.js              lokálny "RGS": výber kola podľa váh lookup tabuľky, overenie, RTP
  core/wallet.js           virtuálne mince v localStorage
  core/skill.js            skill režimy: bodovanie, úpravy stien, priechodnosť, štatistiky hráča
  scene/World.js           renderer, kamera, svetlá, tiene, hmla, Raycaster, animácie, preteky
  scene/MazeReel.js        jeden valec: podstavec, doska, InstancedMesh dlaždice/steny, cesta, bežec
  scene/Cabinet.js         skriňa automatu, neónový nápis, žiarovky, páka
  scene/Coins.js           dážď mincí (fyzika)
  scene/Treasury.js        pokladnica: zostatok ako kopa zlata, hodnosť, pozlátenie sveta
  scene/textures.js        procedurálne textúry a skybox
  game/Game.js             režim Slot (stávka → točenie → preteky → výplata) + spoločné ovládanie
  game/ForecastMode.js     režim Prognóza (odhalenie → 20 s na tip → preteky → body)
  game/ArchitectMode.js    režim Architekt (odhalenie → úpravy stien → preteky → body)
  game/Modes.js            prepínač režimov, medzera / 1–3 pre aktívny režim
  ui/Hud.js                tiket, výplatná a PAR tabuľka, história
public/
  math/maze_race.json      export z math-sdk (váhy, úrovne, štatistiky) – 248 kB
  models/runner/           OBJ + MTL model bežca
math/
  maze_race/               hra pre math-sdk (config, gamestate, optimalizácia, Python engine)
  scripts/build_math.sh    celý matematický pipeline
  scripts/export_web.py    overenie kníh, presné RTP, export pre web, PAR sheet
  output/                  výstup math-sdk: publish_files pre RGS, configy, PAR.md
scripts/verify.mjs         JS ⇔ Python ⇔ knihy, RTP v pásme 94–98 %, frekvencie víťazstiev pre skill režimy
```

## Matematika a RTP (math-sdk)

**Kolo.** Z čísla knihy sa odvodia tri seedy (Mulberry32), z nich tri bludiská 11 × 11
(recursive backtracker + niekoľko slučiek). BFS, DFS a A\* (Manhattan heuristika) prehľadávajú
každý svoje bludisko, jedna expanzia = jeden takt. Vyhráva najmenší počet expanzií do cieľa.

**Režimy stávky** `bfs`, `dfs`, `astar` (cena 1×). Výplata vsadeného algoritmu podľa pomeru
expanzií druhého a víťaza:

| Výsledok | podmienka | BFS | DFS | A\* |
|---|---|---|---|---|
| Perfektný beh | víťaz bez jedinej zbytočnej expanzie | 40× | 5× | 4× |
| Dominancia | náskok ≥ 2× | 10× | 4× | 2,5× |
| Jasná výhra | náskok ≥ 1,4× | 6× | 2,9× | 1,9× |
| Fotofiniš | tesná výhra | 3,9× | 2,2× | 1,5× |
| Mŕtvy dostih | delené prvé miesto | 1× | 1× | 1× |

Prirodzene vyhráva A\* asi v 47 % kôl, DFS v 33 % a BFS v 18 %, preto BFS platí najviac.

**Pipeline** (`math/scripts/build_math.sh`):

1. **Simulácia** – math-sdk vygeneruje 20 000 kníh na režim (`reveal → race → winInfo → finalWin`).
   Všetky režimy zdieľajú tie isté kolá; líši sa iba výplata.
2. **Optimalizácia** – Rust optimalizátor zo SDK dostane pre každú úroveň samostatný fence
   s prirodzenou početnosťou zo simulácie × spoločný faktor λ = 0,96 / prirodzené RTP
   (λ ≈ 0,98 – 1,02). Relatívne šance úrovní ostávajú prirodzené (odchýlka ≤ 2 %), lookup
   tabuľka vráti presne cieľové RTP.
3. **Kontroly SDK** – formát pre RGS (SHA-256 kníh, hash výplat), risk checks 6/6, `statistics_summary.json`.
4. **Export a overenie** – všetky knihy sa znovu prehrajú Python enginom, RTP sa spočíta presne
   zlomkami a musí ležať v pásme 94–98 %. `npm run verify` overí, že JS engine dáva bit po bite
   rovnaké bludiská a behy. Prehliadač navyše pred každým kolom prepočíta kolo a porovná ho s knihou.

| Režim | RTP (lookup tabuľka) | RTP bez váh (čistá simulácia) | Hit rate | Max. výhra |
|---|---|---|---|---|
| `bfs` | **96,0000 %** | 94,15 % | 19,14 % | 40× |
| `dfs` | **96,0000 %** | 96,86 % | 33,63 % | 5× |
| `astar` | **96,0000 %** | 97,87 % | 47,90 % | 4× |

Kompletný PAR sheet: [math/output/PAR.md](math/output/PAR.md). Súbory pripravené pre RGS:
[math/output/publish_files/](math/output/publish_files/) (`index.json`, `books_*.jsonl.zst`, `lookUpTable_*_0.csv`).

**Hra v prehliadači** sa správa ako RGS: pri stávke vyberie číslo knihy kryptografickým
generátorom s pravdepodobnosťou *váha / súčet váh* (BigInt, súčet presahuje 2⁵³), výsledok
zaúčtuje hneď a animácia ho len odohrá. Panel „Overené v prehliadači“ ukazuje RTP prepočítané
priamo z načítanej lookup tabuľky.

### Regenerácia matematiky

Potrebné: Python 3.12+, Rust/Cargo, git.

```bash
math/scripts/build_math.sh          # 20 000 kôl na režim (cca 2 min)
math/scripts/build_math.sh 100000   # viac kôl
```

Skript stiahne math-sdk (pevný commit) do `math/.sdk/`, pripojí hru `math/maze_race`, spustí
simuláciu, optimalizáciu, analýzu a kontroly, prepíše `public/math/` a `math/output/` a nakoniec
spustí `npm run verify`.
