/**
 * Skriňa automatu: zadná stena s neónovým nápisom, bežiace žiarovky, stĺpy a páka.
 */
import * as THREE from 'three';

const BULB_OFF = new THREE.Color('#3a2f22');
const BULB_ON = new THREE.Color('#ffd98a');
const GOLD = new THREE.Color(0xffc65a);
const CHROME = new THREE.Color(0xc4cede);
const RUST = new THREE.Color(0x6e5546);
const PANEL = new THREE.Color(0x141a26);
const PANEL_RICH = new THREE.Color(0x2b1c08);

export class Cabinet {
  constructor(textures) {
    this.group = new THREE.Group();
    this.mode = 'idle'; // idle | spin | win
    this.tmpC = new THREE.Color();

    const panelMat = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.7, metalness: 0.3 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc4cede, metalness: 1, roughness: 0.22 });
    this.panelMat = panelMat;
    this.chrome = chrome;

    const back = new THREE.Mesh(new THREE.BoxGeometry(76, 22, 1.2), panelMat);
    back.position.set(0, 10, -12.5);
    back.receiveShadow = true;
    this.group.add(back);

    for (const x of [-38.5, 38.5]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 22, 2.4), chrome);
      pillar.position.set(x, 10, -11.8);
      pillar.castShadow = true;
      this.group.add(pillar);
    }

    // Neónový nápis – MeshBasicMaterial bez tone mappingu, aby "svietil"
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 8.5),
      new THREE.MeshBasicMaterial({ map: textures.sign, transparent: true, toneMapped: false }),
    );
    sign.position.set(0, 14.6, -11.85);
    this.group.add(sign);

    // Žiarovky okolo nápisu – InstancedMesh s vlastnou farbou každej inštancie
    const pts = [];
    const w = 36;
    const h = 10.5;
    const step = 1.35;
    for (let x = -w / 2; x <= w / 2 + 1e-6; x += step) pts.push([x, h / 2], [x, -h / 2]);
    for (let y = -h / 2 + step; y < h / 2 - 1e-6; y += step) pts.push([-w / 2, y], [w / 2, y]);
    pts.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    this.bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.26, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      pts.length,
    );
    const m = new THREE.Matrix4();
    pts.forEach(([x, y], i) => {
      this.bulbs.setMatrixAt(i, m.makeTranslation(x, 14.6 + y, -11.7));
      this.bulbs.setColorAt(i, BULB_OFF);
    });
    this.group.add(this.bulbs);

    this.buildLever(chrome);
  }

  buildLever(chrome) {
    const lever = new THREE.Group();
    lever.position.set(31, 0, 3);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.2, 2.6), new THREE.MeshPhongMaterial({ color: 0x232b3b, shininess: 60 }));
    housing.position.y = 2.1;
    housing.castShadow = true;
    housing.receiveShadow = true;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.8, 32), chrome);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(0, 3.6, 0);
    this.arm = new THREE.Group(); // pivot páky
    this.arm.position.set(0, 3.6, 0);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6, 16), chrome);
    rod.position.y = 3;
    rod.castShadow = true;
    this.knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 32, 24),
      new THREE.MeshPhysicalMaterial({ color: 0xe0303a, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 }),
    );
    this.knob.position.y = 6.3;
    this.knob.castShadow = true;
    this.arm.add(rod, this.knob);
    this.arm.rotation.x = -0.32;
    lever.add(housing, hub, this.arm);
    this.lever = lever;
    this.leverPickables = [housing, rod, this.knob, hub];
    this.group.add(lever);
  }

  /** Pozlátenie skrine podľa bohatstva: gold, poor ∈ [0, 1]. */
  setWealth(gold, poor) {
    this.chrome.color.copy(CHROME).lerp(GOLD, gold).lerp(RUST, poor * 0.8);
    this.chrome.roughness = 0.22 + poor * 0.5;
    this.panelMat.color.lerpColors(PANEL, PANEL_RICH, gold);
    this.panelMat.metalness = 0.3 + gold * 0.5;
    this.panelMat.roughness = 0.7 - gold * 0.35;
    this.bulbBoost = 1 + gold * 0.6 - poor * 0.5;
  }

  async pull(world) {
    await world.tween(0.22, (t) => (this.arm.rotation.x = -0.32 + 1.35 * t * t));
    world.tween(0.6, (t) => (this.arm.rotation.x = 1.03 - 1.35 * (1 - (1 - t) ** 3)));
  }

  update(dt, time) {
    const n = this.bulbs.count;
    for (let i = 0; i < n; i++) {
      let on;
      if (this.mode === 'spin') on = (i + Math.floor(time * 22)) % 4 === 0;
      else if (this.mode === 'win') on = Math.floor(time * 8) % 2 === i % 2;
      else on = (i + Math.floor(time * 4)) % 8 < 2;
      const c = this.tmpC.copy(on ? BULB_ON : BULB_OFF);
      if (on) c.multiplyScalar(this.bulbBoost ?? 1);
      if (this.mode === 'win' && on && this.winColor) c.lerp(this.winColor, 0.6);
      this.bulbs.setColorAt(i, c);
    }
    this.bulbs.instanceColor.needsUpdate = true;
    this.knob.material.emissive.setRGB(this.hoverLever ? 0.25 : 0, 0, 0);
  }
}
