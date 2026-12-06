import * as THREE from 'three';
import { GeoBuilder, lowpolyMaterial } from './geo.js';

// ---------- raw prefabs: { pos:[], col:[] } at origin, y up, merged into chunk meshes ----------
const cache = {};
const prefab = (name, fn) => {
  if (!cache[name]) {
    const g = new GeoBuilder();
    fn(g);
    cache[name] = { pos: g.pos, col: g.col };
  }
  return cache[name];
};

export const PF = {
  pine: () => prefab('pine', (g) => {
    g.box(0, 0.8, 0, 0.32, 1.6, 0.32, [0.25, 0.17, 0.11]);
    g.cyl(0, 1.2, 0, 0, 1.7, 2.6, 6, [0.1, 0.2, 0.11]);
    g.cyl(0, 2.8, 0, 0, 1.35, 2.4, 6, [0.11, 0.22, 0.12], { rot: 0.5 });
    g.cyl(0, 4.3, 0, 0, 0.95, 2.2, 6, [0.12, 0.24, 0.13]);
  }),
  snowPine: () => prefab('snowPine', (g) => {
    g.box(0, 0.8, 0, 0.32, 1.6, 0.32, [0.22, 0.16, 0.11]);
    g.cyl(0, 1.2, 0, 0, 1.7, 2.6, 6, [0.72, 0.78, 0.78]);
    g.cyl(0, 2.8, 0, 0, 1.35, 2.4, 6, [0.8, 0.85, 0.85], { rot: 0.5 });
    g.cyl(0, 4.3, 0, 0, 0.95, 2.2, 6, [0.88, 0.9, 0.92]);
  }),
  birchY: () => prefab('birchY', (g) => {
    g.box(0, 2, 0, 0.26, 4, 0.26, [0.8, 0.78, 0.7]);
    for (let i = 0; i < 4; i++) g.box(0, 0.8 + i * 0.9, 0.14, 0.27, 0.12, 0.05, [0.12, 0.12, 0.11]);
    g.cyl(0, 3.0, 0, 0.5, 1.8, 1.6, 7, [0.72, 0.52, 0.13]);
    g.cyl(0.5, 4.1, 0.2, 0, 1.1, 1.3, 6, [0.78, 0.58, 0.14]);
    g.cyl(-0.4, 3.7, -0.3, 0, 1.0, 1.2, 6, [0.66, 0.46, 0.12]);
  }),
  birchG: () => prefab('birchG', (g) => {
    g.box(0, 2, 0, 0.26, 4, 0.26, [0.8, 0.78, 0.7]);
    for (let i = 0; i < 4; i++) g.box(0, 0.8 + i * 0.9, 0.14, 0.27, 0.12, 0.05, [0.12, 0.12, 0.11]);
    g.cyl(0, 3.0, 0, 0.5, 1.8, 1.6, 7, [0.25, 0.36, 0.13]);
    g.cyl(0.5, 4.1, 0.2, 0, 1.1, 1.3, 6, [0.3, 0.42, 0.14]);
    g.cyl(-0.4, 3.7, -0.3, 0, 1.0, 1.2, 6, [0.22, 0.32, 0.12]);
  }),
  bare: () => prefab('bare', (g) => {
    g.box(0, 1.8, 0, 0.3, 3.6, 0.3, [0.2, 0.17, 0.15]);
    g.beam(0, 2.4, 0, 1.0, 3.8, 0.3, 0.12, [0.2, 0.17, 0.15]);
    g.beam(0, 2.9, 0, -0.9, 4.2, -0.4, 0.1, [0.2, 0.17, 0.15]);
    g.beam(0, 3.4, 0, 0.1, 4.6, -0.8, 0.09, [0.2, 0.17, 0.15]);
  }),
  oak: () => prefab('oak', (g) => {
    g.box(0, 1.2, 0, 0.55, 2.4, 0.55, [0.22, 0.16, 0.11]);
    g.cyl(0, 2.0, 0, 1.6, 2.6, 1.6, 8, [0.2, 0.3, 0.12]);
    g.cyl(0, 3.5, 0, 0.3, 1.8, 1.5, 8, [0.24, 0.34, 0.13], { rot: 0.3 });
  }),
  bush: () => prefab('bush', (g) => {
    g.cyl(0, 0, 0, 0.35, 0.85, 0.8, 6, [0.28, 0.33, 0.13]);
  }),
  dry: () => prefab('dry', (g) => {
    g.cyl(0, 0, 0, 0.3, 0.7, 0.9, 5, [0.5, 0.42, 0.2]);
  }),
  rock: () => prefab('rock', (g) => {
    g.box(0, 0.35, 0, 1.2, 0.7, 0.9, [0.4, 0.4, 0.38], { top: [0.6, 0.7], ry: 0.4, rz: 0.1 });
    g.box(0.5, 0.2, 0.3, 0.6, 0.4, 0.5, [0.46, 0.45, 0.42], { top: [0.7, 0.6], ry: 1.1 });
  }),
  pole: () => prefab('pole', (g) => {
    g.box(0, 3.75, 0, 0.26, 7.5, 0.26, [0.3, 0.25, 0.2]);
    g.box(0, 7.0, 0, 2.4, 0.14, 0.14, [0.27, 0.22, 0.18]);
    g.box(-1.0, 7.18, 0, 0.1, 0.22, 0.1, [0.7, 0.7, 0.65]);
    g.box(1.0, 7.18, 0, 0.1, 0.22, 0.1, [0.7, 0.7, 0.65]);
    g.beam(-0.6, 6.2, 0, 0, 6.7, 0, 0.1, [0.27, 0.22, 0.18]);
    g.beam(0.6, 6.2, 0, 0, 6.7, 0, 0.1, [0.27, 0.22, 0.18]);
  }),
  hutBlue: () => hut('hutBlue', [0.28, 0.4, 0.5]),
  hutGreen: () => hut('hutGreen', [0.32, 0.42, 0.3]),
  hutYellow: () => hut('hutYellow', [0.62, 0.52, 0.28]),
  hutBrown: () => hut('hutBrown', [0.38, 0.27, 0.19]),
  fence: () => prefab('fence', (g) => {
    for (let i = 0; i <= 2; i++) g.box(-1.5 + i * 1.5, 0.6, 0, 0.12, 1.2, 0.12, [0.33, 0.28, 0.22]);
    g.box(0, 0.45, 0, 3.1, 0.1, 0.05, [0.4, 0.35, 0.28]);
    g.box(0, 0.9, 0, 3.1, 0.1, 0.05, [0.4, 0.35, 0.28]);
  }),
  rail: () => prefab('rail', (g) => {
    g.box(0, 0.62, 0, 4.0, 0.3, 0.08, [0.62, 0.62, 0.6]);
    g.box(-1.8, 0.35, 0, 0.1, 0.7, 0.1, [0.4, 0.4, 0.4]);
    g.box(1.8, 0.35, 0, 0.1, 0.7, 0.1, [0.4, 0.4, 0.4]);
  }),
  hay: () => prefab('hay', (g) => {
    g.cyl(0, 0, 0, 1.0, 1.5, 2.0, 8, [0.62, 0.5, 0.22]);
  }),
  signWarn: () => prefab('signWarn', (g) => {
    g.box(0, 1.2, 0, 0.07, 2.4, 0.07, [0.45, 0.45, 0.45]);
    g.box(0, 2.35, 0.05, 0.95, 0.95, 0.04, [0.75, 0.1, 0.08], { rz: Math.PI / 4 });
    g.box(0, 2.35, 0.08, 0.6, 0.6, 0.04, [0.85, 0.85, 0.82], { rz: Math.PI / 4 });
    g.box(0, 2.3, 0.1, 0.12, 0.35, 0.03, [0.1, 0.1, 0.1]);
  }),
  signSpeed: () => prefab('signSpeed', (g) => {
    g.box(0, 1.2, 0, 0.07, 2.4, 0.07, [0.45, 0.45, 0.45]);
    g.cyl(0, 2.0, 0.05, 0.4, 0.4, 0.05, 10, [0.75, 0.1, 0.08]);
    g.box(0, 2.4, 0.08, 0.5, 0.5, 0.04, [0.88, 0.88, 0.85], { top: [1, 1] });
  }),
  stop: () => prefab('stop', (g) => {
    g.box(0, 1.2, 0, 0.07, 2.4, 0.07, [0.45, 0.45, 0.45]);
    g.cyl(0, 2.1, 0, 0.42, 0.42, 0.06, 8, [0.72, 0.1, 0.08], { rot: 0.4 });
    g.box(0, 2.3, 0.06, 0.55, 0.1, 0.03, [0.9, 0.9, 0.9]);
  }),
  busStop: () => prefab('busStop', (g) => {
    g.box(-1.4, 1.2, 0, 0.1, 2.4, 0.1, [0.4, 0.4, 0.38]);
    g.box(1.4, 1.2, 0, 0.1, 2.4, 0.1, [0.4, 0.4, 0.38]);
    g.box(0, 2.45, 0, 3.2, 0.12, 1.3, [0.5, 0.2, 0.15]);
    g.box(0, 1.2, -0.55, 2.8, 1.8, 0.05, [0.4, 0.5, 0.52]);
    g.box(0, 0.5, -0.2, 2.2, 0.08, 0.4, [0.35, 0.26, 0.18]);
  }),
  billboard: () => prefab('billboard', (g) => {
    g.box(-2, 2.5, 0, 0.2, 5, 0.2, [0.3, 0.3, 0.3]);
    g.box(2, 2.5, 0, 0.2, 5, 0.2, [0.3, 0.3, 0.3]);
    g.box(0, 5.2, 0, 6, 2.6, 0.15, [0.5, 0.48, 0.42]);
    g.box(0, 5.2, 0.1, 5.4, 2.0, 0.05, [0.55, 0.2, 0.15]);
    g.box(-1, 5.4, 0.14, 2.4, 0.5, 0.03, [0.85, 0.82, 0.7]);
  }),
  // roadside delineator: white post, black band, red reflector — evenly spaced posts are the strongest speed cue there is
  post: () => prefab('post', (g) => {
    g.box(0, 0.45, 0, 0.1, 0.9, 0.1, [0.82, 0.82, 0.78]);
    g.box(0, 0.62, 0, 0.105, 0.12, 0.105, [0.08, 0.08, 0.08]);
    g.box(0, 0.78, 0.05, 0.07, 0.1, 0.02, [0.9, 0.12, 0.08]);
  }),
  km: () => prefab('km', (g) => {
    g.box(0, 0.5, 0, 0.3, 1.0, 0.16, [0.85, 0.85, 0.8]);
    g.box(0, 0.95, 0, 0.3, 0.12, 0.17, [0.75, 0.15, 0.1]);
  }),
  barrel: () => prefab('barrel', (g) => {
    g.cyl(0, 0, 0, 0.29, 0.31, 0.9, 8, [0.62, 0.22, 0.12]);
    g.cyl(0, 0.4, 0, 0.32, 0.32, 0.06, 8, [0.45, 0.16, 0.1]);
  }),
  crate: () => prefab('crate', (g) => {
    g.box(0, 0.3, 0, 0.7, 0.6, 0.7, [0.46, 0.36, 0.22]);
    g.box(0, 0.3, 0.36, 0.72, 0.1, 0.02, [0.3, 0.22, 0.14]);
  }),
  log: () => prefab('log', (g) => {
    g.box(0, 0.25, 0, 3.2, 0.5, 0.5, [0.3, 0.22, 0.16], { top: [0.8, 0.8] });
  }),
  cow: () => prefab('cow', (g) => {
    const w = [0.88, 0.86, 0.82], k = [0.12, 0.1, 0.1];
    g.box(0, 1.0, 0, 0.8, 0.85, 1.9, w);
    g.box(0.41, 1.1, -0.2, 0.05, 0.5, 0.6, k);
    g.box(-0.41, 1.15, 0.35, 0.05, 0.45, 0.5, k);
    g.box(0, 1.25, -1.1, 0.5, 0.6, 0.55, w);
    g.box(0, 1.1, -1.4, 0.3, 0.3, 0.2, [0.55, 0.4, 0.38]);
    g.box(0.25, 1.6, -1.05, 0.08, 0.2, 0.08, [0.8, 0.78, 0.7]);
    g.box(-0.25, 1.6, -1.05, 0.08, 0.2, 0.08, [0.8, 0.78, 0.7]);
    for (const [x, z] of [[0.28, -0.7], [-0.28, -0.7], [0.28, 0.7], [-0.28, 0.7]]) g.box(x, 0.3, z, 0.16, 0.6, 0.16, [0.7, 0.68, 0.64]);
    g.box(0, 1.2, 1.0, 0.06, 0.6, 0.06, k);
  }),
  panel: () => panelBlock(),
  arch: () => prefab('arch', (g) => {
    g.box(-5.2, 3, 0, 0.5, 6, 0.5, [0.55, 0.55, 0.55]);
    g.box(5.2, 3, 0, 0.5, 6, 0.5, [0.55, 0.55, 0.55]);
    g.box(0, 6.0, 0, 11.4, 1.2, 0.4, [0.8, 0.8, 0.78]);
    for (let i = 0; i < 12; i++) g.box(-5 + i * 0.9 + 0.45, 6.0, 0.22, 0.45, 0.6, 0.04, i % 2 ? [0.05, 0.05, 0.05] : [0.95, 0.95, 0.95]);
  }),
  archCp: () => prefab('archCp', (g) => {
    g.box(-5.2, 2.6, 0, 0.35, 5.2, 0.35, [0.7, 0.55, 0.15]);
    g.box(5.2, 2.6, 0, 0.35, 5.2, 0.35, [0.7, 0.55, 0.15]);
    g.box(0, 5.2, 0, 11.2, 0.9, 0.3, [0.9, 0.72, 0.12]);
    g.box(0, 5.2, 0.17, 10, 0.45, 0.04, [0.12, 0.1, 0.08]);
  }),
};

