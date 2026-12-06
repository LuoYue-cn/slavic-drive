import * as THREE from 'three';
import { GeoBuilder } from './geo.js';
import { TRACKS } from './audio.js';

// The in-dash CD player: a 3D unit in the centre console (face plate, slot, LCD, buttons, a dial) plus the pop-up
// selector UI that opens when you tap the unit's screen / faceplate.
//
//   buildDeck3d(mk)      -> { group, lcd, setLcd(state), pickables }   (the 3D unit that lives in the cabin)
//   DeckUI(audio, root)  -> the DOM overlay: a faithful head-unit face with a track list, transport keys,
//                           a volume knob, shuffle / repeat, a progress bar you can drag and an EJECT key.

const LCD_W = 256, LCD_H = 96;
const AMBER = '#ffb54a', AMBER_DIM = 'rgba(255,181,74,0.32)', BG = '#1b1204';

const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function buildDeck3d(mk, hit) {
  const group = new THREE.Group();
  // ---- face plate ----
  const f = new GeoBuilder();
  const W = 0.30, H = 0.17, Tz = 0.03;
  f.box(0, 0, 0, W, H, Tz, [0.1, 0.1, 0.1]);                                    // plate
  f.box(0, -0.052, 0.0, W - 0.02, 0.014, Tz + 0.004, [0.03, 0.03, 0.03]);       // disc slot lip
  f.box(0, -0.052, 0.003, W - 0.06, 0.006, Tz + 0.004, [0.0, 0.0, 0.0]);        // the slot itself
  for (let i = 0; i < 5; i++) f.box(-0.11 + i * 0.055, -0.073, 0.002, 0.034, 0.015, Tz + 0.006, [0.2, 0.2, 0.19]);   // soft keys
  f.box(0.108, 0.01, 0.002, 0.052, 0.052, Tz + 0.008, [0.18, 0.18, 0.17]);      // volume knob base
  f.box(0.108, 0.036, 0.003, 0.006, 0.02, Tz + 0.012, [0.9, 0.9, 0.85]);        // knob marker
  f.box(-0.098, -0.052, 0.0, 0.02, 0.01, Tz + 0.005, [0.68, 0.18, 0.1]);        // eject key
  f.box(0, 0.082, 0.0, W + 0.02, 0.006, Tz + 0.002, [0.4, 0.4, 0.38]);          // chrome trim
  f.box(0, -0.086, 0.0, W + 0.02, 0.006, Tz + 0.002, [0.4, 0.4, 0.38]);
  group.add(mk(f));
  // ---- LCD (canvas texture, redrawn when something changes) ----
  const cv = document.createElement('canvas'); cv.width = LCD_W; cv.height = LCD_H;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.NearestFilter;
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.0713), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  lcd.position.set(-0.04, 0.025, Tz / 2 + 0.003); group.add(lcd);
  // a big, invisible tap target that covers the whole faceplate: pressing it opens the pop-up UI
  const tap = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  tap.position.z = Tz / 2 + 0.01; tap.userData.part = 'deck'; group.add(tap);

  let last = '';
  function setLcd(st, now) {
    const scroll = Math.floor(now / 140);
    const key = `${st.disc}|${st.playing}|${st.idx}|${Math.floor(st.t)}|${st.shuffle}|${st.repeat}|${scroll}|${st.open}`;
    if (key === last) return; last = key;
    g.fillStyle = BG; g.fillRect(0, 0, LCD_W, LCD_H);
    g.fillStyle = AMBER; g.textBaseline = 'middle';
    if (!st.disc) { g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.fillText('NO DISC', LCD_W / 2, 48); }
    else {
      const tr = TRACKS[st.idx];
      g.font = 'bold 12px monospace'; g.textAlign = 'left';
      g.fillText(`CD  TRK ${String(st.idx + 1).padStart(2, '0')}/${String(TRACKS.length).padStart(2, '0')}`, 6, 11);
      g.textAlign = 'right'; g.font = 'bold 11px monospace'; g.fillStyle = AMBER_DIM;
      g.fillText(`${st.shuffle ? 'SHF ' : ''}${st.repeat === 'one' ? 'RPT1' : 'RPT'}`, LCD_W - 6, 11);
      g.fillStyle = AMBER; g.textAlign = 'left'; g.font = 'bold 32px monospace';
      g.fillText(`${st.playing ? '▶' : '❚❚'} ${mmss(st.t)}`, 6, 42);
      // scrolling title (marquee) in a fixed-width window
      g.font = 'bold 15px monospace';
      const title = ` ${tr.title}   ♪   `, cw = 9, win = Math.floor((LCD_W - 12) / cw);
      const full = title + title; const off = title.length > win ? scroll % title.length : 0;
      g.fillText(full.slice(off, off + win), 6, 76);
      g.fillStyle = AMBER_DIM; g.fillRect(6, 88, LCD_W - 12, 3);
      g.fillStyle = AMBER; g.fillRect(6, 88, (LCD_W - 12) * (st.dur ? st.t / st.dur : 0), 3);
    }
    tex.needsUpdate = true;
  }
  setLcd({ disc: true, playing: false, idx: 0, t: 0, dur: 0, shuffle: false, repeat: 'all' }, 0);
  return { group, lcd, setLcd, tap, W, H };
}

