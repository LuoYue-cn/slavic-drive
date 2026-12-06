// 2D collision helpers (x,z plane). Heading psi: forward f = (sin psi, cos psi), left nl = (cos psi, -sin psi).

export function boxAxes(b) {
  const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
  return { fx: s, fz: c, lx: c, lz: -s };
}

export function boxCorners(b) {
  const a = boxAxes(b);
  const out = [];
  for (const [sl, sf] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    out.push([b.x + a.lx * b.hw * sl + a.fx * b.hl * sf, b.z + a.lz * b.hw * sl + a.fz * b.hl * sf]);
  }
  return out;
}

// circle (cx,cz,r) vs box. Returns { nx, nz, pen, px, pz } with n pointing from box to circle, or null.
export function circleBox(cx, cz, r, b) {
  const a = boxAxes(b);
  const dx = cx - b.x, dz = cz - b.z;
  const ll = dx * a.lx + dz * a.lz;
  const lf = dx * a.fx + dz * a.fz;
  const qx = Math.max(-b.hw, Math.min(b.hw, ll));
  const qf = Math.max(-b.hl, Math.min(b.hl, lf));
  let ex = ll - qx, ef = lf - qf;
  let d2 = ex * ex + ef * ef;
  let nxL, nfL, pen;
  if (d2 > 1e-8) {
    if (d2 >= r * r) return null;
    const d = Math.sqrt(d2);
    nxL = ex / d; nfL = ef / d; pen = r - d;
  } else {
    // centre inside box: push out along shallowest axis
    const pl = b.hw - Math.abs(ll), pf = b.hl - Math.abs(lf);
    if (pl < pf) { nxL = ll >= 0 ? 1 : -1; nfL = 0; pen = pl + r; } else { nxL = 0; nfL = lf >= 0 ? 1 : -1; pen = pf + r; }
  }
  const nx = a.lx * nxL + a.fx * nfL;
  const nz = a.lz * nxL + a.fz * nfL;
  const px = b.x + a.lx * qx + a.fx * qf;
  const pz = b.z + a.lz * qx + a.fz * qf;
  return { nx, nz, pen, px, pz };
}

// box vs box SAT. n points from A to B.
export function boxBox(A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  const rr = A.hl + A.hw + B.hl + B.hw;
  if (dx * dx + dz * dz > rr * rr) return null;
  const aa = boxAxes(A), ba = boxAxes(B);
  const axes = [[aa.fx, aa.fz, A], [aa.lx, aa.lz, A], [ba.fx, ba.fz, B], [ba.lx, ba.lz, B]];
  let best = Infinity, bn = null;
  const cA = boxCorners(A), cB = boxCorners(B);
  for (const [ax, az] of axes) {
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const [x, z] of cA) { const p = x * ax + z * az; if (p < minA) minA = p; if (p > maxA) maxA = p; }
    for (const [x, z] of cB) { const p = x * ax + z * az; if (p < minB) minB = p; if (p > maxB) maxB = p; }
    const o = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (o <= 0) return null;
    if (o < best) {
      best = o;
      const dir = dx * ax + dz * az >= 0 ? 1 : -1;
      bn = [ax * dir, az * dir];
    }
  }
  const [nx, nz] = bn;
  let maxA = -Infinity, minB = Infinity;
  for (const [x, z] of cA) maxA = Math.max(maxA, x * nx + z * nz);
  for (const [x, z] of cB) minB = Math.min(minB, x * nx + z * nz);
  let ax = 0, az = 0, na = 0, bx = 0, bz = 0, nb = 0;
  for (const [x, z] of cA) if (x * nx + z * nz > maxA - 0.08) { ax += x; az += z; na++; }
  for (const [x, z] of cB) if (x * nx + z * nz < minB + 0.08) { bx += x; bz += z; nb++; }
  const px = (ax / na + bx / nb) / 2, pz = (az / na + bz / nb) / 2;
  return { nx, nz, pen: best, px, pz };
}

// Resolve contact between rigid bodies. n points A -> B. omega is yaw rate about +y (heading psi, f=(sin,cos)).
// body: { x,z,vx,vz,omega,invM,invI }. staticB: B is an immovable obstacle (A takes the positional correction).
// Returns { j, vn } (impulse magnitude, closing speed).
export function resolve(A, B, n, px, pz, pen, e = 0.18, mu = 0.35, staticB = false) {
  const rax = px - A.x, raz = pz - A.z, rbx = px - B.x, rbz = pz - B.z;
  const k = Math.max(0, pen - 0.005) * 0.85;
  const tot = A.invM + B.invM;
  if (staticB) { A.x -= n.nx * k; A.z -= n.nz * k; }
  else if (tot > 0) {
    A.x -= n.nx * k * A.invM / tot; A.z -= n.nz * k * A.invM / tot;
    B.x += n.nx * k * B.invM / tot; B.z += n.nz * k * B.invM / tot;
  }
  // v(point) = v + omega x r = (vx + w*rz, vz - w*rx)
  const vax = A.vx + A.omega * raz, vaz = A.vz - A.omega * rax;
  const vbx = B.vx + B.omega * rbz, vbz = B.vz - B.omega * rbx;
  const rvx = vbx - vax, rvz = vbz - vaz;
  const vn = rvx * n.nx + rvz * n.nz;
  if (vn > 0) return { j: 0, vn: 0 };
  const raN = raz * n.nx - rax * n.nz, rbN = rbz * n.nx - rbx * n.nz;
  const denom = tot + raN * raN * A.invI + rbN * rbN * B.invI;
  const j = -(1 + e) * vn / denom;
  const ix = n.nx * j, iz = n.nz * j;
  // torque_y = rz*Fx - rx*Fz
  A.vx -= ix * A.invM; A.vz -= iz * A.invM; A.omega -= (raz * ix - rax * iz) * A.invI;
  B.vx += ix * B.invM; B.vz += iz * B.invM; B.omega += (rbz * ix - rbx * iz) * B.invI;
  const tx0 = rvx - vn * n.nx, tz0 = rvz - vn * n.nz;
  const tl = Math.hypot(tx0, tz0);
  if (tl > 1e-4) {
    const tx = tx0 / tl, tz = tz0 / tl;
    const raT = raz * tx - rax * tz, rbT = rbz * tx - rbx * tz;
    const dT = tot + raT * raT * A.invI + rbT * rbT * B.invI;
    const jt = Math.min(tl / dT, mu * j);
    const fx = tx * jt, fz = tz * jt;
    A.vx += fx * A.invM; A.vz += fz * A.invM; A.omega += (raz * fx - rax * fz) * A.invI;
    B.vx -= fx * B.invM; B.vz -= fz * B.invM; B.omega -= (rbz * fx - rbx * fz) * B.invI;
  }
  return { j, vn: -vn };
}
