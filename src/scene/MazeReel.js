/**
 * Jeden "valec" automatu: podstavec + doska s bludiskom, po ktorej prehľadáva jeden algoritmus.
 *  - dlaždice a steny sú InstancedMesh (121 dlaždíc, max. 264 stien) – farba každej dlaždice = stav uzla,
 *  - "hľadač" (guľa s PointLight) ukazuje práve expandovaný uzol,
 *  - po dobehu sa nájdená cesta vykreslí ako TubeGeometry po CatmullRomCurve3 a bežec (OBJ model) po nej prebehne.
 */
import * as THREE from 'three';

import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { edgeKey } from '../core/skill.js';

const N = 11;
const HALF = (N - 1) / 2;
const BOARD_TOP = 0.3; // horná plocha dosky v lokálnych súradniciach
const REST_Y = 1.95; // výška osi dosky v pokoji (tesne nad podstavcom)
const LIFT_Y = 8.6; // pri točení sa doska zdvihne, aby sa mohla otočiť okolo osi X
const IDLE = new THREE.Color('#1b2333');
const WHITE = new THREE.Color(0xffffff);
const GOLD_WALL = new THREE.Color(0xffc75a);
const GOLD_PED = new THREE.Color(0x5a3c0c);
const GOLD_GLOW = new THREE.Color(0x3a2400);
const RUST = new THREE.Color(0x7a5642);
const EDIT_ADD = new THREE.Color(0x5cf2ff);
const GHOST = { add: 0x5cf2ff, remove: 0xff5c7a, bad: 0x8b94ab };
const MAX_EDIT_MARKS = 12;

const cellX = (u) => (u % N) - HALF;
const cellZ = (u) => Math.floor(u / N) - HALF;

const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const bounce = (t) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

export class MazeReel {
  constructor({ index, algorithm, nickname, color, x, textures, runnerTemplate }) {
    this.index = index;
    this.algorithm = algorithm;
    this.color = new THREE.Color(color);
    this.group = new THREE.Group();
    this.group.position.x = x;
    this.group.name = `reel-${algorithm}`;

    // Farby stavov uzlov (odvodené z farby algoritmu)
    this.cFrontier = IDLE.clone().lerp(this.color, 0.42);
    this.cVisited = this.color.clone().multiplyScalar(0.82);
    this.cHot = this.color.clone().lerp(new THREE.Color('#ffffff'), 0.65);
    this.cPath = new THREE.Color('#ffe08a');

    this.buildPedestal();
    this.buildBoard(textures);
    this.buildMarkers(textures);
    this.buildSeeker();
    this.buildEditTools();
    this.buildLabel(nickname);
    if (runnerTemplate) this.setRunner(runnerTemplate);

    this.state = new Uint8Array(N * N); // 0 nepreskúmané, 1 hranica (frontier), 2 expandované
    this.heat = new Float32Array(N * N); // "dosvit" po expanzii
    this.highlight = 0; // hover / výber
    this.selected = false;
    this.dim = 0; // stlmenie porazených
    this.k = 0;
    this.tmpM = new THREE.Matrix4();
    this.tmpC = new THREE.Color();
    this.tmpV = new THREE.Vector3();
  }

  // ------------------------------------------------------------------ stavba
  buildPedestal() {
    this.pedestalMat = new THREE.MeshPhongMaterial({ color: 0x1a2130, specular: 0x9fb0cc, shininess: 90 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(7.9, 8.5, 1.6, 72), this.pedestalMat);
    pedestal.position.y = 0.8;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.ringMat = new THREE.MeshBasicMaterial({ color: this.color, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7.95, 0.13, 12, 120), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.62;
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0xc9d3e6, metalness: 1, roughness: 0.25 });
    const trim = new THREE.Mesh(new THREE.TorusGeometry(8.5, 0.09, 10, 120), this.trimMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.04;
    this.group.add(pedestal, ring, trim);
    this.pickables = [pedestal, ring];
  }

  buildBoard(textures) {
    this.pivot = new THREE.Group(); // otáča sa okolo osi X ako valec automatu
    this.pivot.position.y = REST_Y;
    this.group.add(this.pivot);

    this.baseMat = new THREE.MeshStandardMaterial({ map: textures.board, roughness: 0.55, metalness: 0.45 });
    this.base = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.6, 12.4), this.baseMat);
    this.base.castShadow = true;
    this.base.receiveShadow = true;
    this.pivot.add(this.base);
    this.pickables.push(this.base);

