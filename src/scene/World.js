/**
 * 3D svet hry: renderer, scéna, kamera, ovládanie, svetlá, tiene, hmla, skybox,
 * Raycaster (hover / klik), klávesnica a jednoduchý systém animácií (tween).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { KeyboardState } from '../input/KeyboardState.js';
import { MazeReel } from './MazeReel.js';
import { Cabinet } from './Cabinet.js';
import { Coins } from './Coins.js';
import { Treasury } from './Treasury.js';
import * as tex from './textures.js';

export const ALGO_STYLE = [
  { color: '#b6f36c', nickname: 'Vlna · po vrstvách' },
  { color: '#b5a2ff', nickname: 'Kamikadze · do hĺbky' },
  { color: '#ffbd73', nickname: 'Stratég · heuristika' },
];
const REEL_X = [-17.5, 0, 17.5];
const HOME_POS = new THREE.Vector3(0, 38, 45);
const HOME_TARGET = new THREE.Vector3(0, 3, 0.5);
const TICKS_PER_SECOND = 6.5;
const TREASURY_POS = new THREE.Vector3(0, 17, 34);
const TREASURY_TARGET = new THREE.Vector3(0, 2, 12.4);
const FOG = new THREE.Color(0x0b0e18);
const FOG_RICH = new THREE.Color(0x1c1407);
const HEMI = new THREE.Color(0xa8bcff);
const HEMI_RICH = new THREE.Color(0xffdca0);
const FLOOR_RICH = new THREE.Color(0xffd98c);
const FLOOR_POOR = new THREE.Color(0x8a8f99);
const WHITE = new THREE.Color(0xffffff);

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class World {
  constructor(container, { onReelClick, onLeverClick, onTick, sfx } = {}) {
    this.container = container;
    this.onReelClick = onReelClick;
    this.onLeverClick = onLeverClick;
    this.onTick = onTick;
    this.sfx = sfx;
    this.tasks = [];
    this.timeScale = 1;
    this.raceSpeed = 1;
    this.autoCamera = true;

    // ---- renderer (C05) + tiene (C10) --------------------------------------------------------
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'label-layer';
    container.appendChild(this.labels.domElement);

    // ---- scéna, skybox, hmla ----------------------------------------------------------------
    this.scene = new THREE.Scene();
    const sky = tex.skyboxTexture();
    this.scene.background = sky;
    this.scene.environment = sky; // odrazy na kovových materiáloch (mince, chróm)
    this.scene.environmentIntensity = 0.55;
    this.scene.fog = new THREE.Fog(0x0b0e18, 70, 190);

    // ---- kamera + OrbitControls --------------------------------------------------------------
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
    this.camera.position.set(0, 70, 120);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(HOME_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 150;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.addEventListener('start', () => {
      this.camFlight = null; // používateľ prevzal kameru
    });

    this.textures = {
      floor: tex.floorTexture(),
      wall: tex.wallTexture(),
      board: tex.boardTexture(),
      checker: tex.checkerTexture(),
      sign: tex.signTexture(),
      glow: tex.glowTexture(),
    };
    for (const t of Object.values(this.textures)) t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.buildLights();
    this.buildFloor();

    this.cabinet = new Cabinet(this.textures);
    this.scene.add(this.cabinet.group);
    this.coins = new Coins();
    this.scene.add(this.coins.mesh);
    this.treasury = new Treasury(this.textures);
    this.scene.add(this.treasury.group);
    this.treasury.onRankChange = (rank, up) => this.onRankChange?.(rank, up);

    this.reels = REEL_X.map(
      (x, i) =>
        new MazeReel({ index: i, algorithm: ['BFS', 'DFS', 'A*'][i], ...ALGO_STYLE[i], x, textures: this.textures }),
    );
    for (const r of this.reels) this.scene.add(r.group);

    // ---- vstupy: klávesnica (C06) a Raycaster (C07) -----------------------------------------
    this.keyboard = new KeyboardState();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(2, 2);
    this.pointerInside = false;
    this.pickables = [];
    for (const r of this.reels) {
      for (const o of r.pickables) {
        o.userData.reel = r.index;
        this.pickables.push(o);
      }
      r.base.userData.board = true; // doska s bludiskom (Architekt na nej upravuje steny)
    }
    this.cabinet.leverPickables.forEach((o) => {
      o.userData.lever = true;
      this.pickables.push(o);
    });
    this.treasury.pickables.forEach((o) => {
      o.userData.treasury = true;
      this.pickables.push(o);
    });
    this.bindPointer();

    this.timer = new THREE.Timer();
    this.timer.connect(document);
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  buildLights() {
    // C08: ambientné, hemisférické, smerové (s tieňom), reflektor a bodové svetlá (hľadače)
    this.ambient = new THREE.AmbientLight(0x8090b0, 0.35);
    this.hemi = new THREE.HemisphereLight(0xa8bcff, 0x2a1a10, 0.75);
    this.scene.add(this.ambient, this.hemi);

    const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
    sun.position.set(-20, 42, 26);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 32, bottom: -32, near: 5, far: 130 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.sun = sun;

    // Reflektor nad víťazným valcom
    this.spot = new THREE.SpotLight(0xfff3d6, 0, 0, 0.36, 0.55, 2);
    this.spot.position.set(0, 30, 6);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.bias = -0.0005;
    this.scene.add(this.spot, this.spot.target);

    // Farebné neónové výplne zo strán
    const left = new THREE.PointLight(0x7c5cff, 120, 60, 1.6);
    left.position.set(-36, 10, 10);
    const right = new THREE.PointLight(0xff8a3c, 120, 60, 1.6);
    right.position.set(36, 10, 10);
    this.scene.add(left, right);
  }

  buildFloor() {
    this.floorMat = new THREE.MeshStandardMaterial({ map: this.textures.floor, roughness: 0.82, metalness: 0.1 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  /** Model bežca: MTLLoader + OBJLoader (C09). */
  async loadRunner(base = `${import.meta.env.BASE_URL}models/runner/`) {
    const materials = await new MTLLoader().setPath(base).loadAsync('runner.mtl');
    materials.preload();
    const obj = await new OBJLoader().setMaterials(materials).setPath(base).loadAsync('runner.obj');
    // MTL vytvorí MeshPhongMaterial; svietiaci maják necháme bez tone mappingu
    obj.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.name === 'glow') m.emissiveIntensity = 2;
      }
    });
    for (const r of this.reels) r.setRunner(obj);
  }

  // ------------------------------------------------------------------ vstupy
  bindPointer() {
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      this.pointer.x = (2 * (e.clientX - rect.left)) / rect.width - 1;
      this.pointer.y = 1 - (2 * (e.clientY - rect.top)) / rect.height;
      this.pointerInside = true;
    });
    el.addEventListener('pointerleave', () => {
      this.pointerInside = false;
    });
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      down = null;
      // aktívny režim môže klik spracovať sám (napr. Architekt mení steny)
      if (this.onStageClick?.(this.hover, this.hoverHit)) return;
      if (this.hover?.lever) this.onLeverClick?.();
      else if (this.hover?.treasury) this.toggleTreasuryView();
      else if (this.hover?.reel !== undefined) this.onReelClick?.(this.hover.reel);
    });
  }

  updatePicking() {
    let hit = null;
    let first = null;
    if (this.pointerInside) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      [first] = this.raycaster.intersectObjects(this.pickables, false);
      hit = first?.object.userData ?? null;
    }
    this.hover = hit;
    this.hoverHit = first ?? null; // bod zásahu – Architekt z neho určí hranu bludiska
    this.reels.forEach((r) => (r.hovered = hit?.reel === r.index));
    this.cabinet.hoverLever = Boolean(hit?.lever);
    this.renderer.domElement.style.cursor = hit ? 'pointer' : '';
  }

  /** Ovládanie kamery z klávesnice: šípky/A,D otáčajú, W,S približujú (vektory + delta čas). */
  updateKeyboard(dt) {
    const k = this.keyboard;
    const turn = (k.pressed('left') || k.pressed('A') ? 1 : 0) - (k.pressed('right') || k.pressed('D') ? 1 : 0);
    const zoom = (k.pressed('W') || k.pressed('up') ? 1 : 0) - (k.pressed('S') || k.pressed('down') ? 1 : 0);
    if (!turn && !zoom) return;
    this.camFlight = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta += turn * dt * 1.1;
    sph.radius = THREE.MathUtils.clamp(sph.radius * (1 - zoom * dt * 0.9), this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(sph));
  }

  // ------------------------------------------------------------------ animácie
  tween(duration, fn) {
    return new Promise((resolve) => this.tasks.push({ t: 0, duration, fn, resolve }));
  }

  wait(seconds) {
    return this.tween(seconds, () => {});
  }

  flyCamera(pos, target, duration = 1.4) {
    if (!this.autoCamera) return;
    this.camFlight = {
      t: 0,
      duration,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      pos: pos.clone(),
      target: target.clone(),
    };
  }

  /** Domovský pohľad – na úzkych obrazovkách odstúpi, aby sa zmestili všetky tri valce. */
  homePosition() {
    return HOME_POS.clone().sub(HOME_TARGET).multiplyScalar(this.homeScale ?? 1).add(HOME_TARGET);
  }

  cameraHome(duration = 1.4) {
    this.flyCamera(this.homePosition(), HOME_TARGET, duration);
  }

  /** Pohľad zblízka na pokladnicu (klik na ňu alebo kláves T); druhý klik vráti kameru domov. */
  toggleTreasuryView() {
    const near = this.camera.position.distanceTo(TREASURY_POS) < 4;
    if (near) return this.cameraHome(1.2);
    const auto = this.autoCamera;
    this.autoCamera = true;
    this.flyCamera(TREASURY_POS, TREASURY_TARGET, 1.5);
    this.autoCamera = auto;
  }

  setBalance(cents, instant = false) {
    this.treasury.setBalance(cents, instant);
  }

  /**
   * Bohatstvo mení celý svet: zlato (gold) pozlatí steny bludísk, podstavce, stĺpy a podlahu
   * a otepľuje svetlo; chudoba (poor) prinesie hrdzu, matné farby a šero.
   */
  applyWealth(w) {
    const gold = THREE.MathUtils.smoothstep(w, 0.6, 0.97);
    const poor = 1 - THREE.MathUtils.smoothstep(w, 0.06, 0.4);
    for (const r of this.reels) r.setWealth(gold, poor);
    this.cabinet.setWealth(gold, poor);
    this.floorMat.color.copy(WHITE).lerp(FLOOR_RICH, gold).lerp(FLOOR_POOR, poor);
    this.floorMat.metalness = 0.1 + gold * 0.5;
    this.floorMat.roughness = 0.82 - gold * 0.42;
    this.hemi.color.lerpColors(HEMI, HEMI_RICH, gold);
    this.hemi.intensity = 0.75 + gold * 0.3 - poor * 0.3;
    this.ambient.intensity = 0.35 - poor * 0.15;
    this.scene.fog.color.lerpColors(FOG, FOG_RICH, gold);
    this.scene.environmentIntensity = 0.55 + gold * 0.35 - poor * 0.25;
    this.renderer.toneMappingExposure = 1.05 + gold * 0.08 - poor * 0.15;
  }

  focusReel(i) {
    const x = REEL_X[i];
    this.flyCamera(new THREE.Vector3(x * 0.8, 25, 17), new THREE.Vector3(x, 1.5, -0.8), 1.6);
  }

  // ------------------------------------------------------------------ priebeh kola
  setSelected(i) {
    this.reels.forEach((r) => (r.selected = r.index === i));
  }

  /** Ukážkový režim pred stávkou – pomalé prehľadávanie ukážkových bludísk. */
  attract(round) {
    this.spot.intensity = 0;
    this.cabinet.mode = 'idle';
    this.attractRound = round;
    this.attractTick = 0;
    round.mazes.forEach((m, i) => {
      this.reels[i].setMaze(m, round.results[i]);
      this.reels[i].seeker.visible = true;
      this.reels[i].labelEl.classList.add('is-demo');
    });
  }

  async spin(round) {
    this.attractRound = null;
    this.spot.intensity = 0;
    this.cabinet.mode = 'spin';
    this.cameraHome(1.2);
    this.sfx?.lever();
    await this.cabinet.pull(this);
    await Promise.all(
      this.reels.map((reel, i) =>
        reel.spin(this, {
          delay: i * 0.18,
          spinTime: 1.0 + i * 0.42,
          turns: 2 + i,
          onSwap: () => {
            reel.labelEl.classList.remove('is-demo');
            reel.setMaze(round.mazes[i], round.results[i]);
          },
        }),
      ),
    );
    this.cabinet.mode = 'idle';
  }

  /** Preteky: globálny takt, každý algoritmus jedna expanzia za takt. Končí, keď prvý dosiahne cieľ. */
  race(round) {
    return new Promise((resolve) => {
      this.raceState = { round, tick: 0, lastK: 0, resolve };
    });
  }

  updateRace(dt) {
    const rs = this.raceState;
    if (!rs) return;
    const fast = this.keyboard.pressed('space') ? 4 : 1;
    rs.tick += dt * TICKS_PER_SECOND * this.raceSpeed * fast;
    const k = Math.min(Math.floor(rs.tick), rs.round.finishTick);
    if (k !== rs.lastK) {
      this.reels.forEach((r, i) => {
        r.setProgress(k);
        if (k <= r.result.expansions) this.sfx?.step(i);
      });
      rs.lastK = k;
      this.onTick?.(k, rs.round.finishTick);
    }
    if (k >= rs.round.finishTick) {
      this.raceState = null;
      rs.resolve();
    }
  }

  async finish(round, won) {
    const winners = round.winners;
    this.reels.forEach((r, i) => {
      const isWinner = winners.includes(i);
      const explored = Math.round((100 * r.k) / r.result.expansions);
      r.setOutcome(
        isWinner ? 'winner' : 'loser',
        isWinner ? `V CIELI · ${r.k} expanzií` : `STOP · ${r.k}/${r.result.expansions} (${explored} %)`,
      );
    });
    const focus = winners.length === 1 ? winners[0] : 1;
    this.spot.position.set(REEL_X[focus], 30, 8);
    this.spot.target.position.set(REEL_X[focus], 0, 0);
    this.tween(0.6, (t) => (this.spot.intensity = 1800 * t));
    if (winners.length === 1) this.focusReel(focus);
    if (won) {
      this.cabinet.mode = 'win';
      this.cabinet.winColor = new THREE.Color(ALGO_STYLE[round.pick].color);
    }
    await Promise.all(winners.map((i) => this.reels[i].showPath(this)));
    if (won) this.coins.burst(new THREE.Vector3(REEL_X[round.pick], 5, 0), round.payout >= 5 ? 160 : 90);
  }

  resetAfterRound() {
    this.cabinet.mode = 'idle';
  }

  // ------------------------------------------------------------------ slučka
  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // vzdialenosť, pri ktorej sa do šírky zmestí ±31 jednotiek (tri valce + páka)
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const needed = 31 / (Math.tan(halfFov) * this.camera.aspect);
    this.homeScale = Math.max(1, needed / HOME_POS.distanceTo(HOME_TARGET));
  }

  frame(timestamp) {
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const time = this.timer.getElapsed();

    for (const task of [...this.tasks]) {
      task.t += dt * this.timeScale;
      const p = Math.min(1, task.t / task.duration);
      task.fn(p);
      if (p >= 1) {
        this.tasks.splice(this.tasks.indexOf(task), 1);
        task.resolve();
      }
    }

    if (this.camFlight) {
      const f = this.camFlight;
      f.t += dt;
      const p = ease(Math.min(1, f.t / f.duration));
      this.camera.position.lerpVectors(f.fromPos, f.pos, p);
      this.controls.target.lerpVectors(f.fromTarget, f.target, p);
      if (p >= 1) this.camFlight = null;
    }

    if (this.attractRound) {
      this.attractTick += dt * 3;
      const loop = this.attractRound.finishTick + 10;
      const k = Math.floor(this.attractTick % loop);
      this.reels.forEach((r) => r.setProgress(Math.min(k, this.attractRound.finishTick)));
    }

    this.updateKeyboard(dt);
    this.updateRace(dt);
    this.controls.update();
    this.updatePicking();
    for (const r of this.reels) r.update(dt, time);
    this.cabinet.update(dt, time);
    this.coins.update(dt);
    this.treasury.update(dt, time);
    this.onFrame?.(dt, time);
    if (Math.abs(this.treasury.w - (this.appliedW ?? -1)) > 0.002) {
      this.appliedW = this.treasury.w;
      this.applyWealth(this.appliedW);
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  /** Úvodný prelet kamery. */
  intro() {
    this.flyCamera(this.homePosition(), HOME_TARGET, 2.6);
  }
}
