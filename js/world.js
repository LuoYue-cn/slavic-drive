import * as THREE from 'three';
import { clamp, lerp, smooth, noise1, noise2, fbm2, hash3, rng } from './util.js';
import { SURF } from './levels.js';
import { PF, addPrefab, geometryFrom, vehicleRaw, buildVehicle, randomPaint, VEHICLE_TYPES, makeGlow } from './props.js';
import { canvasTexture } from './geo.js';

export const STEP = 2; // centre-line sample spacing (m)
export const CHUNK_LEN = 32;
const CHUNK_N = CHUNK_LEN / STEP;
const OFFS = [0, 0.7, 1.6, 2.8, 4.6, 7.5, 11.5, 17, 24, 33, 44, 62, 85, 115, 150, 190];
const OFFROAD_COL = {
  grass: [0.3, 0.34, 0.17], mud: [0.38, 0.29, 0.19], snow: [0.82, 0.85, 0.88], dirt: [0.4, 0.32, 0.22],
};

class MeshBuf {
  constructor() { this.pos = []; this.col = []; this.uv = []; this.idx = []; }
  v(x, y, z, c) {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.col.push(c[0], c[1], c[2]);
    this.uv.push(x * 0.22, z * 0.22);
    return i;
  }
  // rows x cols grid; fn(r,c) -> [x,y,z,col]; columns increase toward the left of travel
  grid(rows, cols, fn) {
    const base = this.pos.length / 3;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const p = fn(r, c); this.v(p[0], p[1], p[2], p[3]); }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = base + r * cols + c, b = a + cols, cc = a + 1, d = b + 1;
      this.idx.push(a, b, cc, b, d, cc);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const geoCache = {};
function bodyGeometry(key, rawFn) {
  return geoCache[key] || (geoCache[key] = geometryFrom(rawFn()));
}

export class Body {
  constructor(o) {
    Object.assign(this, { x: 0, z: 0, y: 0, vx: 0, vz: 0, psi: 0, omega: 0, mode: 'rest', hit: false, alive: true, chunk: -1, yawOff: 0, kind: 'car', mass: 100, hw: 0.5, hl: 0.5 }, o);
    this.invM = 1 / this.mass;
    this.invI = 12 / (this.mass * (4 * this.hw * this.hw + 4 * this.hl * this.hl));
    this.yaw = this.psi;
  }
}

export class World {
  constructor(scene, level, atm, opts = {}) {
    this.scene = scene;
    this.level = level;
    this.atm = atm;
    this.seed = opts.seed ?? ((Math.random() * 1e6) | 0);
    this.hw = level.width / 2;
    this.r = rng(this.seed);
    this.X = [0]; this.Z = [0]; this.PSI = [0]; this.n = 1;
    this.chunks = new Map();
    this.bodies = [];
    this.events = [];
    this.potholes = new Map();
    this.G = { y: 0, nx: 0, ny: 1, nz: 0, surf: 'asphalt', mu: 1, rr: 0.015, water: 0, i: 0, s: 0, d: 0, rut: 0, pothole: 0, joint: 0 };
    this.group = new THREE.Group();
    scene.add(this.group);

    const grit = canvasTexture(64, (g, w, h) => {
      const id = g.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const v = 200 + Math.floor((Math.random() + Math.random() - 1) * 46);
        id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
      }
      g.putImageData(id, 0, 0);
    });
    this.matGround = new THREE.MeshLambertMaterial({ vertexColors: true, map: grit, flatShading: true });
    this.matProp = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.matWater = new THREE.MeshLambertMaterial({ color: new THREE.Color(0.2, 0.25, 0.22), transparent: true, opacity: 0.84, depthWrite: false });
    this.grit = grit;

    this.cps = [];
    if (level.cpEvery) for (let s = level.cpEvery; s < level.length - 10; s += level.cpEvery) this.cps.push(s);
    this.finishS = level.length || Infinity;

    this.spawnCursor = { 1: 120, '-1': 160 };
    this.generateTo(400);
    this.ensureChunks(0, true);
    this._fillTraffic(0);
  }

  // ---------- centre line ----------
  curvAt(s) {
    const lv = this.level;
    const k = (noise1(s / 95, this.seed) * 2 - 1) * 0.7 + (noise1(s / 41, this.seed + 9) * 2 - 1) * 0.3;
    const maxK = (1 / 62) * lv.curv;
    return Math.sign(k) * Math.pow(Math.abs(k), 1.55) * maxK * smooth(40, 150, s);
  }
  generateTo(sMax) {
    while ((this.n - 1) * STEP < sMax) {
      const i = this.n, s = (i - 1) * STEP;
      const p0 = this.PSI[i - 1], p1 = p0 + this.curvAt(s) * STEP;
      const pm = (p0 + p1) / 2;
      this.X.push(this.X[i - 1] + Math.sin(pm) * STEP);
      this.Z.push(this.Z[i - 1] + Math.cos(pm) * STEP);
      this.PSI.push(p1);
      this.n++;
    }
  }
  fordAt(s) {
    const lv = this.level;
    if (!lv.fordChance) return null;
    const k = Math.floor(s / 700);
    if (k < 1) return null;
    if (hash3(k, this.seed, 77) >= lv.fordChance) return null;
    return k * 700 + 250 + hash3(k, this.seed, 78) * 250;
  }
  baseY(s) {
    const H = this.level.hills;
    const f = (u) => ((noise1(u / 170, this.seed + 3) - 0.5) * 1.5 * H + (noise1(u / 57, this.seed + 5) - 0.5) * 0.4 * H) * smooth(0, 90, u);
    const s0 = this.fordAt(s);
    if (s0 !== null) return lerp(f(s), f(s0), 1 - smooth(30, 48, Math.abs(s - s0)));
    return f(s);
  }
  dipAt(s) {
    const s0 = this.fordAt(s);
    return s0 === null ? 0 : 0.95 * (1 - smooth(14, 22, Math.abs(s - s0)));
  }
  centerAt(s) {
    s = Math.max(0, s);
    this.generateTo(s + STEP * 3);
    const i = Math.floor(s / STEP), t = s / STEP - i;
    return {
      x: lerp(this.X[i], this.X[i + 1], t), z: lerp(this.Z[i], this.Z[i + 1], t),
      psi: lerp(this.PSI[i], this.PSI[i + 1], t), y: this.baseY(s),
    };
  }
  // ---------- surfaces ----------
  _segKind(q) {
    const lv = this.level;
    if (q < 0) return lv.pattern[0];
    if (q === 0) return lv.pattern[0] === 'mud' ? 'dirt' : lv.pattern[0];
    if (lv.randomPattern) return lv.pattern[Math.floor(hash3(q, this.seed, 11) * lv.pattern.length)];
    return lv.pattern[q % lv.pattern.length];
  }
  kindAt(s) { return this._segKind(Math.floor((s + 4) / 380)); }
  blendAt(s) { // [kindA, kindB, t]
    const q = Math.floor(s / 380), u = s - q * 380;
    if (u < 8) return [this._segKind(q - 1), this._segKind(q), smooth(2, 8, u)];
    return [this._segKind(q), this._segKind(q), 1];
  }
  surfaceName(s) { return SURF[this.kindAt(s)].name; }