    // Spodok dosky – logo algoritmu, viditeľné počas otáčania
    const emblem = document.createElement('canvas');
    emblem.width = emblem.height = 256;
    const g = emblem.getContext('2d');
    g.fillStyle = '#0d121c';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = `#${this.color.getHexString()}`;
    g.lineWidth = 10;
    g.strokeRect(14, 14, 228, 228);
    g.fillStyle = `#${this.color.getHexString()}`;
    g.font = '900 96px Arial Black, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(this.algorithm, 128, 134);
    const emblemTex = new THREE.CanvasTexture(emblem);
    emblemTex.colorSpace = THREE.SRGBColorSpace;
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 11.6),
      new THREE.MeshBasicMaterial({ map: emblemTex }),
    );
    under.rotation.x = Math.PI / 2;
    under.position.y = -0.31;
    this.pivot.add(under);

    // Dlaždice: jedna inštancia na bunku, farba = stav uzla (MeshLambertMaterial)
    this.tiles = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.9, 0.08, 0.9),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      N * N,
    );
    this.tiles.receiveShadow = true;
    const m = new THREE.Matrix4();
    for (let u = 0; u < N * N; u++) {
      this.tiles.setMatrixAt(u, m.makeTranslation(cellX(u), BOARD_TOP + 0.04, cellZ(u)));
      this.tiles.setColorAt(u, IDLE);
    }
    this.pivot.add(this.tiles);

    // Steny (MeshStandardMaterial s kovovou textúrou), vrhajú tiene na dlaždice
    this.walls = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.14, 0.56, 0.14),
      new THREE.MeshStandardMaterial({ map: textures.wall, roughness: 0.45, metalness: 0.35 }),
      2 * N * (N + 1),
    );
    this.wallMat = this.walls.material;
    this.walls.castShadow = true;
    this.walls.receiveShadow = true;
    for (let i = 0; i < this.walls.instanceMatrix.count; i++) this.walls.setColorAt(i, WHITE);
    this.walls.count = 0;
    this.wallEdges = new Int32Array(this.walls.instanceMatrix.count).fill(-1); // inštancia → kľúč hrany
    this.pivot.add(this.walls);
  }

  /** Režim Architekt: priesvitná „ducha“ steny pod kurzorom a značky odstránených stien. */
  buildEditTools() {
    this.ghost = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.66, 0.22),
      new THREE.MeshBasicMaterial({ color: GHOST.add, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }),
    );
    this.ghost.visible = false;
    this.ghost.renderOrder = 2;
    this.pivot.add(this.ghost);

    this.gaps = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.86, 0.04, 0.12),
      new THREE.MeshBasicMaterial({ color: EDIT_ADD, toneMapped: false }),
      MAX_EDIT_MARKS,
    );
    this.gaps.count = 0;
    this.pivot.add(this.gaps);

    // Neviditeľné „sloty“ na každej vnútornej hrane (220 kvádrov veľkosti steny) – cieľ Raycastera.
    // Lúč zasiahne prvý slot, teda presne miesto, kde sa ukáže náhľad steny, či tam stena je alebo nie.
    this.slotEdges = [];
    for (let u = 0; u < N * N; u++) {
      if (u % N < N - 1) this.slotEdges.push({ u, dir: 'E' });
      if (u < N * (N - 1)) this.slotEdges.push({ u, dir: 'S' });
    }
    this.slots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.62, 0.3), new THREE.MeshBasicMaterial(), this.slotEdges.length);
    this.slots.visible = false; // nevykresľuje sa, Raycaster viditeľnosť neberie do úvahy
    const m = new THREE.Matrix4();
    this.slotEdges.forEach((e, k) => {
      const { x, z, vertical } = this.edgePlacement(e);
      m.makeRotationY(vertical ? Math.PI / 2 : 0).setPosition(x, BOARD_TOP + 0.3, z);
      this.slots.setMatrixAt(k, m);
    });
    this.slots.computeBoundingSphere();
    this.pivot.add(this.slots);
  }

  buildMarkers(textures) {
    // Štart – svietiaci prstenec
    const start = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.4, 32),
      new THREE.MeshBasicMaterial({ color: this.color, toneMapped: false, side: THREE.DoubleSide }),
    );
    start.rotation.x = -Math.PI / 2;
    start.position.set(cellX(0), BOARD_TOP + 0.1, cellZ(0));
    // Cieľ – šachovnicová vlajka na stožiari + žiara
    const goal = new THREE.Group();
    goal.position.set(cellX(N * N - 1), BOARD_TOP, cellZ(N * N - 1));
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 1.9, 8),
      new THREE.MeshStandardMaterial({ color: 0xdde3ee, metalness: 0.9, roughness: 0.3 }),
    );
    pole.position.set(-0.3, 0.95, -0.3);
    pole.castShadow = true;
    this.flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.48, 8, 1),
      new THREE.MeshLambertMaterial({ map: textures.checker, side: THREE.DoubleSide }),
    );
    this.flag.position.set(0.08, 1.62, -0.3);
    this.flag.castShadow = true;
    this.flagBase = this.flag.geometry.attributes.position.array.slice();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: textures.glow, color: 0xffe08a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }),
    );
    glow.scale.set(2.2, 2.2, 1);
    glow.position.y = 0.3;
    this.goalGlow = glow;
    goal.add(pole, this.flag, glow);
    this.pivot.add(start, goal);
  }

  buildSeeker() {
    this.seeker = new THREE.Mesh(
      new THREE.SphereGeometry(0.27, 24, 16),
      new THREE.MeshStandardMaterial({ color: this.color, emissive: this.color, emissiveIntensity: 2.2, toneMapped: false }),
    );
    this.seekerLight = new THREE.PointLight(this.color, 6, 7, 1.6);
    this.seeker.add(this.seekerLight);
    this.seeker.position.set(cellX(0), BOARD_TOP + 0.55, cellZ(0));
    this.seeker.visible = false;
    this.seekerTarget = this.seeker.position.clone();
    this.pivot.add(this.seeker);
  }

  buildLabel(nickname) {
    const el = document.createElement('div');
    el.className = 'reel-label';
    el.style.setProperty('--algo', `#${this.color.getHexString()}`);
    el.innerHTML = `<b>${this.algorithm}</b><small>${nickname}</small><span class="reel-count">—</span>`;
    this.labelEl = el;
    this.countEl = el.querySelector('.reel-count');
    this.label = new CSS2DObject(el);
    this.label.position.set(0, 4.6, -7.2);
    this.group.add(this.label);
  }

  setRunner(template) {
    if (this.runner) this.pivot.remove(this.runner);
    const runner = template.clone(true);
    runner.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        // Telo prefarbíme na farbu algoritmu (materiál z MTL klonujeme, aby sa nezdieľal)
        o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
          const c = m.clone();
          if (c.name === 'body') c.color.copy(this.color).lerp(new THREE.Color('#ffffff'), 0.25);
          if (c.name === 'glow') c.emissive = this.color.clone();
          return c;
        });
        if (o.material.length === 1) o.material = o.material[0];
      }
    });
    runner.scale.setScalar(0.52);
    this.runner = runner;
    this.resetRunner();
    this.pivot.add(runner);
  }

  resetRunner() {
    if (!this.runner) return;
    this.runner.position.set(cellX(0), BOARD_TOP + 0.08, cellZ(0));
    this.runner.rotation.set(0, Math.PI / 4, 0);
  }

  // ------------------------------------------------------------------ úpravy stien (Architekt)
  /** Poloha a natočenie steny na hrane { u, dir } v lokálnych súradniciach dosky. */
  edgePlacement(e) {
    return e.dir === 'E'
      ? { x: cellX(e.u) + 0.5, z: cellZ(e.u), vertical: true }
      : { x: cellX(e.u), z: cellZ(e.u) + 0.5, vertical: false };
  }

  /**
   * Hrana pod kurzorom. Kamera sa na dosku pozerá šikmo (~38°), takže bod zásahu na doske leží
   * až 0,7 bunky za vrchom steny, na ktorú hráč mieri – najbližšia hrana k bodu na doske by bola susedná.
   * Preto Raycaster testuje neviditeľné sloty v tvare steny (InstancedMesh → instanceId → hrana).
   */
  pickEdge(raycaster) {
    const [hit] = raycaster.intersectObject(this.slots, false);
    return hit ? this.slotEdges[hit.instanceId] : null;
  }

  /** kind: 'add' (nová stena), 'remove' (prerazenie), 'bad' (nepovolené) alebo null (skryť). */
  showGhost(e, kind) {
    this.ghost.visible = Boolean(e && kind);
    if (!this.ghost.visible) return;
    const { x, z, vertical } = this.edgePlacement(e);
    this.ghost.position.set(x, BOARD_TOP + 0.3, z);
    this.ghost.rotation.y = vertical ? Math.PI / 2 : 0;
    this.ghost.material.color.setHex(GHOST[kind]);
  }

  /** Pridané steny sa zafarbia, prerazené miesta označí svietiaca čiara na podlahe. */
  markEdits(edits) {
    const added = new Set(edits.filter((e) => e.added).map((e) => edgeKey(e.edge)));
    for (let i = 0; i < this.walls.count; i++) this.walls.setColorAt(i, added.has(this.wallEdges[i]) ? EDIT_ADD : WHITE);
    this.walls.instanceColor.needsUpdate = true;
    const removed = edits.filter((e) => !e.added).slice(0, MAX_EDIT_MARKS);
    const m = this.tmpM;
    removed.forEach((e, k) => {
      const { x, z, vertical } = this.edgePlacement(e.edge);
      m.makeRotationY(vertical ? Math.PI / 2 : 0).setPosition(x, BOARD_TOP + 0.1, z);
      this.gaps.setMatrixAt(k, m);
    });
    this.gaps.count = removed.length;
    this.gaps.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ dáta kola
  setMaze(maze, result) {
    this.maze = maze;
    this.result = result;
    let i = 0;
    const m = new THREE.Matrix4();
    const rot = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    const wallY = BOARD_TOP + 0.28;
    const put = (x, z, vertical, key) => {
      m.makeTranslation(x, wallY, z);
      if (vertical) m.multiply(rot);
      this.wallEdges[i] = key;
      this.walls.setColorAt(i, WHITE);
      this.walls.setMatrixAt(i++, m);
    };
    for (let u = 0; u < N * N; u++) {
      const x = cellX(u);
      const z = cellZ(u);
      const w = maze.walls[u];
      // vnútorné steny dostanú kľúč hrany (N steny bunky u = S hrana bunky u−N, W stena = E hrana u−1)
      if (w & 1) put(x, z - 0.5, false, u >= N ? edgeKey({ u: u - N, dir: 'S' }) : -1);
      if (w & 8) put(x - 0.5, z, true, u % N ? edgeKey({ u: u - 1, dir: 'E' }) : -1);
      if (Math.floor(u / N) === N - 1 && w & 4) put(x, z + 0.5, false, -1);
      if (u % N === N - 1 && w & 2) put(x + 0.5, z, true, -1);
    }
    this.walls.instanceColor.needsUpdate = true;
    this.gaps.count = 0;
    this.walls.count = i;
    this.walls.instanceMatrix.needsUpdate = true;
    this.walls.computeBoundingSphere();
    this.resetProgress();
    this.clearPath();
    this.resetRunner();
    this.dim = 0;
    this.labelEl.classList.remove('is-winner', 'is-loser', 'is-stopped');
    this.countEl.textContent = '0 expanzií';
  }

  resetProgress() {
    this.state.fill(0);
    this.heat.fill(0);
    for (let u = 0; u < N * N; u++) this.tiles.setMatrixAt(u, this.tmpM.makeTranslation(cellX(u), BOARD_TOP + 0.04, cellZ(u)));
    this.tiles.instanceMatrix.needsUpdate = true;
    this.k = 0;
    if (this.maze) this.state[this.maze.start] = 1;
    this.seeker.position.set(cellX(0), BOARD_TOP + 0.55, cellZ(0));
    this.seekerTarget.copy(this.seeker.position);
  }

  /** Posunie vizualizáciu na takt k (počet hotových expanzií). */
  setProgress(k) {
    if (!this.result) return;
    k = Math.min(k, this.result.expansions);
    if (k < this.k) this.resetProgress();
    for (; this.k < k; this.k++) {
      const cell = this.result.order[this.k];
      this.state[cell] = 2;
      this.heat[cell] = 1;
      for (const v of this.result.discovered[this.k]) if (this.state[v] === 0) this.state[v] = 1;
    }
    const current = this.k ? this.result.order[this.k - 1] : 0;
    this.seekerTarget.set(cellX(current), BOARD_TOP + 0.55, cellZ(current));
    this.countEl.textContent = `${this.k} expanzií`;
  }

  // ------------------------------------------------------------------ animácie
  /** Zdvihnutie, otočenie okolo osi X (výmena bludiska v polovici) a dopad s odrazom. */
  async spin(world, { delay = 0, spinTime = 1.4, turns = 3, onSwap }) {
    if (delay) await world.wait(delay);
    this.seeker.visible = false;
    this.labelEl.classList.add('is-spinning');
    await world.tween(0.32, (t) => {
      this.pivot.position.y = REST_Y + (LIFT_Y - REST_Y) * easeOutCubic(t);
    });
    let swapped = false;
    const total = turns * Math.PI * 2;
    await world.tween(spinTime, (t) => {
      const a = total * easeOutBack(t);
      this.pivot.rotation.x = -a;
      if (!swapped && a >= Math.PI) {
        swapped = true;
        onSwap?.();
      }
    });
    if (!swapped) onSwap?.();
    this.pivot.rotation.x = 0;
    world.sfx?.reelStop(this.index);
    await world.tween(0.5, (t) => {
      this.pivot.position.y = LIFT_Y + (REST_Y - LIFT_Y) * bounce(t);
    });
    this.pivot.position.y = REST_Y;
    this.labelEl.classList.remove('is-spinning');
    this.seeker.visible = true;
  }

  /** Nájdená cesta ako žiariaca trubica po CatmullRomCurve3, potom po nej prebehne bežec. */
  async showPath(world, { run = true } = {}) {
    this.clearPath();
    const pts = this.result.path.map((u) => new THREE.Vector3(cellX(u), BOARD_TOP + 0.3, cellZ(u)));
    if (pts.length < 2) return;
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const segments = pts.length * 8;
    const radial = 10;
    const geo = new THREE.TubeGeometry(this.curve, segments, 0.14, radial, false);
    const mat = new THREE.MeshStandardMaterial({
      color: this.cPath,
      emissive: this.cPath,
      emissiveIntensity: 1.4,
      toneMapped: false,
    });
    this.tube = new THREE.Mesh(geo, mat);
    this.tube.geometry.setDrawRange(0, 0);
    this.pivot.add(this.tube);
    const perSegment = radial * 6;
    await world.tween(Math.min(1.4, 0.35 + pts.length * 0.025), (t) => {
      this.tube.geometry.setDrawRange(0, Math.ceil(segments * easeInOutCubic(t)) * perSegment);
    });
    for (const u of this.result.path) this.state[u] = 3;
    if (run && this.runner) await this.runAlongPath(world);
  }

  /** Pohyb objektu po krivke: getPointAt + getTangentAt (cvičenie C09). */
  async runAlongPath(world) {
    const runner = this.runner;
    const look = new THREE.Vector3();
    const duration = Math.min(4.2, 0.8 + this.curve.getLength() * 0.06);
    await world.tween(duration, (t) => {
      const u = easeInOutCubic(t);
      const p = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u);
      runner.position.set(p.x, BOARD_TOP + 0.08 + Math.abs(Math.sin(t * duration * 14)) * 0.12, p.z);
      look.set(p.x + tangent.x, runner.position.y, p.z + tangent.z);
      runner.lookAt(look);
    });
  }

  clearPath() {
    if (this.tube) {
      this.pivot.remove(this.tube);
      this.tube.geometry.dispose();
      this.tube.material.dispose();
      this.tube = null;
    }
    this.curve = null;
  }

  setOutcome(kind, text) {
    this.labelEl.classList.toggle('is-winner', kind === 'winner');
    this.labelEl.classList.toggle('is-loser', kind === 'loser');
    if (text) this.countEl.textContent = text;
    this.dim = kind === 'loser' ? 1 : 0;
  }

  // ------------------------------------------------------------------ snímka
  update(dt, time) {
    // plynulý pohyb hľadača k aktuálnemu uzlu
    this.seeker.position.lerp(this.seekerTarget, 1 - Math.exp(-dt * 18));
    this.seekerLight.intensity = this.seeker.visible ? 5 + Math.sin(time * 9) * 1.2 : 0;

    const dimF = 1 - 0.55 * this.dimLevel(dt);
    for (let u = 0; u < N * N; u++) {
      const s = this.state[u];
      const c = this.tmpC;
      if (s === 3) c.copy(this.cPath).lerp(this.cHot, 0.3 + 0.3 * Math.sin(time * 6 - u * 0.3));
      else if (s === 2) c.copy(this.cVisited).lerp(this.cHot, this.heat[u]);
      else if (s === 1) c.copy(this.cFrontier).lerp(this.cVisited, 0.25 + 0.25 * Math.sin(time * 5 + u));
      else c.copy(IDLE);
      if (s !== 3) c.multiplyScalar(dimF);
      this.tiles.setColorAt(u, c);
      if (this.heat[u] > 0) {
        const h = (this.heat[u] = Math.max(0, this.heat[u] - dt * 1.6));
        this.tmpM.makeScale(1, 1 + h * 3, 1).setPosition(cellX(u), BOARD_TOP + 0.04 + h * 0.12, cellZ(u));
        this.tiles.setMatrixAt(u, this.tmpM);
        this.tiles.instanceMatrix.needsUpdate = true;
      }
    }
    this.tiles.instanceColor.needsUpdate = true;

    // zvýraznenie podstavca (hover = Raycaster, výber = stávka)
    const target = this.selected ? 1 : this.hovered ? 0.6 : 0.18;
    this.highlight += (target - this.highlight) * (1 - Math.exp(-dt * 10));
    this.ringMat.color.copy(this.color).multiplyScalar(0.35 + this.highlight * (1.4 + (this.selected ? Math.sin(time * 4) * 0.4 : 0)));
    this.baseMat.emissive.copy(this.color).multiplyScalar(this.hovered ? 0.06 : 0);

    // vlajka v cieli sa vlní
    const pos = this.flag.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = this.flagBase[i * 3];
      pos.setZ(i, Math.sin(time * 5 + x * 6) * 0.06 * (x + 0.375));
    }
    pos.needsUpdate = true;
    this.goalGlow.material.opacity = 0.4 + Math.sin(time * 3) * 0.15;
  }

  /** Bohatstvo hráča: gold → zlaté steny a podstavec, poor → hrdza a matný kov. */
  setWealth(gold, poor) {
    const w = this.wallMat;
    w.color.copy(WHITE).lerp(GOLD_WALL, gold).lerp(RUST, poor * 0.75);
    w.metalness = 0.35 + gold * 0.6 - poor * 0.25;
    w.roughness = 0.45 - gold * 0.2 + poor * 0.4;
    w.emissive.copy(GOLD_GLOW).multiplyScalar(gold);
    this.trimMat.color.setHex(0xc9d3e6).lerp(GOLD_WALL, gold).lerp(RUST, poor * 0.8);
    this.pedestalMat.color.setHex(0x1a2130).lerp(GOLD_PED, gold);
    this.pedestalMat.specular.setHex(0x9fb0cc).lerp(GOLD_WALL, gold).multiplyScalar(1 - poor * 0.7);
    this.baseMat.color.copy(WHITE).lerp(GOLD_WALL, gold * 0.55).multiplyScalar(1 - poor * 0.3);
  }

  dimLevel(dt) {
    this.dimNow = (this.dimNow ?? 0) + (this.dim - (this.dimNow ?? 0)) * (1 - Math.exp(-dt * 4));
    return this.dimNow;
  }
}
