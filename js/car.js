import * as THREE from 'three';
import { clamp, lerp, smooth, tableLerp, noise1 } from './util.js';
import { boxBox, circleBox, resolve } from './collide.js';
import { STEP } from './world.js';

// A beaten-up 1970s-80s Soviet rear-drive saloon (VAZ-2106-ish).
// Frame: heading psi, forward f = (sin psi, cos psi), left l = (cos psi, -sin psi). Y up.
export const SPEC = {
  mass: 1080, hl: 2.05, hw: 0.81,
  wheelbase: 2.42, track: 1.36, cgToFront: 1.12, cgToRear: 1.3, cgH: 0.55,
  wheelR: 0.3, restLen: 0.42, travel: 0.2,
  kSpring: 24000, cDampB: 2300, cDampR: 4800, arb: 7000, // soft + worn dampers
  maxSteer: 0.5,
  Iyaw: 1650, Ipitch: 1500, Iroll: 520,
  cdA: 0.74, rho: 1.2,
  idle: 850, redline: 5600, limiter: 5900,
  gears: [-3.5, 0, 3.75, 2.3, 1.49, 1.0, 0.82], final: 3.9, // R, N, 1..5
  // tuned 1.6 L: ~76 kW at 5400 rpm. Tuned for a game: quick enough to feel fast, still a tired old saloon
  torque: [[0, 0], [700, 60], [1000, 92], [1500, 118], [2500, 134], [3500, 140], [4500, 136], [5400, 120], [5900, 92]],
  brakeMax: 4300, brakeBias: 0.6, brakeFade: 0.85, // front-biased, worn pads
};

const WHEELS = [
  { name: 'FL', x: 0.68, z: 1.12, front: true },
  { name: 'FR', x: -0.68, z: 1.12, front: true },
  { name: 'RL', x: 0.68, z: -1.3, front: false },
  { name: 'RR', x: -0.68, z: -1.3, front: false },
];

const _p = {};
export class Car {
  constructor(world) {
    this.w = world;
    const S = SPEC;
    this.S = S;
    this.x = 0; this.z = 0; this.y = 0.7;
    this.psi = 0;                  // heading
    this.pitch = 0; this.roll = 0; // body angles (visual + load transfer)
    this.pitchV = 0; this.rollV = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.omega = 0;
    this.hl = S.hl; this.hw = S.hw;
    this.invM = 1 / S.mass; this.invI = 1 / S.Iyaw;
    this.yaw = 0;
    this.steer = 0;
    this.throttle = 0; this.brake = 0; this.clutch = 0; this.handbrake = 0;
    this.gear = 1; this.sel = 'P'; this.rpm = S.idle; this.engOn = true; this.starting = 0;
    this.shiftT = 0; this.shiftTo = 1;
    // selector the driver moves: 'P' park, 'R' reverse, 'N' neutral, 'D' drive. `gear` below is the internal ratio index (0 = R, 1 = N, 2..6 = forward).
    this.sel = 'P'; this.selRefused = 0;
    this.engineStall = 0;
    this.health = 100;
    this.damage = { front: 0, rear: 0, left: 0, right: 0 };
    this.fuel = 100;
    this.w4 = WHEELS.map((w) => ({
      ...w, comp: 0.0, compV: 0, vcomp: 0, spin: 0, contact: false, load: 0, ground: { y: 0 }, slip: 0, slipA: 0, surf: 'asphalt', water: 0, skid: 0,
    }));
    this.s = 0; this.d = 0; this.hint = 0; this.airborne = 0;
    this.speed = 0; this.fwdSpeed = 0; this.latSpeed = 0;
    this.accelF = 0; this.accelL = 0; this.accelUp = 0;
    this.events = [];
    this.bumpTimer = 0;
    this.wheelHeight = [0, 0, 0, 0];
    this.drowned = 0; this.waterDepth = 0;
    this.surfaceName = 'asphalt';
    this.sloshing = 0;
    this.lastHitT = 0;
    this.camOffset = new THREE.Vector3();
    this.reset(0);
  }