function hut(name, wall) {
  return prefab(name, (g) => {
    g.box(0, 1.3, 0, 6.0, 2.6, 4.4, wall);
    g.box(0, 2.62, 0, 6.1, 0.08, 4.5, [wall[0] * 0.55, wall[1] * 0.55, wall[2] * 0.55]); // wall plate: roof sits on it, no gap
    // roof: only a small overhang (0.3 m) so the eaves look attached to the walls, not floating above them
    g.gable(0, 2.66, 0, 6.6, 1.5, 5.0, [0.3, 0.3, 0.32], 0.2);
    g.box(1.2, 3.9, 0.6, 0.5, 1.4, 0.5, [0.45, 0.25, 0.2]);   // chimney, rooted in the roof slope
    for (const x of [-1.8, 0, 1.8]) {
      g.box(x, 1.5, 2.22, 0.8, 0.9, 0.06, [0.68, 0.7, 0.72]);
      g.box(x, 1.5, 2.25, 0.7, 0.8, 0.04, [0.08, 0.1, 0.12]);
    }
    g.box(2.3, 0.9, -2.22, 0.9, 1.8, 0.05, [0.35, 0.22, 0.14]);
  });
}

function panelBlock() {
  return prefab('panel', (g) => {
    const L = 36, H = 15, D = 11;
    g.box(0, H / 2, 0, L, H, D, [0.56, 0.55, 0.5]);
    g.box(0, H + 0.1, 0, L + 0.4, 0.25, D + 0.4, [0.3, 0.3, 0.3]);
    for (let f = 0; f < 5; f++) {
      g.box(0, f * 3 + 0.05, 0, L + 0.05, 0.12, D + 0.05, [0.45, 0.44, 0.41]);
      for (let i = 0; i < 9; i++) {
        const x = -L / 2 + 2.2 + i * 3.9;
        const lit = (i * 7 + f * 3) % 5 === 0;
        const c = lit ? [0.82, 0.7, 0.35] : [0.1, 0.12, 0.15];
        g.box(x, f * 3 + 1.8, D / 2 + 0.03, 1.5, 1.4, 0.06, c);
        g.box(x, f * 3 + 1.8, -D / 2 - 0.03, 1.5, 1.4, 0.06, c);
      }
    }
    g.box(L / 2 + 0.02, 7, 0, 0.05, 14, 6, [0.42, 0.42, 0.4]);
  });
}

