// WHIPLINE headless verification: determinism, route solver, weather deltas,
// upgrade monotonicity, rival finishes, mission reachability, tether physics.
// Run: node verify_flight_engine.mjs   (exit 1 on any failure)
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { AIRCRAFT_FLEET_6, UPGRADE_SYSTEMS_4, applyUpgrades, performanceIndex } from './game/src/aircraft_catalog_6.js';
import { WEATHER_PROFILES_6, sampleWindAndThermalVector } from './game/src/weather_systems_6.js';
import { AIRSPACES_6, ROUTES_18, generatePylonField, solveRouteReachability } from './game/src/routes_biomes_18.js';
import {
  createAircraftState, stepAircraftPhysics, stepWakeRings, computeCentrifugalG,
  releaseSkyhook, emitSonicWakeRing, applyWakeRingsToAircraft, speedKt, KT,
} from './game/src/flight_physics_tether.js';
import { RIVAL_PILOTS_6, stepRivalPilotAI } from './game/src/rival_pilots_ai_6.js';
import { GAME_MODES_4, MISSIONS_12, evaluateAllMissions } from './game/src/missions_modes_12x4.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};
const DT = 1 / 60;
const midSpec = applyUpgrades(AIRCRAFT_FLEET_6[0], [1, 1, 1, 1]);

function makeEnv(routeIndex, weatherIndex, wakeRings = []) {
  const route = ROUTES_18[routeIndex];
  return {
    route, weather: WEATHER_PROFILES_6[weatherIndex],
    airspace: AIRSPACES_6[route.airspace],
    pylons: generatePylonField(route), wakeRings, seed: route.seed,
  };
}

// 1. Determinism: scripted 90 s sortie, twice, byte-identical state hash.
function scriptedSortie() {
  const env = makeEnv(1, 3);
  const state = createAircraftState(-530, env.route.anchorAlt + 30, 0, 0, 168);
  const rival = createAircraftState(-600, env.route.anchorAlt + 60, 90, 0, 162);
  const progress = { nextIndex: 0 };
  for (let step = 0; step < 5400; step++) {
    env.timeSec = step * DT;
    const t = step * DT;
    const input = {
      pitch: Math.sin(t * 0.4) * 0.5, roll: Math.sin(t * 0.23) * 0.8,
      throttleDelta: Math.sin(t * 0.1), latch: step % 420 === 200, release: step % 420 === 330,
    };
    stepAircraftPhysics(state, midSpec, input, env, DT);
    const rInput = stepRivalPilotAI(rival, midSpec, RIVAL_PILOTS_6[0],
      { pylons: env.pylons, timeSec: env.timeSec, weather: env.weather, progress, airspace: env.airspace });
    stepAircraftPhysics(rival, midSpec, rInput, env, DT);
    stepWakeRings(env.wakeRings, DT);
  }
  return createHash('sha256').update(JSON.stringify({ state, rival, progress })).digest('hex');
}
const hashA = scriptedSortie(), hashB = scriptedSortie();
check('determinism: identical state hash across 2 runs', hashA === hashB, hashA.slice(0, 16));

// 2. Route solver: 18/18 chains reachable with a mid-tier airframe.
let reachable = 0;
for (const route of ROUTES_18) {
  const solved = solveRouteReachability(route, midSpec);
  if (solved.reachable) reachable++;
  else console.log(`  unreachable: ${route.id} visited ${solved.visited}/${solved.total}`);
}
check('route solver: 18/18 routes reachable', reachable === 18, `${reachable}/18`);

// 3. Weather: 6 systems, pairwise-different measured effect on a 25 s flight.
const weatherOutcomes = WEATHER_PROFILES_6.map((weather, wi) => {
  const env = makeEnv(13, wi);
  const state = createAircraftState(0, 900, 0, 0, 175);
  for (let step = 0; step < 1500; step++) {
    env.timeSec = step * DT;
    stepAircraftPhysics(state, midSpec,
      { pitch: 0.08, roll: 0.25, throttleDelta: 0, latch: false, release: false }, env, DT);
  }
  const air = sampleWindAndThermalVector(weather, { x: 400, y: 800, z: -300 }, 12, 7);
  return { id: weather.id, x: state.pos.x, y: state.pos.y, z: state.pos.z, kt: speedKt(state), air };
});
let weatherPairsDistinct = 0, weatherPairs = 0;
for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
  weatherPairs++;
  const a = weatherOutcomes[i], b = weatherOutcomes[j];
  if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 12 || Math.abs(a.kt - b.kt) > 1.5) weatherPairsDistinct++;
}
check('weather: 6 systems give distinct flight deltas', weatherPairsDistinct === weatherPairs,
  weatherOutcomes.map((o) => `${o.id}:${o.kt.toFixed(0)}kt@${o.y.toFixed(0)}m`).join(' '));

