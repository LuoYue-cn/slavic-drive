import * as THREE from 'three';
import { clamp, lerp, noise1, smooth } from './util.js';
import { LEVELS, FREE, WEATHERS, TODS, THEMES, atmosphere } from './levels.js';
import { Renderer } from './render.js';
import { World } from './world.js';
import { Car } from './car.js';
import { buildCabin, EYE } from './cabin.js';
import { Audio, TRACKS } from './audio.js';
import { Input, LOOK_PITCH0, WMAX } from './input.js';
import { DeckUI } from './deck.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'slavdrive.settings.v1', BEST_KEY = 'slavdrive.best.v1';
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('is-touch', isTouch);

// ---------------- settings / persistence ----------------
const SETTINGS_VER = 2; // bump when a default changes in a way that must override what users already have saved
const defaults = { ver: SETTINGS_VER, quality: isTouch ? 1 : 2, grain: 1, music: 0.55, sfx: 0.9, voice: 0.5, voiceOn: true, musicOn: true, view: 0, shake: 1, sens: 1 };
const saved = safeJSON(localStorage.getItem(SETTINGS_KEY)) || {};
const settings = Object.assign({}, defaults, saved);
// migrate settings saved by older versions (judged by the SAVED version, not the merged one): v2 lowered the
// default voice level, so reset just that one; everything else the player chose is kept
if ((saved.ver || 1) < SETTINGS_VER) { settings.voice = defaults.voice; settings.ver = SETTINGS_VER; }
delete settings.blow;
const bests = safeJSON(localStorage.getItem(BEST_KEY)) || {};
function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* private mode */ } };
const saveBests = () => { try { localStorage.setItem(BEST_KEY, JSON.stringify(bests)); } catch (e) { /* private mode */ } };

// ---------------- core objects ----------------
const renderer = new Renderer($('game'));
const audio = new Audio();
const cabin = buildCabin();
const QUALITY = [168, 216, 270, 360];

// rig: body-attached (full pitch/roll). The cockpit lives in the rig; the head is a child of the rig at the driver's eye,
// so the cabin pitches and rolls with the car while the head (camera) is partly stabilised and can turn freely.
const rig = new THREE.Group();
const head = new THREE.Group();       // head position + stabilisation + look yaw/pitch
const camHolder = new THREE.Group();
rig.add(head, cabin.root);
head.add(camHolder);
camHolder.add(renderer.camera);
renderer.camera.rotation.set(0, Math.PI, 0);   // the camera looks down its own -z; the body frame looks down +z
cabin.pedals.group.visible = true;
renderer.camera.add(cabin.pedals.group);        // pedals are glued to the screen
const input = new Input($('game'), cabin, cabin.pedals, renderer.camera);
// The CD deck pop-up. The game keeps running behind it (you can drive and listen), but the cockpit ignores the pointer.
const deckUI = new DeckUI(audio, () => { input.uiOpen = false; });
input.onDeck = () => { if (!G.running || G.paused) return; input.releaseAll(); input.uiOpen = true; input.unlock(); deckUI.open(); };
renderer.scene.add(rig);
renderer.head.position.set(0, 0.4, 1.6); rig.add(renderer.head); rig.add(renderer.head.target);
renderer.head.target.position.set(0, -0.2, 24);

// ---------------- game state ----------------
const G = {
  scr: 'loading', mode: 'free', level: null, world: null, car: null, running: false, paused: false,
  t: 0, elapsed: 0, timeLeft: 0, timerOn: false, dist: 0, topSpeed: 0, cpIdx: 0, finished: false, result: null,
  autoStart: true, startWait: 0, bannerT: 0, hudT: 0, view: settings.view, rev: false, revHold: 0, offT: 0, stuckT: 0, respawnT: 0,
  head: { y: 0, vy: 0, x: 0, vx: 0, z: 0, vz: 0, r: 0, vr: 0, p: 0, vp: 0 },
  shake: 0, hit: 0, lastFreeSeed: 0, fps: 60, wasEng: false, nearMissIds: new WeakSet(), prevJoint: [0, 0, 0, 0],
  voice: { accelT: 0, offT: 0, speedT: 0, idleT: 9, waterT: 0 }, rain: false, shiftX: 0, shiftZ: 0,
};

// ---------------- UI plumbing ----------------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id);
  G.scr = id;
  document.body.classList.toggle('ingame', id === 'none');
}
function hideAll() { show('none'); }
function banner(text, sub = '', ms = 2200) {
  const b = $('h-banner'); b.innerHTML = `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`;
  b.classList.add('on'); G.bannerT = ms / 1000;
}
const fmtT = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60), r = Math.floor(s % 60); return `${m}:${String(r).padStart(2, '0')}`; };
const fmtKm = (m) => (m / 1000).toFixed(2);

// ---------------- loading: the asset pack is downloaded up front ----------------
async function fetchWithProgress(url, onP) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !total) { const b = await r.arrayBuffer(); onP(b.byteLength, b.byteLength); return b; }
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onP(got, total); }
  const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

