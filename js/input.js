import * as THREE from 'three';
import { clamp } from './util.js';
import { GATE } from './cabin.js';

// All player input. There are no on-screen driving buttons: the player works the real parts of the cockpit.
//
//  TOUCH   one finger on empty screen ........ look around
//          finger on the steering wheel ...... turn it (the wheel follows the finger), springs back when released
//          finger on the wheel hub ........... horn (while held)
//          finger on the gear lever .......... drag along the P-R-N-D gate
//          finger on the handbrake / key ..... tap or drag (pull to engage; the key starts the engine)
//          fingers on the two pedals ......... gas / brake (fixed to the bottom-right of the screen)
//  MOUSE   move the mouse .................... look around (pointer lock after a click)
//          W S / A D ......................... gas, brake / steer the wheel
//          hold Alt (or Ctrl) + mouse ........ the view freezes and a cursor appears: click or drag the wheel, hub (horn),
//                                              gear lever, handbrake, key. Alt + scroll steps the lever through P R N D.
//  PAD     left stick steers, RT/LT gas/brake, B horn, A handbrake, LB/RB lever, Start pause
export const WMAX = 2.4;           // steering wheel lock, radians each way (about 137 deg)
// Head pitch is positive when looking DOWN (rotation about the head's x axis, with the camera facing +z).
export const LOOK_PITCH0 = 0.3;    // default view: eyes level with a little road ahead, the top half of the wheel and the dials in frame

