/**
 * Astronomical calculations for MersadScript / Via 0.5:
 * ecliptic planet longitudes, retrograde motion, moon phase, and next moon events.
 */

const RAD = Math.PI / 180;
const norm = (x: number): number => ((x % 360) + 360) % 360;
const cent = (ms: number): number => (ms / 864e5 + 2440587.5 - 2451545) / 36525;

const EL: Record<string, readonly number[]> = {
  mercury: [0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.2503235, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081],
  venus: [0.72333566, 0.0000039, 0.00677672, -0.00004107, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418],
  earth: [1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0],
  mars: [1.52371034, 0.00001847, 0.0933941, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343],
  jupiter: [5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106],
  saturn: [9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794],
  uranus: [19.18916464, -0.00196176, 0.04725744, -0.00004397, 0.77263783, -0.00242939, 313.23810451, 428.48202785, 170.9542763, 0.40805281, 74.01692503, 0.04240589],
  neptune: [30.06992276, 0.00026291, 0.00859048, 0.00005105, 1.77004347, 0.00035372, -55.12002969, 218.45945325, 44.96476227, -0.32241464, 131.78422574, -0.00508664],
  pluto: [39.48211675, -0.00031596, 0.2488273, 0.0000517, 17.14001206, 0.00004818, 238.92903833, 145.20780515, 224.06891629, -0.04062942, 110.30393684, -0.01183482],
};

export const ASTRO_BODIES = ["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"] as const;

export const ASTRO_BODY_AR: Record<string, string> = {
  "الشمس": "sun", "شمس": "sun",
  "القمر": "moon", "قمر": "moon",
  "عطارد": "mercury",
  "الزهرة": "venus", "الزهره": "venus", "زهرة": "venus",
  "المريخ": "mars", "مريخ": "mars",
  "المشتري": "jupiter", "مشتري": "jupiter",
  "زحل": "saturn",
  "أورانوس": "uranus", "اورانوس": "uranus",
  "نبتون": "neptune",
  "بلوتو": "pluto",
};

export function resolveAstroBody(name: string): string {
  const s = name.trim().toLowerCase();
  const mapped = ASTRO_BODY_AR[s] ?? s;
  if (!ASTRO_BODIES.includes(mapped as any)) {
    throw new Error(`Unknown celestial body: "${name}"`);
  }
  return mapped;
}

function helio(name: string, T: number): [number, number, number] {
  const k = EL[name];
  const a = k[0] + k[1] * T;
  const e = k[2] + k[3] * T;
  const I = (k[4] + k[5] * T) * RAD;
  const L = k[6] + k[7] * T;
  const peri = k[8] + k[9] * T;
  const node = k[10] + k[11] * T;
  const w = (peri - node) * RAD;
  const O = node * RAD;
  const M = norm(L - peri) * RAD;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) {
    E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  }
  const x = a * (Math.cos(E) - e);
  const y = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
  return [
    (cw * cO - sw * sO * cI) * x + (-sw * cO - cw * sO * cI) * y,
    (cw * sO + sw * cO * cI) * x + (-sw * sO + cw * cO * cI) * y,
    sw * sI * x + cw * sI * y,
  ];
}

const precess = (lon: number, T: number) => norm(lon + 1.396971 * T);

function moonLon(T: number): number {
  const s = (x: number) => Math.sin(x * RAD);
  const L = 218.3164477 + 481267.88123421 * T;
  const D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T;
  const m = 134.9633964 + 477198.8675055 * T;
  const F = 93.272095 + 483202.0175233 * T;
  return norm(
    L + 6.288774 * s(m) + 1.274027 * s(2 * D - m) + 0.658314 * s(2 * D) + 0.213618 * s(2 * m) - 0.185116 * s(M)
    - 0.114332 * s(2 * F) + 0.058793 * s(2 * D - 2 * m) + 0.057066 * s(2 * D - M - m) + 0.053322 * s(2 * D + m) + 0.045758 * s(2 * D - M)
    - 0.040923 * s(M - m) - 0.03472 * s(D) - 0.030383 * s(M + m) + 0.015327 * s(2 * D - 2 * F) - 0.012528 * s(m + 2 * F)
    + 0.01098 * s(m - 2 * F) + 0.010675 * s(4 * D - m) + 0.010034 * s(3 * m) + 0.008548 * s(4 * D - 2 * m) - 0.007888 * s(2 * D + M - m)
    - 0.006766 * s(2 * D + M) - 0.005163 * s(D - m) + 0.004987 * s(D + M) + 0.004036 * s(2 * D - M + m) + 0.003994 * s(2 * D + 2 * m)
    + 0.003861 * s(4 * D) + 0.003665 * s(2 * D - 3 * m) - 0.002689 * s(M - 2 * m) - 0.002602 * s(2 * D - m + 2 * F) + 0.002390 * s(2 * D - M - 2 * m)
    - 0.002348 * s(D + m) + 0.002236 * s(2 * D - 2 * M) - 0.00212 * s(M + 2 * m) - 0.002069 * s(2 * M)
  );
}

export function planetLongitude(body: string, rawMs: number, helioView = false): number {
  const ms = rawMs > 1e11 ? rawMs : rawMs * 1000;
  const T = cent(ms);
  if (body === "moon") return moonLon(T);
  if (helioView) {
    if (body === "sun") return 0;
    const [x, y] = helio(body === "earth" ? "earth" : body, T);
    return precess(Math.atan2(y, x) / RAD, T);
  }
  const [ex, ey] = helio("earth", T);
  if (body === "sun") return precess(Math.atan2(-ey, -ex) / RAD, T);
  const [x, y] = helio(body, T);
  return precess(Math.atan2(y - ey, x - ex) / RAD, T);
}

export function moonPhaseAt(rawMs: number): number {
  const ms = rawMs > 1e11 ? rawMs : rawMs * 1000;
  return norm(planetLongitude("moon", ms) - planetLongitude("sun", ms)) / 360;
}

const SYNODIC_MS = 29.530589 * 864e5;

export function nextMoonAt(rawMs: number, phase: number): number {
  const ms = rawMs > 1e11 ? rawMs : rawMs * 1000;
  const want = ((phase % 1) + 1) % 1;
  let t = ms + (((want - moonPhaseAt(ms)) % 1 + 1) % 1) * SYNODIC_MS;
  for (let i = 0; i < 6; i++) {
    let d = moonPhaseAt(t) - want;
    d -= Math.round(d);
    t -= d * SYNODIC_MS;
  }
  if (t <= ms) return nextMoonAt(ms + 3 * 864e5, phase);
  return t;
}

export function isRetrogradeAt(body: string, rawMs: number): boolean {
  if (body === "sun" || body === "moon") return false;
  const ms = rawMs > 1e11 ? rawMs : rawMs * 1000;
  let d = planetLongitude(body, ms + 432e5) - planetLongitude(body, ms - 432e5);
  d -= 360 * Math.round(d / 360);
  return d < 0;
}
