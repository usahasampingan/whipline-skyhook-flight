// WHIPLINE — hold too long and the cable snaps, release on the tangent
// and your wake stalls rivals. Skyhook slingshot aviation: latch a pylon,
// balloon-buoy or crane airship, bank around the tether until centripetal
// G builds, then let go for a Mach Surge and a Sonic Wake Ring.
// 6 aircraft x 4 upgrades, 18 routes in 6 biomes, 6 weather systems,
// 6 rival pilots, 12 missions, 4 modes. Canvas2D deterministic 3D with
// hero framing, tether-tension glow and wake-ring impact; fixed-timestep
// physics, procedural audio, no network.
import { AIRCRAFT_FLEET_6, UPGRADE_SYSTEMS_4, applyUpgrades } from './aircraft_catalog_6.js';
import { WEATHER_PROFILES_6 } from './weather_systems_6.js';
import { AIRSPACES_6, ROUTES_18, generatePylonField, pylonAnchorAt, terrainHeightAt } from './routes_biomes_18.js';
import {
  createAircraftState, stepAircraftPhysics, stepWakeRings, computeCentrifugalG,
  speedKt, evaluateLanding, KT,
} from './flight_physics_tether.js';
import { RIVAL_PILOTS_6, stepRivalPilotAI } from './rival_pilots_ai_6.js';
import { GAME_MODES_4, MISSIONS_12, evaluateAllMissions, dailyShearSeed, dailyShearCourse } from './missions_modes_12x4.js';
import {
  createCamera, projectPoint, renderDramaticSky, renderSkyParallaxLayers, renderHeroSpeedLines,
  renderCloudLayer, renderTerrainBiome,
  renderPylonField, renderFacetedAircraft3D, renderTetherTensionGlow, renderWakeRingImpact,
  renderContrail, renderDockyardStructures, mixColor,
} from './sky_renderer_3d.js';
import {
  renderBroadcastHUD, renderDiegeticCallout, renderLeaderLine, renderHelpOverlay,
  renderCentreBanner, renderTitlePill, DEPTH_STRIP,
} from './hud_telemetry.js';
import { createAudioEngine } from './audio_engine_procedural.js';
import { createInputControls } from './input_controls.js';

