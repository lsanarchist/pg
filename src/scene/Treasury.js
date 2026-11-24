/**
 * Pokladnica pred automatom – 3D vizualizácia zostatku mincí.
 *
 * Bohatstvo w ∈ [0, 1] (logaritmická škála zostatku) riadi všetko naraz:
 *  - kopa zlata (zdeformovaná pologuľa) + mince na jej povrchu (InstancedMesh),
 *  - stĺpce mincí, rozsypané mince, pyramída zlatých tehiel (InstancedMesh),
 *  - truhlica (veko sa otvára, vnútri žiari zlato a PointLight),
 *  - poháre (LatheGeometry), drahokamy (MeshPhysicalMaterial), koruna,
 *  - iskry (Points, aditívne) pri bohatstve a prach (Points) pri chudobe,
 *  - tabuľa s počítadlom mincí a hodnosťou (CanvasTexture prekresľovaná za behu).
 */
import * as THREE from 'three';

export const RANKS = [
  { min: 0, name: 'BANKROT', color: '#ff5a5f' },
  { min: 20, name: 'ŽOBRÁK', color: '#8e96a3' },
  { min: 100, name: 'CHUDOBNÝ', color: '#a9b1bd' },
  { min: 500, name: 'HRÁČ', color: '#d9c7a0' },
  { min: 2000, name: 'ZÁMOŽNÝ', color: '#f2c96b' },
  { min: 5000, name: 'BOHÁČ', color: '#ffd04a' },
  { min: 15000, name: 'MAGNÁT', color: '#ffe17a' },
  { min: 40000, name: 'ZLATÝ KRÁĽ', color: '#fff0a8' },
];

const LOG_MIN = Math.log10(20);
const LOG_MAX = Math.log10(60000);
/** 1 000 mincí (štart) ≈ 0,49 – stred škály. */
export const wealthOf = (coins) => (coins <= 0 ? 0 : THREE.MathUtils.clamp((Math.log10(coins) - LOG_MIN) / (LOG_MAX - LOG_MIN), 0, 1));
export const rankOf = (coins) => RANKS.reduce((best, r, i) => (coins >= r.min ? i : best), 0);

const ramp = (x, a, b) => THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const PLINTH = new THREE.Color(0x1b1f2a);
const PLINTH_RICH = new THREE.Color(0x2a1d0a);

// rozloženie na podstavci (svetové súradnice; doska podstavca je vo výške TOP)
const CENTER_Z = 12.4;
const TOP = 1;
const MOUND = { R: 3.4, H: 2.9 };
const BARS_AT = new THREE.Vector3(-8.2, TOP, 12.2);
const CHEST_AT = new THREE.Vector3(8.2, TOP, 12.0);
const STACKS = [
  [-11.2, 9.8], [-5.2, 15.3], [-7.6, 15.5], [-11.0, 15.1],
  [11.2, 9.9], [5.2, 15.3], [7.8, 15.5], [4.9, 9.5],
];
const STACK_MAX = 16;
const MOUND_COINS = 540;
const LOOSE_COINS = 50;
const COIN_H = 0.075;

