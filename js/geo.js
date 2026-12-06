import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _c = new THREE.Color();
const setC = (c) => (Array.isArray(c) ? _c.setRGB(c[0], c[1], c[2]) : _c.set(c));

// Builds flat-shaded, vertex-coloured, non-indexed low-poly geometry out of boxes / prisms.
export class GeoBuilder {
  constructor() {
    this.pos = [];
    this.col = [];
  }

  _quad(a, b, c, d, color, shade) {
    setC(color);
    const r = _c.r * shade, g = _c.g * shade, bl = _c.b * shade;
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(r, g, bl);
    }
  }

  _tri(a, b, c, color, shade) {
    setC(color);
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(_c.r * shade, _c.g * shade, _c.b * shade);
    }
  }

  // o: { top:[sx,sz] taper, topShiftZ, rx, ry, rz (euler), q (quaternion), jitter }
  box(cx, cy, cz, w, h, d, color, o = {}) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const [tx, tz] = o.top || [1, 1];
    const sz = o.topShiftZ || 0;
    const P = [
      [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd],
      [-hw * tx, hh, -hd * tz + sz], [hw * tx, hh, -hd * tz + sz], [hw * tx, hh, hd * tz + sz], [-hw * tx, hh, hd * tz + sz],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    if (o.q) _q.copy(o.q);
    else _q.setFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'));
    _m.compose(_v.set(cx, cy, cz), _q, new THREE.Vector3(1, 1, 1));
    for (const p of P) p.applyMatrix4(_m);
    const j = o.jitter ? 1 + (Math.random() - 0.5) * o.jitter : 1;
    const f = (a, b, c, d, s) => this._quad(P[a], P[b], P[c], P[d], color, s * j);
    f(4, 7, 6, 5, 1.08); // top
    f(0, 1, 2, 3, 0.5); // bottom
    f(0, 4, 5, 1, 0.82); // -z
    f(3, 2, 6, 7, 0.9); // +z
    f(0, 3, 7, 4, 0.74); // -x
    f(1, 5, 6, 2, 0.95); // +x
    return this;
  }

  // beam between two points with square cross-section
  beam(x1, y1, z1, x2, y2, z2, t, color, t2 = t) {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return this.box(mid.x, mid.y, mid.z, t, len, t2, color, { q });
  }

  // upright prism / cone. rTop = 0 -> cone
  cyl(cx, cy, cz, rTop, rBot, h, seg, color, o = {}) {
    const bot = [], top = [];
    const rot = o.rot || 0;
    for (let i = 0; i < seg; i++) {
      const a = rot + (i / seg) * Math.PI * 2;
      bot.push(new THREE.Vector3(cx + Math.cos(a) * rBot, cy, cz + Math.sin(a) * rBot));
      top.push(new THREE.Vector3(cx + Math.cos(a) * rTop, cy + h, cz + Math.sin(a) * rTop));
    }
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const shade = 0.72 + 0.28 * Math.max(0, Math.cos(((i + 0.5) / seg) * Math.PI * 2 - 0.8));
      if (rTop < 1e-4) this._tri(bot[i], top[0], bot[j], color, shade);
      else this._quad(bot[i], top[i], top[j], bot[j], color, shade);
    }
    if (rTop > 1e-4) for (let i = 1; i < seg - 1; i++) this._tri(top[0], top[i + 1], top[i], color, 1.08);
    return this;
  }

  // vertical pyramid-roof (gable) built from two slanted quads + two triangles; axis along x
  // Closed gable roof: ridge along x. Slopes have thickness (`t`), the eaves are boxed in by a fascia and the
  // underside is closed, so it reads as one solid roof from every angle, including from road level looking up.
  gable(cx, cy, cz, w, h, d, color, t = 0.22) {
    const hw = w / 2, hd = d / 2;
    const v = (x, y, z) => new THREE.Vector3(cx + x, cy + y, cz + z);
    const dark = [color[0] * 0.55, color[1] * 0.55, color[2] * 0.55];
    // outer slopes
    const a = v(-hw, 0, -hd), b = v(hw, 0, -hd), c = v(hw, 0, hd), dd = v(-hw, 0, hd);
    const r0 = v(-hw, h, 0), r1 = v(hw, h, 0);
    this._quad(a, r0, r1, b, color, 0.85);   // back slope
    this._quad(c, r1, r0, dd, color, 1.0);   // front slope
    // gable ends (outer faces)
    this._tri(a, dd, r0, color, 0.75);
    this._tri(b, r1, c, color, 0.92);
    // inner (underside) slopes, offset down by the roof thickness: closes the roof from below
    const lo = (p) => new THREE.Vector3(p.x, p.y - t, p.z);
    const ia = lo(a), ib = lo(b), ic = lo(c), id = lo(dd), ir0 = lo(r0), ir1 = lo(r1);
    this._quad(ia, ib, ir1, ir0, dark, 0.7);
    this._quad(ic, id, ir0, ir1, dark, 0.7);
    this._tri(ia, ir0, id, dark, 0.6);
    this._tri(ib, ic, ir1, dark, 0.6);
    // fascia boards along the eaves and the verges: close the gap between the top surface and the underside
    const fascia = (p, q, ip, iq, s) => this._quad(p, q, iq, ip, dark, s);
    fascia(a, b, ia, ib, 0.8);               // back eave
    fascia(dd, c, id, ic, 0.95);             // front eave
    fascia(a, r0, ia, ir0, 0.7); fascia(dd, r0, id, ir0, 0.7);   // left verge (both slopes)
    fascia(b, r1, ib, ir1, 0.9); fascia(c, r1, ic, ir1, 0.9);    // right verge
    return this;
  }

  // prism whose axis runs along local x (tyres / rollers)
  roll(cx, cy, cz, r, w, seg, color, color2 = color) {
    const hw = w / 2;
    const ring = (x) => {
      const out = [];
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        out.push(new THREE.Vector3(cx + x, cy + Math.cos(a) * r, cz + Math.sin(a) * r));
      }
      return out;
    };
    const L = ring(-hw), R = ring(hw);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const c = i % 2 ? color2 : color;
      this._quad(L[i], L[j], R[j], R[i], c, 0.75 + 0.25 * Math.cos((i / seg) * Math.PI * 2));
    }
    for (let i = 1; i < seg - 1; i++) {
      this._tri(L[0], L[i + 1], L[i], color2, 0.7);
      this._tri(R[0], R[i], R[i + 1], color2, 0.95);
    }
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function lowpolyMaterial(extra = {}) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, ...extra });
}

export function canvasTexture(size, draw, repeat = true, w = size, h = size) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