// 4. Upgrades: every tier of every system raises performance, all 6 airframes.
let monotoneSteps = 0, totalSteps = 0;
for (const aircraft of AIRCRAFT_FLEET_6) {
  for (let system = 0; system < 4; system++) {
    let prev = -Infinity;
    for (let tier = 0; tier <= 3; tier++) {
      const tiers = [0, 0, 0, 0]; tiers[system] = tier;
      const index = performanceIndex(applyUpgrades(aircraft, tiers));
      if (tier > 0) { totalSteps++; if (index > prev) monotoneSteps++; }
      prev = index;
    }
  }
}
check('upgrades: 6 airframes x 4 systems x 3 tiers monotone',
  monotoneSteps === totalSteps, `${monotoneSteps}/${totalSteps} steps improve`);

// 5. Rivals: each policy finishes a full route on the real physics, no NaN.
const rivalResults = RIVAL_PILOTS_6.map((pilot) => {
  const env = makeEnv(1, 0);
  const spec = applyUpgrades(AIRCRAFT_FLEET_6[pilot.aircraft], [1, 1, 1, 1]);
  const state = createAircraftState(-530, env.route.anchorAlt + 30, 0, 0, 168);
  const progress = { nextIndex: 0 };
  let seconds = 0;
  for (let step = 0; step < 60 * 300 && progress.nextIndex < env.pylons.length; step++) {
    env.timeSec = step * DT; seconds = env.timeSec;
    const input = stepRivalPilotAI(state, spec, pilot,
      { pylons: env.pylons, timeSec: env.timeSec, weather: env.weather, progress, airspace: env.airspace });
    stepAircraftPhysics(state, spec, input, env, DT);
    stepWakeRings(env.wakeRings, DT);
    if (state.crashed) break;
  }
  const finite = [state.pos.x, state.pos.y, state.pos.z, state.speed].every(Number.isFinite);
  return { name: pilot.name, anchors: progress.nextIndex, total: env.pylons.length, seconds, finite, crashed: state.crashed, whips: state.whipCount };
});
for (const r of rivalResults) {
  check(`rival ${r.name} finishes route`, r.anchors >= r.total && r.finite && !r.crashed,
    `${r.anchors}/${r.total} anchors, ${r.whips} whips, ${r.seconds.toFixed(0)}s`);
}

