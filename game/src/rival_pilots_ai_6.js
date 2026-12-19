// WHIPLINE rival pilots: 6 AI policies flying the same physics as the
// player. Each policy is a different answer to the whip: when to latch, how
// much G to hold, at what tangent angle to release, which altitude band to
// hunt in. Liveries make them readable at a glance in the chase view.
import { pylonAnchorAt, terrainHeightAt } from './routes_biomes_18.js';
import { computeCentrifugalG, speedKt } from './flight_physics_tether.js';

export const RIVAL_PILOTS_6 = [
  { id: 'vesk', name: 'VESK', title: 'Late-release diver', aircraft: 5, releaseAngleDeg: 9, targetG: 4.4, altitudeBias: -16, throttle: 0.8, aggression: 0.8,
    livery: { body: '#e33e5a', accent: '#1c1e26', wing: '#f0708a' }, taunt: 'Vesk holds the whip to the last degree' },
  { id: 'mira', name: 'MIRA', title: 'Updraft climber', aircraft: 1, releaseAngleDeg: 26, targetG: 2.6, altitudeBias: 88, throttle: 0.68, aggression: 0.35,
    livery: { body: '#37c9a6', accent: '#0f3d33', wing: '#8fe8d2' }, taunt: 'Mira rides every thermal column' },
  { id: 'brann', name: 'BRANN', title: 'Wake blocker', aircraft: 2, releaseAngleDeg: 18, targetG: 3.4, altitudeBias: 6, throttle: 0.82, aggression: 0.95,
    livery: { body: '#e8762e', accent: '#33200f', wing: '#f5a65e' }, taunt: 'Brann parks his wake ring on your line' },
  { id: 'sable', name: 'SABLE', title: 'Squall charger', aircraft: 3, releaseAngleDeg: 14, targetG: 3.9, altitudeBias: 30, throttle: 0.9, aggression: 0.7,
    livery: { body: '#8a5ee8', accent: '#ffd94d', wing: '#b393f2' }, taunt: 'Sable only releases fully ARC-charged' },
  { id: 'pip', name: 'PIP', title: 'Low-altitude skimmer', aircraft: 0, releaseAngleDeg: 21, targetG: 3.1, altitudeBias: -46, throttle: 0.86, aggression: 0.55,
    livery: { body: '#f2d13c', accent: '#20242e', wing: '#f7e27a' }, taunt: 'Pip whips under the canyon rim' },
  { id: 'odda', name: 'ODDA', title: 'Long-cable wide arc', aircraft: 4, releaseAngleDeg: 30, targetG: 2.9, altitudeBias: 52, throttle: 0.78, aggression: 0.45,
    livery: { body: '#4da6e8', accent: '#eef4f8', wing: '#8ec9f2' }, taunt: 'Odda swings the widest arc on the course' },
];

function angleWrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ctx: { pylons, timeSec, weather, progress } where progress.nextIndex is
// the anchor this rival is hunting; it advances as anchors are passed.
export function stepRivalPilotAI(state, spec, pilot, ctx) {
  const input = { pitch: 0, roll: 0, throttleDelta: 0, latch: false, release: false };
  const pylons = ctx.pylons;
  if (ctx.progress.nextIndex >= pylons.length) {
    input.throttleDelta = pilot.throttle - state.throttle;
    return input;
  }
  const target = pylons[ctx.progress.nextIndex];
  const anchor = pylonAnchorAt(target, ctx.timeSec, ctx.weather);
  const dx = anchor.x - state.pos.x, dz = anchor.z - state.pos.z;
  const dist = Math.hypot(dx, dz);

  if (state.latched) {
    ctx.progress.latchSeconds = (ctx.progress.latchSeconds || 0) + 1 / 60;
    // On the cable: bank into the swing and release when the tangent line
    // points at the following anchor (or G reaches this pilot's appetite).
    const next = pylons[Math.min(pylons.length - 1, ctx.progress.nextIndex + 1)];
    const nextAnchor = pylonAnchorAt(next, ctx.timeSec, ctx.weather);
    const wantHeading = Math.atan2(nextAnchor.z - state.pos.z, nextAnchor.x - state.pos.x);
    const tangentError = Math.abs(angleWrap(wantHeading - state.heading)) * 180 / Math.PI;
    const g = computeCentrifugalG(state.speed, state.latched.cableMeters);
    const charged = pilot.id !== 'sable' || state.latched.charge > 0.55 || ctx.weather.arcChargeRate === 0;
    if ((tangentError < pilot.releaseAngleDeg && g > 1.7 && charged && ctx.progress.latchSeconds > 0.85)
      || g > Math.min(pilot.targetG + 0.35, spec.maxG - 0.1)
      || ctx.progress.latchSeconds > 5.5) {
      input.release = true;
      ctx.progress.nextIndex++;
      ctx.progress.latchSeconds = 0;
      ctx.progress.huntSeconds = 0;
    }
    input.roll = state.roll > 0 ? 0.85 : -0.85;
    input.pitch = state.pitch < 0.04 ? 0.35 : 0;
  } else {
    ctx.progress.latchSeconds = 0;
    // Free flight: steer for a point offset from the anchor so the latch
    // shot crosses the cone, climb/descend to this pilot's altitude band.
    const desired = Math.atan2(dz, dx);
    const error = angleWrap(desired - state.heading);
    input.roll = Math.max(-1, Math.min(1, error * 1.9));
    const wantY = anchor.y + pilot.altitudeBias;
    input.pitch = Math.max(-1, Math.min(1, (wantY - state.pos.y) / 130));
    if (dist < spec.cableMeters * 0.92 && Math.abs(error) < spec.latchConeDeg * Math.PI / 180) {
      input.latch = true;
    }
    if (dist < 120 && Math.abs(error) > 2.2) ctx.progress.nextIndex++; // overshot: move on
    // Never circle one anchor forever: give it up after a long hunt.
    ctx.progress.huntSeconds = (ctx.progress.huntSeconds || 0) + 1 / 60;
    if (ctx.progress.huntSeconds > 26) { ctx.progress.nextIndex++; ctx.progress.huntSeconds = 0; }
  }
  // Terrain avoidance: never let a policy fly its airframe into the ground.
  if (ctx.airspace) {
    const ground = terrainHeightAt(ctx.airspace, state.pos.x, state.pos.z);
    if (state.pos.y < ground + 150) { input.pitch = 0.9; input.throttleDelta = 1; }
  }
  const wantThrottle = dist < 520 && speedKt(state) > 205 ? 0.42 : pilot.throttle;
  input.throttleDelta = Math.max(input.throttleDelta, (wantThrottle - state.throttle) * 2.2);
  if (speedKt(state) < spec.stallKt * 1.25) { input.pitch = -0.7; input.throttleDelta = 1; }
  return input;
}