async function boot() {
  show('scr-loading');
  const bar = $('lbar'), txt = $('ltext');
  const parts = { voice: [0, 2000000], music: [0, 3200000] };
  const upd = () => {
    const got = parts.voice[0] + parts.music[0], tot = parts.voice[1] + parts.music[1];
    bar.style.width = Math.min(100, (got / tot) * 100) + '%';
    txt.textContent = `下载资源包… ${(got / 1048576).toFixed(1)} / ${(tot / 1048576).toFixed(1)} MB`;
  };
  try {
    const idx = await fetch('assets/voice.json').then((r) => r.json());
    const pack = await fetchWithProgress('assets/voice.pack', (g, t) => { parts.voice = [g, t]; upd(); });
    audio.voiceIndex = idx; audio.voicePack = pack;
    // first track is pulled into the HTTP cache so the music starts instantly
    await fetchWithProgress(TRACKS[0].file, (g, t) => { parts.music = [g, t]; upd(); }).catch(() => { parts.music = [1, 1]; });
    parts.music[0] = parts.music[1]; upd();
    txt.textContent = '资源包就绪。点击开始（浏览器需要一次点击才允许发声）。';
    $('lstart').disabled = false;
  } catch (e) {
    txt.textContent = '资源包下载失败：' + e.message + '（语音/音乐将缺失，仍可游玩）';
    $('lstart').disabled = false;
  }
  bar.style.width = '100%';
}

$('lstart').addEventListener('click', async () => {
  $('lstart').disabled = true;
  $('ltext').textContent = '解码配音…';
  try {
    await audio.init();
    if (audio.voiceIndex) await audio.decodeVoices((p) => { $('lbar').style.width = (p * 100) + '%'; });
  } catch (e) { console.warn('audio init', e); }
  applyAudioSettings();
  audio.onTrack = (t) => { const el = $('h-track'); if (el) el.textContent = '♪ ' + t.title + ' · ' + t.lic; };
  if (settings.musicOn) audio.startMusic(Math.floor(Math.random() * TRACKS.length));
  show('scr-main');
  buildMenus();
});

function applyAudioSettings() {
  audio.vol.music = settings.music; audio.vol.sfx = settings.sfx; audio.vol.voice = settings.voice;
  audio.muted.voice = !settings.voiceOn;
  audio.muted.music = !settings.musicOn;
  renderer.setQuality(QUALITY[settings.quality]);
  renderer.grainScale = settings.grain;
}

// ---------------- menus ----------------
function buildMenus() {
  const grid = $('level-grid'); grid.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = bests[lv.id];
    const el = document.createElement('button');
    el.className = 'card';
    el.innerHTML = `<span class="num">${String(i + 1).padStart(2, '0')}</span><b>${lv.name}</b><i>${lv.ru}</i><p>${lv.desc}</p>` +
      `<small>${(lv.length / 1000).toFixed(1)} km · ${fmtT(lv.time)} · ${weatherName(lv.weather)}/${todName(lv.tod)}${b ? ` · 最佳 ${fmtT(b.time)} ${'★'.repeat(b.stars)}` : ''}</small>`;
    el.addEventListener('click', () => { audio.uiClick(); startGame(lv, 'level'); });
    grid.appendChild(el);
  });
  const fill = (id, arr, val) => { const s = $(id); s.innerHTML = ''; for (const [k, n] of arr) { const o = document.createElement('option'); o.value = k; o.textContent = n; s.appendChild(o); } s.value = val; };
  fill('f-weather', WEATHERS, 'clear'); fill('f-tod', TODS, 'day'); fill('f-theme', THEMES, 'village');
  syncSettingsUI();
}
const weatherName = (k) => (WEATHERS.find((w) => w[0] === k) || [0, k])[1];
const todName = (k) => (TODS.find((w) => w[0] === k) || [0, k])[1];

function syncSettingsUI() {
  $('s-quality').value = settings.quality;
  $('s-grain').value = settings.grain;
  $('s-music').value = settings.music; $('s-sfx').value = settings.sfx; $('s-voice').value = settings.voice;
  $('s-voiceon').checked = settings.voiceOn; $('s-musicon').checked = settings.musicOn;
  $('s-shake').value = settings.shake; $('s-sens').value = settings.sens;
}
function bindSettings() {
  const on = (id, fn, ev = 'input') => $(id).addEventListener(ev, () => { fn($(id)); saveSettings(); applyAudioSettings(); });
  on('s-quality', (e) => { settings.quality = +e.value; });
  on('s-grain', (e) => { settings.grain = +e.value; });
  on('s-music', (e) => { settings.music = +e.value; });
  on('s-sfx', (e) => { settings.sfx = +e.value; });
  on('s-voice', (e) => { settings.voice = +e.value; });
  $('s-voice').addEventListener('change', () => audio.say('accel', true)); // preview the new level
  on('s-shake', (e) => { settings.shake = +e.value; });
  on('s-voiceon', (e) => { settings.voiceOn = e.checked; }, 'change');
  on('s-musicon', (e) => { settings.musicOn = e.checked; if (e.checked) audio.resumeMusic(); else audio.pauseMusic(); }, 'change');
  on('s-sens', (e) => { settings.sens = +e.value; input.sens = settings.sens; });
}
bindSettings();

