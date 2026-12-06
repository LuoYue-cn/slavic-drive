// Drive a normal-width road with a simple lane-keeping driver at different speeds, count crashes/offroad time.
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const kmh = +process.argv[2], li = +process.argv[3] || 1;
const lvl = { ...LEVELS[li], traffic: 0, obstacles: 0, cows: 0 };
const world = new World(new THREE.Scene(), lvl, atmosphere(lvl), { seed: 11 });
const car = new Car(world); car.reset(40, 0); car.select('D');
const dt = 1 / 120; let t = 0, off = 0, maxd = 0, minSpeed = 99, spun = 0, maxRoll = 0, maxYaw = 0;
for (let i = 0; i < 120 * 60; i++) {
  world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl });
  const c = world.centerAt(car.s + 8 + Math.max(0, car.fwdSpeed) * 0.45); const dx = c.x - car.x, dz = c.z - car.z;
  const lx = Math.cos(car.psi), lz = -Math.sin(car.psi);
  const target = Math.atan2(dx, dz); let err = target - car.psi; while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, err * 2.2));
  const vt = kmh / 3.6;
  car.step(dt, { steer, throttle: car.fwdSpeed < vt ? 0.85 : 0.1, brake: car.fwdSpeed > vt + 3 ? 0.4 : 0 });
  if (Math.abs(car.d) > world.hw) off += dt; maxd = Math.max(maxd, Math.abs(car.d)); maxRoll = Math.max(maxRoll, Math.abs(car.roll)); maxYaw = Math.max(maxYaw, Math.abs(car.omega));
  if (!isFinite(car.x)) { console.log('NaN'); break; }
}
console.log(`target ${kmh}km/h L${li}: travelled ${(car.s - 40).toFixed(0)}m, final v=${(car.fwdSpeed * 3.6).toFixed(0)}, offroadTime=${off.toFixed(1)}s, max|d|=${maxd.toFixed(1)}, maxRoll=${maxRoll.toFixed(2)}, maxYawRate=${maxYaw.toFixed(2)}, hp=${car.health.toFixed(0)}, crashes=${car.events.filter((e) => e.t === 'crash').length}, stalls=${car.events.filter((e) => e.t === 'stall').length}`);
