/**
 * Procedurálne textúry (CanvasTexture) a skybox (CubeTexture zo 6 plátien).
 * Hra nepotrebuje žiadne externé obrázky – všetko sa kreslí pri štarte.
 */
import * as THREE from 'three';

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Deterministický šum, aby textúry vyzerali pri každom spustení rovnako. */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finish(c, { repeat = 1, srgb = true, anisotropy = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = anisotropy;
  return t;
}

/** Podlaha kasína – tmavé dlaždice s jemnou špárou. */
export function floorTexture() {
  const [c, g] = canvas(512);
  const r = prng(7);
  g.fillStyle = '#10141c';
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const l = 15 + r() * 7;
      g.fillStyle = `hsl(222 18% ${l}%)`;
      g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
    }
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.035})`;
    g.fillRect(r() * 512, r() * 512, 1.5, 1.5);
  }
  return finish(c, { repeat: 26 });
}

/** Steny bludiska – kartáčovaný kov s jasnou hornou hranou. */
export function wallTexture() {
  const [c, g] = canvas(128);
  const r = prng(3);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#e9eef6');
  grad.addColorStop(0.12, '#aab4c3');
  grad.addColorStop(1, '#6d7686');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.12})`;
    g.fillRect(0, r() * 128, 128, 1);
  }
  return finish(c);
}

/** Doska bludiska – tmavý plát s nitmi po obvode. */
export function boardTexture() {
  const [c, g] = canvas(512);
  const r = prng(11);
  g.fillStyle = '#1a2130';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = `rgba(160,180,220,${r() * 0.05})`;
    g.fillRect(r() * 512, r() * 512, 2, 2);
  }
  g.strokeStyle = 'rgba(200,215,240,0.25)';
  g.lineWidth = 6;
  g.strokeRect(10, 10, 492, 492);
  for (let i = 0; i < 8; i++) {
    for (const [x, y] of [[24 + i * 66, 24], [24 + i * 66, 488], [24, 24 + i * 66], [488, 24 + i * 66]]) {
      g.fillStyle = '#9aa8c0';
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
    }
  }
  return finish(c);
}

/** Šachovnicová cieľová vlajka. */
export function checkerTexture() {
  const [c, g] = canvas(64);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const t = finish(c, { anisotropy: 1 });
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Neónový nápis automatu. */
export function signTexture() {
  const [c, g] = canvas(1024, 256);
  g.clearRect(0, 0, 1024, 256);
  const neon = (text, x, y, size, color, blur) => {
    g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    for (const b of [blur, blur / 2, 0]) {
      g.shadowBlur = b;
      g.fillStyle = b ? color : '#fffdf2';
      g.fillText(text, x, y);
    }
  };
  neon('MAZE', 300, 112, 124, '#b6f36c', 38);
  neon('//', 512, 112, 124, '#ffbd73', 38);
  neon('RACE', 724, 112, 124, '#b5a2ff', 38);
  g.shadowBlur = 0;
  g.font = '700 30px Arial, sans-serif';
  g.fillStyle = '#d9e1ef';
  g.textAlign = 'center';
  g.fillText('B F S   ·   D F S   ·   A *      B L U D I S K O V Ý   S L O T', 512, 212);
  const t = finish(c, { anisotropy: 4 });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Žiarivá škvrna pre "lampy" a ciele (aditívne sprity). */
export function glowTexture() {
  const [c, g] = canvas(128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Skybox – nočná obloha s hviezdami a žiarou nad horizontom.
 * Poradie stien CubeTexture: +X, -X, +Y, -Y, +Z, -Z.
 */
export function skyboxTexture(size = 512) {
  const r = prng(42);
  const faces = [];
  for (let f = 0; f < 6; f++) {
    const [c, g] = canvas(size);
    const top = f === 2;
    const bottom = f === 3;
    if (top) {
      g.fillStyle = '#04060d';
      g.fillRect(0, 0, size, size);
    } else if (bottom) {
      g.fillStyle = '#05070b';
      g.fillRect(0, 0, size, size);
    } else {
      const grad = g.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#04060d');
      grad.addColorStop(0.55, '#0b1024');
      grad.addColorStop(0.8, '#231a3e');
      grad.addColorStop(0.92, '#3a2140');
      grad.addColorStop(1, '#0a0b12');
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
      // vzdialené "mesto" – siluety budov s oknami
      for (let x = 0; x < size; ) {
        const w = 14 + r() * 40;
        const h = size * (0.04 + r() * 0.09);
        g.fillStyle = '#07080e';
        g.fillRect(x, size - h, w, h);
        for (let k = 0; k < (w * h) / 160; k++) {
          g.fillStyle = r() < 0.5 ? 'rgba(255,200,120,0.55)' : 'rgba(140,170,255,0.45)';
          g.fillRect(x + 2 + r() * (w - 4), size - h + 3 + r() * (h - 6), 2, 2);
        }
        x += w + r() * 6;
      }
    }
    if (!bottom) {
      const stars = top ? 520 : 260;
      for (let i = 0; i < stars; i++) {
        const y = top ? r() * size : r() * size * 0.72;
        const a = 0.25 + r() * 0.75;
        const s = r() < 0.06 ? 2.2 : 1.1;
        g.fillStyle = `rgba(${200 + r() * 55},${210 + r() * 45},255,${a})`;
        g.fillRect(r() * size, y, s, s);
      }
    }
    faces.push(c);
  }
  const cube = new THREE.CubeTexture(faces);
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  return cube;
}