let settingsBack = 'scr-main';
function openSettings(from) { settingsBack = from; syncSettingsUI(); show('scr-settings'); }
// fullscreen + landscape lock (phones only honour the lock while fullscreen)
async function goFullscreen() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement) await (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape').catch(() => {});
  } catch (err) { banner('当前浏览器不支持全屏', 'iPhone 请用 Safari「添加到主屏幕」后打开', 2600); }
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-act="fullscreen"]')) { audio.uiClick(); goFullscreen(); } });
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-go]');
  if (!t) return;
  audio.uiClick();
  const go = t.dataset.go;
  if (go === 'back-settings') show(settingsBack);
  else if (go === 'settings') openSettings(G.scr);
  else if (go === 'resume') resume();
  else if (go === 'restart') startGame(G.level, G.mode, G.world ? G.world.seed : undefined);
  else if (go === 'menu') { endGame(); show('scr-main'); }
  else if (go === 'next') { const i = LEVELS.findIndex((l) => l.id === G.level.id); startGame(LEVELS[(i + 1) % LEVELS.length], 'level'); }
  else if (go === 'free-start') {
    const lv = Object.assign({}, FREE, { weather: $('f-weather').value, tod: $('f-tod').value, theme: $('f-theme').value });
    if (lv.weather === 'rain' || lv.weather === 'fog' || lv.theme === 'forest') { lv.wet = lv.weather === 'rain' ? 1 : 0.3; }
    if (lv.weather === 'snow' || lv.theme === 'winter') { lv.offroad = 'snow'; lv.pattern = ['snow', 'asphalt', 'snow', 'gravel']; }
    if (lv.weather === 'rain') lv.fordChance = 0.4;
    if (lv.theme === 'city') { lv.width = 8; lv.traffic = 6; lv.offroad = 'dirt'; }
    if (lv.theme === 'field') { lv.offroad = 'mud'; }
    startGame(lv, 'free');
  } else show(go);
});

// ---------------- game lifecycle ----------------
function endGame() {
  if (deckUI.isOpen) deckUI.close();
  G.running = false; G.paused = false;
  if (G.world) { G.world.dispose(); G.world = null; }
  audio.engineOff && audio.engineOff();
  document.body.classList.remove('ingame');
  rig.visible = false;
  $('crack').getContext('2d').clearRect(0, 0, 9999, 9999);
}

function startGame(level, mode, seed) {
  endGame();
  audio.init();
  G.level = level; G.mode = mode;
  const atm = atmosphere(level);
  renderer.applyAtmosphere(atm, level.weather);
  cabin.setBrightness({ day: 1, dawn: 0.9, dusk: 0.62, night: 0.34 }[level.tod] * (level.weather === 'clear' ? 1 : 0.9));
  audio.setRain(level.weather === 'rain');
  G.world = new World(renderer.scene, level, atm, { seed });
  G.car = new Car(G.world);
  G.car.reset(30, level.randomPattern ? 0 : 0);
  G.car.engOn = false;
  input.pitch0 = innerHeight > innerWidth ? 0.44 : LOOK_PITCH0; input.reset(); input.sens = settings.sens; input.active = true; input.car = G.car;
  Object.assign(G, { t: 0, elapsed: 0, timeLeft: level.time, timerOn: false, dist: 0, topSpeed: 0, cpIdx: 0, finished: false, result: null, autoStart: false, startWait: 0, rev: false, revHold: 0, offT: 0, stuckT: 0, respawnT: 0, shake: 0, hit: 0, running: true, paused: false });
  G.head = { y: 0, vy: 0, x: 0, vx: 0, z: 0, vz: 0, r: 0, vr: 0, p: 0, vp: 0 };
  G.voice = { accelT: 0, offT: 0, speedT: 0, idleT: 9, waterT: 0 };
  G.nearMissIds = new WeakSet();
  rig.visible = true;
  hideAll();
  document.body.classList.add('ingame');
  document.body.classList.toggle('level-mode', mode === 'level');
  $('h-level').textContent = mode === 'level' ? `${level.name} · ${level.ru}` : `自由驾驶 · ${weatherName(level.weather)}/${todName(level.tod)}`;
  $('h-prog').style.display = mode === 'level' ? '' : 'none';
  $('h-time-box').style.display = mode === 'level' ? '' : 'none';
  banner(mode === 'level' ? level.name : '自由驾驶', mode === 'level' ? `${(level.length / 1000).toFixed(1)} km · 限时 ${fmtT(level.time)}` : '想去哪儿就去哪儿，兄弟', 2600);
  setTimeout(() => audio.say('start', true), 300);
}

function pause() {
  if (deckUI.isOpen) deckUI.close(); if (!G.running || G.paused || G.finished) return; G.paused = true; audio.suspend(); show('scr-pause'); document.body.classList.add('ingame'); }
