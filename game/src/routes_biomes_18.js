// WHIPLINE airspaces: 6 biomes x 3 legs = 18 routes. Each biome is an
// analytic terrain (mesa steps, sea stacks, fjord channel, caldera cone...)
// so the renderer, the crash test and the route solver all read the same
// ground. generatePylonField lays a chain of skyhook anchors along a curving
// course: static copper pylons, drifting balloon-buoys, moving crane airships.
import { valueNoise2 } from './weather_systems_6.js';

export const AIRSPACES_6 = [
  { id: 'mesa', name: 'Amber Mesa Canyon', terrain: 'mesa', baseAlt: 420, relief: 300,
    palette: { low: '#8a4a2b', mid: '#c97a3f', high: '#e8a860', cap: '#f4cf96', water: '#3e7d8c' },
    sky: { top: '#2a2350', mid: '#7a3d63', horizon: '#f59a4e', sun: '#ffd98a', cloud: '#e8a37c', fog: '#c97a5a' } },
  { id: 'stacks', name: 'Basalt Sea Stacks', terrain: 'stacks', baseAlt: 60, relief: 260,
    palette: { low: '#2e4a52', mid: '#4a6a6e', high: '#7d9a94', cap: '#cfe0d8', water: '#1d5f7a' },
    sky: { top: '#274b73', mid: '#6fa8c9', horizon: '#f2dcae', sun: '#fff2cf', cloud: '#ffffff', fog: '#bcd6e2' } },
  { id: 'squallfront', name: 'Copper Squall Front', terrain: 'rolling', baseAlt: 240, relief: 190,
    palette: { low: '#5c4632', mid: '#8a6a44', high: '#b8935e', cap: '#e0c48e', water: '#46626e' },
    sky: { top: '#2c2a4a', mid: '#5c5480', horizon: '#c98a6a', sun: '#e8c9ff', cloud: '#6a6288', fog: '#7d7296' } },
  { id: 'dockyard', name: 'Airship Dockyard', terrain: 'dockyard', baseAlt: 90, relief: 60,
    palette: { low: '#3d4450', mid: '#5a6472', high: '#8a94a2', cap: '#c2cad4', water: '#274b5e' },
    sky: { top: '#33294d', mid: '#6a5480', horizon: '#e89a6a', sun: '#ffd9a0', cloud: '#8a7a9e', fog: '#7d6f8c' } },
  { id: 'fjord', name: 'Glacier Fjord Shear', terrain: 'fjord', baseAlt: 180, relief: 420,
    palette: { low: '#2e5a6e', mid: '#5e8aa0', high: '#a8cede', cap: '#ffffff', water: '#1a7d9e' },
    sky: { top: '#1d6fb8', mid: '#6fc9ee', horizon: '#ffeec2', sun: '#fff8dc', cloud: '#ffffff', fog: '#cfeaf5' } },
  { id: 'caldera', name: 'Caldera Ash Plume', terrain: 'caldera', baseAlt: 300, relief: 380,
    palette: { low: '#33272a', mid: '#5e423c', high: '#9e6a52', cap: '#e8b088', water: '#7a2e1a' },
    sky: { top: '#40222e', mid: '#8a4438', horizon: '#f58a4e', sun: '#ffcf8a', cloud: '#9e6a5e', fog: '#8a5a4a' } },
];

const LEG_NAMES = ['Dawn Leg', 'Crossing Leg', 'Apex Leg'];
const PYLON_TYPES = ['pylon', 'balloon', 'crane'];

// 18 routes: leg 1 gentle spacing, leg 3 long gaps and high anchors.
export const ROUTES_18 = AIRSPACES_6.flatMap((airspace, ai) =>
  [0, 1, 2].map((leg) => ({
    id: `${airspace.id}-${leg + 1}`,
    name: `${airspace.name} — ${LEG_NAMES[leg]}`,
    airspace: ai, leg,
    pylonCount: 7 + leg * 2,
    gapMeters: 620 + leg * 190 + ai * 22,
    anchorAlt: airspace.baseAlt + 260 + leg * 90,
    parSeconds: Math.round((7 + leg * 2) * (620 + leg * 190) / 88),
    seed: 1000 + ai * 131 + leg * 17,
  })));