  // ---------- height / ground ----------
  _holes(s) {
    const k = Math.floor(s / CHUNK_LEN), out = [];
    for (let j = k - 1; j <= k + 1; j++) { const h = this.potholes.get(j); if (h) out.push(h); }
    return out;
  }
  // returns height; also fills this._aux {rut, pothole, joint}
  _height(s, d, x, z, kind, aux) {
    const hw = this.hw, yc = this.baseY(s), dip = this.dipAt(s), ad = Math.abs(d);
    let rut = 0, pot = 0, joint = 0;
    let y;
    if (ad <= hw) {
      const edge = 1 - smooth(hw * 0.86, hw, ad);
      y = yc - 0.06 * (d / hw) * (d / hw) - dip;
      const sk = SURF[kind] ? kind : 'asphalt';
      let rough = 0.01, corr = 0, rutA = 0;
      if (sk === 'gravel') { rough = 0.028; corr = 0.011; rutA = 0.025; }
      else if (sk === 'dirt') { rough = 0.035; corr = 0.014; rutA = 0.05; }
      else if (sk === 'mud') { rough = 0.04; corr = 0.006; rutA = 0.1; }
      else if (sk === 'snow') { rough = 0.02; corr = 0.0; rutA = 0.035; }
      const n = noise2(s * 0.9, d * 0.8, this.seed) - 0.5 + 0.35 * (noise2(s * 2.3, d * 1.9, this.seed + 1) - 0.5);
      y += n * rough * 2 * edge;
      if (corr) y += Math.sin(s * 9) * corr * edge;
      if (sk === 'slabs') {
        const slab = Math.floor(s / 6), fr = s / 6 - slab;
        y += (hash3(slab, this.seed, 5) - 0.5) * 0.03 * edge;
        if (fr < 0.045) { joint = 1; y -= 0.035 * edge; }
      }
      if (rutA) {
        for (const c of [-hw * 0.5 - 0.8, -hw * 0.5 + 0.8, hw * 0.5 - 0.8, hw * 0.5 + 0.8]) {
          const t = (d - c) / 0.4; const b = Math.exp(-t * t);
          rut += b;
        }
        y -= Math.min(rut, 1) * rutA * edge;
      }
      for (const list of this._holes(s)) for (const h of list) {
        const dd = Math.hypot((s - h.s) * 1, d - h.d);
        if (dd < h.r) {
          const dp = h.depth * (1 - smooth(h.r * 0.45, h.r, dd)) * edge;
          if (dp > pot) pot = dp;
        }
      }
      y -= pot;
    } else {
      const o = ad - hw;
      const H = this.level.hills;
      y = yc - 0.06 - Math.min(o, 1.2) * 0.08;
      y -= 0.3 * Math.exp(-Math.pow((o - 2.6) / 1.8, 2));
      y += smooth(3, 32, o) * (H * 0.55 + 1.2) * (fbm2(x * 0.022, z * 0.022, this.seed + 21) - 0.46) * 2;
      y += (noise2(x * 0.45, z * 0.45, this.seed + 4) - 0.5) * 0.3 * smooth(2, 6, o);
      y -= dip * (1 - smooth(6, 30, o));
    }
    if (aux) { aux.rut = Math.min(rut, 1); aux.pothole = pot; aux.joint = joint; }
    return y;
  }
  _frame(x, z, hint) {
    const n = this.n - 1;
    let best = 1e18, bi = 0, bt = 0, bpx = 0, bpz = 0;
    let w = 5;
    for (let tries = 0; tries < 6; tries++) {
      const lo = Math.max(0, hint - w), hi = Math.min(n - 1, hint + w + 1);
      best = 1e18;
      for (let i = lo; i <= hi; i++) {
        const ax = this.X[i], az = this.Z[i], dx = this.X[i + 1] - ax, dz = this.Z[i + 1] - az;
        let t = ((x - ax) * dx + (z - az) * dz) / (STEP * STEP);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t, pz = az + dz * t;
        const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (d2 < best) { best = d2; bi = i; bt = t; bpx = px; bpz = pz; }
      }
      if ((bi === lo && lo > 0) || (bi === hi && hi < n - 1)) { hint = bi; w *= 2; } else break;
    }
    const psi = lerp(this.PSI[bi], this.PSI[bi + 1], bt);
    const d = (x - bpx) * Math.cos(psi) - (z - bpz) * Math.sin(psi);
    return { i: bi, s: (bi + bt) * STEP, d, psi };
  }
  // Returns a shared scratch object (copy what you need before the next call).
  groundAt(x, z, hint = 0) {
    this.generateTo((hint + 40) * STEP);
    const f = this._frame(x, z, hint), G = this.G, hw = this.hw;
    const ad = Math.abs(f.d);
    let kind;
    if (ad <= hw + 0.1) kind = this.kindAt(f.s);
    else if (ad <= hw + 1.8) kind = 'dirt';
    else kind = this.level.offroad;
    const aux = this._aux || (this._aux = {});
    const y = this._height(f.s, f.d, x, z, kind, aux);
    const e = 0.35;
    const fx = this._frame(x + e, z, f.i), fz = this._frame(x, z + e, f.i);
    const yx = this._height(fx.s, fx.d, x + e, z, kind), yz = this._height(fz.s, fz.d, x, z + e, kind);
    let nx = -(yx - y) / e, nz = -(yz - y) / e;
    const il = 1 / Math.hypot(nx, 1, nz);
    G.y = y; G.nx = nx * il; G.ny = il; G.nz = nz * il;
    G.i = f.i; G.s = f.s; G.d = f.d; G.surf = kind;
    const sf = SURF[kind] || SURF.grass;
    G.mu = sf.mu * (1 - 0.28 * this.level.wet * (kind === 'snow' ? 0 : 1)); G.rr = sf.rr;
    G.rut = aux.rut; G.pothole = aux.pothole; G.joint = aux.joint;
    const s0 = this.fordAt(f.s);
    G.water = 0;
    if (s0 !== null) {
      const wy = this.baseY(s0) - 0.38;
      G.water = Math.max(0, wy - y);
    }
    G.inFord = s0 !== null && Math.abs(f.s - s0) < 22;
    return G;
  }

