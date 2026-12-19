// WHIPLINE flight model: throttle/pitch/roll flight with stall, fuel and
// hull, plus the skyhook tether. Latch a pylon, bank around the cable and
// centripetal G builds (1.2-4.8G); hold past the airframe limit and the
// cable snaps; release on the tangent and stored G becomes a Mach Surge
// with a Sonic Wake Ring that stalls any rival it washes over.
import { sampleWindAndThermalVector, arcChargeStep, arcSurgeMultiplier } from './weather_systems_6.js';
import { terrainHeightAt, pylonAnchorAt } from './routes_biomes_18.js';

export const GRAVITY = 9.81;
export const KT = 0.514444; // knots -> m/s

export function createAircraftState(x, y, z, headingRad, speedKt) {
  return {
    pos: { x, y, z }, heading: headingRad, pitch: 0, roll: 0,
    speed: speedKt * KT, throttle: 0.72, fuel: 1, hull: 1,
    latched: null, // { pylonIndex, cableMeters, charge, overGSeconds }
    gLoad: 1, stalled: false, surgeKt: 0, wakeStallSeconds: 0,
    distanceFlown: 0, whipCount: 0, bestG: 0, crashed: false, landed: false,
  };
}

export function noseDirection(state) {
  const cp = Math.cos(state.pitch);
  return { x: Math.cos(state.heading) * cp, y: Math.sin(state.pitch), z: Math.sin(state.heading) * cp };
}
export function speedKt(state) { return state.speed / KT; }
export function headingDeg(state) {
  const d = (Math.atan2(Math.cos(state.heading), -Math.sin(state.heading)) * 180) / Math.PI;
  return ((d % 360) + 360) % 360;
}

// Centripetal load of swinging on a cable: v^2 / (r g), the number the whole
// game is built around. 185 KT on a 150 m cable is 6.1G: too much. On a
// 240 m winch cable it is 3.8G: a perfect whip.
export function computeCentrifugalG(speedMs, cableMeters) {
  return (speedMs * speedMs) / (Math.max(40, cableMeters) * GRAVITY);
}

// Best anchor inside cable range and the latch cone off the nose.
export function findLatchTarget(state, spec, pylons, timeSec, weather) {
  const nose = noseDirection(state);
  let best = null;
  for (const pylon of pylons) {
    const anchor = pylonAnchorAt(pylon, timeSec, weather);
    const dx = anchor.x - state.pos.x, dy = anchor.y - state.pos.y, dz = anchor.z - state.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > spec.cableMeters || dist < 45) continue;
    const cos = (dx * nose.x + dy * nose.y + dz * nose.z) / dist;
    const angleDeg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
    if (angleDeg <= spec.latchConeDeg && (!best || angleDeg < best.angleDeg)) {
      best = { pylon, anchor, dist, angleDeg, cableMeters: spec.cableMeters * 0.96 };
    }
  }
  return best;
}

export function latchSkyhook(state, target) {
  state.latched = {
    pylonIndex: target.pylon.index,
    // The winch pays out to near-full cable so the swing G stays flyable.
    cableMeters: Math.max(120, Math.min(320, Math.max(target.dist, target.cableMeters || target.dist))),
    charge: 0, overGSeconds: 0,
  };
  return 'latch';
}

// Release converts stored G into speed along the tangent and sheds a wake
// ring. Returns the surge in knots for the callout.
export function releaseSkyhook(state, spec, wakeRings) {
  if (!state.latched) return 0;
  const g = computeCentrifugalG(state.speed, state.latched.cableMeters);
  const surgeKt = Math.min(220, Math.max(0, (g - 1) * 52) * spec.surgeGain
    * arcSurgeMultiplier(state.latched.charge));
  state.speed = Math.min(335 * KT, state.speed + surgeKt * KT);
  state.surgeKt = surgeKt;
  state.whipCount++;
  state.bestG = Math.max(state.bestG, g);
  emitSonicWakeRing(state, wakeRings, g);
  state.latched = null;
  return surgeKt;
}

export function emitSonicWakeRing(state, wakeRings, gLoad) {
  const nose = noseDirection(state);
  wakeRings.push({
    x: state.pos.x - nose.x * 14, y: state.pos.y - nose.y * 14, z: state.pos.z - nose.z * 14,
    dirX: nose.x, dirY: nose.y, dirZ: nose.z,
    radius: 10, maxRadius: 60 + gLoad * 22, age: 0, strength: Math.min(1, gLoad / 4),
    owner: state,
  });
}

