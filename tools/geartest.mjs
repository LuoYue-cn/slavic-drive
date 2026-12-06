// P/R/N/D selector behaviour: node --import ./tools/register.mjs tools/geartest.mjs
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const THREE = await import('three');
const { World } = await import('../js/world.js');
const { Car } = await import('../js/car.js');
const { LEVELS, atmosphere } = await import('../js/levels.js');
const lvl = { ...LEVELS[1], traffic: 0, obstacles: 0, cows: 0, curv: 0, pothole: 0, hills: 0, width: 12, pattern: ['asphalt'], fordChance: 0 };
const world = new World(new THREE.Scene(), lvl, atmosphere(lvl), { seed: 5 });
const car = new Car(world); car.reset(40, 0); car.engOn = true;
const dt = 1 / 120; let t = 0, fails = 0;
const run = (sec, thr, brk, hb = 0) => { for (let i = 0; i < sec * 120; i++) { world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl }); const p = world.centerAt(car.s + 12); car.step(dt, { steer: Math.max(-1, Math.min(1, (Math.atan2(p.x - car.x, p.z - car.z) - car.psi) * 2)), throttle: thr, brake: brk, handbrake: hb }); t += dt; } };
const check = (name, ok, info = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + ' ' + info); if (!ok) fails++; };
const kmh = () => +(car.fwdSpeed * 3.6).toFixed(1);

run(1, 0, 0);
check('starts in P', car.sel === 'P');
run(2, 1, 0); check('full throttle in P: does not move', Math.abs(kmh()) < 1, `v=${kmh()}`);
check('D from P', car.select('D') && car.sel === 'D');
run(4, 1, 0); check('D accelerates forward', kmh() > 30, `v=${kmh()} gear=${car.gear}`);
car.events.length = 0;
check('P refused while rolling', car.select('P') === false && car.sel === 'D' && car.events.some((e) => e.t === 'shiftRefused'));
check('R refused while rolling forward', car.select('R') === false && car.sel === 'D');
check('N allowed while rolling', car.select('N') && car.sel === 'N');
const vN = kmh(); run(1.5, 1, 0); check('N + throttle: coasts (no drive), engine revs freely', kmh() <= vN + 0.3 && car.rpm > 2000, `v ${vN} -> ${kmh()} rpm=${Math.round(car.rpm)}`);
check('back to D at speed', car.select('D'));
run(1, 0, 0); run(6, 0, 1); check('brakes to a stop', Math.abs(kmh()) < 1, `v=${kmh()}`);
check('R allowed when stopped', car.select('R') && car.sel === 'R');
run(3, 1, 0); check('R + throttle reverses', kmh() < -5, `v=${kmh()} gear=${car.gear}`);
check('D refused while reversing fast', (() => { run(2, 1, 0); return car.fwdSpeed < -2.2 ? car.select('D') === false : true; })(), `v=${kmh()}`);
run(4, 0, 1); check('stopped again', Math.abs(kmh()) < 1);
check('P when stopped', car.select('P') && car.sel === 'P');
const s0 = car.s; run(3, 1, 0); check('P holds the car under throttle', Math.abs(car.s - s0) < 0.3, `moved ${(car.s - s0).toFixed(2)} m`);
// hill hold: P holds on a slope too (no creep). Roll test: put the car in N, nudge it, then P at low speed
car.select('N'); car.vx = Math.sin(car.psi) * 1.5; car.vz = Math.cos(car.psi) * 1.5; run(0.1, 0, 0); check('P accepted at 1.5 m/s rolling', car.select('P'));
run(2, 0, 0); check('and the pawl stops it', Math.abs(kmh()) < 0.5, `v=${kmh()}`);
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