const rnd = (() => {
  let s = 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

/** Hrboľatý povrch kopy: θ okolo osi, φ od vrcholu (0) po okraj (π/2). */
function moundPoint(theta, phi, s, out) {
  const bump = 1 + 0.07 * Math.sin(5 * theta + 1.3) * Math.sin(6 * phi) + 0.05 * Math.sin(9 * theta - 6 * phi);
  const r = MOUND.R * Math.sin(phi) * bump * s;
  const y = MOUND.H * Math.cos(phi) ** 1.35 * bump * s;
  return out.set(r * Math.cos(theta), y, r * Math.sin(theta));
}

function coinFieldTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#9a6a12';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const r = 14 + rnd() * 12;
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      const grad = g.createRadialGradient(x + dx - r * 0.3, y + dy - r * 0.3, 1, x + dx, y + dy, r);
      grad.addColorStop(0, '#fff3b8');
      grad.addColorStop(0.55, '#f2bd45');
      grad.addColorStop(1, '#8a5a0c');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x + dx, y + dy, r, r * (0.55 + rnd() * 0.45), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(90,55,5,0.7)';
      g.lineWidth = 2;
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

export class Treasury {
  constructor(textures) {
    this.group = new THREE.Group();
    this.target = 0; // zostatok v minciach
    this.shown = 0; // animovaná hodnota počítadla
    this.w = 0;
    this.rank = 0;
    this.flash = 0;
    this.onRankChange = null;
    this.pickables = [];
    this.dummy = new THREE.Object3D();
    this.v = new THREE.Vector3();
    this.n = new THREE.Vector3();
    this.lastS = -1;
    this.lastStack = -1;

    this.gold = new THREE.MeshStandardMaterial({ color: 0xffd060, metalness: 1, roughness: 0.2, emissive: 0x8a5600, envMapIntensity: 1.6 });

    this.buildPlinth();
    this.buildMound();
    this.buildCoins();
    this.buildBars();
    this.buildChest();
    this.buildGoblets();
    this.buildGems();
    this.buildCrown();
    this.buildParticles(textures.glow);
    this.buildPlaque();

    this.light = new THREE.PointLight(0xffb347, 0, 26, 1.7);
    this.light.position.set(0, 7, CENTER_Z + 1);
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: textures.glow, color: 0xffb540, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
    );
    this.glow.scale.set(14, 7, 1);
    this.glow.position.set(0, TOP + 1.6, CENTER_Z - 1);
    this.group.add(this.light, this.glow);
  }

  // ------------------------------------------------------------------ stavba
  buildPlinth() {
    this.plinthMat = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, roughness: 0.35, metalness: 0.35 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(24.6, TOP, 7.4), this.plinthMat);
    plinth.position.set(0, TOP / 2, CENTER_Z);
    plinth.castShadow = plinth.receiveShadow = true;
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0x8c8f96, metalness: 1, roughness: 0.3 });
    const trim = new THREE.Mesh(new THREE.BoxGeometry(24.9, 0.12, 7.7), this.trimMat);
    trim.position.set(0, TOP, CENTER_Z);
    this.group.add(plinth, trim);
    this.pickables.push(plinth);
  }

  buildMound() {
    const geo = new THREE.SphereGeometry(1, 72, 28, 0, Math.PI * 2, 0, Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      moundPoint(Math.atan2(z, x), Math.acos(THREE.MathUtils.clamp(y, -1, 1)), 1, this.v);
      pos.setXYZ(i, this.v.x, this.v.y, this.v.z);
    }
    geo.computeVertexNormals();
    this.mound = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ map: coinFieldTexture(), metalness: 0.95, roughness: 0.32, emissive: 0x3a2200 }),
    );
    this.mound.position.set(0, TOP, CENTER_Z);
    this.mound.castShadow = this.mound.receiveShadow = true;
    this.group.add(this.mound);
    this.pickables.push(this.mound);
  }

  buildCoins() {
    const cap = MOUND_COINS + STACKS.length * STACK_MAX + LOOSE_COINS;
    this.coins = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.34, 0.34, COIN_H, 22),
      new THREE.MeshStandardMaterial({ color: 0xffd25a, emissive: 0x5a3800, metalness: 0.9, roughness: 0.28 }),
      cap,
    );
    this.coins.castShadow = true;
    this.coins.count = 0;
    this.group.add(this.coins);

    // parametre "slotov" – náhodné, ale pevné, aby kopa pri raste nepreskakovala
    this.moundSlots = Array.from({ length: MOUND_COINS }, () => ({
      theta: rnd() * Math.PI * 2,
      phi: Math.acos(1 - rnd() * 0.98),
      tilt: (rnd() - 0.5) * 1.1,
      spin: rnd() * Math.PI * 2,
    }));
    this.stackSlots = STACKS.map(() => ({ k: 0.45 + rnd() * 0.55, jitter: Array.from({ length: STACK_MAX }, () => [(rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.08]) }));
    this.looseSlots = [];
    while (this.looseSlots.length < LOOSE_COINS) {
      const x = (rnd() - 0.5) * 23.4;
      const z = CENTER_Z + (rnd() - 0.5) * 6.6;
      if (Math.hypot(x, z - CENTER_Z) < MOUND.R + 0.3) continue;
      if (Math.abs(x - BARS_AT.x) < 2 && Math.abs(z - BARS_AT.z) < 1.8) continue;
      if (Math.abs(x - CHEST_AT.x) < 2 && Math.abs(z - CHEST_AT.z) < 1.4) continue;
      this.looseSlots.push({ x, z, spin: rnd() * 6, tilt: (rnd() - 0.5) * 0.12 });
    }
  }

  buildBars() {
    const geo = new THREE.BoxGeometry(0.74, 0.42, 1.5);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * 0.72, p.getY(i), p.getZ(i) * 0.84);
    }
    geo.computeVertexNormals();
    this.bars = new THREE.InstancedMesh(geo, this.gold, 20);
    this.bars.castShadow = this.bars.receiveShadow = true;
    const m = new THREE.Matrix4();
    let i = 0;
    for (let layer = 0; layer < 4; layer++) {
      const n = 4 - layer;
      for (let row = 0; row < 2; row++) {
        for (let c = 0; c < n; c++) {
          m.makeRotationY((rnd() - 0.5) * 0.06).setPosition(
            BARS_AT.x + (c - (n - 1) / 2) * 0.8,
            TOP + 0.21 + layer * 0.42,
            BARS_AT.z + (row - 0.5) * 1.55 * (1 - layer * 0.12),
          );
          this.bars.setMatrixAt(i++, m);
        }
      }
    }
    this.bars.count = 0;
    this.group.add(this.bars);
  }

  buildChest() {
    const chest = new THREE.Group();
    chest.position.copy(CHEST_AT);
    chest.rotation.y = -0.22;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5b3419, roughness: 0.75, metalness: 0.05 });
    this.bandMat = new THREE.MeshStandardMaterial({ color: 0x6d6f74, metalness: 1, roughness: 0.35 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.6, 2.2), wood);
    body.position.y = 0.8;
    body.castShadow = body.receiveShadow = true;
    chest.add(body);
    for (const x of [-1.35, 1.35]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.64, 2.26), this.bandMat);
      band.position.set(x, 0.8, 0);
      chest.add(band);
    }
    // zlato vnútri – stúpa s bohatstvom
    this.chestFill = new THREE.Mesh(new THREE.BoxGeometry(3.15, 1, 1.95), this.mound.material);
    this.chestFill.position.y = 0.8;
    chest.add(this.chestFill);

    this.lid = new THREE.Group(); // pánt na zadnej hrane
    this.lid.position.set(0, 1.6, -1.1);
    const lidMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 3.4, 28, 1, false, 0, Math.PI), wood);
    lidMesh.rotation.z = Math.PI / 2;
    lidMesh.position.z = 1.1;
    lidMesh.castShadow = true;
    const lidBand = new THREE.Mesh(new THREE.CylinderGeometry(1.13, 1.13, 0.22, 28, 1, true, 0, Math.PI), this.bandMat);
    lidBand.material.side = THREE.DoubleSide;
    lidBand.rotation.z = Math.PI / 2;
    lidBand.position.z = 1.1;
    const lidBand2 = lidBand.clone();
    lidBand.position.x = -1.35;
    lidBand2.position.x = 1.35;
    this.lock = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.12), this.bandMat);
    this.lock.position.set(0, -0.05, 2.22);
    this.lid.add(lidMesh, lidBand, lidBand2, this.lock);
    chest.add(this.lid);

    this.chestLight = new THREE.PointLight(0xffc04a, 0, 9, 1.8);
    this.chestLight.position.set(0, 2.4, 0.4);
    chest.add(this.chestLight);
    this.chest = chest;
    this.group.add(chest);
    this.pickables.push(body);
  }

  buildGoblets() {
    const profile = [
      [0, 0], [0.5, 0], [0.52, 0.06], [0.16, 0.16], [0.09, 0.3], [0.08, 0.62], [0.16, 0.74],
      [0.42, 0.9], [0.5, 1.2], [0.52, 1.5], [0.47, 1.5], [0.44, 1.2], [0.36, 0.95], [0.1, 0.8], [0, 0.8],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const geo = new THREE.LatheGeometry(profile, 32);
    this.goblets = [[-10.9, 12.9], [11.0, 13.1]].map(([x, z]) => {
      const g = new THREE.Mesh(geo, this.gold);
      g.position.set(x, TOP, z);
      g.castShadow = true;
      this.group.add(g);
      return g;
    });
  }

  buildGems() {
    const palette = [0xff2a55, 0x2bff9a, 0x3a7bff, 0xc04dff, 0xfff0f0];
    this.gems = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.04, clearcoat: 1, iridescence: 0.7, emissive: 0x1a1a1a }),
      24,
    );
    this.gemSlots = Array.from({ length: 24 }, (_, i) => {
      this.gems.setColorAt(i, new THREE.Color(palette[i % palette.length]));
      return { theta: rnd() * Math.PI * 2, phi: 0.35 + rnd() * 1.05, rot: new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3) };
    });
    this.gems.count = 0;
    this.gems.castShadow = true;
    this.group.add(this.gems);
  }

  buildCrown() {
    const crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.6, 0.48, 40, 1, true), this.gold);
    band.material = this.gold.clone();
    band.material.side = THREE.DoubleSide;
    crown.add(band);
    const velvet = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8a0f2a }));
    velvet.position.y = 0.05;
    crown.add(velvet);
    const ruby = new THREE.MeshPhysicalMaterial({ color: 0xff2040, roughness: 0.05, clearcoat: 1, emissive: 0x400010 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.55, 12), this.gold);
      spike.position.set(Math.cos(a) * 0.68, 0.5, Math.sin(a) * 0.68);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), ruby);
      gem.position.set(Math.cos(a) * 0.68, 0.82, Math.sin(a) * 0.68);
      crown.add(spike, gem);
    }
    const cross = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), ruby);
    cross.position.y = 0.75;
    crown.add(cross);
    crown.traverse((o) => (o.castShadow = true));
    crown.scale.setScalar(0);
    this.crown = crown;
    this.group.add(crown);
  }

  buildParticles(glowTex) {
    const N = 90;
    const pos = new Float32Array(N * 3);
    this.sparkPhase = [];
    for (let i = 0; i < N; i++) {
      const spots = [[0, CENTER_Z, 3.4, 3.2], [CHEST_AT.x, CHEST_AT.z, 1.8, 2.4], [BARS_AT.x, BARS_AT.z, 1.8, 1.8]];
      const [x, z, r, h] = spots[i % 3 === 0 && i > 30 ? 1 + (i % 2) : 0];
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * r;
      pos.set([x + Math.cos(a) * d, TOP + 0.3 + rnd() * h, z + Math.sin(a) * d], i * 3);
      this.sparkPhase.push([rnd() * 10, 1.5 + rnd() * 3]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.sparks = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.9, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    this.group.add(this.sparks);

    const D = 70;
    this.dustBase = new Float32Array(D * 3);
    for (let i = 0; i < D; i++) this.dustBase.set([(rnd() - 0.5) * 26, rnd() * 6, CENTER_Z + (rnd() - 0.5) * 9], i * 3);
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(this.dustBase.slice(), 3));
    this.dust = new THREE.Points(
      dGeo,
      new THREE.PointsMaterial({ size: 0.5, map: glowTex, color: 0x9da3ad, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.group.add(this.dust);
  }

  buildPlaque() {
    this.plaqueCanvas = document.createElement('canvas');
    this.plaqueCanvas.width = 1024;
    this.plaqueCanvas.height = 300;
    this.plaqueTex = new THREE.CanvasTexture(this.plaqueCanvas);
    this.plaqueTex.colorSpace = THREE.SRGBColorSpace;
    this.plaqueTex.anisotropy = 8;
    const W = 8.4;
    const H = (W * 300) / 1024;
    const plaque = new THREE.Group();
    plaque.position.set(0, 1.05, 16.8);
    plaque.rotation.x = -0.95;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: this.plaqueTex, toneMapped: false }));
    face.position.z = 0.07;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.35, H + 0.35, 0.12), this.trimMat);
    frame.castShadow = true;
    plaque.add(frame, face);
    this.plaque = plaque;
    this.group.add(plaque);
    this.pickables.push(face, frame);
  }

  drawPlaque(coins) {
    const g = this.plaqueCanvas.getContext('2d');
    const W = 1024;
    const H = 300;
    const rank = RANKS[rankOf(coins)];
    const rich = smooth(this.w, 0.45, 0.95);
    const broke = coins < 20;
    g.clearRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, broke ? '#1d1012' : `rgb(${20 + rich * 26},${18 + rich * 14},${16 - rich * 6})`);
    bg.addColorStop(1, '#07080c');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = rank.color;
    g.lineWidth = 8;
    g.strokeRect(12, 12, W - 24, H - 24);
    g.globalAlpha = 0.35;
    g.strokeRect(28, 28, W - 56, H - 56);
    g.globalAlpha = 1;

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = rank.color;
    g.font = '800 44px "Arial Black", Arial, sans-serif';
    if ('letterSpacing' in g) g.letterSpacing = '10px';
    g.fillText(`★ ${rank.name} ★`, W / 2, 72);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    const num = Math.floor(coins).toLocaleString('sk-SK');
    g.font = '900 136px "Arial Black", Arial, sans-serif';
    const tw = g.measureText(num).width;
    const unitW = 170;
    const x0 = W / 2 - (tw + unitW) / 2;
    const grad = g.createLinearGradient(0, 120, 0, 260);
    if (broke) {
      grad.addColorStop(0, '#ffb3b3');
      grad.addColorStop(1, '#a3323a');
    } else if (this.w < 0.3) {
      grad.addColorStop(0, '#e6e9ef');
      grad.addColorStop(1, '#717887');
    } else {
      grad.addColorStop(0, '#fff6c8');
      grad.addColorStop(0.5, '#ffcb45');
      grad.addColorStop(1, '#b8780e');
    }
    g.shadowColor = broke ? '#ff2a3a' : rank.color;
    g.shadowBlur = 10 + rich * 30;
    g.fillStyle = grad;
    g.textAlign = 'left';
    g.fillText(num, x0, 192);
    g.shadowBlur = 0;
    g.font = '800 46px Arial, sans-serif';
    g.fillStyle = '#d8dde6';
    g.fillText('MINCÍ', x0 + tw + 20, 210);
    this.plaqueTex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ stav
  /** Nový zostatok (v centoch). instant = bez animácie počítadla. */
  setBalance(cents, instant = false) {
    this.target = Math.max(0, cents / 100);
    if (instant) {
      this.shown = this.target;
      this.rank = rankOf(this.shown);
      this.lastDrawn = null;
    }
  }

  layoutCoins(s, stackF, looseF) {
    const d = this.dummy;
    const up = new THREE.Vector3(0, 1, 0);
    let i = 0;
    const visibleMound = s > 0.02 ? Math.round(MOUND_COINS * Math.min(1, s * s * 1.15)) : 0;
    for (let k = 0; k < visibleMound; k++) {
      const slot = this.moundSlots[k];
      moundPoint(slot.theta, slot.phi, s, this.v);
      this.n.set(this.v.x / (MOUND.R * MOUND.R), this.v.y / (MOUND.H * MOUND.H) + 0.02, this.v.z / (MOUND.R * MOUND.R)).normalize();
      d.position.set(this.v.x, this.v.y + TOP, this.v.z + CENTER_Z).addScaledVector(this.n, 0.03);
      d.quaternion.setFromUnitVectors(up, this.n);
      d.rotateX(slot.tilt);
      d.rotateY(slot.spin);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.coins.setMatrixAt(i++, d.matrix);
    }
    STACKS.forEach(([x, z], j) => {
      const slot = this.stackSlots[j];
      const h = Math.round(STACK_MAX * stackF * slot.k);
      for (let k = 0; k < h; k++) {
        const [jx, jz] = slot.jitter[k];
        d.position.set(x + jx, TOP + COIN_H / 2 + k * COIN_H, z + jz);
        d.rotation.set(0, k * 0.7, 0);
        d.updateMatrix();
        this.coins.setMatrixAt(i++, d.matrix);
      }
    });
    const loose = Math.round(LOOSE_COINS * looseF);
    for (let k = 0; k < loose; k++) {
      const slot = this.looseSlots[k];
      d.position.set(slot.x, TOP + COIN_H / 2 + 0.01, slot.z);
      d.rotation.set(slot.tilt, slot.spin, slot.tilt * 0.5);
      d.updateMatrix();
      this.coins.setMatrixAt(i++, d.matrix);
    }
    this.coins.count = i;
    this.coins.instanceMatrix.needsUpdate = true;

    // drahokamy v kope
    const gemN = Math.round(24 * ramp(this.w, 0.6, 0.92));
    for (let k = 0; k < gemN; k++) {
      const slot = this.gemSlots[k];
      moundPoint(slot.theta, slot.phi, s, this.v);
      d.position.set(this.v.x, this.v.y + TOP + 0.12, this.v.z + CENTER_Z);
      d.rotation.copy(slot.rot);
      d.updateMatrix();
      this.gems.setMatrixAt(k, d.matrix);
    }
    this.gems.count = gemN;
    this.gems.instanceMatrix.needsUpdate = true;
  }

  update(dt, time) {
    // počítadlo sa "dokotúľa" k cieľu
    const diff = this.target - this.shown;
    this.shown = Math.abs(diff) < 0.5 ? this.target : this.shown + diff * (1 - Math.exp(-dt * 2.6));
    this.w = wealthOf(this.shown);
    const w = this.w;

    const rank = rankOf(this.shown);
    if (rank !== this.rank) {
      const up = rank > this.rank;
      this.rank = rank;
      this.flash = 1;
      this.onRankChange?.(RANKS[rank], up);
    }
    this.flash = Math.max(0, this.flash - dt * 0.8);

    const shownInt = Math.floor(this.shown);
    if (shownInt !== this.lastDrawn) {
      this.lastDrawn = shownInt;
      this.drawPlaque(this.shown);
    }

    // kopa + mince
    const s = this.shown <= 0 ? 0 : Math.max(0.12, ramp(w, 0.02, 0.92) ** 0.8);
    const stackF = ramp(w, 0.12, 0.7);
    const looseF = this.shown <= 0 ? 0 : Math.max(0.04, ramp(w, 0.0, 0.45));
    const key = Math.round(s * 500) + Math.round(stackF * 160) * 1000 + Math.round(looseF * 50) * 1e6 + Math.round(w * 300) * 1e8;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.mound.visible = s > 0.02;
      this.mound.scale.setScalar(Math.max(s, 1e-3));
      this.layoutCoins(s, stackF, looseF);
    }

    // zlaté tehly
    this.bars.count = Math.round(20 * ramp(w, 0.42, 0.85));

    // truhlica
    const open = smooth(w, 0.22, 0.6);
    this.lid.rotation.x = -open * 1.9 + Math.sin(time * 2.2) * 0.015 * open;
    const fill = ramp(w, 0.28, 0.75);
    this.chestFill.visible = fill > 0.01;
    this.chestFill.scale.y = Math.max(0.01, fill * 1.15);
    this.chestFill.position.y = 0.05 + (fill * 1.15) / 2;
    this.chestLight.intensity = fill * 14 * (0.85 + 0.15 * Math.sin(time * 3));
    this.lock.visible = open < 0.05;

    // poháre a koruna
    const gob = smooth(w, 0.55, 0.7);
    for (const g of this.goblets) g.scale.setScalar(Math.max(1e-3, gob));
    const crownF = smooth(w, 0.86, 0.95);
    this.crown.visible = crownF > 0.01;
    this.crown.scale.setScalar(Math.max(1e-3, crownF * 1.25));
    this.crown.position.set(0, TOP + MOUND.H * s + 0.35 + Math.sin(time * 1.6) * 0.12, CENTER_Z);
    this.crown.rotation.y = time * 0.5;

    // svetlo, žiara, iskry
    const rich = smooth(w, 0.35, 1);
    this.light.intensity = rich * 140 * (1 + this.flash * 1.5);
    this.glow.material.opacity = rich * 0.45 + this.flash * 0.4;
    const sparkN = Math.round(90 * ramp(w, 0.4, 1));
    this.sparks.geometry.setDrawRange(0, sparkN);
    const col = this.sparks.geometry.attributes.color;
    for (let i = 0; i < sparkN; i++) {
      const [ph, sp] = this.sparkPhase[i];
      const b = Math.max(0, Math.sin(time * sp + ph)) ** 8 * (1 + this.flash * 2);
      col.setXYZ(i, b, b * 0.82, b * 0.45);
    }
    col.needsUpdate = true;

    // prach chudoby
    const poor = 1 - smooth(w, 0.06, 0.38);
    this.dust.visible = poor > 0.01;
    this.dust.material.opacity = poor * 0.4;
    if (this.dust.visible) {
      const p = this.dust.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const b = i * 3;
        p.setXYZ(
          i,
          this.dustBase[b] + Math.sin(time * 0.3 + i) * 0.6,
          (this.dustBase[b + 1] + time * 0.12 * (0.5 + (i % 5) * 0.2)) % 6,
          this.dustBase[b + 2] + Math.cos(time * 0.25 + i * 1.7) * 0.6,
        );
      }
      p.needsUpdate = true;
    }

    // materiály podstavca: tmavý kameň → zlatý lem
    this.trimMat.color.setHex(0x8c8f96).lerp(this.gold.color, smooth(w, 0.3, 0.8));
    this.bandMat.color.setHex(0x6d6f74).lerp(this.gold.color, smooth(w, 0.4, 0.85));
    this.plinthMat.color.lerpColors(PLINTH, PLINTH_RICH, rich);
  }

  /** Stred kopy – sem lietajú mince pri povýšení. */
  get top() {
    return new THREE.Vector3(0, TOP + MOUND.H + 0.5, CENTER_Z);
  }
}