  reset(s, d = 0) {
    const w = this.w, c = w.centerAt(s);
    this.psi = c.psi; this.yaw = c.psi;
    this.x = c.x + Math.cos(c.psi) * d; this.z = c.z - Math.sin(c.psi) * d;
    this.y = c.y + 0.9;
    this.vx = this.vz = this.vy = 0; this.omega = 0;
    this.pitch = this.roll = this.pitchV = this.rollV = 0;
    this.rpm = this.S.idle; this.gear = 1; this.sel = 'P'; this.shiftT = 0; this.shiftTo = 1; this.engOn = true; this.engineStall = 0;
    this.s = s; this.d = d; this.hint = Math.floor(s / STEP);
    for (const wh of this.w4) { wh.comp = 0.1; wh.compV = 0; wh.spin = 0; wh.gyF = undefined; }
    this.drowned = 0;
  }

  // Move the selector. Returns true if it went in; a refused move (e.g. P or R while rolling) pushes a 'shiftRefused' event
  // so the lever can spring back and the gearbox can grind.
  select(sel) {
    if (sel === this.sel) return true;
    const sp = Math.abs(this.fwdSpeed);
    // P and R need the car almost stopped; D and N can be selected at any speed (D from R is a hard reverse-to-drive shift, allowed when slow)
    if ((sel === 'P' || sel === 'R') && sp > 2.2) { this.selRefused = 0.5; this.events.push({ t: 'shiftRefused', sel }); return false; }
    if (sel === 'D' && this.sel === 'R' && this.fwdSpeed < -2.2) { this.selRefused = 0.5; this.events.push({ t: 'shiftRefused', sel }); return false; }
    this.sel = sel;
    this.setGear(sel === 'R' ? 0 : sel === 'D' ? 2 : 1);
    this.events.push({ t: 'select', sel });
    return true;
  }

  setGear(g) { if (g >= 0 && g <= 6 && g !== this.gear) { this.shiftTo = g; this.shiftT = 0.28; this.events.push({ t: 'shift', g }); } }

  get fSpeed() { return this.vx * Math.sin(this.psi) + this.vz * Math.cos(this.psi); }

  // ---------- input ----------
  // in: { steer[-1..1] (left +), throttle, brake, handbrake, shiftUp, shiftDown, start }
  step(dt, input) {
    const S = this.S, w = this.w;
    const sinP = Math.sin(this.psi), cosP = Math.cos(this.psi);
    const fx = sinP, fz = cosP, lx = cosP, lz = -sinP;
    const vf = this.vx * fx + this.vz * fz, vl = this.vx * lx + this.vz * lz;
    this.fwdSpeed = vf; this.latSpeed = vl; this.speed = Math.hypot(this.vx, this.vz);

    // steering with speed-sensitive lock and a bit of slop
    const sp = Math.abs(vf);
    const lock = S.maxSteer * lerp(1, 0.2, smooth(5, 36, sp));
    const tgt = clamp(input.steer, -1, 1) * lock;
    const rate = (Math.abs(tgt) > Math.abs(this.steer) ? 2.7 : 4.0) * (1 - 0.4 * smooth(10, 40, sp));
    this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt);

    // ---- pedals / gearbox (automatic-ish with realistic gaps; manual gears on request) ----
    this.throttle += clamp(input.throttle - this.throttle, -6 * dt, 5 * dt);
    this.brake += clamp(input.brake - this.brake, -8 * dt, 8 * dt);
    this.handbrake = input.handbrake ? 1 : 0;
    if (input.start && !this.engOn) { this.starting = 1; }
    if (this.starting > 0) {
      this.starting += dt;
      if (this.starting > 1.2) { this.starting = 0; this.engOn = Math.random() < 0.92 || this.engineStall > 0.5; if (this.engOn) { this.rpm = S.idle * 0.8; this.events.push({ t: 'started' }); } else this.events.push({ t: 'starterFail' }); }
    }
    if (this.drowned > 0 && this.waterDepth < 0.55) this.drowned = Math.max(0, this.drowned - dt * 0.3);
    if (this.shiftT > 0) { this.shiftT -= dt; if (this.shiftT <= 0) this.gear = this.shiftTo; }
    const geared = this.shiftT <= 0 && this.gear !== 1;