// instance a raw prefab into a merged target
export function addPrefab(target, pf, x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx, tint = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const p = pf.pos, col = pf.col;
  for (let i = 0; i < p.length; i += 3) {
    const px = p[i] * sx, py = p[i + 1] * sy, pz = p[i + 2] * sz;
    target.pos.push(x + px * c + pz * s, y + py, z - px * s + pz * c);
    target.col.push(col[i] * tint, col[i + 1] * tint, col[i + 2] * tint);
  }
}

export function geometryFrom(target) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(target.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(target.col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// ---------- vehicles (dynamic meshes) ----------
const VEHICLES = {
  lada: { len: 4.1, wid: 1.62, mass: 1000, speed: [8, 17] },
  wagon: { len: 4.2, wid: 1.62, mass: 1100, speed: [9, 18] },
  uaz: { len: 4.0, wid: 1.9, mass: 1700, speed: [8, 16] },
  kamaz: { len: 7.6, wid: 2.5, mass: 9000, speed: [7, 14] },
  bus: { len: 10.4, wid: 2.5, mass: 9500, speed: [5, 12] },
  moskvich: { len: 4.3, wid: 1.6, mass: 1100, speed: [8, 16] },
};
export const VEHICLE_TYPES = VEHICLES;

const PAINT = [
  [0.6, 0.12, 0.1], [0.12, 0.28, 0.2], [0.55, 0.52, 0.42], [0.16, 0.2, 0.4], [0.6, 0.45, 0.12],
  [0.3, 0.32, 0.3], [0.7, 0.68, 0.62], [0.38, 0.12, 0.2], [0.25, 0.4, 0.45], [0.44, 0.24, 0.1],
];
export const randomPaint = (r) => PAINT[Math.floor(r() * PAINT.length)];

function sedan(g, paint, o = {}) {
  const dark = [0.08, 0.09, 0.1], glass = [0.14, 0.18, 0.2], rust = [0.34, 0.2, 0.12];
  const L = o.len || 4.1, W = o.wid || 1.62;
  g.box(0, 0.62, 0, W, 0.6, L, paint, { top: [0.96, 0.98] });
  g.box(0, 1.17, -L * 0.04, W * 0.9, 0.5, L * 0.5, glass, { top: [0.82, 0.78] });
  g.box(0, 1.46, -L * 0.04, W * 0.82, 0.07, L * 0.38, paint);
  g.box(0, 0.98, L * 0.34, W * 0.9, 0.06, L * 0.3, paint);
  g.box(0, 0.98, -L * 0.34, W * 0.9, 0.06, L * 0.26, paint);
  g.box(W * 0.35, 0.58, L / 2 + 0.01, 0.35, 0.18, 0.03, [0.95, 0.9, 0.7]);
  g.box(-W * 0.35, 0.58, L / 2 + 0.01, 0.35, 0.18, 0.03, [0.95, 0.9, 0.7]);
  g.box(W * 0.35, 0.68, -L / 2 - 0.01, 0.35, 0.18, 0.03, [0.7, 0.08, 0.06]);
  g.box(-W * 0.35, 0.68, -L / 2 - 0.01, 0.35, 0.18, 0.03, [0.7, 0.08, 0.06]);
  g.box(0, 0.28, 0, W, 0.2, L * 0.98, dark);
  g.box(W / 2 - 0.05, 0.38, L * 0.18, 0.12, 0.2, 0.8, rust);
  for (const sx of [-1, 1]) for (const z of [-L * 0.32, L * 0.32]) g.roll(sx * (W / 2 - 0.1), 0.3, z, 0.3, 0.2, 8, [0.06, 0.06, 0.06], [0.4, 0.4, 0.4]);
}

function truck(g, paint) {
  const dark = [0.08, 0.09, 0.1];
  g.box(0, 0.9, 0, 2.4, 0.5, 7.4, dark);
  g.box(0, 1.9, 2.7, 2.4, 1.6, 2.0, paint, { top: [1, 0.85] });
  g.box(0, 2.1, 3.62, 2.0, 0.7, 0.06, [0.14, 0.18, 0.2]);
  g.box(0, 2.0, -0.5, 2.5, 1.3, 4.6, [0.35, 0.3, 0.2]);
  g.box(0, 2.78, -0.5, 2.6, 0.1, 4.7, [0.3, 0.26, 0.18]);
  g.box(0.8, 1.2, 3.72, 0.4, 0.2, 0.05, [0.95, 0.9, 0.7]);
  g.box(-0.8, 1.2, 3.72, 0.4, 0.2, 0.05, [0.95, 0.9, 0.7]);
  g.box(0.9, 1.1, -3.7, 0.3, 0.2, 0.05, [0.7, 0.08, 0.06]);
  g.box(-0.9, 1.1, -3.7, 0.3, 0.2, 0.05, [0.7, 0.08, 0.06]);
  for (const z of [2.6, -1.4, -2.7]) for (const sx of [-1, 1]) g.roll(sx * 1.05, 0.5, z, 0.5, 0.32, 8, [0.06, 0.06, 0.06], [0.4, 0.4, 0.4]);
}

function bus(g, paint) {
  const glass = [0.14, 0.18, 0.2];
  g.box(0, 0.9, 0, 2.5, 0.5, 10.2, [0.08, 0.08, 0.09]);
  g.box(0, 1.9, 0, 2.5, 1.9, 10.3, paint);
  g.box(0, 2.15, 0, 2.54, 0.8, 9.2, glass);
  g.box(0, 2.15, 5.17, 2.2, 0.9, 0.05, glass);
  g.box(0, 2.9, 0, 2.4, 0.1, 10.0, [0.75, 0.75, 0.72]);
  g.box(0.8, 1.0, 5.2, 0.4, 0.2, 0.05, [0.95, 0.9, 0.7]);
  g.box(-0.8, 1.0, 5.2, 0.4, 0.2, 0.05, [0.95, 0.9, 0.7]);
  g.box(0.9, 1.0, -5.2, 0.3, 0.2, 0.05, [0.7, 0.08, 0.06]);
  g.box(-0.9, 1.0, -5.2, 0.3, 0.2, 0.05, [0.7, 0.08, 0.06]);
  for (const z of [3.2, -3.0]) for (const sx of [-1, 1]) g.roll(sx * 1.05, 0.5, z, 0.5, 0.32, 8, [0.06, 0.06, 0.06], [0.4, 0.4, 0.4]);
}

function uaz(g, paint) {
  g.box(0, 1.0, 0, 1.9, 1.3, 4.0, paint);
  g.box(0, 1.2, 0, 1.92, 0.55, 3.2, [0.14, 0.18, 0.2]);
  g.box(0, 0.45, 0, 1.9, 0.25, 4.0, [0.08, 0.08, 0.09]);
  g.box(0.6, 0.85, 2.01, 0.3, 0.2, 0.04, [0.95, 0.9, 0.7]);
  g.box(-0.6, 0.85, 2.01, 0.3, 0.2, 0.04, [0.95, 0.9, 0.7]);
  g.box(0.7, 0.85, -2.01, 0.25, 0.2, 0.04, [0.7, 0.08, 0.06]);
  g.box(-0.7, 0.85, -2.01, 0.25, 0.2, 0.04, [0.7, 0.08, 0.06]);
  for (const z of [-1.3, 1.3]) for (const sx of [-1, 1]) g.roll(sx * 0.9, 0.38, z, 0.38, 0.22, 8, [0.06, 0.06, 0.06], [0.4, 0.4, 0.4]);
}

let vmat;
const vraw = {};
// Raw vertex arrays (cached) so static/parked cars can be merged into chunk geometry.
export function vehicleRaw(type, paint) {
  const key = type + paint.join(',');
  if (vraw[key]) return vraw[key];
  const g = new GeoBuilder();
  if (type === 'kamaz') truck(g, paint);
  else if (type === 'bus') bus(g, paint);
  else if (type === 'uaz') uaz(g, paint);
  else sedan(g, paint, type === 'wagon' ? { len: 4.2 } : type === 'moskvich' ? { len: 4.3 } : {});
  return (vraw[key] = { pos: g.pos, col: g.col });
}

// Local frame: +z is the nose, +x is the left (right-handed, y up). rotation.y makes the nose follow heading.
export function buildVehicle(type, paint) {
  const raw = vehicleRaw(type, paint);
  const geo = geometryFrom(raw);
  vmat = vmat || lowpolyMaterial();
  return new THREE.Mesh(geo, vmat);
}

let glowTex;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export function makeGlow(color, size) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.set(size, size, 1);
  return s;
}