function resume() { if (!G.running) return; G.paused = false; audio.resume(); hideAll(); document.body.classList.add('ingame'); last = performance.now(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => { if (G.running && !isTouch) pause(); });
$('t-pause').addEventListener('pointerdown', (e) => { e.preventDefault(); pause(); });
$('h-pausebtn').addEventListener('click', pause);

function finishGame(win, why) {
  if (G.finished) return;
  G.finished = true;
  const lv = G.level, used = G.elapsed;
  // stars: 3 for finishing within the level's par time, 2 within +25%, otherwise 1
  const stars = win ? (used <= lv.parTime ? 3 : used <= lv.parTime * 1.25 ? 2 : 1) : 0;
  G.result = { win, why, used, stars };
  if (win && G.mode === 'level') {
    const b = bests[lv.id];
    if (!b || used < b.time) bests[lv.id] = { time: used, stars: Math.max(stars, b ? b.stars : 0) };
    else b.stars = Math.max(b.stars, stars);
    saveBests(); buildMenus();
  }
  audio.say(win ? 'win' : 'fail', true);
  setTimeout(() => {
    if (!G.running) return;
    $('r-title').textContent = win ? 'ДОЕХАЛ!' : 'ПРИЕХАЛИ…';
    $('r-sub').textContent = win ? `${lv.name} 通关` : why;
    $('r-stats').innerHTML = `<div><span>用时</span><b>${fmtT(used)}</b></div><div><span>里程</span><b>${fmtKm(G.dist)} km</b></div><div><span>最高速度</span><b>${Math.round(G.topSpeed * 3.6)} km/h</b></div><div><span>车况</span><b>${Math.round(G.car.health)}%</b></div>` + (win ? `<div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>` : '');
    $('r-next').style.display = win ? '' : 'none';
    document.body.classList.remove('ingame');
    show('scr-result');
  }, win ? 1400 : 1800);
}

// ---------------- crack overlay (windshield) ----------------
function addCrack(sev) {
  const c = $('crack'), g = c.getContext('2d');
  if (c.width !== c.clientWidth) { c.width = c.clientWidth; c.height = c.clientHeight; }
  const cx = c.width * (0.25 + Math.random() * 0.5), cy = c.height * (0.15 + Math.random() * 0.4);
  const n = 5 + Math.floor(sev * 7);
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    let a = Math.random() * 6.283, x = cx, y = cy, len = (30 + Math.random() * 110) * (0.6 + sev);
    g.beginPath(); g.moveTo(x, y);
    while (len > 0) { const st = 8 + Math.random() * 18; a += (Math.random() - 0.5) * 0.7; x += Math.cos(a) * st; y += Math.sin(a) * st; g.lineTo(x, y); len -= st; }
    g.strokeStyle = `rgba(225,230,235,${0.35 + Math.random() * 0.3})`; g.lineWidth = 1 + Math.random(); g.stroke();
  }
  g.fillStyle = 'rgba(210,220,230,0.4)'; g.beginPath(); g.arc(cx, cy, 3 + sev * 4, 0, 7); g.fill();
}

// ---------------- per-frame logic ----------------
let last = performance.now(), acc = 0, fpsAcc = 0, fpsN = 0;
const SUB = 1 / 120;

function frame(now) {
  requestAnimationFrame(frame);
  tick(now);
}

// One loop iteration. Split from frame() so tests can drive the game with timers when rAF is throttled.
let lastW = 0, lastH = 0;
function tick(now) {
  // window 'resize' / 'orientationchange' are unreliable on some mobile browsers, so also watch the size directly
  if (innerWidth !== lastW || innerHeight !== lastH) { lastW = innerWidth; lastH = innerHeight; renderer.resize(); if (G.running) input.pitch0 = innerHeight > innerWidth ? 0.44 : LOOK_PITCH0; }
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  if (dt === 0) return; // duplicate or out-of-order timestamp
  fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { G.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; adaptQuality(); }
  if (!G.running) { renderIdle(dt); input.endFrame(); return; }
  const inp = input.poll(dt, G.car);
  if (inp.pause && !G.paused) { pause(); input.endFrame(); return; }
  if (inp.pause && G.paused) { resume(); input.endFrame(); return; }
  if (G.paused) { input.endFrame(); return; }
  update(dt, inp);
  draw(dt);
  input.endFrame();
}

function renderIdle(dt) {
  // title screen backdrop: nothing to draw but keep the grain alive
  renderer.hit = 0; renderer.shake = 0;
  if (G.scr === 'scr-loading' || G.scr === 'scr-main' || G.scr === 'scr-levels' || G.scr === 'scr-free' || G.scr === 'scr-settings' || G.scr === 'scr-help' || G.scr === 'scr-result' || G.scr === 'scr-pause') {
    rig.visible = false;
    renderer.scene.background = renderer.scene.background || new THREE.Color(0.08, 0.08, 0.07);
    renderer.render(dt, null);
  }
}

