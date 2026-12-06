// Drive each level with a naive "aim at road centre" driver at ~40km/h; report crashes (who/what/where).
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
globalThis.performance ??= { now: () => Date.now() };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const li = +process.argv[2], seed = +process.argv[3] || 3, kmh = +process.argv[4] || 40;
const lvl = LEVELS[li];
const world = new World(new THREE.Scene(), lvl, atmosphere(lvl), { seed });
const car = new Car(world); car.reset(30, 0); car.engOn = true; car.select('D');
const dt = 1 / 120; let t = 0;
const hits = [];
const orig = car._registerHit.bind(car);
car._registerHit = (vn, kind, res) => { hits.push({ t: +t.toFixed(1), s: Math.round(car.s), d: +car.d.toFixed(1), vn: +vn.toFixed(1), kind, kmh: Math.round(car.fwdSpeed * 3.6) }); orig(vn, kind, res); };
for (let i = 0; i < 120 * 40; i++) {
  world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl });
  const lane = -world.hw * 0.5, p = world.centerAt(car.s + 12);
  const err = Math.atan2(p.x + Math.cos(p.psi) * lane - car.x, p.z - Math.sin(p.psi) * lane - car.z) - car.psi; const e = Math.atan2(Math.sin(err), Math.cos(err));
  car.step(dt, { steer: Math.max(-1, Math.min(1, e * 2.2)), throttle: car.fwdSpeed < kmh / 3.6 ? 0.8 : 0.1, brake: 0 });
  car.events.length = 0; t += dt;
}
console.log(`L${li} seed${seed}: s=${Math.round(car.s)} hp=${Math.round(car.health)} hits=${hits.length}`, JSON.stringify(hits.slice(0, 6)));