  // Cheap height + surface sample for wheels. Writes into `out`.
  probe(x, z, hint, out) {
    const f = this._frame(x, z, hint), ad = Math.abs(f.d), hw = this.hw;
    const kind = ad <= hw + 0.1 ? this.kindAt(f.s) : ad <= hw + 1.8 ? 'dirt' : this.level.offroad;
    const aux = this._aux || (this._aux = {});
    out.y = this._height(f.s, f.d, x, z, kind, aux);
    const sf = SURF[kind] || SURF.grass;
    out.mu = sf.mu * (1 - 0.28 * this.level.wet * (kind === 'snow' ? 0 : 1));
    out.rr = sf.rr; out.surf = kind;
    out.pothole = aux.pothole; out.rut = aux.rut; out.joint = aux.joint;
    out.i = f.i; out.s = f.s; out.d = f.d;
    const s0 = this.fordAt(f.s);
    out.water = s0 === null ? 0 : Math.max(0, this.baseY(s0) - 0.38 - out.y);
    return out;
  }

  // ---------- chunks ----------
  ensureChunks(sPlayer, instant = false) {
    const k0 = Math.floor((sPlayer - 130) / CHUNK_LEN), k1 = Math.floor((sPlayer + 270) / CHUNK_LEN);
    this.generateTo((k1 + 2) * CHUNK_LEN);
    let built = 0;
    for (let k = Math.max(0, k0); k <= k1; k++) {
      if (!this.chunks.has(k)) {
        this._buildChunk(k);
        if (!instant && ++built >= 2) break;
      }
    }
    for (const [k, c] of this.chunks) {
      if (k < k0 - 1 || k > k1 + 2) {
        this.group.remove(c.mesh);
        c.mesh.traverse((o) => { if (o.geometry && !o.userData.keep) o.geometry.dispose(); });
        this.chunks.delete(k);
        for (const b of this.bodies) if (b.chunk === k && b.mode !== 'lane') b.alive = false;
      }
    }
  }
  _colorRoad(s, d, kind, aux, noise) {
    const [ka, kb, t] = this.blendAt(s);
    const ca = SURF[ka].col, cb = SURF[kb].col;
    const c = [lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t)];
    const hw = this.hw, ad = Math.abs(d);
    let k = 0.9 + noise * 0.22;
    if (ad > hw * 0.82) { const e = smooth(hw * 0.82, hw, ad); c[0] = lerp(c[0], 0.42, e * 0.5); c[1] = lerp(c[1], 0.36, e * 0.5); c[2] = lerp(c[2], 0.26, e * 0.5); }
    if (aux.rut > 0.2) k *= 0.82;
    if (aux.pothole > 0.01) {
      k *= 0.55;
      if (this.level.wet > 0.5 && aux.pothole > 0.05) { c[0] = 0.22; c[1] = 0.26; c[2] = 0.28; k = 1; }
    }
    if (aux.joint) k *= 0.5;
    k *= 1 - 0.3 * this.level.wet * (kind === 'snow' ? 0 : 1);
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  _buildChunk(k) {
    const lv = this.level, hw = this.hw;
    const s0 = k * CHUNK_LEN;
    this.generateTo(s0 + CHUNK_LEN + 8);
    const r = rng(this.seed * 131 + k * 7919);
    const colliders = { circles: [], boxes: [] };
    const root = new THREE.Group();
    const ground = new MeshBuf();
    const aux = {};
    const wet = lv.wet;

    // potholes (registered first so the height function sees them)
    const holes = [];
    const kindHere = this.kindAt(s0 + 16);
    const hw_ = { asphalt: 1, slabs: 0.8, gravel: 0.5, dirt: 0.6, mud: 0.8, snow: 0.3, grass: 0.3 }[kindHere] || 0.5;
    const nHoles = Math.round(lv.pothole * hw_ * (1.2 + r() * 2.2) * (s0 < 80 ? 0 : 1));
    for (let i = 0; i < nHoles; i++) {
      const big = r() < 0.22;
      holes.push({ s: s0 + r() * CHUNK_LEN, d: (r() * 2 - 1) * (hw - 0.6), r: big ? 1.1 + r() * 0.7 : 0.55 + r() * 0.5, depth: big ? 0.16 + r() * 0.12 : 0.07 + r() * 0.08 });
    }
    this.potholes.set(k, holes);

    // road + terrain
    const rows = CHUNK_LEN + 1, nC = 13;
    const rowP = [];
    for (let i = 0; i < rows; i++) rowP.push(this.centerAt(s0 + i));
    const roadStart = ground.pos.length / 3;
    ground.grid(rows, nC, (ri, ci) => {
      const s = s0 + ri, c = rowP[ri];
      const d = -hw + (ci / (nC - 1)) * hw * 2;
      const x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
      const kind = this.kindAt(s);
      const y = this._height(s, d, x, z, kind, aux);
      const noise = hash3(Math.floor(s * 1.0), ci, this.seed) - 0.5;
      return [x, y, z, this._colorRoad(s, d, kind, aux, noise)];
    });
    const trows = CHUNK_N + 1;
    const offCol = OFFROAD_COL[lv.offroad] || OFFROAD_COL.grass;
    for (const side of [-1, 1]) {
      ground.grid(trows, OFFS.length, (ri, ci) => {
        const s = s0 + ri * STEP, c = this.centerAt(s);
        const o = OFFS[side < 0 ? OFFS.length - 1 - ci : ci];
        const d = side * (hw + o);
        const x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
        const y = this._height(s, d, x, z, 'grass', null) - (ci === OFFS.length - 1 ? 6 : 0);
        const n = fbm2(x * 0.03, z * 0.03, this.seed + 8);
        let col = offCol.slice();
        const kk = (0.78 + n * 0.5) * (1 - 0.2 * wet);
        if (lv.offroad === 'grass') { const dry = smooth(0.5, 0.75, fbm2(x * 0.018, z * 0.018, this.seed + 31)); col = [lerp(col[0], 0.5, dry * 0.7), lerp(col[1], 0.43, dry * 0.7), lerp(col[2], 0.2, dry * 0.7)]; }
        const ditch = Math.exp(-Math.pow((o - 2.6) / 1.8, 2));
        const edgeDirt = 1 - smooth(0.5, 2.2, o);
        const dk = 1 - ditch * 0.28;
        const dirtC = [0.4, 0.34, 0.25];
        const m = Math.max(edgeDirt, lv.offroad === 'snow' ? 0 : 0);
        return [x, y, z, [lerp(col[0] * kk, dirtC[0], m * 0.7) * dk, lerp(col[1] * kk, dirtC[1], m * 0.7) * dk, lerp(col[2] * kk, dirtC[2], m * 0.7) * dk]];
      });
    }
    // lane markings
    const kA = this.kindAt(s0 + 16);
    if ((kA === 'asphalt' || kA === 'slabs') && this.blendAt(s0)[2] === 1) this._markings(ground, s0, rowP, r);

    const gm = new THREE.Mesh(ground.build(), this.matGround);
    gm.frustumCulled = false;
    root.add(gm);

    // scenery
    const sc = { pos: [], col: [] };
    this._scenery(k, s0, sc, colliders, r);
    this._arches(k, s0, sc, colliders);
    if (sc.pos.length) {
      const pm = new THREE.Mesh(geometryFrom(sc), this.matProp);
      pm.frustumCulled = false;
      root.add(pm);
    }
    // water for fords
    const f0 = this.fordAt(s0 + 16);
    if (f0 !== null && Math.floor(f0 / CHUNK_LEN) === k) {
      const c = this.centerAt(f0), wy = this.baseY(f0) - 0.38;
      const fx = Math.sin(c.psi), fz = Math.cos(c.psi), lx = Math.cos(c.psi), lz = -Math.sin(c.psi);
      const L = 34, W = 75, g = new THREE.BufferGeometry();
      const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [c.x + fx * L * a + lx * W * b, wy, c.z + fz * L * a + lz * W * b]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.map((p) => [p[0] * 0.08, p[2] * 0.08]).flat(), 2));
      g.setIndex([0, 1, 2, 1, 3, 2]);
      g.computeVertexNormals();
      const wm = new THREE.Mesh(g, this.matWater);
      wm.frustumCulled = false; wm.renderOrder = 2;
      root.add(wm);
    }
    this.group.add(root);
    this.chunks.set(k, { mesh: root, colliders });

    // loose obstacles + cows
    this._roadObstacles(k, s0, r, colliders, root);
  }

  _markings(buf, s0, rowP, r) {
    const hw = this.hw;
    const white = [0.7, 0.7, 0.66], yellow = [0.68, 0.58, 0.2];
    const quad = (s, d0, d1, ds, col) => {
      const pts = [];
      for (const [ss, dd] of [[s, d0], [s + ds, d0], [s, d1], [s + ds, d1]]) {
        const c = this.centerAt(ss);
        const x = c.x + Math.cos(c.psi) * dd, z = c.z - Math.sin(c.psi) * dd;
        pts.push([x, this._height(ss, dd, x, z, 'asphalt', null) + 0.02, z, col]);
      }
      return pts;
    };
    const emit = (pts) => {
      const b = buf.pos.length / 3;
      for (const p of pts) buf.v(p[0], p[1], p[2], p[3]);
      buf.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    };
    const worn = () => 0.5 + r() * 0.4;
    for (let s = s0; s < s0 + CHUNK_LEN; s += 1) {
      if (s < 40) continue;
      const wr = worn();
      // continuous edge lines (broken by wear)
      if (r() > 0.18) { emit(quad(s, -hw + 0.35, -hw + 0.5, 1, white.map((v) => v * wr))); }
      if (r() > 0.18) { emit(quad(s, hw - 0.5, hw - 0.35, 1, white.map((v) => v * wr))); }
      // dashed centre line
      if (Math.floor(s / 3) % 2 === 0 && r() > 0.12) emit(quad(s, -0.07, 0.07, 1, yellow.map((v) => v * wr)));
    }
  }

  _arches(k, s0, sc, col) {
    const mk = (s, pf) => {
      if (s < s0 || s >= s0 + CHUNK_LEN) return;
      const c = this.centerAt(s);
      addPrefab(sc, pf, c.x, c.y - 0.05, c.z, c.psi);
      for (const sx of [-1, 1]) col.circles.push({ x: c.x + Math.cos(c.psi) * sx * 5.2, z: c.z - Math.sin(c.psi) * sx * 5.2, r: 0.35, type: 'pole' });
    };
    for (const s of this.cps) mk(s, PF.archCp());
    if (isFinite(this.finishS)) mk(this.finishS, PF.arch());
  }

  _scenery(k, s0, sc, col, r) {
    const lv = this.level, hw = this.hw, th = lv.theme;
    const put = (pf, s, side, o, scale = 1, extra = {}) => {
      const c = this.centerAt(s), d = side * (hw + o);
      const x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
      const y = this._height(s, d, x, z, 'grass', null);
      const yaw = extra.yaw !== undefined ? extra.yaw : r() * Math.PI * 2;
      addPrefab(sc, pf(), x, y - 0.05, z, yaw, scale, extra.sy ?? scale, scale, extra.tint ?? (0.85 + r() * 0.3));
      return { x, z, y, c, yaw };
    };
    // Solid footprint for a placed prefab. The prefab's local x maps to the box's `hw` and local z to `hl` (same yaw).
    const solid = (p, hw_, hl_, type, ox = 0, oz = 0) => {
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      col.boxes.push({ x: p.x + ox * c + oz * s, z: p.z - ox * s + oz * c, hw: hw_, hl: hl_, yaw: p.yaw, type });
    };
    const circ = (p, rad, type) => col.circles.push({ x: p.x, z: p.z, r: rad, type });
    const alongYaw = (c) => c.psi - Math.PI / 2;
    const faceRoad = (c, side) => (side < 0 ? c.psi + Math.PI / 2 : c.psi - Math.PI / 2);
    const treeSets = {
      village: [PF.birchY, PF.birchG, PF.oak, PF.birchY, PF.bush],
      highway: [PF.birchG, PF.pine, PF.birchY, PF.dry, PF.bush],
      forest: [PF.pine, PF.pine, PF.pine, PF.birchG, PF.bush],
      field: [PF.dry, PF.bare, PF.birchY, PF.dry],
      city: [PF.bare, PF.birchY, PF.bush, PF.bare],
      winter: [PF.snowPine, PF.snowPine, PF.bare, PF.snowPine],
    };
    const dens = { village: 0.3, highway: 0.22, forest: 0.85, field: 0.09, city: 0.14, winter: 0.5 }[th];
    const set = treeSets[th];

    for (let s = s0; s < s0 + CHUNK_LEN; s += 4) {
      for (const side of [-1, 1]) {
        // near trees
        if (r() < dens) {
          const pf = set[Math.floor(r() * set.length)]();
          const o = 3.4 + r() * (th === 'forest' ? 9 : 14);
          const p = put(() => pf, s + r() * 4, side, o, 0.85 + r() * 0.6);
          if (pf !== PF.bush() && pf !== PF.dry()) circ(p, 0.35, 'tree');
        }
        // far tree line / silhouettes
        if (r() < dens * 1.5 && th !== 'city') {
          const pf = set[Math.floor(r() * set.length)]();
          put(() => pf, s + r() * 4, side, 20 + r() * 26, 1.1 + r() * 0.8);
        }
        // ditch bushes
        if (r() < 0.15) put(() => (th === 'winter' ? PF.rock() : PF.bush()), s + r() * 4, side, 2.2 + r() * 1.5, 0.5 + r() * 0.7);
        if (r() < 0.05) { const p = put(PF.rock, s + r() * 4, side, 3 + r() * 5, 0.8 + r() * 1.2); circ(p, 0.7, 'rock'); }
      }
    }
    // utility poles along the right side
    if (th !== 'forest') for (let s = Math.ceil(s0 / 40) * 40; s < s0 + CHUNK_LEN; s += 40) {
      if (s < 40) continue;
      const c = this.centerAt(s);
      const p = put(PF.pole, s, -1, 2.8, 1, { yaw: c.psi, tint: 1 });
      circ(p, 0.2, 'pole');
    }
    // delineator posts every 16 m along both edges (skipped in cities, where kerbs and buildings do the job)
    if (th !== 'city') for (let s = Math.ceil(s0 / 16) * 16; s < s0 + CHUNK_LEN; s += 16) {
      if (s < 40) continue;
      for (const side of [-1, 1]) {
        const c = this.centerAt(s);
        // visual only: real delineators are flexible plastic and get knocked flat, so a collider would be unrealistically violent
        put(PF.post, s, side, 0.9, 1, { yaw: c.psi + (side < 0 ? Math.PI : 0), tint: 1 });
      }
    }
    // km posts
    for (let s = Math.ceil(s0 / 100) * 100; s < s0 + CHUNK_LEN; s += 100) put(PF.km, s, -1, 1.3, 1, { yaw: this.centerAt(s).psi + Math.PI, tint: 1 });
    // theme specifics
    if (th === 'village') {
      const huts = [PF.hutBlue, PF.hutGreen, PF.hutYellow, PF.hutBrown];
      for (let s = s0; s < s0 + CHUNK_LEN; s += 16) for (const side of [-1, 1]) {
        if (r() < 0.3) {
          const c = this.centerAt(s);
          const hp = put(huts[Math.floor(r() * 4)], s, side, 8 + r() * 6, 1, { yaw: faceRoad(c, side) + (r() - 0.5) * 0.3, tint: 1 });
          solid(hp, 3.05, 2.25, 'house');
        }
        if (r() < 0.45) {
          const c = this.centerAt(s);
          for (let j = 0; j < 4; j++) {
            const p = put(PF.fence, s + j * 3.1, side, 3.4, 1, { yaw: alongYaw(c), tint: 1 });
            col.boxes.push({ x: p.x, z: p.z, hw: 0.12, hl: 1.55, yaw: c.psi, type: 'fence' });
          }
        }
        if (r() < 0.06) { const p = put(PF.hay, s + r() * 10, side, 3 + r() * 6, 0.9 + r() * 0.4); circ(p, 1.2, 'hay'); }
      }
    } else if (th === 'highway') {
      for (let s = s0; s < s0 + CHUNK_LEN; s += 8) {
        const kc = this.curvAt(s);
        if (Math.abs(kc) > 0.0075) {
          const side = kc > 0 ? -1 : 1;
          const c = this.centerAt(s);
          const p = put(PF.rail, s, side, 1.6, 1, { yaw: alongYaw(c), tint: 1 });
          col.boxes.push({ x: p.x, z: p.z, hw: 0.12, hl: 2.2, yaw: c.psi, type: 'rail' });
        }
        if (r() < 0.015) { const c = this.centerAt(s); const bp = put(PF.billboard, s, r() < 0.5 ? -1 : 1, 11 + r() * 8, 1, { yaw: faceRoad(c, -1) }); for (const ox of [-2, 2]) solid(bp, 0.18, 0.18, 'pole', ox, 0); }
      }
    } else if (th === 'city') {
      for (let m = Math.ceil((s0 - 22) / 44); m * 44 < s0 + CHUNK_LEN - 22; m++) {
        const sc2 = m * 44 + 22; if (sc2 < 60) continue;
        for (const side of [-1, 1]) if (hash3(m, side, this.seed) < 0.85) {
          const c = this.centerAt(sc2);
          const pp = put(PF.panel, sc2, side, 20 + hash3(m, side, 3) * 8, 1, { yaw: c.psi - Math.PI / 2, tint: 0.8 + hash3(m, side, 5) * 0.3 });
          solid(pp, 18, 5.5, 'house');
        }
      }
      for (let s = s0; s < s0 + CHUNK_LEN; s += 8) {
        if (r() < 0.04) { const c = this.centerAt(s); const bs = put(PF.busStop, s, r() < 0.5 ? -1 : 1, 3.2, 1, { yaw: faceRoad(c, 1), tint: 1 }); solid(bs, 1.55, 0.75, 'house', 0, -0.2); }
        if (r() < 0.05) { const p = put(PF.barrel, s, r() < 0.5 ? -1 : 1, 2 + r() * 2, 1); circ(p, 0.3, 'barrel'); }
      }
    } else if (th === 'field' || th === 'winter') {
      for (let s = s0; s < s0 + CHUNK_LEN; s += 8) for (const side of [-1, 1]) if (r() < 0.05) { const p = put(PF.hay, s + r() * 6, side, 5 + r() * 12, 0.9 + r() * 0.5); circ(p, 1.2, 'hay'); }
    }
    // curve warning + speed signs
    for (let s = Math.ceil(s0 / 16) * 16; s < s0 + CHUNK_LEN; s += 16) {
      const kc = Math.abs(this.curvAt(s + 40));
      if (kc > 0.0105 && Math.abs(this.curvAt(s - 20)) < kc * 0.85) {
        const c = this.centerAt(s);
        const p = put(PF.signWarn, s, -1, 1.5, 1, { yaw: c.psi + Math.PI, tint: 1 }); circ(p, 0.12, 'sign');
      }
    }
    // parked cars
    if (th === 'village' || th === 'city') for (let s = s0 + 4; s < s0 + CHUNK_LEN; s += 10) {
      if (s < 120 || r() > 0.09) continue;
      const side = r() < 0.5 ? -1 : 1, c = this.centerAt(s);
      const types = ['lada', 'wagon', 'moskvich', 'uaz'], t = types[Math.floor(r() * 4)];
      const raw = vehicleRaw(t, randomPaint(r));
      const d = side * (hw + 1.5);
      const x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
      const y = this._height(s, d, x, z, 'grass', null);
      const yaw = c.psi + (side < 0 ? 0 : Math.PI) + (r() - 0.5) * 0.12;
      addPrefab(sc, raw, x, y + 0.02, z, yaw);
      const vt = VEHICLE_TYPES[t];
      col.boxes.push({ x, z, hw: vt.wid / 2, hl: vt.len / 2, yaw, type: 'parked' });
    }
  }

  _roadObstacles(k, s0, r, colliders, root) {
    const lv = this.level, hw = this.hw;
    if (s0 < 90) return;
    const makeBody = (kind, s, d, extra) => {
      const c = this.centerAt(s);
      const x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
      let b;
      if (kind === 'barrel') {
        b = new Body({ kind, mass: 60, hw: 0.3, hl: 0.3, x, z, psi: 0, mode: 'rest', chunk: k });
        b.mesh = new THREE.Mesh(bodyGeometry('barrel', () => PF.barrel()), this.matProp);
      } else if (kind === 'crate') {
        b = new Body({ kind, mass: 30, hw: 0.35, hl: 0.35, x, z, psi: r() * 3, mode: 'rest', chunk: k });
        b.mesh = new THREE.Mesh(bodyGeometry('crate', () => PF.crate()), this.matProp);
      } else if (kind === 'cow') {
        b = new Body({ kind, mass: 500, hw: 0.42, hl: 0.95, x, z, psi: c.psi + Math.PI / 2, mode: 'wait', chunk: k, yawOff: Math.PI, cowS: s, cowSide: Math.sign(d) || 1 });
        b.mesh = new THREE.Mesh(bodyGeometry('cow', () => PF.cow()), this.matProp);
      }
      b.mesh.position.set(x, 0, z);
      this.scene.add(b.mesh);
      Object.assign(b, extra || {});
      this.bodies.push(b);
      return b;
    };
    const n = lv.obstacles * CHUNK_LEN / 1000;
    let cnt = Math.floor(n) + (r() < n % 1 ? 1 : 0);
    while (cnt-- > 0) {
      const t = r(), s = s0 + r() * CHUNK_LEN, d = (r() * 2 - 1) * hw * 0.85;
      if (t < 0.28) makeBody('barrel', s, d);
      else if (t < 0.5) makeBody('crate', s, d);
      else if (t < 0.75) {
        const c = this.centerAt(s), x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
        const yaw = c.psi + (r() - 0.5) * 0.5;
        const sc = { pos: [], col: [] };
        addPrefab(sc, PF.log(), x, this._height(s, d, x, z, 'asphalt', null), z, yaw);
        root.add(new THREE.Mesh(geometryFrom(sc), this.matProp));
        colliders.boxes.push({ x, z, hw: 0.25, hl: 1.6, yaw: yaw + Math.PI / 2, type: 'log' });
      } else {
        const c = this.centerAt(s), x = c.x + Math.cos(c.psi) * d, z = c.z - Math.sin(c.psi) * d;
        const sc = { pos: [], col: [] };
        addPrefab(sc, PF.rock(), x, this._height(s, d, x, z, 'asphalt', null) - 0.1, z, r() * 6, 0.9, 0.9, 0.9);
        root.add(new THREE.Mesh(geometryFrom(sc), this.matProp));
        colliders.circles.push({ x, z, r: 0.65, type: 'rock' });
      }
    }
    // cows
    const cn = lv.cows * CHUNK_LEN / 1000;
    if (r() < cn) makeBody('cow', s0 + r() * CHUNK_LEN, (r() < 0.5 ? -1 : 1) * (hw + 3.5 + r() * 3));
  }

  collidersNear(s) {
    const k = Math.floor(s / CHUNK_LEN), out = [];
    for (let j = k - 1; j <= k + 1; j++) { const c = this.chunks.get(j); if (c) out.push(c.colliders); }
    return out;
  }

  // ---------- traffic ----------
  _vehicleBody(type, s, dir, speed) {
    const vt = VEHICLE_TYPES[type];
    const paint = randomPaint(this.r);
    const hw = this.hw;
    const laneD = dir > 0 ? -hw * 0.5 : hw * 0.5;
    const c = this.centerAt(s);
    const b = new Body({
      kind: type, mass: vt.mass, hw: vt.wid / 2, hl: vt.len / 2, mode: 'lane', dir, laneS: s, speed, laneD, vType: type,
      x: c.x + Math.cos(c.psi) * laneD, z: c.z - Math.sin(c.psi) * laneD, psi: c.psi + (dir > 0 ? 0 : Math.PI),
    });
    const key = type + paint.join(',');
    b.mesh = new THREE.Mesh(bodyGeometry(key, () => vehicleRaw(type, paint)), this.matProp);
    if (this.atm.lights || this.level.weather === 'fog' || this.level.weather === 'rain') {
      const front = vt.len / 2 + 0.1, hw2 = vt.wid * 0.3;
      for (const sx of [-1, 1]) {
        const g = makeGlow(dir < 0 ? 0xfff0b0 : 0xff2a10, dir < 0 ? 2.6 : 1.1);
        g.position.set(sx * hw2, 0.75, dir < 0 ? front : -front);
        b.mesh.add(g);
      }
    }
    this.scene.add(b.mesh);
    this.bodies.push(b);
    return b;
  }
  _spawnOne(s, dir) {
    const r = this.r, th = this.level.theme;
    const w = [['lada', 3], ['wagon', 1.5], ['moskvich', 1.5], ['uaz', 1], ['kamaz', th === 'highway' ? 1.8 : 0.8], ['bus', th === 'city' ? 1.6 : 0.4]];
    let tot = w.reduce((a, b) => a + b[1], 0), t = r() * tot, type = 'lada';
    for (const [n, p] of w) { t -= p; if (t <= 0) { type = n; break; } }
    const vt = VEHICLE_TYPES[type];
    const speed = dir > 0 ? lerp(5, 10.5, r()) : lerp(vt.speed[0], vt.speed[1], r());
    return this._vehicleBody(type, s, dir, speed);
  }
  _fillTraffic(sp) {
    const dens = this.level.traffic;
    if (!dens) return;
    for (const dir of [1, -1]) {
      let cur = this.spawnCursor[dir];
      while (cur < sp + 300) {
        if (cur > sp + 90) this._spawnOne(cur, dir);
        cur += (1000 / dens) * (0.45 + this.r() * 1.1);
      }
      this.spawnCursor[dir] = cur;
    }
  }

  update(dt, player) {
    const sp = player.s;
    this.ensureChunks(sp);
    this._fillTraffic(sp);
    const hw = this.hw;
    const lane = this.bodies.filter((b) => b.mode === 'lane');
    for (const b of this.bodies) {
      if (!b.alive) continue;
      if (b.mode === 'lane') {
        // car following in the same lane
        let v = b.speed;
        for (const o of lane) {
          if (o === b || o.dir !== b.dir || !o.alive || o.mode !== 'lane') continue;
          const gap = (o.laneS - b.laneS) * b.dir - (o.hl + b.hl);
          if (gap > 0 && gap < 22 && o.speed < v + 1) v = Math.min(v, Math.max(0, o.speed * 0.95 - (8 - Math.min(gap, 8)) * 0.4));
        }
        if (player && player.hl) {
          const gp = (player.s - b.laneS) * b.dir - (player.hl + b.hl);
          if (gp > 0 && gp < 26 && Math.abs(player.d - b.laneD) < 1.7) v = Math.min(v, Math.max(0, gp - 5) * 0.6);
        }
        b.speed += clamp(v - b.speed, -8 * dt, 3 * dt);
        b.laneS += b.dir * b.speed * dt;
        const c = this.centerAt(b.laneS);
        const nx = c.x + Math.cos(c.psi) * b.laneD, nz = c.z - Math.sin(c.psi) * b.laneD;
        b.vx = (nx - b.x) / dt; b.vz = (nz - b.z) / dt;
        if (!isFinite(b.vx) || b.speed < 0.01) { b.vx = 0; b.vz = 0; }
        b.x = nx; b.z = nz;
        const ps = c.psi + (b.dir > 0 ? 0 : Math.PI);
        b.omega = 0; b.psi = ps;
      } else if (b.mode === 'wait' || b.mode === 'cross' || b.mode === 'graze') {
        this._updateCow(b, dt, sp);
      } else {
        // free body: slide, friction, spin down
        b.x += b.vx * dt; b.z += b.vz * dt; b.psi += b.omega * dt;
        const sp2 = Math.hypot(b.vx, b.vz);
        // crashed cars keep rolling (wheels free); barrels, crates and cows drag on the ground
        const fr = ({ barrel: 3.2, crate: 5.5, cow: 4 }[b.kind] ?? 1.5) * dt;
        if (sp2 > fr) { b.vx -= (b.vx / sp2) * fr; b.vz -= (b.vz / sp2) * fr; } else { b.vx = b.vz = 0; }
        b.omega *= Math.max(0, 1 - 2.2 * dt);
      }
      const g = this.groundAt(b.x, b.z, Math.max(0, Math.floor((b.laneS ?? b.cowS ?? sp) / STEP)));
      b.y = g.y;
      if (b.mesh) {
        b.mesh.position.set(b.x, g.y + (b.kind === 'barrel' ? 0 : 0.02), b.z);
        b.mesh.rotation.y = b.psi + b.yawOff;
        if (b.hit && b.mode !== 'lane') {
          b.tilt = (b.tilt ?? 0) + (b.tiltTo - (b.tilt ?? 0)) * Math.min(1, dt * 6);
          b.mesh.rotation.z = b.tilt;
        }
      }
      // cull
      if (b.mode === 'lane' && (b.laneS < sp - 140 || b.laneS > sp + 520)) b.alive = false;
      if (b.mode === 'free' && Math.hypot(b.x - player.x, b.z - player.z) > 420) b.alive = false;
    }
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      if (!b.alive) { if (b.mesh) this.scene.remove(b.mesh); this.bodies.splice(i, 1); }
    }
  }

  _updateCow(b, dt, sp) {
    const hw = this.hw;
    const c = this.centerAt(b.cowS);
    if (b.mode === 'wait' && b.cowS - sp < 85 && b.cowS - sp > -5) b.mode = 'cross';
    if (b.mode === 'cross') {
      // walk across the road
      const dx = b.x - c.x, dz = b.z - c.z;
      const d = dx * Math.cos(c.psi) - dz * Math.sin(c.psi);
      const target = -b.cowSide * (hw + 3.2);
      const dirv = Math.sign(target - d);
      const sped = 1.3;
      if (Math.abs(d - target) < 0.3) { b.mode = 'graze'; b.vx = b.vz = 0; } else {
        const lx = Math.cos(c.psi), lz = -Math.sin(c.psi);
        b.vx = lx * dirv * sped; b.vz = lz * dirv * sped;
        // pause in the middle for a moment (stand and stare)
        if (Math.abs(d) < 1.2 && !b.paused) { b.pauseT = (b.pauseT || 0) + dt; if (b.pauseT < 3) { b.vx = b.vz = 0; } else b.paused = true; }
        b.x += b.vx * dt; b.z += b.vz * dt;
        b.psi = Math.atan2(b.vx, b.vz);
      }
    }
    b.yawOff = Math.PI;
  }

  // flag a body as struck; switches to free dynamics
  strike(b) {
    if (b.mode === 'lane' || b.mode === 'cross' || b.mode === 'wait' || b.mode === 'graze') {
      b.mode = 'free'; b.hit = true;
      b.laneS = b.laneS ?? b.cowS ?? 0;
    } else b.mode = 'free';
    if (b.kind === 'cow' || b.kind === 'barrel' || b.kind === 'crate') { b.hit = true; b.tiltTo = b.kind === 'cow' ? (Math.random() < 0.5 ? 1.5 : -1.5) : 0; }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const b of this.bodies) if (b.mesh) this.scene.remove(b.mesh);
    this.bodies.length = 0;
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const [, g] of Object.entries(geoCache)) g.dispose(); // shared body geometries are rebuilt on demand
    for (const k of Object.keys(geoCache)) delete geoCache[k];
    this.grit.dispose();
    this.matGround.dispose(); this.matProp.dispose(); this.matWater.dispose();
  }

}
