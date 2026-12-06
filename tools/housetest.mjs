// Drives straight at every house / panel block / bus stop near the road and checks the car stops outside it.
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const { boxCorners } = await import('../js/collide.js');
let total = 0, failed = 0;
for (const [li, seed] of [[0, 3], [0, 8], [6, 4], [1, 5]]) {
  const lvl = { ...LEVELS[li], traffic: 0, obstacles: 0, cows: 0 };
  const world = new World(new THREE.Scene(), lvl, atmosphere(lvl), { seed });
  world.ensureChunks(900, true);
  const targets = [];
  for (const ch of world.chunks.values()) for (const b of ch.colliders.boxes) if (b.type === 'house') targets.push(b);
  let tested = 0;
  for (const b of targets.slice(0, 8)) {
    // start 20 m in front of the box centre, on the road side, heading at it
    const dist = b.hl + 14, sin = Math.sin(b.yaw), cos = Math.cos(b.yaw);
    let best = null;
    for (const sgn of [1, -1]) { const x = b.x + sin * dist * sgn, z = b.z + cos * dist * sgn; const g = world.groundAt(x, z, 0); if (!best || Math.abs(g.d) < Math.abs(best.g.d)) best = { x, z, sgn, g: { d: g.d } }; }
    const car = new Car(world); car.reset(30, 0); car.engOn = true; car.select('D');
    car.x = best.x; car.z = best.z; car.psi = Math.atan2(b.x - best.x, b.z - best.z); car.vx = Math.sin(car.psi) * 9; car.vz = Math.cos(car.psi) * 9; car.y = world.groundAt(car.x, car.z, 0).y + 0.9;
    let maxPen = 0, hit = false;
    const dt = 1 / 120;
    for (let i = 0; i < 120 * 5; i++) {
      world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl });
      car.step(dt, { steer: 0, throttle: 0.6, brake: 0 });
      if (car.events.some((e) => e.t === 'crash')) hit = true; car.events.length = 0;
      // is the car's centre inside the house box?
      const dx = car.x - b.x, dz = car.z - b.z, lf = dx * sin + dz * cos, ll = dx * cos - dz * sin;
      const inside = Math.abs(ll) < b.hw && Math.abs(lf) < b.hl;
      if (inside) maxPen = Math.max(maxPen, Math.min(b.hw - Math.abs(ll), b.hl - Math.abs(lf)));
    }
    tested++; total++;
    const ok = hit && maxPen < 0.05;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} L${li}/s${seed} box ${b.hw}x${b.hl} crashed=${hit} centreInsideBy=${maxPen.toFixed(2)}m endV=${(car.speed * 3.6).toFixed(0)}km/h`);
  }
  if (!tested) console.log(`(no house boxes on level ${li} seed ${seed})`);
}
console.log(failed ? `${failed}/${total} FAILED` : `ALL ${total} PASSED`);
process.exit(failed ? 1 : 0);