// A rival washed by a wake ring loses speed and lift for a few seconds.
export function applyWakeRingsToAircraft(state, wakeRings, dt) {
  let hit = false;
  for (const ring of wakeRings) {
    if (ring.owner === state) continue;
    const dx = state.pos.x - ring.x, dy = state.pos.y - ring.y, dz = state.pos.z - ring.z;
    const along = dx * ring.dirX + dy * ring.dirY + dz * ring.dirZ;
    const radial = Math.hypot(dx - ring.dirX * along, dy - ring.dirY * along, dz - ring.dirZ * along);
    if (Math.abs(along) < 34 && Math.abs(radial - ring.radius) < 32) {
      state.wakeStallSeconds = Math.max(state.wakeStallSeconds, 2.6 * ring.strength);
      hit = true;
    }
  }
  if (state.wakeStallSeconds > 0) {
    state.wakeStallSeconds -= dt;
    state.speed = Math.max(24, state.speed - 16 * dt);
    state.pos.y -= 7 * dt;
  }
  return hit;
}

export function stepWakeRings(wakeRings, dt) {
  for (const ring of wakeRings) {
    ring.age += dt;
    ring.radius += dt * 95;
    ring.x += ring.dirX * dt * 30; ring.y += ring.dirY * dt * 30; ring.z += ring.dirZ * dt * 30;
  }
  for (let i = wakeRings.length - 1; i >= 0; i--) {
    if (wakeRings[i].radius > wakeRings[i].maxRadius) wakeRings.splice(i, 1);
  }
}

// Tether constraint: the cable only pulls, never pushes. When the aircraft
// reaches the end of the cable its path is projected onto the sphere around
// the anchor and its heading bends to the tangent: that bend is the whip.
export function solveTetherConstraint(state, anchor) {
  const dx = state.pos.x - anchor.x, dy = state.pos.y - anchor.y, dz = state.pos.z - anchor.z;
  const dist = Math.hypot(dx, dy, dz);
  const cable = state.latched.cableMeters;
  if (dist <= cable) return false;
  const before = { ...state.pos };
  state.pos.x = anchor.x + (dx / dist) * cable;
  state.pos.y = anchor.y + (dy / dist) * cable;
  state.pos.z = anchor.z + (dz / dist) * cable;
  const mx = state.pos.x - before.x, my = state.pos.y - before.y, mz = state.pos.z - before.z;
  // Blend heading toward the constrained motion so the orbit stays smooth.
  const nose = noseDirection(state);
  const bx = nose.x * state.speed + mx * 14, by = nose.y * state.speed + my * 14, bz = nose.z * state.speed + mz * 14;
  const bl = Math.hypot(bx, by, bz) || 1;
  state.heading = Math.atan2(bz / bl, bx / bl);
  state.pitch = Math.asin(Math.max(-1, Math.min(1, by / bl)));
  return true;
}