let adaptT = 0, lowCount = 0;
function adaptQuality() {
  if (!G.running || G.paused) return;
  adaptT += 0.5;
  if (G.fps < 34) lowCount++; else lowCount = Math.max(0, lowCount - 1);
  if (lowCount >= 4 && settings.quality > 0) { settings.quality--; applyAudioSettings(); saveSettings(); lowCount = 0; }
}

function update(dt, inp) {
  const car = G.car, world = G.world, lv = G.level;
  G.t += dt;
  // ----- the driver works the cockpit; the car only sees pedals, wheel angle, handbrake and the ignition -----
  const ctl = { steer: inp.steer, throttle: inp.throttle, brake: inp.brake, handbrake: inp.handbrake, start: inp.start };
  if (inp.start && !car.engOn && car.starting === 0) {
    if (car.sel === 'P' || car.sel === 'N') audio.starter();
    else { ctl.start = false; banner('先挂 P 或 N 档', '', 1600); audio.grind(); }   // starter interlock: the car won't crank in gear
  }
  if (car.engOn && !G.timerOn && G.mode === 'level' && car.sel !== 'P') G.timerOn = true;   // the clock starts when you first leave P
  audio.setHorn(inp.horn && !G.finished);
  if (inp.reset && !G.finished) respawn('手动复位', G.mode === 'level' ? 4 : 0);
  if (inp.nextTrack) audio.nextTrack();
  if (inp.mute) { settings.musicOn = !settings.musicOn; audio.setMuted('music', !settings.musicOn); saveSettings(); }
  if (G.finished) { ctl.throttle = 0; ctl.brake = 0.6; ctl.steer = 0; }

  // ----- world + physics -----
  world.update(dt, { s: car.s, x: car.x, z: car.z, d: car.d, hl: car.hl });
  G.acc = (G.acc || 0) + dt;
  const steps = Math.min(8, Math.floor(G.acc / SUB));
  G.acc -= steps * SUB;
  for (let i = 0; i < steps; i++) { car.step(SUB, ctl); ctl.start = false; }
  if (G.acc > SUB * 4) G.acc = 0;

  handleEvents(car);
  voiceLogic(dt, car, world);
  nearMiss(car, world);

  // ----- progress / rules -----
  G.dist = Math.max(G.dist, car.s - 30);
  G.topSpeed = Math.max(G.topSpeed, Math.abs(car.fwdSpeed));
  if (G.mode === 'level' && !G.finished) {
    if (G.timerOn) { G.timeLeft -= dt; G.elapsed += dt; }
    const cps = world.cps;
    if (G.cpIdx < cps.length && car.s >= cps[G.cpIdx]) {
      while (G.cpIdx < cps.length && car.s >= cps[G.cpIdx]) G.cpIdx++;
      G.timeLeft += lv.cpBonus; audio.checkpoint();
      banner('КОНТРОЛЬНАЯ ТОЧКА', `+${lv.cpBonus} 秒`, 2000);
    }
    if (car.s >= lv.length) finishGame(true);
    else if (G.timeLeft <= 0) finishGame(false, '时间到了，兄弟');
    else if (car.health <= 0) finishGame(false, '车散架了');
    if (G.timeLeft < 15 && G.timerOn && Math.floor(G.timeLeft) !== Math.floor(G.timeLeft + dt)) audio.beep();
  }
  if (G.mode === 'free' && car.health <= 0 && G.respawnT <= 0) { G.respawnT = 2.5; banner('МАШИНА СДОХЛА', '车报废了——给你换一辆', 2400); audio.say('crash_heavy', true); }
  if (G.respawnT > 0) { G.respawnT -= dt; if (G.respawnT <= 0) { respawn(null, 0); car.health = 70; } }
  // wandered off into the void / stuck
  if (Math.abs(car.d) > world.hw + 105) respawn('迷路了', G.mode === 'level' ? 6 : 0);
  if (car.speed < 0.4 && car.engOn && Math.abs(car.d) > world.hw + 2) G.stuckT += dt; else G.stuckT = 0;
  if (G.stuckT > 6) { respawn('卡住了', G.mode === 'level' ? 4 : 0); }
  if (G.bannerT > 0) { G.bannerT -= dt; if (G.bannerT <= 0) $('h-banner').classList.remove('on'); }
  G.hit = Math.max(0, G.hit - dt * 1.6);
  G.shake = Math.max(0, G.shake - dt * 2.2);
}

function respawn(msg, penalty) {
  const car = G.car;
  if (msg) banner(msg, penalty ? `-${penalty} 秒` : '', 1600);
  if (penalty && G.mode === 'level') G.timeLeft -= penalty;
  car.reset(Math.max(30, car.s - 4), 0);
  car.engOn = true; car.select('D'); input.wheelAngle = 0;
  G.world.bodies.forEach((b) => { if (b.mode === 'lane' && Math.abs(b.laneS - car.s) < 25) b.alive = false; });
}

