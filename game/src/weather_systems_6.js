// WHIPLINE weather: 6 systems, each a measurable delta on the flight model.
// sampleWindAndThermalVector returns the air motion at a point; the physics
// step adds it to the aircraft, the squall charges a latched cable, ice adds
// drag, the microburst pushes down hard enough to threaten a cable snap.
export const WEATHER_PROFILES_6 = [
  { id: 'tailwind', name: 'Clear Tailwind', windKt: 18, windFromDeg: 250, thermalMs: 0.6, turbulence: 0.15, dragScale: 1, arcChargeRate: 0, downdraftMs: 0,
    sky: { top: '#2b5ea7', mid: '#7fb2dd', horizon: '#f2d9a7', sun: '#fff3cf', cloud: '#ffffff', fog: '#cfe0ee' }, blurb: 'Free knots down the course' },
  { id: 'shear', name: 'Crosswind Shear', windKt: 34, windFromDeg: 160, thermalMs: 0.2, turbulence: 0.55, dragScale: 1.02, arcChargeRate: 0, downdraftMs: 0,
    sky: { top: '#3a4a6b', mid: '#8d9db8', horizon: '#e8c9a0', sun: '#ffe9bd', cloud: '#dfe6ef', fog: '#b9c4d4' }, blurb: 'Cables bow sideways, aim upwind' },
  { id: 'thermal', name: 'Thermal Updraft', windKt: 8, windFromDeg: 90, thermalMs: 6.5, turbulence: 0.3, dragScale: 0.99, arcChargeRate: 0, downdraftMs: 0,
    sky: { top: '#1f6fb4', mid: '#6fc3e8', horizon: '#ffe9b8', sun: '#fff7d6', cloud: '#ffffff', fog: '#d7ecf5' }, blurb: 'Rising columns lift the tether free' },
  { id: 'squall', name: 'Lightning Squall', windKt: 26, windFromDeg: 205, thermalMs: 1.2, turbulence: 0.8, dragScale: 1.05, arcChargeRate: 0.45, downdraftMs: 1.5,
    sky: { top: '#232038', mid: '#4c4470', horizon: '#9a7ba8', sun: '#cfc4ff', cloud: '#565073', fog: '#6d6488' }, blurb: 'Latched cable drinks ARC-CHARGE' },
  { id: 'icemist', name: 'Ice-Mist Inversion', windKt: 12, windFromDeg: 320, thermalMs: -0.4, turbulence: 0.25, dragScale: 1.22, arcChargeRate: 0, downdraftMs: 0.5,
    sky: { top: '#5d7d99', mid: '#a8c3d4', horizon: '#e9f2f2', sun: '#f4fbff', cloud: '#eef6f8', fog: '#d9e7ec' }, blurb: 'Frost drag eats the surge' },
  { id: 'microburst', name: 'Typhoon Microburst', windKt: 44, windFromDeg: 130, thermalMs: -1, turbulence: 1.15, dragScale: 1.08, arcChargeRate: 0.12, downdraftMs: 9,
    sky: { top: '#1c2733', mid: '#3d5266', horizon: '#7e97a3', sun: '#bcd2da', cloud: '#46586a', fog: '#5d7282' }, blurb: 'Downdraft slams, cables snap' },
];

const KT_TO_MS = 0.514444;

// Deterministic value noise from integer lattice hashing: same seed, same air.
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function valueNoise2(x, z, seed = 1) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

// Air motion at a world point: steady wind + thermal columns + turbulence +
// microburst downdraft core. Returns metres/second on each axis.
export function sampleWindAndThermalVector(weather, pos, timeSec, seed = 1) {
  const from = (weather.windFromDeg * Math.PI) / 180;
  const windMs = weather.windKt * KT_TO_MS;
  let x = -Math.sin(from) * windMs;
  let z = Math.cos(from) * windMs;
  // Thermal columns: smooth blobs of rising air on a 700 m lattice.
  const blob = valueNoise2(pos.x / 700, pos.z / 700, seed + 7);
  let y = weather.thermalMs * Math.max(0, blob - 0.45) * 2.2;
  // Turbulence: time-varying gusts, amplitude from the profile.
  const gust = valueNoise2(pos.x / 260 + timeSec * 0.35, pos.z / 260 - timeSec * 0.22, seed + 13) - 0.5;
  x += gust * weather.turbulence * 9;
  z += (valueNoise2(pos.z / 300 - timeSec * 0.3, pos.x / 300, seed + 29) - 0.5) * weather.turbulence * 9;
  y += gust * weather.turbulence * 3.2;
  // Microburst core: a descending column that drifts slowly with the wind.
  if (weather.downdraftMs > 0) {
    const cx = Math.sin(timeSec * 0.013 + seed) * 900, cz = Math.cos(timeSec * 0.011 + seed * 2) * 900;
    const d2 = (pos.x - cx) ** 2 + (pos.z - cz) ** 2;
    y -= weather.downdraftMs * Math.exp(-d2 / (520 * 520));
  }
  return { x, y, z };
}

// ARC-CHARGE: while latched inside a squall the conductive cable stores
// charge 0..1; release multiplies the surge by (1 + 0.45 * charge).
export function arcChargeStep(weather, latched, charge, dt) {
  if (!latched) return Math.max(0, charge - dt * 0.25);
  return Math.min(1, charge + weather.arcChargeRate * dt);
}
export function arcSurgeMultiplier(charge) { return 1 + 0.45 * charge; }
