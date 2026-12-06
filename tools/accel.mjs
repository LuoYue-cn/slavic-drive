// 0-100 km/h time, top speed, and 100->0 braking distance on a flat straight road.
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const surf = process.argv[2] || 'asphalt';
const lvl = { ...LEVELS[1], traffic: 0, obstacles: 0, cows: 0, curv: 0, pothole: 0, hills: 0, width: 12, pattern: [surf] };
const world = new World(new THREE.Scene(), lvl, atmosphere(lvl), { seed: 5 });
const car = new Car(world); car.reset(40, 0); car.engOn = true; car.select('D');
const dt = 1 / 120; let t = 0, t60 = 0, t100 = 0, t140 = 0, top = 0;
const drive = (thr, brk) => { world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl }); const e = Math.atan2(world.centerAt(car.s + 15).x - car.x, world.centerAt(car.s + 15).z - car.z) - car.psi; car.step(dt, { steer: Math.max(-1, Math.min(1, e * 2)), throttle: thr, brake: brk }); car.events.length = 0; t += dt; };
for (let i = 0; i < 120 * 3; i++) drive(0, 0);
t = 0;
while (t < 60) { drive(1, 0); const k = car.fwdSpeed * 3.6; top = Math.max(top, k); if (!t60 && k >= 60) t60 = t; if (!t100 && k >= 100) t100 = t; if (!t140 && k >= 140) t140 = t; if (t > 40 && Math.abs(top - k) < 0.05 && !car._done) { car._done = 1; } }
console.log(`${surf}: 0-60=${t60.toFixed(1)}s 0-100=${t100 ? t100.toFixed(1) + 's' : 'n/a'} 0-140=${t140 ? t140.toFixed(1) + 's' : 'n/a'} top=${top.toFixed(0)}km/h gear=${car.gear} rpm=${Math.round(car.rpm)}`);
const s0 = car.s, v0 = car.fwdSpeed * 3.6; let tb = 0;
while (car.fwdSpeed > 0.5 && tb < 30) { drive(0, 1); tb += dt; }
console.log(`brake ${v0.toFixed(0)}->0: ${(car.s - s0).toFixed(0)} m in ${tb.toFixed(1)} s`);
