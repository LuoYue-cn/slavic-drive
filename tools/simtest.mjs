// Headless physics sanity check: node tools/simtest.mjs
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const lvl = { ...LEVELS[Number(process.argv[2] || 1)], traffic: 0, obstacles: 0, cows: 0 };
const scene = new THREE.Scene();
const world = new World(scene, lvl, atmosphere(lvl), { seed: 5 });
const car = new Car(world);
car.reset(30, 0); car.select('D');
const dt = 1 / 120;
const log = (t, extra = '') => console.log(`t=${t.toFixed(1)} s=${car.s.toFixed(0)} d=${car.d.toFixed(2)} v=${(car.fwdSpeed * 3.6).toFixed(0)}km/h lat=${car.latSpeed.toFixed(2)} g=${car.gear} rpm=${car.rpm.toFixed(0)} y=${(car.y - world.G.y).toFixed(2)} pitch=${car.pitch.toFixed(3)} roll=${car.roll.toFixed(3)} hp=${car.health.toFixed(0)} ${extra}`);
let t = 0;
const run = (dur, f) => { const e = t + dur; while (t < e) { world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl }); car.step(dt, f(t)); t += dt; if (!isFinite(car.x) || !isFinite(car.vx)) { console.log('NaN!'); process.exit(1); } if (Math.abs(t * 10 % 10) < dt * 10) {} } };
console.log('--- settle'); run(1.5, () => ({ steer: 0, throttle: 0, brake: 0 })); log(t);
console.log('--- full throttle 12s');
for (let i = 0; i < 6; i++) { run(2, () => ({ steer: 0, throttle: 1, brake: 0 })); log(t); }
console.log('--- hard brake');
for (let i = 0; i < 4; i++) { run(0.75, () => ({ steer: 0, throttle: 0, brake: 1 })); log(t, 'pitch'); }
console.log('--- cruise 55 km/h then steer');
car.reset(300, 0); run(1, () => ({ steer: 0, throttle: 0, brake: 0 }));
run(9, () => ({ steer: 0, throttle: car.fwdSpeed < 15 ? 0.9 : 0.35, brake: 0 })); log(t, 'cruise');
for (let i = 0; i < 5; i++) { run(0.4, () => ({ steer: 0.5, throttle: 0.3, brake: 0 })); log(t, 'steer-left yawrate=' + car.omega.toFixed(2)); }
console.log('--- steer hard 1.0 at speed (expect understeer/slide, not flip)');
for (let i = 0; i < 4; i++) { run(0.4, () => ({ steer: 1, throttle: 0.5, brake: 0 })); log(t, 'full-lock yawrate=' + car.omega.toFixed(2)); }
console.log('--- pothole count while driving 2km of road at 40km/h');
car.reset(100, 0); car.events.length = 0; let pot = 0, maxPitch = 0, maxVy = 0;
for (let i = 0; i < 120 * 60; i++) { world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl }); const dd = -car.d * 0.8 + (Math.abs(car.d) > 2 ? 0 : 0); car.step(dt, { steer: Math.max(-1, Math.min(1, -car.d * 0.35 - (car.psi - world.centerAt(car.s).psi) * 1.6)), throttle: car.fwdSpeed < 11 ? 0.8 : 0.1, brake: 0 }); maxPitch = Math.max(maxPitch, Math.abs(car.pitch)); maxVy = Math.max(maxVy, Math.abs(car.vy)); if (!isFinite(car.x)) { console.log('NaN'); break; } }
for (const e of car.events) if (e.t === 'pothole') pot++;
console.log('travelled s=', car.s.toFixed(0), 'potholeEvents=', pot, 'maxPitch=', maxPitch.toFixed(3), 'maxVy=', maxVy.toFixed(2), 'hp=', car.health.toFixed(0), 'd=', car.d.toFixed(2));
console.log('events', car.events.slice(0, 6).map((e) => e.t + (e.v ? ':' + e.v.toFixed(1) : '')).join(','), 'total', car.events.length);