// One fixed step. input: { pitch, roll, throttleDelta, latch, release }.
// env: { weather, airspace, pylons, timeSec, seed, wakeRings }.
export function stepAircraftPhysics(state, spec, input, env, dt) {
  const events = [];
  if (state.crashed || state.landed) return events;
  const weather = env.weather;

  // Controls: roll banks, bank turns; pitch trades speed for altitude.
  const rollTarget = input.roll * 1.15;
  state.roll += (rollTarget - state.roll) * Math.min(1, dt * 3.2 * spec.rollRate);
  state.pitch += input.pitch * dt * 0.85;
  state.pitch *= 1 - dt * 0.25;
  state.pitch = Math.max(-0.85, Math.min(0.75, state.pitch));
  state.throttle = Math.max(0, Math.min(1, state.throttle + input.throttleDelta * dt * 0.55));
  const turnRate = (GRAVITY * Math.tan(state.roll)) / Math.max(26, state.speed);
  if (!state.latched) state.heading += turnRate * dt;

  // Energy: thrust, drag (weather-scaled), gravity along the flight path.
  const cruiseMs = spec.cruiseKt * KT;
  const thrust = state.fuel > 0 ? state.throttle * 13.5 : 0;
  const dragK = 13.5 * 0.72 / (cruiseMs * cruiseMs);
  const drag = dragK * state.speed * state.speed * weather.dragScale;
  state.speed += (thrust - drag - GRAVITY * Math.sin(state.pitch)) * dt;
  state.speed = Math.max(12, Math.min(335 * KT, state.speed));

  // Stall: below stall speed the wing lets go, nose drops, sink builds.
  const stallMs = spec.stallKt * KT;
  state.stalled = state.speed < stallMs;
  let sink = 0;
  if (state.stalled) {
    state.pitch = Math.max(-0.6, state.pitch - dt * 0.7);
    sink = (stallMs - state.speed) * 0.32;
  }
  if (state.wakeStallSeconds > 0) sink += 5;

  // Fuel and hull: the sortie decisions.
  state.fuel = Math.max(0, state.fuel - dt * (0.25 + state.throttle * 0.95) * spec.fuelBurnScale / (spec.tankMinutes * 60));
  if (state.fuel === 0 && !state.fuelWarned) { state.fuelWarned = true; events.push('fuel-empty'); }

  // Move through the air mass: own velocity plus wind/thermal/downdraft.
  const nose = noseDirection(state);
  const air = sampleWindAndThermalVector(weather, state.pos, env.timeSec, env.seed);
  const prev = { ...state.pos };
  state.pos.x += (nose.x * state.speed + air.x) * dt;
  state.pos.y += (nose.y * state.speed + air.y - sink) * dt;
  state.pos.z += (nose.z * state.speed + air.z) * dt;
  state.distanceFlown += Math.hypot(state.pos.x - prev.x, state.pos.z - prev.z);

  // Latch / release / snap.
  if (input.latch && !state.latched) {
    const target = findLatchTarget(state, spec, env.pylons, env.timeSec, weather);
    if (target) events.push(latchSkyhook(state, target));
    else events.push('latch-miss');
  }
  if (state.latched) {
    const pylon = env.pylons[state.latched.pylonIndex];
    const anchor = pylonAnchorAt(pylon, env.timeSec, weather);
    const taut = solveTetherConstraint(state, anchor);
    state.latched.charge = arcChargeStep(weather, true, state.latched.charge, dt);
    const g = taut ? computeCentrifugalG(state.speed, state.latched.cableMeters) : 1;
    state.gLoad = g;
    if (g > spec.maxG) {
      state.latched.overGSeconds += dt;
      state.hull = Math.max(0, state.hull - dt * 0.05 * (g - spec.maxG));
      if (state.latched.overGSeconds > 0.4) {
        state.latched = null;
        state.hull = Math.max(0, state.hull - 0.16);
        events.push('cable-snap');
      }
    } else {
      state.latched.overGSeconds = Math.max(0, state.latched.overGSeconds - dt * 2);
    }
    if (input.release && state.latched) {
      const surge = releaseSkyhook(state, spec, env.wakeRings);
      events.push(surge > 25 ? 'mach-surge' : 'release');
    }
  } else {
    state.gLoad = 1 / Math.max(0.35, Math.cos(state.roll));
  }
  if (applyWakeRingsToAircraft(state, env.wakeRings, dt)) events.push('wake-stall');

  // Ground: gentle + slow + flat on a runway/deck is a landing, else damage.
  const ground = terrainHeightAt(env.airspace, state.pos.x, state.pos.z);
  if (state.pos.y < ground + 5) {
    const gentle = speedKt(state) < 118 && Math.abs(state.pitch) < 0.16 && Math.abs(state.roll) < 0.3;
    if (gentle && env.landingZone && env.landingZone(state.pos)) {
      state.pos.y = ground + 5; state.landed = true; events.push('landed');
    } else if (gentle && ground < 30) {
      state.pos.y = ground + 5; state.landed = true; events.push('landed');
    } else {
      state.hull = Math.max(0, state.hull - 0.45);
      state.pos.y = ground + 26;
      state.pitch = Math.max(state.pitch, 0.12);
      state.speed = Math.max(state.speed * 0.62, stallMs * 1.05);
      events.push(state.hull <= 0 ? 'crashed' : 'ground-strike');
      if (state.hull <= 0) state.crashed = true;
    }
  }
  return events;
}

// Landing quality for the courier deck / runway: 0..1, gold above 0.8.
export function evaluateLanding(state, zone) {
  const dx = state.pos.x - zone.x, dz = state.pos.z - zone.z;
  const dist = Math.hypot(dx, dz);
  if (dist > zone.radius) return 0;
  const speedScore = Math.max(0, 1 - Math.abs(speedKt(state) - 96) / 70);
  const flatScore = Math.max(0, 1 - Math.abs(state.pitch) / 0.3 - Math.abs(state.roll) / 0.5);
  return Math.max(0, Math.min(1, speedScore * 0.55 + flatScore * 0.45 - dist / (zone.radius * 2.4)));
}