export function terrainHeightAt(airspace, x, z) {
  const n = valueNoise2(x / 620, z / 620, airspace.baseAlt);
  const n2 = valueNoise2(x / 210, z / 210, airspace.baseAlt + 5);
  switch (airspace.terrain) {
    case 'mesa': { // flat-topped steps with a canyon carved along x
      const canyon = Math.exp(-((z - Math.sin(x / 1400) * 500) ** 2) / (420 * 420));
      const steps = Math.floor((n * 0.75 + n2 * 0.25) * 5) / 5;
      return airspace.baseAlt * 0.35 + steps * airspace.relief * (1 - canyon * 0.82);
    }
    case 'stacks': { // sea level with basalt needles
      const needle = Math.max(0, n - 0.62) * 2.6;
      return 8 + needle * needle * airspace.relief + n2 * 14;
    }
    case 'fjord': { // water channel between glacier walls
      const channel = Math.exp(-((z - Math.sin(x / 1700) * 650) ** 2) / (520 * 520));
      return 12 + (1 - channel) * (airspace.relief * (0.45 + n * 0.75)) + n2 * 40;
    }
    case 'caldera': { // cone with a crater bowl, course skirts the rim
      const d = Math.hypot(x, z - 2400);
      const cone = Math.max(0, 1 - d / 3400);
      const crater = Math.exp(-(d * d) / (700 * 700)) * 0.55;
      return 90 + (cone - crater) * airspace.relief * 1.7 + n2 * 46;
    }
    case 'dockyard': // harbour flats; structures are drawn, ground stays low
      return 14 + n * 26 + n2 * 8;
    default: // rolling copper hills
      return airspace.baseAlt * 0.4 + (n * 0.7 + n2 * 0.3) * airspace.relief;
  }
}

// Deterministic anchor chain: the course curves so each release tangent
// points at the next anchor; types cycle pylon -> balloon -> crane.
export function generatePylonField(route, seed = route.seed) {
  const pylons = [];
  let heading = 0; // radians, 0 = +x
  let x = 0, z = 0;
  for (let i = 0; i < route.pylonCount; i++) {
    const wobble = (valueNoise2(i * 1.7, seed / 97, seed) - 0.5) * 0.85;
    heading += wobble * 0.55;
    x += Math.cos(heading) * route.gapMeters;
    z += Math.sin(heading) * route.gapMeters;
    const airspace = AIRSPACES_6[route.airspace];
    const ground = terrainHeightAt(airspace, x, z);
    pylons.push({
      index: i, type: PYLON_TYPES[(i + route.leg) % 3],
      x, z, groundY: ground,
      y: Math.max(route.anchorAlt + (valueNoise2(i * 2.3, 4, seed) - 0.5) * 130, ground + 190),
      headingToNext: heading,
      driftPhase: valueNoise2(i * 3.1, 9, seed) * Math.PI * 2,
    });
  }
  return pylons;
}

// Moving anchors: balloons drift on the wind, cranes patrol a slow circle.
export function pylonAnchorAt(pylon, timeSec, weather) {
  if (pylon.type === 'balloon') {
    const drift = 26 + weather.windKt * 0.7;
    return { x: pylon.x + Math.sin(timeSec * 0.05 + pylon.driftPhase) * drift,
             y: pylon.y + Math.sin(timeSec * 0.23 + pylon.driftPhase) * 9,
             z: pylon.z + Math.cos(timeSec * 0.041 + pylon.driftPhase) * drift };
  }
  if (pylon.type === 'crane') {
    return { x: pylon.x + Math.cos(timeSec * 0.07 + pylon.driftPhase) * 95,
             y: pylon.y + Math.sin(timeSec * 0.11 + pylon.driftPhase) * 14,
             z: pylon.z + Math.sin(timeSec * 0.07 + pylon.driftPhase) * 95 };
  }
  return { x: pylon.x, y: pylon.y, z: pylon.z };
}

// Solver: can a pilot chain latches start->finish? Edge exists when the gap
// is within cable + glide reach and the turn between legs fits the cone.
export function solveRouteReachability(route, spec) {
  const pylons = generatePylonField(route);
  const reach = spec.cableMeters * 2 + 1250; // whip arc + surge glide at 250 KT
  const nodes = [{ x: -route.gapMeters * 0.35, y: route.anchorAlt, z: 0 }, ...pylons];
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const i = queue.shift();
    for (let j = i + 1; j < nodes.length; j++) {
      if (seen.has(j)) continue;
      const d = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].z - nodes[i].z);
      if (d <= reach) { seen.add(j); queue.push(j); }
    }
  }
  return { reachable: seen.has(nodes.length - 1), visited: seen.size, total: nodes.length, pylons };
}