const W = 1280, H = 800;
const canvas = document.getElementById('game');
canvas.width = W; canvas.height = H;
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = createAudioEngine();
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 20261219);
const shotMode = params.get('shot');

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
function text(str, x, y, size, color, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function panel(x, y, w, h, r = 14) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(10,16,28,0.82)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
}
// Diegetic world label with a dark halo so names survive bright sky,
// rings and terrain behind them.
function haloText(str, x, y, size, color) {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(10,14,24,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// ---------- selection state (hangar) ----------
const selection = {
  aircraft: 0, tiers: [1, 1, 1, 1], mode: 0, route: 1, weather: 0,
};
let screen = 'hangar'; // hangar | flight | results
let showHelp = false;
let clickZones = [];

// ---------- sortie state ----------
let sortie = null;
function buildSortie() {
  const mode = GAME_MODES_4[selection.mode];
  let route = ROUTES_18[selection.route];
  let weather = WEATHER_PROFILES_6[selection.weather];
  let sortieSeed = seed;
  if (mode.id === 'daily') {
    const course = dailyShearCourse(dailyShearSeed());
    route = ROUTES_18[course.routeIndex];
    weather = WEATHER_PROFILES_6[course.weatherIndex];
    sortieSeed = course.seed;
  }
  const airspace = AIRSPACES_6[route.airspace];
  const pylons = generatePylonField(route, sortieSeed);
  const spec = applyUpgrades(AIRCRAFT_FLEET_6[selection.aircraft], selection.tiers);
  const start = { x: -route.gapMeters * 0.85, y: route.anchorAlt + 30, z: 0 };
  const player = createAircraftState(start.x, start.y, start.z, 0, 168);
  const rivals = RIVAL_PILOTS_6.map((pilot, i) => {
    const rSpec = applyUpgrades(AIRCRAFT_FLEET_6[pilot.aircraft], [1, 1, 1, 1]);
    const state = createAircraftState(
      start.x - 60 - i * 46, start.y + (i - 2.5) * 34, start.z + (i - 2.5) * 88, 0, 162);
    return { pilot, spec: rSpec, state, progress: { nextIndex: 0 }, trail: [], wasWakeStalled: false };
  });
  return {
    mode, route, weather, airspace, pylons, spec, player, rivals,
    seed: sortieSeed, timeSec: 0, countdown: 3.2, targetIndex: 0,
    wakeRings: [], trail: [], trailTimer: 0, callouts: [], message: '', messageUntil: 0,
    stats: {
      timeSec: 0, parSeconds: route.parSeconds, whipCount: 0, bestG: 0, wakeStalls: 0,
      cargo: false, landingQuality: 0, hull: 1, fuel: 1, finished: false, position: 7,
      arcReleases: 0, snapCount: 0, apexSeconds: 0,
    },
    pod: { carried: false, delivered: false },
    deck: { x: pylons[pylons.length - 1].x + 700, y: 120, z: pylons[pylons.length - 1].z, radius: 150 },
    finished: false, results: null, frozen: false,
  };
}

function deckPositionAt(s, t) {
  return {
    x: s.deck.x + Math.sin(t * 0.03) * 160, y: s.deck.y,
    z: s.deck.z + Math.cos(t * 0.023) * 160, radius: s.deck.radius,
  };
}
function say(s, message, seconds = 2.4) {
  s.message = message;
  s.messageUntil = s.timeSec + seconds;
  statusEl.textContent = message;
}
function callout(s, textValue, color, worldPos, seconds = 2.2) {
  s.callouts.push({ text: textValue, color, worldPos, until: s.timeSec + seconds });
}

// ---------- simulation ----------
function stepSortie(s, input, dt) {
  if (s.frozen) return;
  s.timeSec += dt;
  if (s.countdown > 0) s.countdown -= dt;
  const env = {
    weather: s.weather, airspace: s.airspace, pylons: s.pylons,
    timeSec: s.timeSec, seed: s.seed, wakeRings: s.wakeRings,
    landingZone: (pos) => {
      const deck = deckPositionAt(s, s.timeSec);
      return Math.hypot(pos.x - deck.x, pos.z - deck.z) < deck.radius && pos.y < deck.y + 60;
    },
  };
  const playerInput = s.countdown > 0
    ? { pitch: 0, roll: 0, throttleDelta: 0, latch: false, release: false } : input;
  const chargeBefore = s.player.latched ? s.player.latched.charge : 0;
  const gBefore = s.player.gLoad;
  const events = stepAircraftPhysics(s.player, s.spec, playerInput, env, dt);
  for (const event of events) {
    audio.event(event);
    if (event === 'latch') say(s, 'SKYHOOK LATCHED — bank to build G, SPACE to release');
    if (event === 'latch-miss') say(s, 'No anchor in the latch cone', 1.4);
    if (event === 'mach-surge' || event === 'release') {
      const surge = Math.round(s.player.surgeKt);
      callout(s, `${gBefore.toFixed(1)}G WHIP • +${surge} KT`, '#ffd94d', { ...s.player.pos });
      if (chargeBefore > 0.25) s.stats.arcReleases++;
    }
    if (event === 'cable-snap') { s.stats.snapCount++; callout(s, 'CABLE SNAP!', '#ff5470', { ...s.player.pos }); }
    if (event === 'wake-stall') callout(s, 'WAKE STALL!', '#ff9a5e', { ...s.player.pos });
    if (event === 'fuel-empty') say(s, 'FUEL EMPTY — glide for the deck');
    if (event === 'ground-strike') say(s, 'GROUND STRIKE — hull damaged');
    if (event === 'landed') finishSortie(s, true);
    if (event === 'crashed') finishSortie(s, false);
  }
  s.stats.whipCount = s.player.whipCount;
  s.stats.bestG = s.player.bestG;
  s.stats.hull = s.player.hull;
  s.stats.fuel = s.player.fuel;
  s.stats.timeSec = s.timeSec;

  // Rivals fly the same physics under their policies.
  for (const rival of s.rivals) {
    const rInput = stepRivalPilotAI(rival.state, rival.spec, rival.pilot, {
      pylons: s.pylons, timeSec: s.timeSec, weather: s.weather, progress: rival.progress, airspace: s.airspace,
    });
    stepAircraftPhysics(rival.state, rival.spec, rInput, env, dt);
    const stalledNow = rival.state.wakeStallSeconds > 0.4;
    if (stalledNow && !rival.wasWakeStalled) {
      s.stats.wakeStalls++;
      callout(s, `WAKE STALL — ${rival.pilot.name}`, '#53e9ff', { ...rival.state.pos });
    }
    rival.wasWakeStalled = stalledNow;
  }
  stepWakeRings(s.wakeRings, dt);

  // Course progress: passing or whipping the target anchor advances it.
  if (s.targetIndex < s.pylons.length) {
    const target = s.pylons[s.targetIndex];
    const anchor = pylonAnchorAt(target, s.timeSec, s.weather);
    const dist = Math.hypot(anchor.x - s.player.pos.x, anchor.z - s.player.pos.z);
    const whippedIt = s.player.latched === null && s.player.whipCount > 0 && dist > 260 && s.lastLatched === s.targetIndex;
    if (s.player.latched) s.lastLatched = s.player.latched.pylonIndex;
    if (dist < 105 || whippedIt) {
      s.targetIndex++;
      if (s.targetIndex >= s.pylons.length && s.mode.id !== 'courier') finishSortie(s, true);
      else if (s.targetIndex < s.pylons.length) say(s, `Anchor ${s.targetIndex}/${s.pylons.length} — next ring ahead`, 1.6);
    }
  }
  // Position vs the field by anchors cleared, then distance to next anchor.
  const progressOf = (idx, pos) => {
    if (idx >= s.pylons.length) return 1e6;
    const a = s.pylons[idx];
    return idx * 10000 - Math.hypot(a.x - pos.x, a.z - pos.z);
  };
  const mine = progressOf(s.targetIndex, s.player.pos);
  s.stats.position = 1 + s.rivals.filter((r) => progressOf(r.progress.nextIndex, r.state.pos) > mine).length;

  // Mode objectives.
  if (s.mode.id === 'courier') {
    const podAnchor = pylonAnchorAt(s.pylons[1], s.timeSec, s.weather);
    if (!s.pod.carried && !s.pod.delivered) {
      const d = Math.hypot(podAnchor.x - s.player.pos.x, podAnchor.y - 55 - s.player.pos.y, podAnchor.z - s.player.pos.z);
      if (d < 85) { s.pod.carried = true; say(s, 'POD SNATCHED — whip it to the carrier deck'); }
    }
    if (s.pod.carried) {
      const deck = deckPositionAt(s, s.timeSec);
      const quality = evaluateLanding(s.player, deck);
      if (quality > 0 && s.player.pos.y < deck.y + 46 && speedKt(s.player) < 150) {
        s.pod.carried = false; s.pod.delivered = true;
        s.stats.cargo = true; s.stats.landingQuality = quality;
        callout(s, quality > 0.8 ? 'POD DELIVERED • GOLD LANDING' : 'POD DELIVERED', '#3ddc84', { ...s.player.pos }, 3);
        finishSortie(s, true);
      }
    }
  }
  if (s.mode.id === 'duel') {
    const apex = s.pylons[Math.floor(s.pylons.length / 2)];
    const anchor = pylonAnchorAt(apex, s.timeSec, s.weather);
    const d = Math.hypot(anchor.x - s.player.pos.x, anchor.z - s.player.pos.z);
    if (d < 300 || (s.player.latched && s.player.latched.pylonIndex === apex.index)) s.stats.apexSeconds += dt;
    if (s.timeSec > s.route.parSeconds * 1.6) finishSortie(s, true);
  }
  // Trails for contrails.
  s.trailTimer -= dt;
  if (s.trailTimer <= 0) {
    s.trailTimer = 0.09;
    s.trail.push({ ...s.player.pos });
    if (s.trail.length > 42) s.trail.shift();
    for (const rival of s.rivals) {
      rival.trail.push({ ...rival.state.pos });
      if (rival.trail.length > 30) rival.trail.shift();
    }
  }
  audio.update(speedKt(s.player), s.player.throttle, s.player.gLoad);
}

function finishSortie(s, completed) {
  if (s.finished) return;
  s.finished = true;
  s.stats.finished = completed;
  s.stats.timeSec = s.timeSec;
  s.results = evaluateAllMissions(s.stats);
  screen = 'results';
  statusEl.textContent = completed ? 'Mission clear' : 'Sortie failed';
}

// ---------- flight rendering ----------
function chaseCamera(s) {
  const p = s.player;
  const back = s.cameraBack ?? 42, side = s.cameraSide ?? -11, up = s.cameraUp ?? 13.5;
  const fx = Math.cos(p.heading), fz = Math.sin(p.heading);
  const rx = -fz, rz = fx;
  const camPos = {
    x: p.pos.x - fx * back + rx * side,
    y: p.pos.y + up - Math.sin(p.pitch) * back * 0.55,
    z: p.pos.z - fz * back + rz * side,
  };
  const ground = terrainHeightAt(s.airspace, camPos.x, camPos.z);
  camPos.y = Math.max(camPos.y, ground + 16);
  return createCamera(camPos, p.heading + (s.cameraYaw ?? 0.1), (s.cameraPitch ?? -0.055) + p.pitch * 0.32, W, H);
}

function renderRunway(ctx2, cam, s) {
  // Strip at the course start: threshold bars, centreline, edge lights.
  const y = Math.max(16, terrainHeightAt(s.airspace, -700, 0) + 2);
  const corners = [[-980, -46], [-260, -46], [-260, 46], [-980, 46]]
    .map(([x, z]) => projectPoint(cam, { x, y, z }));
  if (corners.some((c) => !c)) return;
  ctx2.beginPath();
  corners.forEach((c, i) => i === 0 ? ctx2.moveTo(c.x, c.y) : ctx2.lineTo(c.x, c.y));
  ctx2.closePath();
  ctx2.fillStyle = '#2c3138'; ctx2.fill();
  ctx2.strokeStyle = 'rgba(255,255,255,0.85)'; ctx2.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const x = -940 + i * 105;
    const a = projectPoint(cam, { x, y: y + 0.4, z: 0 });
    const b = projectPoint(cam, { x: x + 52, y: y + 0.4, z: 0 });
    if (a && b) { ctx2.beginPath(); ctx2.moveTo(a.x, a.y); ctx2.lineTo(b.x, b.y); ctx2.stroke(); }
  }
  for (let i = 0; i <= 10; i++) {
    for (const z of [-46, 46]) {
      const p = projectPoint(cam, { x: -980 + i * 72, y: y + 1, z });
      if (p) { ctx2.fillStyle = '#ffd94d'; ctx2.beginPath(); ctx2.arc(p.x, p.y, Math.max(1.4, p.scale * 1.6), 0, Math.PI * 2); ctx2.fill(); }
    }
  }
}

function renderCarrierDeck(ctx2, cam, s) {
  const deck = deckPositionAt(s, s.timeSec);
  const hull = [[-190, -52], [190, -52], [230, 0], [190, 52], [-190, 52], [-225, 0]]
    .map(([ox, oz]) => projectPoint(cam, { x: deck.x + ox, y: deck.y, z: deck.z + oz }));
  if (hull.some((c) => !c)) return;
  ctx2.beginPath();
  hull.forEach((c, i) => i === 0 ? ctx2.moveTo(c.x, c.y) : ctx2.lineTo(c.x, c.y));
  ctx2.closePath();
  ctx2.fillStyle = '#39424e'; ctx2.fill();
  ctx2.strokeStyle = '#ffd94d'; ctx2.lineWidth = 2.4; ctx2.stroke();
  const centre = projectPoint(cam, deck);
  if (centre) {
    ctx2.strokeStyle = '#3ddc84'; ctx2.lineWidth = 3;
    ctx2.beginPath(); ctx2.arc(centre.x, centre.y, Math.max(8, 62 * centre.scale), 0, Math.PI * 2); ctx2.stroke();
    if (!s.hideDeckLabel) {
      haloText('CARRIER DECK', centre.x, centre.y - Math.max(14, 74 * centre.scale), 17, '#3ddc84');
    }
  }
}

function renderFlight(s) {
  const cam = chaseCamera(s);
  const sky = s.skyOverride || s.airspace.sky;
  renderDramaticSky(ctx, cam, sky, s.weather, s.timeSec);
  renderSkyParallaxLayers(ctx, cam, sky, s.seed, s.player.heading);
  renderCloudLayer(ctx, cam, sky, s.seed, s.timeSec);
  renderTerrainBiome(ctx, cam, s.airspace, sky);
  if (s.airspace.terrain === 'dockyard') renderDockyardStructures(ctx, cam, sky);
  renderRunway(ctx, cam, s);
  if (s.mode.id === 'courier' || s.showDeck) renderCarrierDeck(ctx, cam, s);
  renderPylonField(ctx, cam, s.pylons, sky, Math.min(s.targetIndex, s.pylons.length - 1), s.timeSec, s.weather);
  // Cargo pod hanging under its anchor, or slung under the player.
  if (s.mode.id === 'courier' && !s.pod.delivered) {
    const anchor = pylonAnchorAt(s.pylons[1], s.timeSec, s.weather);
    const podPos = s.pod.carried
      ? { x: s.player.pos.x, y: s.player.pos.y - 4.2, z: s.player.pos.z }
      : { x: anchor.x, y: anchor.y - 55, z: anchor.z };
    const pp = projectPoint(cam, podPos);
    if (pp) {
      const r = Math.max(4, Math.min(16, 5 * pp.scale));
      ctx.fillStyle = '#e8762e';
      ctx.beginPath(); ctx.roundRect(pp.x - r, pp.y - r * 0.72, r * 2, r * 1.44, r * 0.3); ctx.fill();
      ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 2; ctx.stroke();
      if (!s.pod.carried) haloText('CARGO POD', pp.x, pp.y - r - 8, 15, '#ffb37a');
    }
  }
  for (const rival of s.rivals) {
    renderContrail(ctx, cam, rival.trail, 'rgba(255,255,255,A)');
    renderFacetedAircraft3D(ctx, cam, rival.state, rival.spec, rival.pilot.livery, rival.renderScale ?? 1.35);
    const rp = projectPoint(cam, rival.state.pos);
    if (rp && rp.depth < 900) {
      haloText(rival.pilot.name, rp.x, rp.y - Math.max(22, 16 * rp.scale), 16, rival.pilot.livery.body);
    }
  }
  renderContrail(ctx, cam, s.trail, 'rgba(190,240,255,A)');
  renderWakeRingImpact(ctx, cam, s.wakeRings);
  if (s.player.latched) {
    const pylon = s.pylons[s.player.latched.pylonIndex];
    const anchor = pylonAnchorAt(pylon, s.timeSec, s.weather);
    renderTetherTensionGlow(ctx, cam, s.player, anchor, s.weather, s.player.latched.charge, s.timeSec);
  }
  renderFacetedAircraft3D(ctx, cam, s.player, s.spec, null, s.playerScale ?? 1.85);
  renderHeroSpeedLines(ctx, W, H, speedKt(s.player), s.player.heading);
  if (s.machCone) { // vapour cone at surge speed, sized to the hero frame
    const pp = projectPoint(cam, s.player.pos);
    if (pp) {
      ctx.strokeStyle = 'rgba(230,250,255,0.9)'; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.ellipse(pp.x + 118, pp.y + 26, 62, 34, -0.38, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(160,225,255,0.55)';
      ctx.beginPath(); ctx.ellipse(pp.x + 158, pp.y + 42, 84, 46, -0.38, 0, Math.PI * 2); ctx.stroke();
    }
  }
  const objective = s.mode.id === 'courier'
    ? (s.pod.carried ? 'Deliver the pod to the carrier deck' : 'Snatch the cargo pod at anchor 2')
    : s.mode.id === 'duel' ? `Wake stalls ${s.stats.wakeStalls} · apex ${s.stats.apexSeconds.toFixed(0)}s`
      : `Anchor ${Math.min(s.targetIndex + 1, s.pylons.length)}/${s.pylons.length} · ${s.route.name}`;
  renderBroadcastHUD(ctx, W, H, s.player, {
    spec: s.spec, modeName: s.mode.name, objective,
    timeSec: s.timeSec, parSeconds: s.route.parSeconds,
    position: s.stats.position, fieldSize: 7,
    hideChargeLabel: !!s.hideChargeLabel,
    message: s.timeSec < s.messageUntil ? s.message : '',
  }, s.pylons, s.rivals, Math.min(s.targetIndex, s.pylons.length - 1));
  // Anchored callouts with leader lines.
  s.callouts = s.callouts.filter((c) => s.timeSec < c.until);
  for (const c of s.callouts) {
    const wp = projectPoint(cam, c.worldPos);
    if (!wp) continue;
    const cx = Math.max(230, Math.min(W - 230, wp.x + (c.dx ?? 150)));
    const cy = Math.max(150, Math.min(H - 260, wp.y + (c.dy ?? -120)));
    renderLeaderLine(ctx, cx, cy + 18, wp.x, wp.y, c.color);
    renderDiegeticCallout(ctx, cx, cy, c.text, c.color, c.size ?? 37);
  }
  if (s.countdown > 0 && !s.frozen) {
    renderCentreBanner(ctx, W, H, String(Math.ceil(s.countdown)), `${s.mode.name} — ${s.route.name} · ${s.weather.name}`);
  }
  if (s.banner) renderCentreBanner(ctx, W, H, s.banner.title, s.banner.subtitle, s.banner.color, !!s.banner.compact);
  if (showHelp) renderHelpOverlay(ctx, W, H);
}

// ---------- hangar ----------
function renderHangar(timeSec) {
  const route = ROUTES_18[selection.route];
  const airspace = AIRSPACES_6[route.airspace];
  const weather = WEATHER_PROFILES_6[selection.weather];
  const sky = airspace.sky;
  const cam = createCamera({ x: 0, y: 640, z: 0 }, 0.4, -0.02, W, H);
  renderDramaticSky(ctx, cam, sky, weather, timeSec);
  renderSkyParallaxLayers(ctx, cam, sky, seed, 0.4);
  renderCloudLayer(ctx, cam, sky, seed, timeSec);
  renderTerrainBiome(ctx, createCamera({ x: 0, y: 640, z: 0 }, 0.4, -0.16, W, H), airspace, sky);
  ctx.fillStyle = 'rgba(8,12,22,0.34)';
  ctx.fillRect(0, 0, W, H);
  renderTitlePill(ctx, W, DEPTH_STRIP);
  clickZones = [];

  // Hero aircraft, slowly turning on the apron. Sized and centred to sit
  // wholly in the open bay between the left panels (end x=322) and the
  // right panels (start x=700): no panel may cover wing, nose or tail.
  const spec = applyUpgrades(AIRCRAFT_FLEET_6[selection.aircraft], selection.tiers);
  const heroFwd = { x: Math.cos(0.4), z: Math.sin(0.4) };
  const heroState = {
    pos: { x: heroFwd.x * 80 - heroFwd.z * -16, y: 644, z: heroFwd.z * 80 + heroFwd.x * -16 },
    heading: 2.45 + Math.sin(timeSec * 0.24) * 0.3,
    pitch: 0.03, roll: 0.16, throttle: 0.5,
  };
  renderFacetedAircraft3D(ctx, cam, heroState, spec, null, 3.35);
  // Name plate in the same open bay, subtitle split so it never slides
  // under the UPGRADES or RIVAL panels.
  text(spec.name, 508, 548, 38, '#ffffff', 'center', 900);
  text(`${spec.role} · stall ${spec.stallKt} KT`, 508, 578, 16.5, '#d9f2ff', 'center', 600);
  text(`max ${spec.maxG.toFixed(1)}G · cone ${spec.latchConeDeg}° · cable ${spec.cableMeters} m`,
    508, 602, 16.5, '#d9f2ff', 'center', 600);

  // Left: 6 aircraft.
  panel(22, 84, 300, 330);
  text('AIRCRAFT — 6 AIRFRAMES', 40, 116, 16, '#ffd94d', 'left', 900);
  AIRCRAFT_FLEET_6.forEach((a, i) => {
    const y = 150 + i * 44;
    if (i === selection.aircraft) {
      ctx.fillStyle = 'rgba(83,233,255,0.2)';
      ctx.beginPath(); ctx.roundRect(32, y - 26, 280, 42, 9); ctx.fill();
    }
    ctx.fillStyle = a.livery.body;
    ctx.beginPath(); ctx.roundRect(42, y - 16, 26, 18, 4); ctx.fill();
    text(a.name, 78, y, 17, '#ffffff', 'left', 800);
    text(`${a.cruiseKt} KT · ${a.maxG.toFixed(1)}G`, 306, y, 14, '#a8d8f0', 'right', 600);
    clickZones.push({ x: 32, y: y - 26, w: 280, h: 42, action: () => { selection.aircraft = i; } });
  });

  // Middle: 4 upgrades with tier pips.
  panel(22, 428, 300, 196);
  text('UPGRADES — 4 SYSTEMS × 3 TIERS', 40, 458, 16, '#ffd94d', 'left', 900);
  UPGRADE_SYSTEMS_4.forEach((u, i) => {
    const y = 492 + i * 34;
    text(u.name, 40, y, 16, '#ffffff', 'left', 700);
    for (let t = 0; t < 3; t++) {
      ctx.fillStyle = t < selection.tiers[i] ? '#3ddc84' : 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.roundRect(232 + t * 26, y - 14, 20, 13, 4); ctx.fill();
    }
    clickZones.push({
      x: 32, y: y - 22, w: 280, h: 30,
      action: () => { selection.tiers[i] = (selection.tiers[i] + 1) % 4; },
    });
  });

  // Right: mode, route, weather selectors + route map + rivals.
  // Every line is sized to the panel: short mode blurbs written for the
  // card width (never sliced mid-word), route and weather on their own
  // full-width rows, all 18 route nodes in one row inside the panel.
  panel(700, 84, 558, 272);
  text('MODE — 4 WAYS TO FLY', 722, 116, 16, '#ffd94d', 'left', 900);
  const modeCardBlurbs = [
    'Chain anchors, beat 6 rivals', 'Snatch the pod, whip to deck',
    'Rebut apex, wake-stall rivals', 'Seeded course, same wind',
  ];
  GAME_MODES_4.forEach((m, i) => {
    const x = 722 + (i % 2) * 272, y = 132 + Math.floor(i / 2) * 62;
    ctx.fillStyle = i === selection.mode ? 'rgba(255,217,77,0.26)' : 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.roundRect(x, y, 258, 52, 10); ctx.fill();
    text(m.name, x + 14, y + 23, 17, '#ffffff', 'left', 800);
    text(modeCardBlurbs[i], x + 14, y + 43, 12.5, '#cfe8f8', 'left', 600);
    clickZones.push({ x, y, w: 258, h: 52, action: () => { selection.mode = i; } });
  });
  text(`ROUTE  ${route.name}  ·  par ${Math.floor(route.parSeconds / 60)}:${String(route.parSeconds % 60).padStart(2, '0')}`,
    722, 286, 16.5, '#ffffff', 'left', 700);
  clickZones.push({ x: 712, y: 264, w: 536, h: 32, action: () => { selection.route = (selection.route + 1) % 18; } });
  // 18 route nodes, one row, fully inside the panel.
  ROUTES_18.forEach((r, i) => {
    const x = 734 + i * 28.6, y = 308;
    ctx.beginPath(); ctx.arc(x, y, i === selection.route ? 8.5 : 5.5, 0, Math.PI * 2);
    ctx.fillStyle = i === selection.route ? '#ffd94d' : 'rgba(160,220,255,0.7)';
    ctx.fill();
  });
  text(`WEATHER  ${weather.name} — ${weather.blurb}`, 722, 342, 15, '#d9f2ff', 'left', 700);
  clickZones.push({ x: 712, y: 320, w: 536, h: 32, action: () => { selection.weather = (selection.weather + 1) % 6; } });

  panel(700, 368, 558, 256);
  text('RIVAL PILOTS — 6 POLICIES', 722, 400, 16, '#ffd94d', 'left', 900);
  RIVAL_PILOTS_6.forEach((pilot, i) => {
    const x = 722 + (i % 3) * 182, y = 414 + Math.floor(i / 3) * 100;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.roundRect(x, y, 170, 94, 10); ctx.fill();
    ctx.fillStyle = pilot.livery.body;
    ctx.beginPath(); ctx.roundRect(x + 12, y + 12, 34, 22, 5); ctx.fill();
    text(pilot.name, x + 56, y + 30, 19, '#ffffff', 'left', 900);
    text(pilot.title, x + 12, y + 58, 13.5, '#d9f2ff', 'left', 600);
    text(`releases ${pilot.releaseAngleDeg}° · ${pilot.targetG.toFixed(1)}G`, x + 12, y + 79, 12.5, '#a8d8f0', 'left', 600);
  });

  // Fly button + controls line.
  ctx.fillStyle = '#e8762e';
  ctx.beginPath(); ctx.roundRect(452, 656, 376, 72, 18); ctx.fill();
  text('▶  FLY THE WHIPLINE', W / 2, 702, 30, '#ffffff', 'center', 900);
  clickZones.push({ x: 452, y: 656, w: 376, h: 72, action: startFlight });
  text('SPACE latch/release · WASD/arrows or mouse steer · SHIFT/CTRL throttle · H help',
    W / 2, 762, 16, '#d9f2ff', 'center', 600);
}

function renderResults(s) {
  renderFlight(s);
  ctx.fillStyle = 'rgba(8,12,22,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 430, 92, 860, 560);
  text(s.stats.finished ? 'MISSION CLEAR' : 'SORTIE OVER', W / 2, 162, 52,
    s.stats.finished ? '#3ddc84' : '#ff9a5e', 'center', 900);
  const t = s.stats.timeSec;
  text(`${s.mode.name} · ${s.route.name} · ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} vs par ${Math.floor(s.route.parSeconds / 60)}:${String(s.route.parSeconds % 60).padStart(2, '0')} · position ${s.stats.position}/7 · best ${s.stats.bestG.toFixed(1)}G · ${s.stats.whipCount} whips`,
    W / 2, 200, 17, '#d9f2ff', 'center', 600);
  s.results.forEach((r, i) => {
    const x = W / 2 - 400 + (i % 2) * 420, y = 248 + Math.floor(i / 2) * 52;
    const color = r.level === 3 ? '#ffd94d' : r.level === 2 ? '#d8dde2' : r.level === 1 ? '#e89a5e' : 'rgba(200,220,240,0.45)';
    text(`${r.level ? '★' : '☆'} ${r.name}`, x, y, 18, '#ffffff', 'left', 800);
    text(r.medal, x + 398, y, 17, color, 'right', 900);
    text(MISSIONS_12[i].goal, x, y + 22, 13, '#a8d8f0', 'left', 600);
  });
  ctx.fillStyle = '#e8762e';
  ctx.beginPath(); ctx.roundRect(W / 2 - 190, 576, 380, 56, 14); ctx.fill();
  text('FLY AGAIN  (ENTER)', W / 2, 613, 24, '#ffffff', 'center', 900);
  clickZones = [{ x: W / 2 - 190, y: 576, w: 380, h: 56, action: () => { screen = 'hangar'; } }];
}

function startFlight() {
  audio.unlock();
  sortie = buildSortie();
  screen = 'flight';
  statusEl.textContent = `${sortie.mode.name} on ${sortie.route.name}`;
}

// ---------- deterministic screenshot scenes ----------
// Each shot is a real sortie state (latched, charged, wake ring live) frozen
// at a designed instant and rendered by the same code the player sees.
function placeOnWhip(s, pylonIndex, cableMeters, heading, speedKtValue, roll) {
  const pylon = s.pylons[pylonIndex];
  const anchor = pylonAnchorAt(pylon, s.timeSec, s.weather);
  const rx = -Math.sin(heading), rz = Math.cos(heading); // right of nose
  s.player.pos = { x: anchor.x - rx * cableMeters, y: anchor.y - 26, z: anchor.z - rz * cableMeters };
  s.player.heading = heading;
  s.player.pitch = 0.05;
  s.player.roll = roll;
  s.player.speed = speedKtValue * KT;
  s.player.throttle = 0.92;
  s.player.latched = { pylonIndex, cableMeters, charge: 0, overGSeconds: 0 };
  s.player.gLoad = computeCentrifugalG(s.player.speed, cableMeters);
  s.targetIndex = pylonIndex;
  return anchor;
}
function predictedSurgeKt(s) {
  const g = s.player.gLoad;
  return Math.round(Math.min(220, Math.max(0, (g - 1) * 52)) * s.spec.surgeGain
    * (1 + 0.45 * (s.player.latched ? s.player.latched.charge : 0)));
}
function seedTrail(s, state, trail, length, drop) {
  const fx = Math.cos(state.heading), fz = Math.sin(state.heading);
  for (let i = length; i >= 1; i--) {
    trail.push({
      x: state.pos.x - fx * i * 13, y: state.pos.y - i * drop,
      z: state.pos.z - fz * i * 13 + Math.sin(i * 0.6) * 2.2,
    });
  }
}

function buildShotScene(name) {
  if (name === 'hangar') {
    selection.aircraft = 0; selection.tiers = [2, 2, 2, 2];
    selection.mode = 0; selection.route = 1; selection.weather = 3;
    screen = 'hangar';
    return null;
  }
  if (name === 'cover') {
    selection.aircraft = 0; selection.tiers = [2, 1, 1, 1];
    selection.mode = 0; selection.route = 2; selection.weather = 0; // mesa apex, tailwind
    const s = buildSortie();
    s.timeSec = 47.3; s.countdown = 0; s.frozen = true;
    // Hero framing: close three-quarter chase from the left flank so the
    // banked airframe fills a third of the frame width, fuselage/canopy/
    // tail in profile, crane airship anchor up-right, cable taut across.
    s.cameraSide = -23; s.cameraYaw = 0.74; s.cameraBack = 36; s.cameraUp = 8; s.cameraPitch = -0.07; s.playerScale = 2.05;
    placeOnWhip(s, 3, 170, -0.42, 151, 0.6);
    // Swing geometry: anchor up-right in frame, cable taut across the shot.
    {
      const anchor = pylonAnchorAt(s.pylons[3], s.timeSec, s.weather);
      const fx0 = Math.cos(s.player.heading), fz0 = Math.sin(s.player.heading);
      s.player.pos = {
        x: anchor.x - (fx0 * 0.74 - fz0 * 0.67) * 170,
        y: anchor.y - 30,
        z: anchor.z - (fz0 * 0.74 + fx0 * 0.67) * 170,
      };
    }
    // Rival ahead-right, caught in the player's sonic wake ring.
    const fx = Math.cos(s.player.heading), fz = Math.sin(s.player.heading);
    const rx = -fz, rz = fx;
    const rival = s.rivals[0];
    rival.renderScale = 2.6;
    rival.state.pos = {
      x: s.player.pos.x + fx * 168 + rx * 88, y: s.player.pos.y + 34,
      z: s.player.pos.z + fz * 168 + rz * 88,
    };
    rival.state.heading = s.player.heading + 0.22;
    rival.state.roll = -0.55; rival.state.pitch = -0.14; rival.state.throttle = 0.85;
    rival.state.wakeStallSeconds = 2;
    s.wakeRings.push({
      x: rival.state.pos.x - fx * 16, y: rival.state.pos.y, z: rival.state.pos.z - fz * 16,
      dirX: fx, dirY: 0.05, dirZ: fz, radius: 30, maxRadius: 110, age: 0.5, strength: 0.9,
      owner: s.player,
    });
    s.rivals = [rival, s.rivals[4]];
    s.rivals[1].renderScale = 1.5;
    s.rivals[1].state.pos = {
      x: s.player.pos.x + fx * 520 - rx * 190, y: s.player.pos.y + 74,
      z: s.player.pos.z + fz * 520 - rz * 190,
    };
    s.rivals[1].state.heading = s.player.heading + 0.1;
    s.rivals[1].state.roll = 0.4;
    seedTrail(s, s.player, s.trail, 30, 0.55);
    seedTrail(s, rival.state, rival.trail, 20, 0.8);
    s.stats.position = 2;
    s.callouts.push({
      text: `${s.player.gLoad.toFixed(1)}G WHIP • +${predictedSurgeKt(s)} KT`,
      color: '#ffd94d', worldPos: { ...s.player.pos }, until: 1e9, dx: 402, dy: -178, size: 34,
    });
    s.callouts.push({
      text: 'WAKE STALL', color: '#53e9ff', worldPos: { ...rival.state.pos },
      until: 1e9, dx: 118, dy: -132, size: 27,
    });
    return s;
  }
  if (name === 'storm') {
    selection.aircraft = 3; selection.tiers = [2, 1, 2, 3];
    selection.mode = 1; selection.route = 10; selection.weather = 3; // dockyard crossing, squall
    const s = buildSortie();
    s.timeSec = 7.45; s.countdown = 0; s.frozen = true; s.showDeck = true;
    // The big callouts carry ARC-CHARGE and the deck target; suppress the
    // small HUD/deck duplicates so each fact appears exactly once.
    s.hideChargeLabel = true; s.hideDeckLabel = true;
    s.skyOverride = WEATHER_PROFILES_6[3].sky;
    // Hero framing on the balloon-buoy anchor: the copper tower at this
    // range swallowed the centre of the frame; the striped balloon reads
    // as the latch point and leaves the deck line clear below.
    s.cameraSide = -24; s.cameraYaw = 0.74; s.cameraBack = 37; s.cameraUp = 8; s.cameraPitch = -0.07; s.playerScale = 1.95;
    placeOnWhip(s, 3, 190, 0.35, 158, 0.68);
    {
      const anchor = pylonAnchorAt(s.pylons[3], s.timeSec, s.weather);
      const fx0 = Math.cos(s.player.heading), fz0 = Math.sin(s.player.heading);
      s.player.pos = {
        x: anchor.x - (fx0 * 0.74 - fz0 * 0.67) * 190,
        y: anchor.y - 30,
        z: anchor.z - (fz0 * 0.74 + fx0 * 0.67) * 190,
      };
    }
    s.player.latched.charge = 1;
    s.pod.carried = true;
    // Deck ahead-below on the release line, far enough that its hull
    // outline never crawls under the airspeed panel.
    const fx = Math.cos(s.player.heading), fz = Math.sin(s.player.heading);
    s.deck = { x: s.player.pos.x + fx * 1080 - fz * 240, y: 118, z: s.player.pos.z + fz * 1080 + fx * 240, radius: 170 };
    s.rivals = [s.rivals[3], s.rivals[2]];
    s.rivals[0].state.pos = { x: s.player.pos.x + fx * 420 - fz * -140, y: s.player.pos.y + 60, z: s.player.pos.z + fz * 420 + fx * -140 };
    s.rivals[0].state.heading = s.player.heading - 0.15; s.rivals[0].state.roll = 0.55;
    s.rivals[1].state.pos = { x: s.player.pos.x - fx * 180, y: s.player.pos.y - 40, z: s.player.pos.z - fz * 180 + 220 };
    s.rivals[1].state.heading = s.player.heading + 0.3; s.rivals[1].state.roll = -0.4;
    seedTrail(s, s.player, s.trail, 26, 0.4);
    s.stats.position = 1;
    s.callouts.push({
      text: 'ARC-CHARGE +45%', color: '#d9b3ff', worldPos: { ...s.player.pos },
      until: 1e9, dx: 345, dy: -262, size: 37,
    });
    s.callouts.push({
      text: 'POD → CARRIER DECK', color: '#3ddc84',
      worldPos: { x: s.deck.x, y: s.deck.y + 30, z: s.deck.z },
      until: 1e9, dx: -30, dy: -168, size: 28,
    });
    return s;
  }
  // glacier: mission-clear surge over the fjord
  selection.aircraft = 4; selection.tiers = [2, 2, 2, 2];
  selection.mode = 0; selection.route = 14; selection.weather = 2; // fjord apex, thermal
  const s = buildSortie();
  s.timeSec = 83.6; s.countdown = 0; s.frozen = true; s.machCone = true;
  s.cameraSide = -19; s.cameraYaw = 0.42; s.cameraBack = 36; s.cameraUp = 8; s.cameraPitch = -0.09; s.playerScale = 2.0;
  const finish = s.pylons[s.pylons.length - 1];
  const anchor = pylonAnchorAt(finish, s.timeSec, s.weather);
  s.player.pos = { x: anchor.x - 560, y: anchor.y + 55, z: anchor.z - 300 };
  s.player.heading = Math.atan2(300, 560);
  s.player.pitch = 0.06; s.player.roll = 0.46;
  s.player.speed = 296 * KT; s.player.throttle = 1; s.player.gLoad = 2.4;
  s.targetIndex = s.pylons.length - 1;
  s.rivals = [s.rivals[1], s.rivals[5]];
  s.rivals[0].renderScale = 2.3;
  s.rivals[1].renderScale = 1.5;
  s.rivals[0].state.pos = { x: s.player.pos.x + 185, y: s.player.pos.y - 34, z: s.player.pos.z + 135 };
  s.rivals[0].state.heading = s.player.heading + 0.58; s.rivals[0].state.roll = -0.5; s.rivals[0].state.pitch = -0.08;
  s.rivals[1].state.pos = { x: s.player.pos.x - 90, y: s.player.pos.y + 88, z: s.player.pos.z - 330 };
  s.rivals[1].state.heading = s.player.heading - 0.05; s.rivals[1].state.roll = -0.28;
  seedTrail(s, s.player, s.trail, 38, 0.35);
  seedTrail(s, s.rivals[0].state, s.rivals[0].trail, 30, 0.5);
  seedTrail(s, s.rivals[1].state, s.rivals[1].trail, 30, 0.5);
  s.wakeRings.push({
    x: s.player.pos.x - 60, y: s.player.pos.y - 4, z: s.player.pos.z - 18,
    dirX: Math.cos(s.player.heading), dirY: 0.05, dirZ: Math.sin(s.player.heading),
    radius: 66, maxRadius: 150, age: 0.7, strength: 1, owner: s.player,
  });
  s.stats.position = 1;
  s.banner = { title: 'MISSION CLEAR • GOLD', subtitle: 'Glacier Fjord Shear — 4.1G whip · 296 KT surge · position 1/7', color: '#ffd94d', compact: true };
  s.callouts.push({
    text: 'MACH SURGE +214 KT', color: '#ffd94d', worldPos: { ...s.player.pos },
    until: 1e9, dx: -215, dy: 150, size: 38,
  });
  return s;
}

// ---------- input + main loop ----------
let paused = false;
const input = createInputControls(canvas, {
  onKey(k) {
    audio.unlock();
    if (k === 'h') showHelp = !showHelp;
    if (k === 'p' && screen === 'flight') paused = !paused;
    if (k === 'r' && screen === 'flight') startFlight();
    if (k === 'enter' && screen !== 'flight') { if (screen === 'hangar') startFlight(); else screen = 'hangar'; }
    if (screen === 'hangar' && k >= '1' && k <= '6') selection.aircraft = Number(k) - 1;
  },
  onPointer(nx, ny, isClick) {
    audio.unlock();
    if (!isClick) return;
    const x = nx * W, y = ny * H;
    for (const zone of clickZones) {
      if (x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h) {
        zone.action();
        return;
      }
    }
  },
  onWheel(dir) {
    if (sortie && screen === 'flight') {
      sortie.player.throttle = Math.max(0, Math.min(1, sortie.player.throttle + dir * 0.07));
    }
  },
});

if (shotMode) {
  sortie = buildShotScene(shotMode);
  if (sortie) screen = 'flight';
} else {
  sortie = buildSortie(); // backdrop state for results safety
  screen = 'hangar';
}

let lastStamp = performance.now();
let accumulator = 0;
const STEP = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.1, (now - lastStamp) / 1000);
  lastStamp = now;
  if (screen === 'flight' && sortie && !paused) {
    accumulator += elapsed;
    while (accumulator >= STEP) {
      stepSortie(sortie, input.sample(sortie.player), STEP);
      accumulator -= STEP;
    }
    renderFlight(sortie);
    if (paused) renderCentreBanner(ctx, W, H, 'PAUSED', 'P to resume');
  } else if (screen === 'hangar') {
    renderHangar(shotMode === 'hangar' ? 12.4 : now / 1000);
  } else if (screen === 'results' && sortie) {
    renderResults(sortie);
  }
  if (screen === 'flight' && paused) renderCentreBanner(ctx, W, H, 'PAUSED', 'P to resume');
}
requestAnimationFrame(frame);