// ---------------------------------------------------------------------------------------------------------------
// Pop-up UI (DOM). Everything is created once, hidden until open().
export class DeckUI {
  constructor(audio, onClose) {
    this.audio = audio; this.onClose = onClose; this.open_ = false;
    const el = this.el = document.createElement('div');
    el.id = 'deck-ui';
    el.innerHTML = `
      <div class="d-unit">
        <div class="d-top"><span class="d-brand">ЭЛЕКТРОНИКА</span><span class="d-model">ЭМ-301 · CD / MP3</span><button class="d-x" aria-label="关闭">✕</button></div>
        <div class="d-lcd">
          <div class="d-row"><span class="d-cd">CD</span><span class="d-trk"></span><span class="d-flags"></span></div>
          <div class="d-time"><span class="d-state">▶</span><b class="d-clock">0:00</b><i class="d-total">/ 0:00</i></div>
          <div class="d-title"><span class="d-tt"></span></div>
          <div class="d-bar"><i class="d-fill"></i><u class="d-knob"></u></div>
        </div>
        <div class="d-body">
          <ol class="d-list"></ol>
          <div class="d-side">
            <div class="d-vol"><div class="d-knobv" role="slider" aria-label="音量"><i></i></div><span>VOL <b class="d-voln">55</b></span></div>
            <div class="d-keys">
              <button data-k="prev" aria-label="上一首">⏮</button>
              <button data-k="back" aria-label="快退">⏪</button>
              <button data-k="play" class="big" aria-label="播放/暂停">▶</button>
              <button data-k="fwd" aria-label="快进">⏩</button>
              <button data-k="next" aria-label="下一首">⏭</button>
            </div>
            <div class="d-keys2">
              <button data-k="shuffle">SHUF</button>
              <button data-k="repeat">RPT</button>
              <button data-k="eject" class="eject" aria-label="弹出">⏏ EJECT</button>
            </div>
          </div>
        </div>
        <div class="d-slot"><span>DISC</span><div class="d-discslot"><i></i></div></div>
      </div>`;
    document.body.appendChild(el);
    this.q = (s) => el.querySelector(s);
    this.list = this.q('.d-list');
    TRACKS.forEach((t, i) => {
      const li = document.createElement('li'); li.dataset.i = i;
      li.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span class="t"></span><span class="l"></span>`;
      li.querySelector('.t').textContent = t.title; li.querySelector('.l').textContent = t.lic;
      this.list.appendChild(li);
    });
    // ---- interactions ----
    const stop = (e) => e.stopPropagation();
    for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'click', 'wheel', 'touchstart', 'touchmove', 'keydown']) el.addEventListener(ev, stop);
    el.addEventListener('pointerdown', (e) => { if (e.target === el) this.close(); });          // tap outside the unit closes
    this.q('.d-x').addEventListener('click', () => this.close());
    this.list.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) { audio.cdClick(); audio.deckPlay(+li.dataset.i); this.refresh(true); } });
    el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => this._key(b.dataset.k)));
    // hold-to-seek on the fast-forward / rewind keys
    for (const [k, dir] of [['fwd', 1], ['back', -1]]) {
      const b = el.querySelector(`[data-k="${k}"]`); let timer = null;
      const start = () => { audio.cdClick(); audio.deckSeek(5 * dir); timer = setInterval(() => audio.deckSeek(5 * dir), 180); };
      const end = () => { clearInterval(timer); timer = null; };
      b.addEventListener('pointerdown', start); b.addEventListener('pointerup', end); b.addEventListener('pointerleave', end); b.addEventListener('pointercancel', end);
      b.addEventListener('click', (e) => e.stopImmediatePropagation(), true);
    }
    // progress bar: tap or drag
    const bar = this.q('.d-bar');
    const seek = (e) => { const r = bar.getBoundingClientRect(); audio.deckSeekTo(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); this.refresh(true); };
    bar.addEventListener('pointerdown', (e) => { bar.setPointerCapture(e.pointerId); seek(e); bar._drag = true; });
    bar.addEventListener('pointermove', (e) => { if (bar._drag) seek(e); });
    bar.addEventListener('pointerup', () => { bar._drag = false; });
    // volume knob: drag up/down or left/right, or the wheel
    const kn = this.q('.d-knobv');
    const setVol = (v) => { audio.setMusicVol(v); this.refresh(true); };
    kn.addEventListener('pointerdown', (e) => { kn.setPointerCapture(e.pointerId); kn._y = e.clientY; kn._x = e.clientX; kn._v = audio.vol.music; kn._drag = true; });
    kn.addEventListener('pointermove', (e) => { if (!kn._drag) return; setVol(kn._v + ((kn._y - e.clientY) + (e.clientX - kn._x)) / 160); });
    kn.addEventListener('pointerup', () => { kn._drag = false; });
    kn.addEventListener('wheel', (e) => { e.preventDefault(); setVol(audio.vol.music - Math.sign(e.deltaY) * 0.05); }, { passive: false });
    // keyboard (while the unit is open): Esc closes, arrows move through the list
    this._onKey = (e) => {
      if (!this.open_) return;
      if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); audio.deckNext(1); this.refresh(true); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); audio.deckNext(-1); this.refresh(true); }
      else if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); audio.deckToggle(); this.refresh(true); }
    };
    window.addEventListener('keydown', this._onKey, true);
    audio.onDeck = () => this.open_ && this.refresh(true);
  }
  _key(k) {
    const a = this.audio; a.cdClick();
    if (k === 'play') a.deckToggle();
    else if (k === 'next') a.deckNext(1);
    else if (k === 'prev') { if (a.deck.t > 3) a.deckSeekTo(0); else a.deckNext(-1); }
    else if (k === 'shuffle') a.setShuffle(!a.shuffle);
    else if (k === 'repeat') a.setRepeat(a.repeat === 'one' ? 'all' : 'one');
    else if (k === 'eject') { a.cdLoad(a.disc === false); a.deckEject(); }
    this.refresh(true);
  }
  get isOpen() { return this.open_; }
  open() { if (this.open_) return; this.open_ = true; this.el.classList.add('open'); this.audio.cdClick(); this.refresh(true); }
  close() { if (!this.open_) return; this.open_ = false; this.el.classList.remove('open'); this.audio.cdClick(); this.onClose && this.onClose(); }
  // call every frame while open (cheap: only touches the DOM when a displayed value changed)
  refresh(force) {
    if (!this.open_) return;
    const d = this.audio.deck, q = this.q, now = Math.floor(d.t) + '|' + d.idx + '|' + d.playing + '|' + d.disc + '|' + d.shuffle + '|' + d.repeat + '|' + d.vol.toFixed(2) + '|' + Math.floor(d.dur);
    if (!force && now === this._last) return; this._last = now;
    const tr = TRACKS[d.idx];
    q('.d-trk').textContent = d.disc ? `TRK ${String(d.idx + 1).padStart(2, '0')}/${String(TRACKS.length).padStart(2, '0')}` : '';
    q('.d-flags').textContent = d.disc ? `${d.shuffle ? 'SHF ' : ''}${d.repeat === 'one' ? 'RPT1' : 'RPT'}` : '';
    q('.d-state').textContent = !d.disc ? '' : d.playing ? '▶' : '❚❚';
    q('.d-clock').textContent = d.disc ? mmss(d.t) : '--:--';
    q('.d-total').textContent = d.disc ? '/ ' + mmss(d.dur) : '';
    q('.d-tt').textContent = !d.disc ? 'NO DISC' : tr.title;
    const f = d.dur ? Math.min(1, d.t / d.dur) : 0;
    q('.d-fill').style.width = (d.disc ? f : 0) * 100 + '%'; q('.d-knob').style.left = (d.disc ? f : 0) * 100 + '%'; q('.d-bar').style.visibility = d.disc ? '' : 'hidden';
    q('[data-k="play"]').textContent = d.playing ? '❚❚' : '▶';
    q('[data-k="shuffle"]').classList.toggle('on', d.shuffle);
    q('[data-k="repeat"]').classList.toggle('on', d.repeat === 'one'); q('[data-k="repeat"]').textContent = d.repeat === 'one' ? 'RPT 1' : 'RPT ALL';
    q('.d-voln').textContent = Math.round(d.vol * 100);
    q('.d-knobv i').style.transform = `rotate(${-135 + d.vol * 270}deg)`;
    this.list.querySelectorAll('li').forEach((li, i) => { li.classList.toggle('cur', d.disc && i === d.idx); li.classList.toggle('playing', d.disc && i === d.idx && d.playing); });
    this.el.classList.toggle('nodisc', !d.disc);
  }
}
