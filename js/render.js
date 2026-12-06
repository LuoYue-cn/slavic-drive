import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { makeGlow } from './props.js';

THREE.ColorManagement.enabled = false; // all colours in the game are authored in display space

const POST_VS = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Low-res render -> grade -> grain/dither. This is where the "old worn VHS dashcam" look comes from.
const POST_FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes;      // low-res target size
uniform vec2 uOut;      // canvas size
uniform float uTime;
uniform float uGrain, uSat, uContrast, uVig, uExp, uHit, uShake, uDither, uLift, uDirt, uSpeed;
uniform vec3 uTint;
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float bayer4(vec2 p){
  vec2 q = mod(floor(p), 4.0);
  float i = q.x + q.y * 4.0;
  // 4x4 ordered dither matrix
  float m[16];
  m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
  float v = 0.0;
  for(int k=0;k<16;k++){ if(float(k)==i) v = m[k]; }
  return v / 16.0 - 0.5;
}
void main(){
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  // tape wobble + hit shake
  uv.x += (h11(floor(uTime * 12.0) + floor(uv.y * 40.0)) - 0.5) * 0.0009 * (1.0 + uShake * 6.0);
  uv += c * r2 * 0.025; // slight lens barrel
  vec2 px = 1.0 / uRes;
  float ca = (0.7 + uShake * 2.0) * px.x * (0.4 + r2 * 3.0);
  vec3 col;
  col.r = texture2D(uTex, uv + vec2(ca, 0.0)).r;
  col.g = texture2D(uTex, uv).g;
  col.b = texture2D(uTex, uv - vec2(ca, 0.0)).b;
  // radial speed blur: smear the periphery toward the vanishing point, leaving the centre (road ahead) sharp
  if (uSpeed > 0.02) {
    vec2 vp = vec2(0.5, 0.46);
    vec2 dir = uv - vp;
    float edge = smoothstep(0.08, 0.6, length(dir * vec2(1.0, 0.8)));
    float amt = uSpeed * edge * 0.07;
    vec3 acc = col;
    for (int i = 1; i <= 5; i++) {
      float k = float(i) / 5.0;
      acc += texture2D(uTex, uv - dir * amt * k).rgb;
    }
    col = acc / 6.0;
  }
  col *= uExp;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat) * uTint;
  col = (col - 0.5) * uContrast + 0.5 + uLift;
  // vignette
  col *= 1.0 - uVig * smoothstep(0.12, 0.75, r2 * 1.8);
  // grain: coarse per-low-res-pixel + fine per-screen-pixel, animated
  vec2 lp = floor(uv * uRes);
  float t = floor(uTime * 24.0);
  float g1 = h21(lp + t * 17.31) - 0.5;
  float g2 = h21(floor(vUv * uOut) + t * 3.7) - 0.5;
  float lum = clamp(l, 0.0, 1.0);
  float gAmt = uGrain * (0.55 + 0.9 * (1.0 - abs(lum - 0.45) * 1.2));
  col += (g1 * 0.8 + g2 * 0.5) * gAmt;
  // speed streaks: thin radial lines streaming outwards from the vanishing point
  if (uSpeed > 0.25) {
    vec2 sd = vUv - vec2(0.5, 0.46);
    float ang = atan(sd.y, sd.x);
    float rad = length(sd * vec2(1.0, 0.8));
    float lane = floor(ang * 38.0);
    float seed = h11(lane * 7.13);
    float flow = fract(rad * 1.7 - uTime * (1.2 + seed * 1.6) + seed * 9.0);
    float streak = step(0.8, seed) * smoothstep(0.0, 0.25, flow) * (1.0 - smoothstep(0.25, 0.5, flow));
    col += streak * smoothstep(0.22, 0.6, rad) * (uSpeed - 0.25) * 0.28;
  }
  // scratchy horizontal noise band & flicker
  col *= 1.0 + (h11(t * 1.3) - 0.5) * 0.04;
  float band = step(0.992, h11(t * 0.37 + floor(uv.y * 90.0))) * 0.06;
  col += band * uGrain * 4.0;
  // lens dirt in the corners
  col *= 1.0 - uDirt * smoothstep(0.35, 0.8, r2 * 2.0) * (0.5 + 0.5 * h21(floor(uv * 14.0)));
  // ordered dither + posterize for the cheap-sensor look
  float levels = 28.0;
  col += bayer4(lp) * uDither / levels;
  col = floor(col * levels + 0.5) / levels;
  // hit flash (red-ish desaturated)
  col = mix(col, vec3(0.5, 0.06, 0.04), uHit * 0.45);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const PRECIP_VS = `
uniform vec3 uCam; uniform vec3 uVel; uniform float uTime; uniform vec3 uBox; uniform float uLen; uniform float uSize;
attribute vec3 aSeed; attribute float aEnd;
varying float vA;
void main(){
  vec3 q = aSeed * uBox;
  vec3 p = mod(q + uVel * uTime - uCam + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 w = uCam + p;
  if (aEnd > 0.5) w -= normalize(uVel) * uLen;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize / max(0.5, -mv.z), 1.0, 5.0);
  vA = smoothstep(uBox.x * 0.5, uBox.x * 0.25, length(p.xz));
}`;
const PRECIP_FS = `
uniform vec3 uColor; uniform float uAlpha; varying float vA;
void main(){ gl_FragColor = vec4(uColor, uAlpha * vA); }`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: false });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.setPixelRatio(1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.06, 700);
    this.scene.add(this.camera);
    this.pixelH = 270;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.time = 0;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    // headlights
    this.head = new THREE.SpotLight(0xfff0c8, 0, 110, 0.62, 0.55, 1.0);
    this.head.target.position.set(0, 0, 20);
    this.scene.add(this.head, this.head.target);

    this._buildSky();
    this._buildPost();
    this._buildPrecip();
    this.resize();
    this.grade = { sat: 0.7, tint: [1, 0.98, 0.9], contrast: 1.1, grain: 0.1, vig: 0.5, lift: 0 };
    this.exposure = 1;
    this.hit = 0; this.shake = 0; this.speedFx = 0; this.baseFov = 74;
    this.grainScale = 1;
  }

  _buildSky() {
    const g = new THREE.SphereGeometry(520, 20, 12);
    this.skyGeo = g;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
    this.sky = new THREE.Mesh(g, m);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.sunGlow = makeGlow(0xffeecc, 110); this.sunGlow.renderOrder = -9;
    this.scene.add(this.sunGlow);
    // stars
    const n = 300, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * Math.PI * 2, v = Math.acos(Math.random() * 0.95 + 0.05);
      p[i * 3] = Math.sin(v) * Math.cos(u) * 500; p[i * 3 + 1] = Math.cos(v) * 500; p[i * 3 + 2] = Math.sin(v) * Math.sin(u) * 500;
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbbc4e0, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }));
    this.stars.renderOrder = -9; this.stars.visible = false; this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  _buildPost() {
    this.rt = new THREE.WebGLRenderTarget(320, 180, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, samples: 0 });
    this.rt.texture.colorSpace = THREE.NoColorSpace;
    const u = {
      uTex: { value: this.rt.texture }, uRes: { value: new THREE.Vector2(320, 180) }, uOut: { value: new THREE.Vector2(1280, 720) },
      uTime: { value: 0 }, uGrain: { value: 0.1 }, uSat: { value: 0.7 }, uContrast: { value: 1.1 }, uVig: { value: 0.5 }, uExp: { value: 1 },
      uHit: { value: 0 }, uShake: { value: 0 }, uSpeed: { value: 0 }, uDither: { value: 0.7 }, uLift: { value: 0 }, uDirt: { value: 0.25 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    };
    this.post = u;
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: POST_FS, uniforms: u, depthTest: false, depthWrite: false }));
    q.frustumCulled = false;
    this.postScene.add(q);
  }

  _buildPrecip() {
    const mk = (n, line) => {
      const seeds = new Float32Array(n * (line ? 2 : 1) * 3), end = new Float32Array(n * (line ? 2 : 1));
      for (let i = 0; i < n; i++) {
        const a = Math.random(), b = Math.random(), c = Math.random();
        const reps = line ? 2 : 1;
        for (let k = 0; k < reps; k++) { const j = i * reps + k; seeds[j * 3] = a; seeds[j * 3 + 1] = b; seeds[j * 3 + 2] = c; end[j] = k; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seeds.length), 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
      g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
      const uni = { uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -12, 0) }, uTime: { value: 0 }, uBox: { value: new THREE.Vector3(36, 20, 36) }, uLen: { value: 0.5 }, uSize: { value: 40 }, uColor: { value: new THREE.Color(0.7, 0.75, 0.8) }, uAlpha: { value: 0.35 } };
      const m = new THREE.ShaderMaterial({ vertexShader: PRECIP_VS, fragmentShader: PRECIP_FS, uniforms: uni, transparent: true, depthWrite: false });
      const o = line ? new THREE.LineSegments(g, m) : new THREE.Points(g, m);
      o.frustumCulled = false; o.visible = false; o.renderOrder = 5;
      this.scene.add(o);
      return { o, uni };
    };
    this.rain = mk(1100, true);
    this.snow = mk(1500, false);
    this.snow.uni.uVel.value.set(0.8, -2.4, 0.4);
    this.snow.uni.uColor.value.set(0.92, 0.94, 0.98);
    this.snow.uni.uAlpha.value = 0.85;
    this.snow.uni.uSize.value = 26;
  }

  // Dynamic FOV: widen with speed so the world rushes past faster (punch is the extra part for hard acceleration).
  setSpeedFov(extra) {
    const f = this.baseFov + extra;
    if (Math.abs(this.camera.fov - f) > 0.03) { this.camera.fov = f; this.camera.updateProjectionMatrix(); }
  }

  setQuality(pixelH) { this.pixelH = pixelH; this.resize(); }

  resize() {
    const w = Math.max(2, Math.floor(window.innerWidth * this.dpr)), h = Math.max(2, Math.floor(window.innerHeight * this.dpr));
    this.gl.setSize(w, h, false);
    const aspect = w / h;
    // portrait phones: smaller internal height scales the pixel size with the narrower side
    const ph = aspect < 1 ? Math.round(this.pixelH * 1.15) : this.pixelH;
    const rh = ph, rw = Math.max(2, Math.round(rh * aspect));
    this.rt.setSize(rw, rh);
    this.post.uRes.value.set(rw, rh);
    this.post.uOut.value.set(w, h);
    this.camera.aspect = aspect;
    // portrait: keep the vertical FOV modest (a hard horizontal-FOV target would need >100° vertical and shrink the road to a sliver)
    this.baseFov = aspect >= 1 ? 74 : clamp(80 + (1 - aspect) * 36, 80, 98);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.aspect = aspect;
  }

  applyAtmosphere(a, weather) {
    const C = (c) => new THREE.Color(c[0], c[1], c[2]);
    this.atm = a;
    this.scene.fog = new THREE.FogExp2(C(a.fogColor), a.fog);
    this.scene.background = C(a.fogColor);
    this.hemi.color.copy(C(a.hemiS)); this.hemi.groundColor.copy(C(a.hemiG)); this.hemi.intensity = a.hemi * Math.PI * 0.82;
    this.sun.color.copy(C(a.sun)); this.sun.intensity = a.sunI * Math.PI * 0.8;
    this.sunDir = new THREE.Vector3(...a.sunDir).normalize();
    this.sun.position.copy(this.sunDir).multiplyScalar(100);
    // sky gradient
    const pos = this.skyGeo.attributes.position, col = this.skyGeo.attributes.color;
    const top = C(a.top), hor = C(a.hor), tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 520;
      const t = clamp(y, 0, 1);
      tmp.copy(hor).lerp(top, Math.pow(t, 0.55));
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    col.needsUpdate = true;
    const night = a.top[2] < 0.1;
    this.stars.visible = night && weather !== 'fog' && weather !== 'rain' && weather !== 'snow';
    const gl = this.sunGlow.material;
    gl.color.copy(C(a.sun)); gl.opacity = night ? 0.5 : clamp(a.sunI * 1.1, 0, 0.9);
    this.sunGlow.scale.setScalar(night ? 40 : 120 + (1 - a.sunI) * 40);
    this.sunGlow.visible = weather !== 'fog';
    // headlights
    const lights = a.lights || weather === 'fog' || weather === 'rain';
    // candela with decay 1: ~600 lights a dark road at 10 m to a readable level once graded
    this.head.intensity = lights ? (night ? 420 : 200) : 0;
    this.head.color.setRGB(1, 0.93, 0.76);
    // grade
    Object.assign(this.grade, a.grade);
    this.exposure = a.exp;
    this.rain.o.visible = weather === 'rain';
    this.snow.o.visible = weather === 'snow';
  }

  render(dt, carState) {
    this.time += dt;
    const p = this.post, g = this.grade;
    p.uTime.value = this.time;
    p.uGrain.value = g.grain * this.grainScale;
    p.uSat.value = g.sat; p.uContrast.value = g.contrast; p.uVig.value = g.vig; p.uExp.value = this.exposure; p.uLift.value = g.lift || 0;
    p.uTint.value.set(g.tint[0], g.tint[1], g.tint[2]);
    p.uHit.value = this.hit; p.uShake.value = this.shake; p.uSpeed.value = this.speedFx || 0;
    const cam = this.camera;
    const wp = cam.getWorldPosition(this._v || (this._v = new THREE.Vector3()));
    this.sky.position.copy(wp); this.stars.position.copy(wp);
    if (this.sunDir) this.sunGlow.position.copy(wp).addScaledVector(this.sunDir, 480);
    for (const pr of [this.rain, this.snow]) {
      if (!pr.o.visible) continue;
      pr.uni.uCam.value.copy(wp); pr.uni.uTime.value = this.time % 400;
      if (pr === this.rain) pr.uni.uVel.value.set(-(carState?.vx || 0) * 0.7 + 1.5, -15, -(carState?.vz || 0) * 0.7);
      else pr.uni.uVel.value.set(0.8 - (carState?.vx || 0) * 0.5, -2.6, 0.4 - (carState?.vz || 0) * 0.5);
    }
    this.gl.setRenderTarget(this.rt);
    this.gl.render(this.scene, cam);
    this.gl.setRenderTarget(null);
    this.gl.render(this.postScene, this.postCam);
  }
}