function handleEvents(car) {
  let landing = 0;
  for (const e of car.events) {
    switch (e.t) {
      case 'pothole': {
        audio.thump(e.v, e.front);
        const k = clamp(e.v / 3.5, 0.2, 1.6) * settings.shake;
        G.head.vy -= k * 0.6; G.head.vr += (Math.random() - 0.5) * k * 1.6; G.head.vp += (e.front ? 1 : -1) * k * 0.5;
        G.shake = Math.min(1, G.shake + k * 0.35);
        if (e.v > 1.7) audio.say('bump');
        break;
      }
      case 'land': audio.land(e.v); G.head.vy -= e.v * 0.12; G.shake = Math.min(1, G.shake + e.v * 0.05); landing = Math.max(landing, e.v); break;
      case 'crash': {
        audio.crash(e.sev, e.kind);
        G.hit = Math.min(1, G.hit + e.sev * 0.9); G.shake = Math.min(1.4, G.shake + e.sev * 1.2 * settings.shake);
        G.head.vz += (e.side === 'front' ? -1 : e.side === 'rear' ? 1 : 0) * e.sev * 2.2;
        G.head.vx += (e.side === 'left' ? -1 : e.side === 'right' ? 1 : 0) * e.sev * 2.2;
        G.head.vy -= e.sev * 0.8;
        if (e.sev > 0.45 && e.kind !== 'light') addCrack(e.sev);
        audio.say(e.sev > 0.35 && e.kind !== 'light' ? 'crash_heavy' : 'crash_light', e.sev > 0.7);
        break;
      }
      case 'stall': audio.stall(); audio.say('stall', true); banner('ЗАГЛОХ', e.water ? '发动机进水了 · 按 E 重新点火' : '熄火了 · 按 E 重新点火', 2200); break;
      case 'starterFail': audio.say('stall'); break;
      case 'started': audio.ignite(); break;
      case 'shift': audio.shift(e.g < car.gear); break;
      case 'select': audio.clunk(); break;
      case 'shiftRefused': audio.grind(); banner(e.sel === 'P' ? '车还在动，挂不进 P 档' : '车还在动，挂不进 R 档', '', 1400); audio.say('gear'); break;
    }
  }
  car.events.length = 0;
  // slab joints: clunk when a wheel crosses a seam
  for (let i = 0; i < 4; i++) {
    const j = car.w4[i].joint ? 1 : 0;
    if (j && !G.prevJoint[i] && car.speed > 5 && car.w4[i].load > 500) { audio.joint(); G.head.vy -= 0.02 * settings.shake; }
    G.prevJoint[i] = j;
  }
}

function voiceLogic(dt, car, world) {
  const V = G.voice, kmh = Math.abs(car.fwdSpeed) * 3.6;
  if (G.finished || !car.engOn) return;
  if (car.throttle > 0.9 && kmh < 75 && car.fwdSpeed > 2) V.accelT += dt; else V.accelT = 0;
  if (V.accelT > 2.4) { audio.say('accel'); V.accelT = 0.8; }
  if (car.brake > 0.8 && kmh > 25 && car.accelF < -3.2) audio.say('brake');
  if (Math.abs(car.d) > world.hw + 0.8 && kmh > 12) V.offT += dt; else V.offT = 0;
  if (V.offT > 1.3) { audio.say('offroad'); V.offT = 0.3; }
  if (car.waterDepth > 0.22 && Math.abs(car.fwdSpeed) > 2) { V.waterT += dt; if (V.waterT > 0.25) audio.say('water'); if (V.waterT > 0.25 && V.waterT < 0.3) audio.splash(clamp(Math.abs(car.fwdSpeed) / 10, 0.3, 1)); } else V.waterT = 0;
  if (kmh > 82) V.speedT += dt; else V.speedT = 0;
  if (V.speedT > 1.5) { audio.say('speed'); V.speedT = 0; }
  V.idleT -= dt;
  if (V.idleT <= 0) { audio.say('idle'); V.idleT = 13 + Math.random() * 12; }
}

function nearMiss(car, world) {
  const fx = Math.sin(car.psi), fz = Math.cos(car.psi), lx = Math.cos(car.psi), lz = -Math.sin(car.psi);
  for (const b of world.bodies) {
    if (b.mode !== 'lane' || G.nearMissIds.has(b)) continue;
    const dx = b.x - car.x, dz = b.z - car.z;
    if (dx * dx + dz * dz > 100) continue;
    const f = dx * fx + dz * fz, l = dx * lx + dz * lz;
    if (Math.abs(f) < 3.2 && Math.abs(l) < car.hw + b.hw + 1.1) {
      const rel = Math.hypot(b.vx - car.vx, b.vz - car.vz);
      if (rel > 7) { G.nearMissIds.add(b); audio.say('nearmiss'); G.shake = Math.min(1, G.shake + 0.15); }
    }
  }
}