// 6. Tether physics numbers: G formula, orbit bend, surge, snap, wake stall.
const g = computeCentrifugalG(166 * KT, 205);
check('physics: 166 KT on 205 m cable = ~3.6G', Math.abs(g - 3.63) < 0.08, `${g.toFixed(2)}G`);
{
  const env = makeEnv(2, 0);
  const state = createAircraftState(0, 900, 0, 0, 166);
  const anchor = env.pylons[0];
  state.pos = { x: anchor.x, y: anchor.y - 20, z: anchor.z - 205 };
  state.heading = 0; state.roll = 0.9;
  state.latched = { pylonIndex: 0, cableMeters: 205, charge: 0, overGSeconds: 0 };
  const headingBefore = state.heading;
  for (let step = 0; step < 150; step++) {
    env.timeSec = step * DT;
    stepAircraftPhysics(state, midSpec,
      { pitch: 0.15, roll: 0.8, throttleDelta: 0.4, latch: false, release: false }, env, DT);
  }
  check('physics: tether bends heading around anchor', Math.abs(state.heading - headingBefore) > 0.35,
    `heading ${headingBefore.toFixed(2)} -> ${state.heading.toFixed(2)} rad, G ${state.gLoad.toFixed(2)}`);
  const speedBefore = speedKt(state);
  const surge = releaseSkyhook(state, midSpec, env.wakeRings);
  check('physics: release surge in 40-220 KT band', surge > 40 && surge <= 220,
    `+${surge.toFixed(0)} KT (${speedBefore.toFixed(0)} -> ${speedKt(state).toFixed(0)} KT), wake rings ${env.wakeRings.length}`);
}
{
  // Over-G snap: needle at 250 KT on a short cable must snap, not orbit forever.
  const env = makeEnv(2, 0);
  const spec = applyUpgrades(AIRCRAFT_FLEET_6[5], [0, 0, 0, 0]);
  const state = createAircraftState(0, 900, 0, 0, 250);
  const anchor = env.pylons[0];
  state.pos = { x: anchor.x, y: anchor.y - 10, z: anchor.z - 90 };
  state.latched = { pylonIndex: 0, cableMeters: 90, charge: 0, overGSeconds: 0 };
  let snapped = false;
  for (let step = 0; step < 240 && !snapped; step++) {
    env.timeSec = step * DT;
    const events = stepAircraftPhysics(state, spec,
      { pitch: 0, roll: 0.9, throttleDelta: 1, latch: false, release: false }, env, DT);
    if (events.includes('cable-snap')) snapped = true;
  }
  check('physics: over-G cable snaps', snapped, `hull ${(state.hull * 100).toFixed(0)}% after snap`);
}
{
  // Wake ring stalls a rival placed in its path.
  const rings = [];
  const emitter = createAircraftState(0, 800, 0, 0, 200);
  emitSonicWakeRing(emitter, rings, 3.6);
  const victim = createAircraftState(0, 800, 47, 0, 180);
  rings[0].radius = 47;
  const hit = applyWakeRingsToAircraft(victim, rings, DT);
  check('physics: sonic wake ring stalls rival', hit && victim.wakeStallSeconds > 0,
    `wakeStall ${victim.wakeStallSeconds.toFixed(1)}s`);
}
{
  // Stall + fuel: slow flight stalls, full throttle burns the tank down.
  const env = makeEnv(13, 0);
  const state = createAircraftState(0, 1200, 0, 0, 52);
  state.throttle = 0;
  let stalled = false;
  for (let step = 0; step < 240; step++) {
    env.timeSec = step * DT;
    stepAircraftPhysics(state, midSpec,
      { pitch: 0.6, roll: 0, throttleDelta: -1, latch: false, release: false }, env, DT);
    if (state.stalled) stalled = true;
  }
  const fuelBefore = state.fuel;
  state.throttle = 1;
  for (let step = 0; step < 3600; step++) {
    env.timeSec = 10 + step * DT;
    stepAircraftPhysics(state, midSpec,
      { pitch: 0.05, roll: 0, throttleDelta: 0, latch: false, release: false }, env, DT);
  }
  check('physics: stall below stall speed + fuel burn', stalled && state.fuel < fuelBefore - 0.08,
    `stalled=${stalled} fuel ${(fuelBefore * 100).toFixed(0)}% -> ${(state.fuel * 100).toFixed(0)}% in 60 s`);
}

// 7. Missions: a strong sortie earns gold somewhere in each mode; all 12
// missions are reachable (gold attainable with elite stats).
const elite = {
  timeSec: 80, parSeconds: 120, whipCount: 13, bestG: 4.2, wakeStalls: 6,
  cargo: true, landingQuality: 0.92, hull: 0.9, fuel: 0.5, finished: true,
  position: 1, arcReleases: 3, snapCount: 0, apexSeconds: 26,
};
const medals = evaluateAllMissions(elite);
check('missions: 12/12 gold attainable', medals.every((m) => m.level === 3),
  medals.map((m) => `${m.name}:${m.medal}`).join(' '));
check('depth counts: 6/18/6/6/12/4',
  AIRCRAFT_FLEET_6.length === 6 && ROUTES_18.length === 18 && WEATHER_PROFILES_6.length === 6
  && RIVAL_PILOTS_6.length === 6 && MISSIONS_12.length === 12 && GAME_MODES_4.length === 4
  && UPGRADE_SYSTEMS_4.length === 4 && AIRSPACES_6.length === 6);

// 8. Gate hygiene: no network references, no eval, in reachable game files.
const gameFiles = ['game/index.html', ...readdirSync('game/src').map((f) => 'game/src/' + f)];
let dirty = [];
for (const file of gameFiles) {
  const source = readFileSync(file, 'utf8');
  if (/https?:\/\//.test(source) || /\beval\s*\(/.test(source) || /new Function/.test(source)) dirty.push(file);
}
check('gate: no http/eval references in game/', dirty.length === 0, dirty.join(',') || `${gameFiles.length} files clean`);

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
