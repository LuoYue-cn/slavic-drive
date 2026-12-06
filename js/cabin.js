import * as THREE from 'three';
import { GeoBuilder } from './geo.js';

// First-person cockpit of a tired Soviet saloon, built in the car's BODY frame so it can be pitched/rolled with the
// car and looked around in. Axes: +x = car's left, +y up, +z forward. The driver's eye is at EYE (left seat).
//
// Everything the player can touch is a mesh tagged with userData.part so a ray can find it:
//   wheel (rim, drag to steer) · hub (press = horn) · lever (drag in the gate: P R N D) · hbrake (pull)
//   key (ignition) · gas / brake (pedals, hold) · (decorative: everything else)
export const EYE = new THREE.Vector3(0.33, 0.6, 0.0);
export const GATE = ['P', 'R', 'N', 'D'];

export function buildCabin() {
  const root = new THREE.Group();
  // Unlit, vertex-baked shading: interior faces point away from the sky light, so Lambert would render them black.
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const mk = (g, part) => { const m = new THREE.Mesh(g.build(), mat); m.frustumCulled = false; if (part) m.userData.part = part; return m; };

  const dark = [0.12, 0.12, 0.11], vinyl = [0.3, 0.25, 0.19], beige = [0.5, 0.45, 0.35], cloth = [0.42, 0.33, 0.22], metal = [0.58, 0.58, 0.55];
  const D = EYE.x; // driver's x: the wheel and cluster sit in front of the eye

  // ---------- shell: dash, pillars, roof, doors, seats, floor ----------
  const s = new GeoBuilder();
  s.box(0, 0.30, 0.78, 1.55, 0.17, 0.5, vinyl, { top: [1, 0.85] });                 // dash top
  s.box(0, 0.12, 0.60, 1.5, 0.3, 0.12, [0.14, 0.12, 0.1]);                          // dash face
  s.box(D, 0.40, 0.66, 0.5, 0.2, 0.02, [0.07, 0.07, 0.07]);                         // cluster backing panel
  s.box(D, 0.51, 0.62, 0.5, 0.03, 0.1, [0.1, 0.1, 0.1]);                            // cluster hood
  s.box(-0.35, 0.08, 0.56, 0.62, 0.22, 0.05, [0.22, 0.19, 0.14]);                   // glove box
  s.box(0.0, 0.12, 0.54, 0.26, 0.28, 0.08, [0.2, 0.2, 0.2]);                        // centre stack
  s.box(0.0, 0.18, 0.5, 0.2, 0.06, 0.02, [0.55, 0.5, 0.35]);                        // radio dial
  s.box(-0.93, 0.62, 0.8, 0.045, 0.66, 0.05, vinyl, { rx: -0.34 });                 // A pillars
  s.box(0.93, 0.62, 0.8, 0.045, 0.66, 0.05, vinyl, { rx: -0.34 });
  s.box(0, 0.96, 0.55, 1.9, 0.05, 0.1, vinyl);                                      // header
  s.box(0, 1.0, -0.15, 1.7, 0.04, 1.6, beige);                                      // roof lining
  s.box(D - 0.03, 0.93, 0.45, 0.4, 0.015, 0.2, [0.3, 0.27, 0.2]);                   // sun visor
  s.box(0, 0.85, 0.55, 0.2, 0.065, 0.02, [0.08, 0.08, 0.08]);                       // rear-view mirror
  s.box(0, 0.85, 0.54, 0.18, 0.045, 0.01, [0.45, 0.5, 0.52]);
  s.box(0, 0.89, 0.55, 0.02, 0.06, 0.02, dark);
  for (const sx of [1, -1]) {                                                       // door cards, sills, handles
    s.box(sx * 0.95, 0.34, -0.1, 0.08, 0.46, 1.2, [0.2, 0.17, 0.13]);
    s.box(sx * 0.93, 0.56, -0.1, 0.06, 0.05, 1.1, vinyl);
  }
  s.box(0.88, 0.16, -0.05, 0.12, 0.05, 0.4, metal);
  s.box(0.93, 0.77, -0.65, 0.06, 0.55, 0.08, vinyl);                                // B pillar
  s.box(-0.35, 0.07, -1.0, 0.7, 0.5, 0.15, cloth);                                  // rear seat backs
  s.box(0.35, 0.07, -1.0, 0.7, 0.5, 0.15, cloth);
  s.box(0, -0.16, 0.2, 0.28, 0.2, 0.9, [0.14, 0.12, 0.1]);                          // transmission tunnel
  s.box(0, -0.26, 0, 1.8, 0.05, 2.6, [0.1, 0.09, 0.08]);                            // floor
  s.box(D, -0.18, 0.45, 0.5, 0.08, 0.25, [0.1, 0.1, 0.09]);                         // pedal bracket
  // seat: driver's seat back right behind the eye so a 120 deg head turn has something to look at
  s.box(D, 0.18, -0.5, 0.5, 0.4, 0.1, cloth);
  s.box(D, 0.44, -0.5, 0.26, 0.16, 0.08, cloth);                                    // headrest
  s.box(D, -0.1, -0.2, 0.5, 0.1, 0.55, cloth);                                       // seat cushion
  root.add(mk(s));

  // ---------- steering wheel: rim (drag), hub (horn) ----------
  const wheel = new THREE.Group();
  const R = 0.2, seg = 18;
  const rim = new GeoBuilder();
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    rim.beam(Math.cos(a0) * R, Math.sin(a0) * R, 0, Math.cos(a1) * R, Math.sin(a1) * R, 0, 0.04, [0.2, 0.19, 0.17], 0.04);
  }
  for (const [ex, ey] of [[0, -R], [R * 0.95, R * 0.1], [-R * 0.95, R * 0.1]]) rim.beam(0, 0, 0, ex, ey, 0, 0.032, [0.14, 0.13, 0.12], 0.022);
  const rimMesh = mk(rim, 'wheel');
  // invisible disc so the whole wheel (not just the thin rim) is easy to grab with a finger
  const grab = new THREE.Mesh(new THREE.CircleGeometry(R * 1.08, 20), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  grab.userData.part = 'wheel';
  const hubG = new GeoBuilder();
  hubG.box(0, 0, 0.0, 0.11, 0.08, 0.04, [0.08, 0.08, 0.08]);
  hubG.box(0, 0, 0.025, 0.05, 0.04, 0.03, [0.62, 0.55, 0.2]);                       // horn pad with a worn badge
  const hub = mk(hubG, 'hub'); hub.position.z = 0.002;
  const hubGrab = new THREE.Mesh(new THREE.CircleGeometry(0.085, 12), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  hubGrab.userData.part = 'hub'; hubGrab.position.z = 0.03;
  wheel.add(grab, rimMesh, hub, hubGrab);
  const WHEEL_POS = new THREE.Vector3(D, 0.2, 0.38);
  wheel.position.copy(WHEEL_POS);
  wheel.rotation.x = -0.95 + Math.PI; // column rake: wheel face tilted up toward the driver
  wheel.rotation.y = Math.PI;         // face the driver (+z is forward, the driver looks along +z, so the face points back at -z)
  const wheelPivot = new THREE.Group(); wheelPivot.position.copy(WHEEL_POS);
  // The wheel rotates about its own axis (its local z). Spin lives on a child so rake stays fixed.
  const spin = new THREE.Group();
  wheelPivot.add(spin);
  wheel.position.set(0, 0, 0);
  const tilt = new THREE.Group(); tilt.rotation.x = 0.0;
  spin.add(wheel);
  root.add(wheelPivot);
  // orientation of the wheel plane normal (pointing at the driver) in the body frame, used by the controller for drag maths
  wheelPivot.rotation.x = 0.55;    // rake: face tilted up toward the driver
  wheel.rotation.set(0, Math.PI, 0);

  // ---------- gear lever in a P-R-N-D gate on the tunnel, with a lit indicator strip ----------
  const leverBase = new THREE.Vector3(0.02, 0.15, 0.42);
  const lever = new THREE.Group(); lever.position.copy(leverBase);
  const stem = new GeoBuilder();
  stem.box(0, 0.09, 0, 0.026, 0.18, 0.026, metal);
  stem.box(0, 0.2, 0, 0.065, 0.065, 0.065, [0.1, 0.1, 0.1]);
  stem.box(0, 0.255, 0, 0.04, 0.02, 0.04, [0.7, 0.2, 0.1]);
  lever.add(mk(stem, 'lever'));
  const leverGrab = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  leverGrab.position.y = 0.2; leverGrab.userData.part = 'lever'; lever.add(leverGrab);
  const gate = new GeoBuilder();
  gate.box(0, 0.0, 0, 0.13, 0.015, 0.34, [0.07, 0.07, 0.07]);                       // gate plate
  gate.box(0, 0.004, 0, 0.035, 0.015, 0.3, [0.02, 0.02, 0.02]);                      // slot
  const gateMesh = mk(gate); gateMesh.position.set(leverBase.x, leverBase.y - 0.065, leverBase.z); root.add(gateMesh, lever);
  // gate positions along z: P (rear) ... D (front)
  const GATE_Z = { P: -0.12, R: -0.04, N: 0.04, D: 0.12 }; // offsets from the lever base
  const prnd = document.createElement('canvas'); prnd.width = 128; prnd.height = 48;
  const prndTex = new THREE.CanvasTexture(prnd); prndTex.magFilter = THREE.NearestFilter; prndTex.colorSpace = THREE.NoColorSpace;
  const prndMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.075), new THREE.MeshBasicMaterial({ map: prndTex, transparent: true }));
  prndMesh.position.set(leverBase.x, leverBase.y + 0.11, leverBase.z + 0.2); prndMesh.rotation.y = Math.PI; prndMesh.rotation.x = -0.35;
  root.add(prndMesh);
  const drawPrnd = (sel) => {
    const g = prnd.getContext('2d'); g.fillStyle = '#0c0b09'; g.fillRect(0, 0, 128, 48);
    g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    GATE.forEach((l, i) => { g.fillStyle = l === sel ? (l === 'P' ? '#e0442a' : '#f0c24a') : '#4a4636'; g.fillText(l, 16 + i * 32, 25); });
    prndTex.needsUpdate = true;
  };
  drawPrnd('P');

  // ---------- handbrake lever (between the seats), ignition key ----------
  const hbG = new GeoBuilder();
  hbG.box(0, 0.08, 0, 0.028, 0.16, 0.028, metal);
  hbG.box(0, 0.17, 0, 0.045, 0.035, 0.1, dark);
  const hbrake = mk(hbG, 'hbrake'); hbrake.position.set(-0.13, 0.27, 0.4);
  // the tap target is separate from the visible lever and does not swing with it, so it stays put wherever the lever is
  const hbGrab = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  hbGrab.position.copy(hbrake.position); hbGrab.position.y += 0.09; hbGrab.userData.part = 'hbrake'; root.add(hbGrab);
  root.add(hbrake);
  const keyG = new GeoBuilder();
  keyG.box(0, 0, 0.012, 0.05, 0.05, 0.024, [0.15, 0.15, 0.14]);                      // lock barrel
  const keyBlade = new GeoBuilder();
  keyBlade.box(0, 0.025, 0, 0.012, 0.05, 0.006, [0.72, 0.72, 0.7]);
  keyBlade.box(0, 0.06, 0, 0.035, 0.03, 0.01, [0.8, 0.2, 0.1]);
  const keyPivot = new THREE.Group(); keyPivot.position.set(D + 0.4, 0.3, 0.5);   // on the dash beside the cluster, outside the wheel's grab area
  keyPivot.add(mk(keyG, 'key'));
  const bladeM = mk(keyBlade, 'key'); bladeM.position.z = 0.024; keyPivot.add(bladeM);
  const keyGrab = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })); keyGrab.userData.part = 'key'; keyPivot.add(keyGrab);
  root.add(keyPivot);

  // ---------- gauges: big speedometer (all the speed info the player gets) + tacho + lamps ----------
  const mkDial = (x, y, size, draw) => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c); t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    m.position.set(x, y, 0.629); m.rotation.y = Math.PI; m.renderOrder = 3; return m;
  };
  const dial = (max, step, label, major) => (g) => {
    g.fillStyle = '#16140f'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
    g.strokeStyle = '#b9ae86'; g.fillStyle = '#d8cfa8'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= max; v += step / 2) {
      const a = Math.PI * 0.75 + (v / max) * Math.PI * 1.5, big = v % step === 0;
      g.lineWidth = big ? 3 : 1.5; g.beginPath(); g.moveTo(64 + Math.cos(a) * (big ? 48 : 54), 64 + Math.sin(a) * (big ? 48 : 54)); g.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60); g.stroke();
      if (big && (!major || v % major === 0)) { g.font = `bold ${big && max > 100 ? 15 : 17}px monospace`; g.fillText(String(label ? Math.round(v / label) : v), 64 + Math.cos(a) * 36, 64 + Math.sin(a) * 36); }
    }
    g.font = 'bold 11px monospace'; g.fillStyle = '#8d856f'; g.fillText(max > 1000 ? 'x1000 r/min' : 'км/ч', 64, 98);
  };
  // dials are in the driver's line of sight, so make them large
  const speedDial = mkDial(D + 0.07, 0.40, 0.21, dial(180, 20, 0, 40));
  const rpmDial = mkDial(D - 0.12, 0.40, 0.13, dial(7000, 1000, 1000));
  root.add(speedDial, rpmDial);
  const mkNeedle = (x, y, len) => {
    const n = new GeoBuilder(); n.box(0, len / 2, 0, 0.007, len, 0.004, [0.95, 0.4, 0.1]);
    n.box(0, 0, 0, 0.02, 0.02, 0.006, [0.15, 0.15, 0.14]);
    const m = mk(n); m.position.set(x, y, 0.626); m.rotation.y = Math.PI; return m;
  };
  const speedN = mkNeedle(D + 0.07, 0.40, 0.085), rpmN = mkNeedle(D - 0.12, 0.40, 0.052);
  root.add(speedN, rpmN);
  const lamp = (x, c) => { const g = new GeoBuilder(); g.box(0, 0, 0, 0.026, 0.018, 0.005, c); const m = mk(g); m.position.set(x, 0.325, 0.626); return m; };
  const oilLamp = lamp(D + 0.18, [0.95, 0.12, 0.05]), battLamp = lamp(D - 0.18, [0.95, 0.12, 0.05]);
  root.add(oilLamp, battLamp);

  // ---------- hands: both ride on the wheel (so they turn with it), at 10 and 2 o'clock ----------
  const skin = [0.55, 0.38, 0.3], sleeve = [0.12, 0.13, 0.15];
  const handG = () => {
    const h = new GeoBuilder();
    h.box(0, 0, 0.0, 0.06, 0.04, 0.055, skin);
    h.box(0, -0.03, 0.0, 0.058, 0.025, 0.05, skin);
    h.box(0, 0.0, 0.07, 0.05, 0.04, 0.05, sleeve);
    return mk(h);
  };
  const handR = handG(), handL = handG();
  for (const [h, ang] of [[handR, Math.PI * 0.28], [handL, Math.PI * 0.72]]) { h.position.set(Math.cos(ang) * R, Math.sin(ang) * R, -0.01); wheel.add(h); }

  // ---------- pedals: an overlay glued to the bottom-right of the screen, so it is reachable whichever way you look ----------
  // Authored in units where 1 = half the view height; main.js scales and places the group in camera space every frame.
  const pmat = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true });
  const pedal = (w, h, col, part) => {
    const g = new GeoBuilder();
    g.box(0, 0, 0, w, h, 0.07, col, { top: [0.96, 1] });
    g.box(0, 0, 0.04, w * 0.9, h * 0.94, 0.01, [col[0] * 1.25, col[1] * 1.25, col[2] * 1.25]);
    for (let i = 0; i < 6; i++) g.box(0, -h * 0.38 + i * h * 0.15, 0.05, w * 0.8, h * 0.035, 0.012, [0.05, 0.05, 0.05]);   // grip ribs
    const m = new THREE.Mesh(g.build(), pmat); m.renderOrder = 20; m.frustumCulled = false;
    const grab = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.1, h * 1.1), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
    grab.userData.part = part; grab.position.z = 0.06;
    const p = new THREE.Group(); p.add(m, grab); p.userData.grab = grab;
    return p;
  };
  const gasP = pedal(0.52, 0.84, [0.22, 0.2, 0.17], 'gas');
  const brakeP = pedal(0.6, 0.62, [0.28, 0.26, 0.22], 'brake');
  const pedalGroup = new THREE.Group(); pedalGroup.add(gasP, brakeP); pedalGroup.renderOrder = 20;
  const pedalPickables = [gasP.userData.grab, brakeP.userData.grab];

  // collect everything a ray should test
  const pickables = [];
  root.traverse((o) => { if (o.userData.part) pickables.push(o); });

  const api = {
    root, wheelPivot, wheel, spin, lever, leverBase, GATE_Z, hbrake, keyPivot, gasP, brakeP, handR, handL, pickables, WHEEL_POS,
    pedals: { group: pedalGroup, pickables: pedalPickables, gas: gasP, brake: brakeP },
    setBrightness(k) { mat.color.setRGB(k, k, k); },
    // st: { steer (rad of road wheel), speedKmh, rpm, sel, leverZ, hbrake (0..1), key (0..1), gas, brake, health, engOn, hand: {x,y,z}|null }
    update(st) {
      // steering wheel: 1 road-wheel rad = ~5.2 wheel rad (about +-150 deg at full lock), clamped to 1.4 turns lock-to-lock
      spin.rotation.z = -st.wheelAngle;   // wheelAngle: counter-clockwise (left turn) positive, as the driver sees it
      const a1 = Math.PI * 0.75 + (Math.min(st.speedKmh, 180) / 180) * Math.PI * 1.5;
      const a2 = Math.PI * 0.75 + (Math.min(st.rpm, 7000) / 7000) * Math.PI * 1.5;
      speedN.rotation.z = a1 + Math.PI / 2 + Math.PI;   // (viewed from behind the dial: the plane is rotated by PI about y)
      rpmN.rotation.z = a2 + Math.PI / 2 + Math.PI;
      speedN.rotation.z = -(a1 + Math.PI / 2);
      rpmN.rotation.z = -(a2 + Math.PI / 2);
      lever.position.z = leverBase.z + st.leverZ;   // leverZ: offset along the gate, P (rear) .. D (front), as in GATE_Z
      lever.rotation.x = 0;
      hbrake.rotation.x = -st.hbrake * 0.5;
      keyPivot.rotation.z = -st.key * 1.1;
      for (const [p, v] of [[gasP, st.gas], [brakeP, st.brake]]) { p.rotation.x = -0.55 + v * 0.45; p.userData.press = v; }
      if (st.sel !== api._sel) { api._sel = st.sel; drawPrnd(st.sel); }
      oilLamp.visible = st.rpm < 500 || st.health < 30;
      battLamp.visible = !st.engOn;
    },
  };
  return api;
}