    if (this.selRefused > 0) this.selRefused -= dt;
    // D: the gearbox picks the ratio (an engine-off car stays in whatever ratio it had so a push-start works)
    if (this.sel === 'D' && this.engOn) this._autoShift(dt, input, vf);
    // P: the parking pawl holds the rear wheels; handled below as a strong brake

    // ---- engine ----
    // |ratio|: direction comes from gearSign below (the reverse ratio is stored negative)
    const gr = Math.abs(S.gears[this.gear]) * S.final;
    const driveW = Math.abs((this.w4[2].spin + this.w4[3].spin) * 0.5); // rad/s at rear wheels
    const wheelRpm = (driveW * gr * 60) / (2 * Math.PI);
    const clutchOpen = !geared || (sp < 1.5 && this.throttle < 0.08);
    let clutchSlip = 0;
    if (this.engOn) {
      let targetRpm;
      if (clutchOpen) {
        targetRpm = S.idle + this.throttle * 4200 * (this.gear === 1 ? 1.2 : 1);
        if (!geared && this.gear !== 1) targetRpm = lerp(targetRpm, Math.max(S.idle, wheelRpm), 0.5);
        this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * (this.throttle > 0.05 ? 6.5 : 4));
      } else {
        // Automatic with a torque converter: it slips at low road speed in every gear, so the engine stays in its
        // torque band and never stalls from braking to a stop or pulling away in a high gear.
        const launch = S.idle + Math.min(1, this.throttle * 1.3) * 2300;
        const lock = Math.max(wheelRpm, launch);
        this.rpm += (lock - this.rpm) * Math.min(1, dt * 14);
        clutchSlip = Math.max(0, lock - wheelRpm);
      }
      if (this.rpm > S.limiter) this.rpm = S.limiter - 120;
      if (this.rpm < S.idle * 0.55 && geared && !clutchOpen) { // engine stall by lugging
        this.engineStall += dt;
        if (this.engineStall > 0.35) { this.engOn = false; this.events.push({ t: 'stall' }); this.engineStall = 0; }
      } else this.engineStall = 0;
      if (this.waterDepth > 0.6 && sp > 1) { this.drowned += dt * (this.waterDepth - 0.4) * 2; if (this.drowned > 1.2 && this.engOn) { this.engOn = false; this.events.push({ t: 'stall', water: true }); } }
    } else {
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 2.5);
      if (!this.engOn && geared && sp > 7 && this.gear >= 2 && input.throttle > 0.4 && this.drowned < 0.2) { this.engOn = true; this.rpm = Math.max(S.idle, wheelRpm); this.events.push({ t: 'started', bump: true }); }
    }
    // Traction control: the touch pedal is all-or-nothing, so the car trims engine torque when the driven wheels spin
    // (like a 1990s TCS). Slip beyond ~0.35 cuts torque progressively, down to 30 %.
    const rearSlip = Math.max(this.w4[2].slip, this.w4[3].slip);
    this.tcs = lerp(this.tcs ?? 1, clamp(1 - (rearSlip - 0.35) * 1.6, 0.3, 1), Math.min(1, dt * 12));
    const trq = this.engOn && !clutchOpen && this.drowned < 1
      ? tableLerp(S.torque, this.rpm) * (0.2 + 0.8 * Math.min(1, this.throttle * 1.25)) * (this.health < 40 ? 0.7 + this.health / 150 : 1) * this.tcs
      : 0;
    const engBrake = this.engOn && !clutchOpen && this.throttle < 0.1 ? 14 + this.rpm * 0.012 : 0;
    // torque into the rear axle at wheel
    let driveF = 0;
    const gearSign = this.gear === 0 ? -1 : 1;
    if (this.engOn && !clutchOpen) {
      const wheelT = (trq - engBrake * (vf * gearSign > 0 ? 1 : 0)) * gr * 0.9; // transmission eff
      driveF = wheelT * gearSign;
    } else if (!this.engOn && geared && this.gear !== 1) driveF = -Math.sign(vf) * 6 * gr * (sp > 0.3 ? 1 : 0); // dragging engine

    // ---- ground sampling, suspension ----
    const nCg = w.groundAt(this.x, this.z, this.hint);
    this.hint = nCg.i; this.s = nCg.s; this.d = nCg.d;
    this.surfaceName = nCg.surf;

    const tsin = Math.sin(this.pitch), tcos = Math.cos(this.pitch);
    const rsin = Math.sin(this.roll), rcos = Math.cos(this.roll);
    let Fz_f = 0, Fz_r = 0; // axle loads (N)
    const wheelF = [];
    let sumSupport = 0, sumTorquePitch = 0, sumTorqueRoll = 0, contacts = 0, avgMu = 0, maxWater = 0;
    const yawS = Math.sin(this.psi), yawC = Math.cos(this.psi);
    for (let i = 0; i < 4; i++) {
      const wh = this.w4[i];
      // wheel attach point (body frame -> world), with pitch/roll
      const bx = wh.x, bz = wh.z;
      const wx = this.x + yawC * bx + yawS * bz, wz = this.z - yawS * bx + yawC * bz;
      const g = w.probe(wx, wz, this.hint, _p);
      // The tyre rolls over a ~0.3 m patch, so it can't follow ground detail finer than that: low-pass the sampled
      // height over distance travelled. Without this, fine road noise aliases at speed (120 Hz physics, 35 m/s = 0.29 m/step)
      // and shows up as random wheel unloading, which wrecks lateral grip.
      const ds = Math.abs(vf) * dt;
      wh.gyF = wh.gyF === undefined ? g.y : wh.gyF + (g.y - wh.gyF) * clamp(ds / 0.3, 0.2, 1);
      wh.gy = wh.gyF; wh.surf = g.surf; wh.mu = g.mu; wh.rr = g.rr; wh.pothole = g.pothole; wh.joint = g.joint; wh.water = g.water; wh.d = g.d;
      // attach height above ground: hub in world = body y + roll/pitch contributions
      // +pitch = nose up (raises the front attach points); +roll = right side up (bx>0 is the left side)
      const topY = this.y + bz * tsin - bx * rsin;
      // wheel centre height = ground + R + (travel stuff); compression = (restLen + R) - (topY - groundY)
      const gap = topY - g.y;
      const comp = S.restLen - (gap - S.wheelR - 0.1);
      wh.compPrev = wh.comp;
      const newComp = clamp(comp, -S.travel * 0.6, S.travel + 0.3);
      wh.contact = comp > -0.005;
      wh.compV = (newComp - wh.compPrev) / dt;
      wh.comp = newComp;
      let F = 0;
      if (wh.contact) {
        const front = wh.front;
        const damp = (wh.compV > 0 ? S.cDampB : S.cDampR * 0.6) * (front ? 1 : 1.25);
        const bump = wh.comp > S.travel ? (wh.comp - S.travel) * 140000 : 0; // bump stop
        F = Math.max(0, S.kSpring * (front ? 0.85 : 1) * wh.comp + damp * wh.compV + bump);
        F = Math.min(F, 26000);
      }
      wh.load = F;
      wheelF.push(F);
      if (wh.front) Fz_f += F; else Fz_r += F;
      sumSupport += F; contacts += wh.contact ? 1 : 0; avgMu += wh.mu; maxWater = Math.max(maxWater, wh.water);
      sumTorquePitch += F * bz; // + front lifts nose
      sumTorqueRoll += F * bx;
    }
    this.waterDepth = maxWater;
    avgMu /= 4;

    // ---- vertical dynamics & body attitude ----
    const m = S.mass, grav = 9.81;
    const gN = nCg;
    const slopeX = -gN.nx / gN.ny, slopeZ = -gN.nz / gN.ny; // dy/dx,dy/dz
    const slopeF = slopeX * fx + slopeZ * fz, slopeL = slopeX * lx + slopeZ * lz;
    const ay = (sumSupport - m * grav) / m;
    this.vy += ay * dt;
    this.y += this.vy * dt;
    this.airborne = contacts === 0 ? this.airborne + dt : 0;
    // body attitude torques from spring forces about CG
    // Spring-restoring attitude: PD toward ground-fit plane, driven by wheel-height mismatch
    const hF = ((this.w4[0].gy + this.w4[1].gy) / 2), hR = ((this.w4[2].gy + this.w4[3].gy) / 2);
    const hLft = ((this.w4[0].gy + this.w4[2].gy) / 2), hRgt = ((this.w4[1].gy + this.w4[3].gy) / 2);
    const planePitch = Math.atan2(hF - hR, S.cgToFront + S.cgToRear);
    const planeRoll = Math.atan2(hRgt - hLft, 1.36);
    // dynamic load transfer from accelerations (applied as target attitude offsets)
    // wheel forces already give restoring torque; add attitude springs for the sprung-mass pose (visual + stability)
    // braking (accelF<0) dives the nose (pitch<0); cornering rolls the body outward
    const pitchTarget = planePitch * 0.85 + clamp(this.accelF * 0.0105, -0.09, 0.09);
    const rollTarget = planeRoll * 0.85 + clamp(this.accelL * 0.0125, -0.14, 0.14);
    this.pitchV += ((pitchTarget - this.pitch) * 140 - this.pitchV * 11) * dt;
    this.rollV += ((rollTarget - this.roll) * 120 - this.rollV * 9) * dt;
    // wheel impulses kick the body (bumps)
    let kickP = 0, kickR = 0;
    for (let i = 0; i < 4; i++) {
      const wh = this.w4[i];
      if (wh.contact) {
        const dv = Math.max(0, wh.compV - 0.6);
        kickP += dv * wh.z * 0.35; kickR += dv * wh.x * 0.5;
        if (wh.pothole > 0.04 && wh.compV > 1.0) this.events.push({ t: 'pothole', v: wh.compV, front: wh.front, surf: wh.surf });
      }
    }
    this.pitchV += kickP * 0.02;
    this.rollV += kickR * 0.02;
    this.pitch += this.pitchV * dt; this.roll += this.rollV * dt;
    this.pitch = clamp(this.pitch, -0.5, 0.5); this.roll = clamp(this.roll, -0.6, 0.6);

    // keep CG height consistent when supported (hard constraint against sinking)
    let hMean = 0;
    for (const wh of this.w4) hMean += wh.gy;
    hMean /= 4;
    const minY = hMean + 0.18;
    if (this.y < minY) { this.y = minY; if (this.vy < 0) { if (this.vy < -3.2) this.events.push({ t: 'land', v: -this.vy }); this.vy *= -0.08; } }
    // body can lift only so far before wheels hang in the air
    for (const wh of this.w4) wh.visComp = wh.comp;

    // ---- tyre forces ----
    let FxTot = 0, FyTot = 0, Mz = 0, latSlip = 0;
    const dragN = 0.5 * S.rho * S.cdA * sp * vf;
    let skidding = 0;
    const brakeTorque = this.brake * S.brakeMax * (this.health < 50 ? 0.82 : 1);
    for (let i = 0; i < 4; i++) {
      const wh = this.w4[i];
      const front = wh.front;
      const F = wh.load; // normal
      const bx = wh.x, bz = wh.z;
      // wheel contact point velocity (world) -> local longitudinal/lateral
      const st = front ? this.steer : 0;
      const cs = Math.cos(st), sn = Math.sin(st);
      // wheel velocity in body frame
      const vbx = vl + this.omega * bz; // lateral component at the wheel
      const vbf = vf - this.omega * bx; // longitudinal component (omega>0 = counter-clockwise from above, turning left)
      const vwf = vbf * cs + vbx * sn, vwl = -vbf * sn + vbx * cs;
      // slip
      const spinV = wh.spin * S.wheelR;
      let Fl = 0, Ft = 0;
      if (F > 1) {
        const mu = wh.mu;
        const Fmax = mu * F;
        // longitudinal drive / brake
        let drive = 0;
        if (!front) drive = driveF * 0.5;
        let brk = 0;
        const bshare = front ? S.brakeBias * 0.5 : (1 - S.brakeBias) * 0.5;
        brk = brakeTorque * bshare / S.wheelR * 0.5;
        if (this.handbrake && !front) brk += 3600 * 0.5;
        if (this.sel === 'P' && !front) brk += 6000;                 // parking pawl
        // wheel spin dynamics: Iw dω/dt = drive*R - Fl*R - brake
        const Iw = 1.4 + (front ? 0 : 0.6);
        const slipV = spinV - vwf;
        // saturating curve (Pacejka-lite)
        const sRel = slipV / Math.max(2.5, Math.abs(vwf) + 1.0);
        Fl = Fmax * Math.sin(1.45 * Math.atan(7.5 * sRel));
        // brake lock handling: torque limited by wheel speed
        const tq = front ? 0 : drive; // drive is already a wheel torque in N·m
        const wdot = (tq - Fl * S.wheelR) / Iw;
        let nspin = wh.spin + wdot * dt;
        if (brk > 0) {
          const brakeT = brk * S.wheelR;
          const dw = (brakeT / Iw) * dt;
          if (Math.abs(nspin) <= dw) nspin = 0; else nspin -= Math.sign(nspin) * dw;
        }
        wh.spin = nspin;
        // lateral: slip angle
        const alpha = Math.atan2(vwl, Math.abs(vwf) + 0.6);
        const cAlpha = front ? 1.0 : 0.9; // slightly weaker rear (worn tyres, big load shifts)
        const lat = -Math.sin(1.55 * Math.atan(5.2 * alpha * cAlpha)) * Fmax;
        // combined slip: friction circle
        const fl2 = Fl / Math.max(1, Fmax), ft2 = lat / Math.max(1, Fmax);
        const mag = Math.hypot(fl2, ft2);
        const k = mag > 1 ? 1 / mag : 1;
        Fl *= k; Ft = lat * k;
        wh.slip = Math.abs(sRel); wh.slipA = Math.abs(alpha);
        wh.skid = clamp(Math.max(mag - 0.85, 0) * 3, 0, 1);
        skidding = Math.max(skidding, wh.skid * clamp(Math.abs(vwf) * 0.2, 0, 1));
        // rolling resistance + water
        const rr = (wh.rr + (wh.water > 0.05 ? Math.min(0.45, wh.water * 1.2) : 0)) * F * Math.sign(vwf) * smooth(0, 0.6, Math.abs(vwf));
        Fl -= rr;
        // rotate wheel frame force back to body
        const bxF = Fl * cs - Ft * sn, bxL = Fl * sn + Ft * cs;
        FxTot += bxF; FyTot += bxL;
        Mz += bz * bxL - bx * bxF; // torque about CG (+ = left turn)
        latSlip = Math.max(latSlip, Math.abs(alpha));
      } else {
        // unloaded wheel (airborne or in a pothole): the open diff would let it spin up, but tyre drag,
        // drivetrain inertia and the brief contact loss keep it near road speed
        const roadW = (vf - (wh.x * this.omega)) / S.wheelR;
        wh.spin += (roadW - wh.spin) * Math.min(1, dt * 9);
        wh.slip = 0; wh.skid = 0;
      }
    }
    // rear wheel spin cap (don't exceed engine limits in neutral/cut)
    for (const wh of this.w4) wh.spin = clamp(wh.spin, -200, 200);
    this.skidding = skidding;

    // ---- aero, wind, slope, handbrake yaw ----
    const Fx = FxTot - dragN; // body-frame forward
    const Fl_ = FyTot;
    // slope force along road: component of gravity along the ground plane
    const sF = -m * grav * slopeF / (1 + slopeF * slopeF + slopeL * slopeL), sL = -m * grav * slopeL / (1 + slopeF * slopeF + slopeL * slopeL);
    // world-frame force, integrate
    const aF = (Fx + sF) / m, aL = (Fl_ + sL) / m;
    const ax = fx * aF + lx * aL, az = fz * aF + lz * aL;
    this.accelF = lerp(this.accelF, aF, Math.min(1, dt * 10));
    this.accelL = lerp(this.accelL, aL, Math.min(1, dt * 10));
    this.vx += ax * dt; this.vz += az * dt;
    // low speed anti-creep / stop damping (avoid jitter)
    const vNow = Math.hypot(this.vx, this.vz);
    if (vNow < 0.25 && this.throttle < 0.05 && contacts > 2) {
      const k = Math.max(0, 1 - dt * 6);
      this.vx *= k; this.vz *= k;
    }
    // yaw dynamics
    let yawM = Mz;
    yawM -= this.omega * 420 * (1 + vNow * 0.02); // damping (tyre scrub, friction)
    this.omega += (yawM / S.Iyaw) * dt;
    if (vNow < 0.5) this.omega *= Math.max(0, 1 - dt * 8);
    this.psi += this.omega * dt;

    // position
    this.x += this.vx * dt; this.z += this.vz * dt;

    // drag from ground contact roughness on suspension: impart small vertical kicks
    this.bumpTimer -= dt;
    this.fuel = Math.max(0, this.fuel - (this.engOn ? (0.0008 + this.throttle * 0.002) * dt * 60 * 0.01 : 0));

    // ---- collisions with world ----
    this._collide(dt);

    // ---- visual model orientation ----
    this.yaw = this.psi;
    this.vf = vf; this.vl = vl;
  }

  // D: pick the forward ratio from road speed and throttle. (R, N and P are chosen by the driver via select().)
  _autoShift(dt, input, vf) {
    const S = this.S;
    if (this.shiftT > 0) return;
    if (this.gear < 2) { this.setGear(2); return; } // just moved into D
    const wheelRpmFor = (g) => (Math.abs(this.fwdSpeed) / S.wheelR) * S.gears[g] * S.final * 60 / (2 * Math.PI);
    const up = lerp(3000, 4800, this.throttle), down = lerp(1500, 2300, this.throttle);
    const r = wheelRpmFor(this.gear);
    if (this.gear < 6 && r > up && this.throttle > 0.05) this.setGear(this.gear + 1);
    else if (this.gear > 2 && r < down) this.setGear(this.gear - 1);
  }

  // ---------- collisions ----------
  _collide(dt) {
    const w = this.w, S = this.S;
    const body = this;
    // world statics
    const sc = w.collidersNear(this.s);
    const psi = this.psi;
    const box = { x: this.x, z: this.z, hw: S.hw, hl: S.hl, yaw: psi };
    for (const c of sc) {
      for (const ci of c.circles) {
        const res = circleBox(ci.x, ci.z, ci.r, { ...box });
        if (res) { // normal points from box(car) to circle; we want car pushed away => from circle to car
          // circleBox returns n pointing from the car box to the circle, i.e. car -> obstacle
          const n2 = { nx: res.nx, nz: res.nz };
          const stat = { x: ci.x, z: ci.z, vx: 0, vz: 0, omega: 0, invM: 0, invI: 0 };
          const px = res.px, pz = res.pz;
          const out = resolve(this, stat, n2, px, pz, res.pen, ci.type === 'rock' || ci.type === 'tree' ? 0.1 : 0.25, 0.35, true);
          this._registerHit(out.vn, ci.type, { px, pz, nx: n2.nx, nz: n2.nz });
        }
      }
      for (const bx of c.boxes) {
        const res = boxBox(box, bx);
        if (res) {
          const stat = { x: bx.x, z: bx.z, vx: 0, vz: 0, omega: 0, invM: 0, invI: 0 };
          const out = resolve(this, stat, { nx: res.nx, nz: res.nz }, res.px, res.pz, res.pen, bx.type === 'rail' ? 0.25 : 0.15, 0.35, true);
          this._registerHit(out.vn, bx.type, res);
        }
      }
    }
    // dynamic bodies
    for (const b of w.bodies) {
      if (!b.alive) continue;
      const dx = b.x - this.x, dz = b.z - this.z;
      const rr = this.hl + this.hw + b.hl + b.hw + 0.3;
      if (dx * dx + dz * dz > rr * rr) continue;
      const bb = { x: b.x, z: b.z, hw: b.hw, hl: b.hl, yaw: b.psi };
      const res = boxBox({ x: this.x, z: this.z, hw: S.hw, hl: S.hl, yaw: this.psi }, bb);
      if (!res) continue;
      const A = this;
      const B = b;
      B.vx = B.vx || 0; B.vz = B.vz || 0; B.omega = B.omega || 0;
      const wasLane = B.mode === 'lane';
      const e = B.kind === 'cow' ? 0.25 : B.kind === 'barrel' ? 0.5 : 0.2;
      const bodyB = { x: B.x, z: B.z, vx: B.vx, vz: B.vz, omega: B.omega, invM: B.invM, invI: B.invI };
      const out = resolve(A, bodyB, { nx: res.nx, nz: res.nz }, res.px, res.pz, res.pen, e, 0.35, false);
      B.x = bodyB.x; B.z = bodyB.z; B.vx = bodyB.vx; B.vz = bodyB.vz; B.omega = bodyB.omega;
      if (out.vn > 0.3 || out.j > 0) {
        w.strike(B);
        if (wasLane && B.mode === 'free') { B.speed = Math.hypot(B.vx, B.vz); }
        if (out.vn > 0.8) this._registerHit(out.vn, B.kind === 'barrel' || B.kind === 'crate' ? 'light' : B.kind === 'cow' ? 'cow' : 'car', res);
      }
    }
  }

  _registerHit(vn, kind, res) {
    if (vn < 0.6) return;
    const now = performance.now();
    if (now - this.lastHitT < 90) return;
    this.lastHitT = now;
    const sev = clamp(vn / 18, 0, 1.4);
    // which part of the car: local contact position
    const lx = Math.cos(this.psi), lz = -Math.sin(this.psi), fx = Math.sin(this.psi), fz = Math.cos(this.psi);
    const rx = res.px - this.x, rz = res.pz - this.z;
    const pf = rx * fx + rz * fz, pl = rx * lx + rz * lz;
    const side = Math.abs(pf) > Math.abs(pl) * 1.4 ? (pf > 0 ? 'front' : 'rear') : pl > 0 ? 'left' : 'right';
    const soft = kind === 'light' ? 0.15 : kind === 'cow' ? 0.5 : kind === 'fence' ? 0.3 : 1;
    const dmg = Math.pow(vn, 1.6) * 0.18 * soft;
    this.health = Math.max(0, this.health - dmg);
    this.damage[side] = Math.min(1, this.damage[side] + dmg / 40);
    this.events.push({ t: 'crash', v: vn, sev, kind, side, dmg });
    // body kick
    this.pitchV += (side === 'front' ? 1 : side === 'rear' ? -1 : 0) * vn * 0.35;
    this.rollV += (side === 'left' ? -1 : side === 'right' ? 1 : 0) * vn * 0.35;
    this.vy += clamp(vn * 0.05, 0, 1.2);
  }

  respawnOnRoad() {
    const s = Math.max(0, this.s - 2);
    this.reset(s, 0);
    this.health = Math.max(this.health, 35);
  }
}
