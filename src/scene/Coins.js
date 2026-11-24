/**
 * Dážď mincí pri výhre – jednoduchá fyzika (gravitácia, odraz od podlahy) nad InstancedMesh.
 */
import * as THREE from 'three';

const MAX = 180;
const GRAVITY = -26;

export class Coins {
  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.45, 0.45, 0.09, 28),
      new THREE.MeshStandardMaterial({ color: 0xffd25a, emissive: 0x6b4300, metalness: 0.85, roughness: 0.3 }),
      MAX,
    );
    this.mesh.castShadow = true;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.parts = [];
    this.dummy = new THREE.Object3D();
  }

  burst(origin, amount = 90) {
    for (let i = 0; i < amount && this.parts.length < MAX; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 7;
      this.parts.push({
        p: new THREE.Vector3(origin.x + (Math.random() - 0.5) * 3, origin.y + Math.random() * 2, origin.z + (Math.random() - 0.5) * 3),
        v: new THREE.Vector3(Math.cos(a) * s, 6 + Math.random() * 8, Math.sin(a) * s),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 14),
        life: 3.2 + Math.random() * 1.6,
      });
    }
  }

  update(dt) {
    const d = this.dummy;
    this.parts = this.parts.filter((c) => (c.life -= dt) > 0);
    this.parts.forEach((c, i) => {
      c.v.y += GRAVITY * dt;
      c.p.addScaledVector(c.v, dt);
      if (c.p.y < 0.05) {
        c.p.y = 0.05;
        c.v.y *= -0.35;
        c.v.x *= 0.7;
        c.v.z *= 0.7;
        c.w.multiplyScalar(0.6);
      }
      c.r.x += c.w.x * dt;
      c.r.y += c.w.y * dt;
      c.r.z += c.w.z * dt;
      d.position.copy(c.p);
      d.rotation.copy(c.r);
      d.scale.setScalar(Math.min(1, c.life * 2));
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    });
    this.mesh.count = this.parts.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