// ---------------- camera / HUD ----------------
// The pedal overlay is parented to the camera. In camera space the view height at distance d is 2 d tan(fov/2), so
// placing the group at d = 1 and scaling by tan(fov/2) makes 1 unit = half the screen height, whatever the FOV.
function placePedals() {
  const cam = renderer.camera, t = Math.tan(cam.fov * Math.PI / 360), W = innerWidth, H = innerHeight, g = cabin.pedals.group;
  const ppu = H / (2 * t);                                  // pixels per camera-space unit at the overlay plane (distance 1)
  const portrait = H > W;
  // size the pedals in pixels: the gas pedal is the larger one, 0.84 local units tall and 0.52 wide
  const gasH = portrait ? Math.min(0.15 * H, 0.3 * W) : clamp(0.24 * H, 84, 170);
  const s = gasH / (0.84 * ppu);
  const gasW = 0.52 * s * ppu, gasHpx = 0.84 * s * ppu, brW = 0.6 * s * ppu, brH = 0.62 * s * ppu;
  const margin = Math.max(10, 0.03 * Math.min(W, H)), gap = Math.max(8, 0.03 * W);
  const gx = W - margin - gasW / 2, gy = H - margin - gasHpx / 2;
  const bx = gx - gasW / 2 - gap - brW / 2, by = H - margin - brH / 2;
  const toCam = (px, py) => [(px - W / 2) / ppu, -(py - H / 2) / ppu];
  g.scale.setScalar(s); g.position.set(0, 0, -1);
  const [gcx, gcy] = toCam(gx, gy), [bcx, bcy] = toCam(bx, by);
  cabin.pedals.gas.position.set(gcx / s, gcy / s, 0);
  cabin.pedals.brake.position.set(bcx / s, bcy / s, 0);
}
function draw(dt) {
  const car = G.car, H = G.head;
  // body rig (full body attitude)
  rig.position.set(car.x, car.y, car.z);
  rig.rotation.set(-car.pitch, car.psi, -car.roll, 'YXZ');
  // head spring (inertia): lags the body so bumps feel heavy
  const sk = settings.shake;
  const spring = (p, v, k, c) => { v += (-k * p - c * v) * dt; return [p + v * dt, v]; };
  [H.y, H.vy] = spring(H.y, H.vy, 120, 11);
  [H.x, H.vx] = spring(H.x, H.vx, 90, 10);
  [H.z, H.vz] = spring(H.z, H.vz, 90, 10);
  [H.r, H.vr] = spring(H.r, H.vr, 85, 9);
  [H.p, H.vp] = spring(H.p, H.vp, 85, 9);
  const kmh = Math.abs(car.fwdSpeed) * 3.6, sp = Math.abs(car.fwdSpeed);
  const t = G.t;
  const rough = { gravel: 0.012, dirt: 0.014, mud: 0.016, grass: 0.015, snow: 0.006, slabs: 0.006, asphalt: 0.004 }[car.surfaceName === undefined ? 'asphalt' : car.w4[2].surf] ?? 0.006;
  const vib = clamp(sp / 18, 0, 1.2) * rough * sk;
  const idle = car.engOn ? 0.0012 * (1 - clamp(car.rpm / 3000, 0, 1)) + 0.0006 : 0;
  const nz = (a, b) => (noise1(t * a, b) - 0.5) * 2;
  // longitudinal lean: accel pushes the head back, braking throws it forward
  const lean = clamp(-car.accelF * 0.0055, -0.07, 0.07), lat = clamp(car.accelL * 0.004, -0.06, 0.06);
  head.position.set(EYE.x - lat + H.x * 0.04 + nz(31, 1) * (vib + idle), EYE.y + H.y * 0.05 + nz(37, 2) * (vib + idle) * 1.4, EYE.z + lean + H.z * 0.04 + nz(23, 3) * vib * 0.4);
  // the head is only partly stabilised against the car's pitch/roll, so the cabin visibly moves against the view.
  // The look direction the player chose is added on top (yaw about the vertical, pitch about the head).
  const lk = input.look;
  head.rotation.set(lk.pitch + car.pitch * 0.42 + H.p * 0.02 + nz(29, 4) * vib * 0.8 + (G.shake > 0 ? (Math.random() - 0.5) * G.shake * 0.012 * sk : 0),
    lk.yaw + nz(19, 5) * vib * 0.5, car.roll * 0.45 + H.r * 0.02 + nz(27, 6) * vib * 1.2 + (G.shake > 0 ? (Math.random() - 0.5) * G.shake * 0.018 * sk : 0), 'YXZ');
  // speed feel: FOV widens with speed (+ a kick under hard acceleration), the view sinks a little, and the
  // post shader smears the periphery and draws streaks. All of it eases in so cruising at 30 km/h stays calm.
  const sFx = smooth(35, 150, kmh);
  G.fovPunch = lerp(G.fovPunch || 0, clamp(car.accelF * 0.35, -2, 4), Math.min(1, dt * 3));
  renderer.setSpeedFov(sFx * 20 + G.fovPunch);
  renderer.speedFx = sFx;
  head.position.y -= sFx * 0.035;
  head.position.z += sFx * 0.03;
  renderer.hit = G.hit; renderer.shake = clamp(G.shake + kmh / 600 + sFx * 0.25, 0, 1);

  // cabin: wheel angle, gauges, lever, handbrake, key and pedals all show what the driver is doing
  cabin.update({ wheelAngle: input.wheelAngle, speedKmh: kmh, rpm: car.rpm, sel: car.sel, leverZ: input.leverZ, hbrake: input.hbVis, key: input.keyVis, gas: input.gas, brake: input.brake, engOn: car.engOn, health: car.health });
  placePedals();
  cabin.deck.setLcd({ ...audio.deck, open: deckUI.isOpen }, performance.now());
  deckUI.refresh();
  cabin.hud.update({ speedKmh: kmh, rpm: car.rpm, sel: car.sel, engOn: car.engOn, trip: Math.max(0, G.dist), level: G.mode === 'level' ? G.level : null, progress: G.mode === 'level' ? clamp((car.s - 30) / (G.level.length - 30), 0, 1) : 0, timeLeft: G.timeLeft, world: G.world, car }, performance.now());

  // audio
  const roughAmt = clamp(1 - car.health / 100, 0, 1);
  audio.update(dt, {
    rpm: car.rpm, throttle: car.throttle, speed: car.fwdSpeed, surf: car.w4[2].surf, skid: car.skidding || 0,
    water: clamp(car.waterDepth * 1.5, 0, 1), engOn: car.engOn, rough: roughAmt, damage: roughAmt,
  });

  renderer.render(dt, { vx: car.vx, vz: car.vz });

  // HUD (throttled)
  G.hudT -= dt;
  if (G.hudT <= 0) { G.hudT = 0.08; updateHud(car); }
}

