// Surface kinds: mu = grip, rr = rolling resistance coefficient, col = road colour (gamma space)
export const SURF = {
  asphalt: { mu: 0.95, rr: 0.014, col: [0.27, 0.27, 0.28], name: '碎裂柏油' },
  slabs: { mu: 0.95, rr: 0.016, col: [0.47, 0.46, 0.43], name: '水泥板路' },
  gravel: { mu: 0.72, rr: 0.032, col: [0.52, 0.47, 0.38], name: '碎石路' },
  dirt: { mu: 0.78, rr: 0.038, col: [0.42, 0.32, 0.22], name: '土路' },
  mud: { mu: 0.45, rr: 0.10, col: [0.36, 0.27, 0.18], name: '泥泞路' },
  snow: { mu: 0.30, rr: 0.05, col: [0.78, 0.80, 0.84], name: '积雪路' },
  grass: { mu: 0.55, rr: 0.07, col: [0.30, 0.34, 0.15], name: '草地' },
};

// Each level is fully data-driven; all are unlocked from the start.
export const LEVELS = [
  {
    id: 'village', name: '村口土路', ru: 'ДЕРЕВЕНСКАЯ ДОРОГА',
    desc: '秋天的阴天。碎石、烂柏油，路边有奶牛和木屋。热身关。',
    par: 21,
    length: 2600, time: 150, cpEvery: 650, cpBonus: 45,
    tod: 'day', weather: 'clear', theme: 'village', offroad: 'grass',
    pattern: ['gravel', 'asphalt', 'dirt', 'asphalt'], width: 6.2,
    pothole: 0.35, curv: 0.45, hills: 3.5, fordChance: 0, traffic: 2.0, cows: 2.5, obstacles: 1.5, wet: 0,
  },
  {
    id: 'broken', name: '烂柏油国道', ru: 'РАЗБИТЫЙ АСФАЛЬТ',
    desc: '对向来车不少，坑一个接一个，水泥板接缝“哐当哐当”。',
    par: 24,
    length: 3200, time: 150, cpEvery: 800, cpBonus: 50,
    tod: 'day', weather: 'clear', theme: 'highway', offroad: 'grass',
    pattern: ['asphalt', 'slabs', 'asphalt', 'slabs'], width: 7.2,
    pothole: 0.9, curv: 0.35, hills: 4, fordChance: 0, traffic: 6, cows: 0.6, obstacles: 2.5, wet: 0,
  },
  {
    id: 'ford', name: '过河', ru: 'БРОД',
    desc: '下雨。路被河截断，必须蹚水过去，别熄火。',
    par: 16,
    length: 2800, time: 170, cpEvery: 700, cpBonus: 50,
    tod: 'day', weather: 'rain', theme: 'forest', offroad: 'grass',
    pattern: ['dirt', 'gravel', 'dirt'], width: 5.6,
    pothole: 0.5, curv: 0.6, hills: 5, fordChance: 0.9, traffic: 1.0, cows: 1.0, obstacles: 2, wet: 1,
  },
  {
    id: 'mud', name: '泥泞季', ru: 'РАСПУТИЦА',
    desc: '大雾，烂泥，车辙。抓地力很低，油门要温柔。',
    par: 13,
    length: 2400, time: 200, cpEvery: 600, cpBonus: 60,
    tod: 'dawn', weather: 'fog', theme: 'field', offroad: 'mud',
    pattern: ['mud', 'dirt', 'mud'], width: 5.2,
    pothole: 0.6, curv: 0.7, hills: 6, fordChance: 0.25, traffic: 0.5, cows: 2, obstacles: 2, wet: 1,
  },
  {
    id: 'night', name: '夜班货运', ru: 'НОЧНОЙ РЕЙС',
    desc: '深夜，大灯只照得到前面十几米。大货车迎面而来。',
    par: 20,
    length: 3600, time: 190, cpEvery: 900, cpBonus: 55,
    tod: 'night', weather: 'clear', theme: 'highway', offroad: 'grass',
    pattern: ['asphalt', 'slabs', 'asphalt', 'gravel'], width: 7.0,
    pothole: 0.8, curv: 0.55, hills: 5, fordChance: 0.1, traffic: 5, cows: 1.5, obstacles: 3, wet: 0,
  },
  {
    id: 'winter', name: '冰雪路', ru: 'ЗИМНИК',
    desc: '大雪，路面像冰。后驱老车随时会甩尾。',
    par: 15,
    length: 3000, time: 190, cpEvery: 750, cpBonus: 55,
    tod: 'day', weather: 'snow', theme: 'winter', offroad: 'snow',
    pattern: ['snow', 'snow', 'asphalt'], width: 6.4,
    pothole: 0.25, curv: 0.6, hills: 5, fordChance: 0, traffic: 2.5, cows: 0.4, obstacles: 2, wet: 0,
  },
  {
    id: 'city', name: '赫鲁晓夫楼群', ru: 'ПАНЕЛЬКИ',
    desc: '黄昏，灰色板楼、公交站、迎面的公交车。路面全是补丁。',
    par: 20,
    length: 3000, time: 170, cpEvery: 750, cpBonus: 50,
    tod: 'dusk', weather: 'clear', theme: 'city', offroad: 'dirt',
    pattern: ['asphalt', 'slabs', 'asphalt'], width: 8.0,
    pothole: 0.75, curv: 0.3, hills: 2, fordChance: 0, traffic: 7, cows: 0.2, obstacles: 3.5, wet: 0.2,
  },
  {
    id: 'hell', name: '地狱公路', ru: 'ДОРОГА В АД',
    desc: '终极挑战：一切都来：烂路、雨夜、河、泥、车流。祝你好运，兄弟。',
    par: 18,
    length: 5200, time: 240, cpEvery: 800, cpBonus: 50,
    tod: 'dusk', weather: 'rain', theme: 'village', offroad: 'mud',
    pattern: ['asphalt', 'gravel', 'mud', 'slabs', 'dirt', 'asphalt'], width: 6.0,
    pothole: 1.0, curv: 0.85, hills: 7, fordChance: 0.4, traffic: 5, cows: 2.5, obstacles: 4, wet: 1,
  },
];