// Playtest / verification surface.
window.WHIPLINE = {
  summary() {
    const s = sortie;
    return {
      screen, mode: s ? s.mode.id : null, route: s ? s.route.id : null,
      weather: s ? s.weather.id : null,
      speedKt: s ? Math.round(speedKt(s.player)) : 0,
      altitudeFt: s ? Math.round(s.player.pos.y * 3.281) : 0,
      gLoad: s ? Number(s.player.gLoad.toFixed(2)) : 0,
      latched: s ? !!s.player.latched : false,
      targetIndex: s ? s.targetIndex : 0,
      position: s ? s.stats.position : 0,
      finished: s ? s.finished : false,
      headline: `${AIRCRAFT_FLEET_6.length} aircraft ${ROUTES_18.length} routes ${WEATHER_PROFILES_6.length} weather ${RIVAL_PILOTS_6.length} rivals ${MISSIONS_12.length} missions ${GAME_MODES_4.length} modes`,
    };
  },
  start(modeIndex = 0, routeIndex = 1, weatherIndex = 0) {
    selection.mode = modeIndex; selection.route = routeIndex; selection.weather = weatherIndex;
    startFlight();
    if (sortie) sortie.countdown = 0;
    return this.summary();
  },
  latchToggle() { input.queueLatchToggle(); },
};