function updateHud(car) {
  $('h-hpf').style.width = Math.max(0, car.health) + '%';
  $('h-hpf').style.background = car.health > 55 ? '#a9a24a' : car.health > 25 ? '#c0782a' : '#b02a1c';
  if (G.mode === 'level') {
    $('h-time').textContent = fmtT(G.timeLeft);
    $('h-time-box').classList.toggle('warn', G.timeLeft < 20);
    $('h-dist').textContent = `${fmtKm(Math.max(0, car.s - 30))} / ${(G.level.length / 1000).toFixed(1)} km`;
    $('h-progf').style.width = clamp((car.s - 30) / (G.level.length - 30), 0, 1) * 100 + '%';
  } else $('h-dist').textContent = `${fmtKm(G.dist)} km`;
  const sub = audio.subtitle;
  if (sub) { sub.t -= 0.08; $('h-sub').textContent = sub.t > 0 ? sub.text : ''; if (sub.t <= 0) audio.subtitle = null; }
  // a one-time, context-sensitive hint line (stays out of the way once the player has done the thing)
  $('h-tip').textContent = hintFor(car);
}

function hintFor(car) {
  if (G.finished) return '';
  const t = isTouch;
  if (!car.engOn && car.starting === 0) return t ? '熄火了：点一下仪表盘旁的钥匙点火（要在 P 或 N 档；看不到就滑动屏幕转头）' : '熄火了：按住 Alt，鼠标点仪表盘旁的钥匙点火（要在 P 或 N 档）';
  if (car.sel === 'P' && car.engOn && G.t < 40) return t ? '手指按住右手边的档把，沿档位槽拖到 D' : '按住 Alt，拖动档把到 D（或 Alt + 滚轮）';
  if (car.sel === 'D' && G.t < 60 && Math.abs(car.fwdSpeed) < 0.5) return t ? '右下角：按住右边的大踏板＝油门 · 手指转动方向盘' : '按 W 油门 · A / D 转方向盘';
  return '';
}

addEventListener('resize', () => renderer.resize());
addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
// prevent page scroll / zoom gestures on touch while playing
document.addEventListener('touchmove', (e) => { if (document.body.classList.contains('ingame') && !e.target.closest('.screen.show:not(#none)')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => { if (document.body.classList.contains('ingame')) e.preventDefault(); });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

window.__game = { G, renderer, audio, settings, tick, input, startGame, LEVELS, FREE, cabin, head };
// Test helper: screen position (CSS px) of each interactive part under the current view, or null if off-screen/behind.
window.__game.screenOf = () => {
  const cam = renderer.camera, out = {};
  cam.updateMatrixWorld(true); cabin.root.updateWorldMatrix(true, true);
  const proj = (o) => { if (!o) return null; const v = o.getWorldPosition(new THREE.Vector3()).project(cam); return v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2 ? null : [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; };
  // the invisible grab surfaces are the objects a ray hits, so project those
  const byPart = {}; for (const o of cabin.pickables) if (o.isMesh && o.geometry && /Circle|Sphere/.test(o.geometry.type)) byPart[o.userData.part] = byPart[o.userData.part] || o;
  for (const k of ['wheel', 'hub', 'lever', 'hbrake', 'key']) out[k] = proj(byPart[k] || cabin.pickables.find((o) => o.userData.part === k));
  out.deck = proj(cabin.deck.tap);
  for (const k of ['gas', 'brake']) out[k] = proj(cabin.pedals[k].userData.grab);
  return out;
};
applyAudioSettings();
buildMenus();
rig.visible = false;
requestAnimationFrame(frame);
boot();