// Pace-derived rules: `par` is the average speed (m/s) of a clean run. Time limit = 1.35 x par time,
// each checkpoint refunds 25% of the par time of one segment, and 3 stars need finishing within the par time.
for (const lv of LEVELS) {
  lv.parTime = Math.round(lv.length / lv.par);
  lv.time = Math.round((lv.parTime * 1.35) / 5) * 5;
  lv.cpBonus = Math.round((lv.cpEvery / lv.par) * 0.25);
}

export const FREE = {
  id: 'free', name: '自由驾驶', ru: 'СВОБОДНАЯ ЕЗДА',
  desc: '无尽的烂路，想去哪儿就去哪儿。',
  length: 0, time: 0, cpEvery: 0, cpBonus: 0,
  tod: 'day', weather: 'clear', theme: 'village', offroad: 'grass',
  pattern: ['asphalt', 'gravel', 'slabs', 'dirt', 'asphalt', 'mud'], randomPattern: true, width: 6.4,
  pothole: 0.6, curv: 0.5, hills: 4.5, fordChance: 0.25, traffic: 3, cows: 1.5, obstacles: 2, wet: 0,
};

export const WEATHERS = [
  ['clear', '阴天'], ['rain', '下雨'], ['fog', '大雾'], ['snow', '下雪'],
];
export const TODS = [
  ['day', '白天'], ['dawn', '清晨'], ['dusk', '黄昏'], ['night', '深夜'],
];
export const THEMES = [
  ['village', '乡村'], ['highway', '国道'], ['forest', '森林'], ['field', '田野'], ['city', '板楼'], ['winter', '冬林'],
];

// Atmosphere: colours are in display (gamma) space because colour management is disabled.
export function atmosphere(level) {
  const A = {
    day: { top: [0.46, 0.53, 0.58], hor: [0.74, 0.75, 0.72], hemiS: [0.78, 0.8, 0.82], hemiG: [0.34, 0.3, 0.24], hemi: 1.0, sun: [1, 0.92, 0.78], sunI: 1.0, sunDir: [0.4, 0.8, 0.3], fog: 0.0062, exp: 1, lights: false },
    dawn: { top: [0.34, 0.4, 0.5], hor: [0.82, 0.7, 0.62], hemiS: [0.62, 0.64, 0.7], hemiG: [0.3, 0.26, 0.24], hemi: 0.85, sun: [1, 0.78, 0.6], sunI: 0.7, sunDir: [0.7, 0.35, 0.3], fog: 0.0078, exp: 0.95, lights: false },
    dusk: { top: [0.22, 0.2, 0.3], hor: [0.86, 0.5, 0.32], hemiS: [0.55, 0.45, 0.5], hemiG: [0.25, 0.18, 0.16], hemi: 0.75, sun: [1, 0.5, 0.28], sunI: 0.9, sunDir: [-0.8, 0.22, 0.3], fog: 0.0085, exp: 0.9, lights: true },
    night: { top: [0.015, 0.025, 0.06], hor: [0.06, 0.07, 0.11], hemiS: [0.22, 0.27, 0.42], hemiG: [0.1, 0.1, 0.13], hemi: 1.0, sun: [0.4, 0.5, 0.8], sunI: 0.22, sunDir: [-0.3, 0.8, -0.3], fog: 0.0105, exp: 0.9, lights: true },
  };
  const a = JSON.parse(JSON.stringify(A[level.tod] || A.day));
  const lum = level.tod === 'night' ? 0.35 : level.tod === 'dusk' ? 0.7 : 1;
  const mix = (c, t, k) => c.map((v, i) => v + (t[i] - v) * k);
  const w = level.weather;
  a.grade = { sat: 0.7, tint: [1.0, 0.98, 0.9], contrast: 1.12, grain: 0.1, vig: 0.55, lift: 0.0 };
  if (w === 'rain') {
    a.top = mix(a.top, [0.3, 0.33, 0.35].map((v) => v * lum), 0.75);
    a.hor = mix(a.hor, [0.46, 0.48, 0.48].map((v) => v * lum), 0.8);
    a.hemi *= 0.8; a.sunI *= 0.25; a.fog *= 1.9;
    a.grade.sat = 0.55; a.grade.tint = [0.92, 0.98, 1.0];
  } else if (w === 'fog') {
    a.top = mix(a.top, [0.6, 0.62, 0.6].map((v) => v * lum), 0.8);
    a.hor = mix(a.hor, [0.66, 0.67, 0.64].map((v) => v * lum), 0.9);
    a.fog *= 3.2; a.sunI *= 0.3;
    a.grade.sat = 0.5;
  } else if (w === 'snow') {
    a.top = mix(a.top, [0.72, 0.75, 0.78].map((v) => v * lum), 0.8);
    a.hor = mix(a.hor, [0.82, 0.84, 0.86].map((v) => v * lum), 0.85);
    a.hemiG = mix(a.hemiG, [0.7, 0.72, 0.75].map((v) => v * lum), 0.8);
    a.fog *= 2.2; a.sunI *= 0.35;
    a.grade.sat = 0.45; a.grade.tint = [0.94, 0.98, 1.04];
  }
  if (level.tod === 'night') { a.grade.grain = 0.14; a.grade.sat = 0.5; a.grade.lift = 0.025; }
  a.fogColor = a.hor.slice();
  return a;
}
