import * as THREE from 'three';

// Head-up display projected on the windshield: speed, rpm, gear, trip distance and a road map.
// It is a translucent canvas texture on a plane inside the car, in front of the driver's eyes at the base of the glass,
// drawn with additive blending so it reads like light reflected on the glass.
//
// The map draws the road ahead (and a short trail behind) in the car's own frame, rotating with the heading, so
// "up" on the map is always where the car points. The centre line comes straight from the world's road data.
const W = 512, H = 256;
const HUD_GREEN = '#9bf0b0', HUD_DIM = 'rgba(155,240,176,0.45)', HUD_WARN = '#ffb347', HUD_RED = '#ff6a5a';

export function buildHud3d() {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, opacity: 0.92 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.37), mat);
  mesh.renderOrder = 6; mesh.frustumCulled = false;

  const state = { last: '' };
  const f = (n, d = 0) => n.toFixed(d);

  function drawMap(world, car, x0, y0, w, h) {
    g.save();
    g.beginPath(); g.rect(x0, y0, w, h); g.clip();
    g.fillStyle = 'rgba(0,0,0,0.0)';
    const cx = x0 + w / 2, cy = y0 + h * 0.74;           // the car sits low in the map, so there is more road ahead than behind
    const scale = h / 190;                                // px per metre: ~190 m from the car to the top
    const cs = Math.cos(car.psi), sn = Math.sin(car.psi);
    // world -> map: rotate so the car's forward is up. forward f = (sin psi, cos psi), right r = (cos psi, -sin psi) negated for left
    const toMap = (wx, wz) => {
      const dx = wx - car.x, dz = wz - car.z;
      const fwd = dx * sn + dz * cs, left = dx * cs - dz * sn;
      return [cx - left * scale, cy - fwd * scale];
    };
    // road ribbon
    const s0 = Math.max(0, car.s - 40), s1 = car.s + 210;
    g.lineJoin = 'round'; g.lineCap = 'round';
    const pts = [];
    for (let s = s0; s <= s1; s += 6) { const c = world.centerAt(s); pts.push(toMap(c.x, c.z)); }
    g.strokeStyle = 'rgba(155,240,176,0.30)'; g.lineWidth = Math.max(5, world.hw * 2 * scale);
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    g.strokeStyle = HUD_GREEN; g.lineWidth = 2.4; g.setLineDash([7, 6]);
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
    // checkpoints and the finish line
    const marks = [...world.cps.map((s) => [s, HUD_WARN]), ...(isFinite(world.finishS) ? [[world.finishS, '#ffffff']] : [])];
    for (const [s, col] of marks) {
      if (s < s0 || s > s1) continue;
      const c = world.centerAt(s), [mx, my] = toMap(c.x, c.z);
      g.fillStyle = col; g.fillRect(mx - 6, my - 2, 12, 4);
    }
    // traffic: oncoming and same-direction cars as dots
    for (const b of world.bodies) {
      if (b.mode !== 'lane' && b.kind !== 'cow') continue;
      const [mx, my] = toMap(b.x, b.z);
      if (mx < x0 || mx > x0 + w || my < y0 || my > y0 + h) continue;
      g.fillStyle = b.kind === 'cow' ? HUD_WARN : (b.dir < 0 ? HUD_RED : HUD_DIM);
      g.fillRect(mx - 2, my - 2, 4, 4);
    }
    // the car
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx - 5, cy + 5); g.lineTo(cx + 5, cy + 5); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = HUD_DIM; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
    
  }

  function draw(st) {
    const { speedKmh, rpm, sel, engOn, trip, level, progress, world, car, timeLeft } = st;
    g.clearRect(0, 0, W, H);
    // --- big speed ---
    g.textBaseline = 'alphabetic';
    g.fillStyle = HUD_GREEN; g.textAlign = 'right'; g.font = 'bold 104px monospace';
    g.fillText(String(Math.round(speedKmh)).padStart(3, ' '), 196, 112);
    g.font = 'bold 20px monospace'; g.fillStyle = HUD_DIM; g.textAlign = 'left'; g.fillText('km/h', 202, 112);
    // --- rpm bar ---
    const frac = Math.min(1, rpm / 6500);
    g.strokeStyle = HUD_DIM; g.lineWidth = 1; g.strokeRect(10.5, 126.5, 190, 12);
    g.fillStyle = frac > 0.88 ? HUD_RED : frac > 0.72 ? HUD_WARN : HUD_GREEN; g.fillRect(12, 128, 187 * frac, 9);
    g.fillStyle = HUD_DIM; g.font = 'bold 14px monospace'; g.textAlign = 'left'; g.fillText(`${Math.round(rpm / 10) * 10} rpm`, 10, 156);
    // --- gear selector ---
    const letters = ['P', 'R', 'N', 'D'];
    g.font = 'bold 36px monospace'; g.textAlign = 'center';
    letters.forEach((l, i) => { g.fillStyle = l === sel ? (l === 'P' ? HUD_RED : HUD_GREEN) : 'rgba(155,240,176,0.28)'; g.fillText(l, 112 + i * 30, 194); });
    g.fillStyle = engOn ? HUD_DIM : HUD_RED; g.font = 'bold 13px monospace'; g.textAlign = 'left'; g.fillText(engOn ? 'ENG ON' : 'ENG OFF', 10, 190);
    // --- trip / level info ---
    g.fillStyle = HUD_GREEN; g.font = 'bold 30px monospace'; g.fillText(`${f(trip / 1000, 2)} km`, 10, 226);
    g.fillStyle = HUD_DIM; g.font = 'bold 14px monospace';
    if (level) {
      g.fillText(`/ ${f(level.length / 1000, 1)} km  ·  ${Math.round(progress * 100)}%`, 10, 242);
      const m = Math.max(0, Math.floor(timeLeft / 60)), s = Math.max(0, Math.floor(timeLeft % 60));
      g.fillStyle = timeLeft < 20 ? HUD_RED : HUD_GREEN; g.font = 'bold 28px monospace'; g.textAlign = 'right'; g.fillText(`${m}:${String(s).padStart(2, '0')}`, 214, 226);
    } else { g.fillText('FREE DRIVE', 10, 242); }
    // --- map ---
    drawMap(world, car, 224, 10, 278, 236);
    tex.needsUpdate = true;
  }

  return {
    mesh,
    // Redrawn at ~15 Hz; the canvas is small so this is cheap.
    update(st, now) {
      if (now - (state.t || 0) < 66) return;
      state.t = now; draw(st);
    },
    setBrightness(k) { mat.opacity = 0.92 * k; },
  };
}