const PART_LABEL = { wheel: '方向盘 · 拖动转动', hub: '喇叭 · 按住', lever: '档把 · 拖动换挡 P R N D', hbrake: '手刹 · 点击 / 拖动', key: '点火钥匙 · 点击', deck: 'CD 播放器 · 点击打开选曲' };
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Input {
  constructor(canvas, cabin, pedals, camera) {
    this.canvas = canvas; this.cabin = cabin; this.pedals = pedals; this.camera = camera;
    this.keys = new Set(); this.once = new Set();
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.active = false;       // true while the game is running and not paused
    this.sens = 1;
    this.car = null;
    this.ray = new THREE.Raycaster();
    this.grabs = new Map();    // pointerId | 'mouse' -> grab record
    this.mod = false;          // Alt / Ctrl held: "interact" mode on PC
    this.cursor = { x: innerWidth / 2, y: innerHeight / 2 };
    this.hover = null;
    this.cursorEl = document.getElementById('vcur');
    this.onLockLost = null; this.onDeck = null;
    this.lastWheelT = 0; this.lastLookT = 0;
    this.reset();

    const down = (e) => {
      if (e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'ControlLeft' || e.code === 'ControlRight') { this._setMod(true); e.preventDefault(); return; }
      if (e.repeat) { if (this._isGameKey(e)) e.preventDefault(); return; }
      this.keys.add(e.code); this.once.add(e.code);
      if (this._isGameKey(e)) e.preventDefault();
    };
    window.addEventListener('keydown', down, { passive: false });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'ControlLeft' || e.code === 'ControlRight') { this._setMod(e.altKey || e.ctrlKey); e.preventDefault(); return; }
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => { this.keys.clear(); this._setMod(false); this._releaseAll(); });
    canvas.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e));
    canvas.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.active && this.onLockLost) this.onLockLost();
      document.body.classList.toggle('locked', !!document.pointerLockElement);
    });
  }

  reset() {
    this.pitch0 = this.pitch0 ?? LOOK_PITCH0;
    this.look = { yaw: 0, pitch: this.pitch0 };
    this.wheelAngle = 0; this.hbOn = false; this.hbVis = 0; this.keyVis = 0; this.startEdge = false;
    this.horn = false; this.gas = 0; this.brake = 0;
    this.leverZ = this.cabin.GATE_Z.P;
    this._releaseAll();
    this.keys.clear(); this.once.clear();
  }
  releaseAll() { this._releaseAll(); this.keys.clear(); }
  _releaseAll() { this.grabs.clear(); this.horn = false; this.cursorOn = false; if (this.cursorEl) this.cursorEl.style.display = 'none'; }
  _isGameKey(e) { return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code); }

  lock() {
    if (this.isTouch || !this.canvas.requestPointerLock || document.pointerLockElement) return;
    try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* needs a user gesture */ }
  }
  unlock() { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); }

  _setMod(on) {
    if (on === this.mod) return;
    this.mod = on;
    this.cursorOn = on && !this.isTouch;
    if (on) { this.cursor.x = innerWidth / 2; this.cursor.y = innerHeight * 0.62; }
    else { for (const [id, g] of [...this.grabs]) if (id === 'mouse') this._end(id, g); }
    this._showCursor();
  }
  _showCursor() {
    const el = this.cursorEl; if (!el) return;
    el.style.display = this.cursorOn ? 'block' : 'none';
    if (this.cursorOn) { el.style.left = this.cursor.x + 'px'; el.style.top = this.cursor.y + 'px'; el.firstElementChild.textContent = this.hover ? PART_LABEL[this.hover] : ''; el.classList.toggle('hot', !!this.hover); }
  }

  // ---------- picking ----------
  _ndc(x, y) { return new THREE.Vector2((x / innerWidth) * 2 - 1, -((y / innerHeight) * 2 - 1)); }
  _pick(x, y) {
    this.camera.updateMatrixWorld(true);
    this.cabin.root.updateWorldMatrix(true, true);
    this.ray.setFromCamera(this._ndc(x, y), this.camera);
    if (this.pedals && this.pedals.group.visible) {
      const hp = this.ray.intersectObjects(this.pedals.pickables, false)[0];
      if (hp) return { part: hp.object.userData.part, point: hp.point };
    }
    const h = this.ray.intersectObjects(this.cabin.pickables, false)[0];
    return h ? { part: h.object.userData.part, point: h.point } : null;
  }
  _project(v3) { const p = v3.clone().project(this.camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, z: p.z }; }
  _wheelCenter() { this.cabin.wheel.updateWorldMatrix(true, false); return this._project(this.cabin.wheel.getWorldPosition(new THREE.Vector3())); }
  _wheelAng(x, y) { const c = this._wheelCenter(); return Math.atan2(y - c.y, x - c.x); }
  _leverEnds() {
    const cb = this.cabin, b = cb.leverBase, h = 0.2;
    cb.root.updateWorldMatrix(true, false);
    const at = (z) => this._project(new THREE.Vector3(b.x, b.y + h, b.z + z).applyMatrix4(cb.root.matrixWorld));
    return [at(cb.GATE_Z.P), at(cb.GATE_Z.D)];
  }

  // ---------- grabbing ----------
  _grab(id, hit, x, y) {
    const g = { part: hit.part, x, y, sx: x, sy: y, moved: 0 };
    if (g.part === 'wheel') g.a = this._wheelAng(x, y);
    else if (g.part === 'hub') this.horn = true;
    else if (g.part === 'lever') { const [A, B] = this._leverEnds(); g.A = A; g.B = B; g.slot = GATE.indexOf(this.car ? this.car.sel : 'P'); g.blocked = false; g.t0 = g.slot / 3; }
    else if (g.part === 'key') { this.startEdge = true; g.key = true; }
    else if (g.part === 'deck') { /* opens on release, if it was a tap */ }
    this.grabs.set(id, g);
  }
  // Dragging the lever: the gate is projected to the screen; the finger's travel ALONG that direction moves the lever.
  // One gate step is `STEP` px of finger travel, so the feel does not depend on how far away the gate looks.
  _lever(g, x, y) {
    if (g.blocked) return;
    const STEP = Math.max(34, Math.min(innerWidth, innerHeight) * 0.07);
    let dx = g.B.x - g.A.x, dy = g.B.y - g.A.y; const len = Math.hypot(dx, dy);
    if (len < 8) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }          // seen end-on: fall back to "drag up = towards D"
    const travel = ((x - g.sx) * dx + (y - g.sy) * dy) / STEP;               // in gate steps, positive = towards D
    const t = clamp(g.t0 + travel / 3, 0, 1);
    const slot = Math.round(t * 3), Z = this.cabin.GATE_Z;
    if (slot !== g.slot && this.car) {
      // walk one slot at a time so P->D passes R and N (a refused step stops the lever there)
      const dir = Math.sign(slot - g.slot);
      while (g.slot !== slot) {
        const next = g.slot + dir;
        if (!this.car.select(GATE[next])) { g.blocked = true; break; }
        g.slot = next;
      }
    }
    this.leverZ = Z.P + (Z.D - Z.P) * (g.blocked ? g.slot / 3 : t);
  }
  _drag(id, g, x, y) {
    const mdx = x - g.x, mdy = y - g.y;
    g.moved += Math.hypot(mdx, mdy);
    if (g.part === 'look') { this._lookBy(mdx, mdy, 'touch'); }
    else if (g.part === 'wheel') {
      const a = this._wheelAng(x, y);
      this.wheelAngle = clamp(this.wheelAngle - wrapPi(a - g.a), -WMAX, WMAX);   // the screen angle grows clockwise, a left turn is counter-clockwise
      g.a = a;
    } else if (g.part === 'lever') this._lever(g, x, y);
    g.x = x; g.y = y;
  }
  _end(id, g) {
    if (g.part === 'hub') this.horn = false;
    else if (g.part === 'hbrake') {
      if (g.moved < 10) this.hbOn = !this.hbOn;                  // a tap toggles
      else this.hbOn = (g.y - g.sy) < 0;                         // pulled up = on, pushed down = off
    } else if (g.part === 'key') g.key = false;
    else if (g.part === 'deck' && g.moved < 12 && this.onDeck) this.onDeck();
    this.grabs.delete(id);
  }

  _lookBy(dx, dy, kind) {
    const cam = this.camera;
    const vfov = cam.fov * Math.PI / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
    const k = (kind === 'mouse' ? 0.0023 : 1.35 * hfov / innerWidth) * this.sens;
    this.look.yaw = clamp(this.look.yaw - dx * k, -2.2, 2.2);
    this.look.pitch = clamp(this.look.pitch + dy * k, -0.75, 1.2);   // mouse / finger down = look down
    this.lastLookT = performance.now();
  }

  // ---------- pointer events ----------
  _down(e) {
    if (!this.active || this.uiOpen) return;
    e.preventDefault();
    if (e.pointerType === 'mouse') {
      if (!this.mod) { this.lock(); return; }
      this._cursorFrom(e);
      const hit = this._pick(this.cursor.x, this.cursor.y);
      if (hit) this._grab('mouse', hit, this.cursor.x, this.cursor.y);
      return;
    }
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
    const hit = this._pick(e.clientX, e.clientY);
    if (hit) this._grab(e.pointerId, hit, e.clientX, e.clientY);
    else this.grabs.set(e.pointerId, { part: 'look', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0 });
  }
  _cursorFrom(e) {
    if (document.pointerLockElement) {
      this.cursor.x = clamp(this.cursor.x + (e.movementX || 0), 0, innerWidth);
      this.cursor.y = clamp(this.cursor.y + (e.movementY || 0), 0, innerHeight);
    } else { this.cursor.x = e.clientX; this.cursor.y = e.clientY; }
  }
  _move(e) {
    if (!this.active || this.uiOpen) return;
    if (e.pointerType === 'mouse') {
      if (this.mod) {
        this.cursorOn = true;
        this._cursorFrom(e);
        const g = this.grabs.get('mouse');
        if (g) this._drag('mouse', g, this.cursor.x, this.cursor.y);
        else { const h = this._pick(this.cursor.x, this.cursor.y); this.hover = h ? h.part : null; }
        this._showCursor();
      } else this._lookBy(e.movementX || 0, e.movementY || 0, 'mouse');
      return;
    }
    const g = this.grabs.get(e.pointerId);
    if (g) { e.preventDefault(); this._drag(e.pointerId, g, e.clientX, e.clientY); }
  }
  _up(e) {
    const id = e.pointerType === 'mouse' ? 'mouse' : e.pointerId;
    const g = this.grabs.get(id);
    if (g) this._end(id, g);
  }
  _wheel(e) {
    if (!this.active || !this.mod || this.uiOpen) return;
    e.preventDefault();
    const now = performance.now();
    if (now - this.lastWheelT < 140) return;
    this.lastWheelT = now;
    this.stepGate(e.deltaY > 0 ? 1 : -1);
  }
  stepGate(dir) {
    if (!this.car) return;
    const i = clamp(GATE.indexOf(this.car.sel) + dir, 0, 3);
    this.car.select(GATE[i]);
  }

  // ---------- per frame ----------
  // Returns the pedals / wheel the car sees, plus one-shot requests. `car` is used for speed and the selector.
  poll(dt, car) {
    this.car = car;
    const k = this.keys, sp = Math.abs(car.fwdSpeed);
    const steering = [...this.grabs.values()].some((g) => g.part === 'wheel');
    let gasT = 0, brakeT = 0;
    // keyboard
    const kl = k.has('KeyA') || k.has('ArrowLeft'), kr = k.has('KeyD') || k.has('ArrowRight');
    if (k.has('KeyW') || k.has('ArrowUp')) gasT = 1;
    if (k.has('KeyS') || k.has('ArrowDown')) brakeT = 1;
    // pedals held by fingers
    for (const g of this.grabs.values()) { if (g.part === 'gas') gasT = 1; else if (g.part === 'brake') brakeT = 1; }
    // gamepad
    const gp = (navigator.getGamepads && Array.from(navigator.getGamepads()).find((p) => p && p.connected)) || null;
    let padSteer = null;
    if (gp) {
      const ax = gp.axes[0] || 0, dz = 0.12, sx = Math.abs(ax) < dz ? 0 : (ax - Math.sign(ax) * dz) / (1 - dz);
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      gasT = Math.max(gasT, rt); brakeT = Math.max(brakeT, lt);
      if (Math.abs(sx) > 0.02) padSteer = -sx * WMAX;
      const edge = (i, f) => { const p = gp.buttons[i] && gp.buttons[i].pressed; if (p && !(this._gpPrev && this._gpPrev[i])) f(); };
      edge(0, () => { this.hbOn = !this.hbOn; }); edge(4, () => this.stepGate(-1)); edge(5, () => this.stepGate(1)); edge(9, () => this.once.add('Escape'));
      this.horn = this.horn || !!(gp.buttons[1] && gp.buttons[1].pressed);
      this._gpPrev = gp.buttons.map((b) => b.pressed);
    }
    // steering wheel: a held wheel follows the finger; otherwise keys turn it and it springs back (stronger at speed, like caster)
    if (!steering) {
      const dir = (kl ? 1 : 0) - (kr ? 1 : 0);
      if (padSteer !== null) this.wheelAngle = padSteer;
      else if (dir) this.wheelAngle = clamp(this.wheelAngle + dir * 5 * dt, -WMAX, WMAX);
      else { this.wheelAngle *= Math.exp(-(0.9 + sp * 0.22) * dt); if (Math.abs(this.wheelAngle) < 0.003) this.wheelAngle = 0; }
    }
    // pedals: ease in, a bit faster out
    this.gas += clamp(gasT - this.gas, -8 * dt, 4 * dt);
    this.brake += clamp(brakeT - this.brake, -10 * dt, 6 * dt);
    // lever: follows a drag, otherwise settles into the gate position of the selected gear
    const leverDragged = [...this.grabs.values()].some((g) => g.part === 'lever' && !g.blocked);
    if (!leverDragged) { const tz = this.cabin.GATE_Z[car.sel]; this.leverZ += (tz - this.leverZ) * Math.min(1, dt * 16); }
    this.hbVis += ((this.hbOn ? 1 : 0) - this.hbVis) * Math.min(1, dt * 10);
    const keyHeld = [...this.grabs.values()].some((g) => g.key) || car.starting > 0;
    this.keyVis += ((keyHeld ? 1 : 0) - this.keyVis) * Math.min(1, dt * 14);
    // look returns to the road when the player lets go while driving (never while a part is being worked)
    if (!this.isTouch ? false : this.grabs.size === 0 && sp > 2 && performance.now() - this.lastLookT > 2200) {
      const r = Math.exp(-1.6 * dt);
      this.look.yaw *= r; this.look.pitch = this.pitch0 + (this.look.pitch - this.pitch0) * r;
    }
    if (this.cursorOn) this._showCursor();

    const o = this.once;
    const out = {
      steer: this.wheelAngle / WMAX, throttle: this.gas, brake: this.brake, handbrake: this.hbOn ? 1 : 0,
      start: this.startEdge, horn: this.horn,
      pause: o.has('Escape') || o.has('KeyP'), reset: o.has('KeyT'), mute: o.has('KeyM'), nextTrack: o.has('KeyN'),
    };
    this.startEdge = false;
    return out;
  }
  endFrame() { this.once.clear(); }
}
