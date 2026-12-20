// WHIPLINE renderer: deterministic Canvas2D 3D. Hero-framing chase camera,
// painter's-algorithm faceted meshes for terrain and aircraft, gradient sky
// with parallax mesa/cloud layers, sun and rain, a thick tether-tension glow
// with a dashed tangent release arc, target rings and sonic wake-ring impact
// rings. Same seed + same state = same frame, pixel for pixel.
import { terrainHeightAt, pylonAnchorAt } from './routes_biomes_18.js';
import { valueNoise2 } from './weather_systems_6.js';

export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
export function mixColor(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}
export function shade(hex, f) {
  const c = hexRgb(hex);
  return `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * f)))).join(',')})`;
}

export function createCamera(pos, heading, pitch, width, height) {
  const cp = Math.cos(pitch);
  const fwd = { x: Math.cos(heading) * cp, y: Math.sin(pitch), z: Math.sin(heading) * cp };
  let right = { x: -fwd.z, y: 0, z: fwd.x };
  const rl = Math.hypot(right.x, right.z) || 1;
  right = { x: right.x / rl, y: 0, z: right.z / rl };
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };
  return { pos, fwd, right, up, width, height, focal: height * 0.92 };
}

export function projectPoint(cam, p) {
  const dx = p.x - cam.pos.x, dy = p.y - cam.pos.y, dz = p.z - cam.pos.z;
  const cz = dx * cam.fwd.x + dy * cam.fwd.y + dz * cam.fwd.z;
  if (cz < 4) return null;
  const cx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const cy = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  return {
    x: cam.width / 2 + (cx / cz) * cam.focal,
    y: cam.height / 2 - (cy / cz) * cam.focal,
    depth: cz, scale: cam.focal / cz,
  };
}

function poly(ctx, points, fill, outlineWidth = 0) {
  if (points.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (outlineWidth > 0) {
    // Dark facet edge: keeps the airframe silhouette readable at thumbnail
    // size against bright sky, sun halo and terrain alike.
    ctx.strokeStyle = 'rgba(24,18,28,0.6)';
    ctx.lineWidth = outlineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

const SUN_DIR = { x: 0.62, y: 0.34, z: -0.55 };

// Gradient sky, sun disc with halo, stars on dark skies, rain in squalls.
export function renderDramaticSky(ctx, cam, sky, weather, timeSec) {
  const { width: W, height: H } = cam;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, sky.top); grad.addColorStop(0.52, sky.mid); grad.addColorStop(0.78, sky.horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  const sunPos = projectPoint(cam, {
    x: cam.pos.x + SUN_DIR.x * 9000, y: cam.pos.y + SUN_DIR.y * 9000, z: cam.pos.z + SUN_DIR.z * 9000,
  });
  if (sunPos) {
    // Restrained halo: the old 0.42H wash swallowed the hero airframe
    // whenever the chase view crossed the sun. Sky stays dramatic, the
    // aircraft silhouette stays in charge of the frame.
    const halo = ctx.createRadialGradient(sunPos.x, sunPos.y, 4, sunPos.x, sunPos.y, H * 0.3);
    halo.addColorStop(0, sky.sun); halo.addColorStop(0.14, sky.horizon + '7a'); halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(sunPos.x, sunPos.y, H * 0.032, 0, Math.PI * 2);
    ctx.fillStyle = sky.sun; ctx.fill();
  }
  const dark = hexRgb(sky.top).reduce((a, b) => a + b, 0) < 260;
  if (dark) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 90; i++) {
      const sx = valueNoise2(i * 3.7, 1, 41) * W;
      const sy = valueNoise2(i * 5.1, 2, 43) * H * 0.42;
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
  }
  if (weather && (weather.id === 'squall' || weather.id === 'microburst')) {
    ctx.strokeStyle = 'rgba(200,215,255,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 130; i++) {
      const rx = ((valueNoise2(i * 7.3, 3, 53) * W + timeSec * 260) % W);
      const ry = ((valueNoise2(i * 9.1, 4, 59) * H + timeSec * 900) % H);
      ctx.moveTo(rx, ry); ctx.lineTo(rx - 7, ry + 24);
    }
    ctx.stroke();
    // Lightning: a jagged bolt on a deterministic schedule.
    const phase = timeSec % 3.7;
    if (weather.id === 'squall' && phase < 0.14) {
      const bx = W * (0.18 + valueNoise2(Math.floor(timeSec / 3.7), 8, 61) * 0.6);
      ctx.strokeStyle = 'rgba(230,225,255,0.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      let x = bx, y = H * 0.06;
      ctx.moveTo(x, y);
      for (let s = 0; s < 7; s++) { x += (valueNoise2(s, Math.floor(timeSec / 3.7), 67) - 0.5) * 90; y += H * 0.075; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
}

// Sky parallax layers: two distant mesa/fjord ridge silhouettes and long
// cloud bands that slide against the heading. They fill the empty upper
// frame in every biome, so the hero aircraft always flies against layered
// depth instead of a flat gradient. Pure function of heading + seed.
export function renderSkyParallaxLayers(ctx, cam, sky, seed, heading) {
  const { width: W, height: H } = cam;
  const slide = ((heading * 260) % W + W) % W;
  // Long cloud bands, high and mid sky.
  for (const band of [
    { y: 0.19, h: 17, alpha: '1f', speed: 0.35, seedOff: 11 },
    { y: 0.33, h: 23, alpha: '28', speed: 0.6, seedOff: 23 },
    { y: 0.46, h: 19, alpha: '1a', speed: 0.9, seedOff: 37 },
  ]) {
    ctx.fillStyle = sky.cloud + band.alpha;
    for (let i = -1; i < 5; i++) {
      const n = valueNoise2(i * 2.7 + band.seedOff, seed % 97, 211);
      const cx = i * (W / 3.3) + n * 220 - slide * band.speed % (W / 3.3);
      const cy = H * band.y + (n - 0.5) * 58;
      const w = 150 + n * 190;
      for (const [ox, oy, r] of [[-0.32, 0.16, 0.3], [0, -0.12, 0.42], [0.34, 0.12, 0.3]]) {
        ctx.beginPath();
        ctx.ellipse(cx + ox * w, cy + oy * band.h, r * w, band.h * (0.55 + r * 0.5), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Distant ridge silhouettes just above the terrain horizon.
  for (const ridge of [
    { base: 0.605, amp: 88, mix: 0.42, speed: 0.5, seedOff: 5 },
    { base: 0.675, amp: 58, mix: 0.22, speed: 0.85, seedOff: 17 },
  ]) {
    ctx.fillStyle = mixColor(sky.top, sky.fog, ridge.mix);
    ctx.beginPath();
    ctx.moveTo(-4, H * 0.78);
    for (let x = -4; x <= W + 64; x += 64) {
      const n = valueNoise2((x + slide * ridge.speed) / 230 + ridge.seedOff, seed % 89, 223);
      const plateau = Math.floor(n * 4) / 4; // flat mesa tops, not sine hills
      ctx.lineTo(x, H * ridge.base - plateau * ridge.amp);
      ctx.lineTo(x + 40, H * ridge.base - plateau * ridge.amp);
    }
    ctx.lineTo(W + 4, H * 0.78);
    ctx.closePath();
    ctx.fill();
  }
}

// Hero-framing speed lines: short radial streaks at the frame edges whose
// length grows with airspeed, so a still frame still reads as fast flight.
export function renderHeroSpeedLines(ctx, W, H, speedKtValue, heading) {
  const strength = Math.max(0, Math.min(1, (speedKtValue - 120) / 180));
  if (strength <= 0.02) return;
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const n = valueNoise2(i * 3.1, Math.floor(heading * 10), 239);
    const y = H * (0.16 + n * 0.62);
    const len = (46 + n * 110) * strength;
    const x0 = side < 0 ? 6 + n * 60 : W - 6 - n * 60;
    ctx.strokeStyle = `rgba(230,248,255,${0.1 + strength * 0.3})`;
    ctx.lineWidth = 2 + n * 2.2;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 - side * len, y + len * 0.16);
    ctx.stroke();
  }
}

// Billboard cloud puffs on a wrapping lattice, tinted by the sky.
export function renderCloudLayer(ctx, cam, sky, seed, timeSec) {
  const cell = 1500;
  const baseX = Math.floor(cam.pos.x / cell), baseZ = Math.floor(cam.pos.z / cell);
  const puffs = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const gx = baseX + i, gz = baseZ + j;
    const n = valueNoise2(gx * 1.3, gz * 1.3, seed + 71);
    if (n < 0.42) continue;
    const p = {
      x: gx * cell + n * 700 + timeSec * 6 % cell, y: 780 + n * 260, z: gz * cell + valueNoise2(gz, gx, seed + 73) * 700,
    };
    const s = projectPoint(cam, p);
    if (s && s.depth < 7000) puffs.push({ s, n });
  }
  puffs.sort((a, b) => b.s.depth - a.s.depth);
  for (const { s, n } of puffs) {
    const w = 340 * s.scale * (0.7 + n * 0.6), h = w * 0.3;
    ctx.fillStyle = sky.cloud + '59';
    for (const [ox, oy, r] of [[-0.3, 0.08, 0.34], [0, -0.1, 0.44], [0.32, 0.06, 0.32], [0.05, 0.14, 0.4]]) {
      ctx.beginPath();
      ctx.ellipse(s.x + ox * w, s.y + oy * h, r * w, r * h * 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// Faceted terrain mesh around the camera, biome palette by height band,
// fog-blended with distance. Water plane for sea/fjord/dockyard biomes.
export function renderTerrainBiome(ctx, cam, airspace, sky) {
  const step = 120, extent = 1800;
  const cx = Math.round(cam.pos.x / step) * step, cz = Math.round(cam.pos.z / step) * step;
  if (['stacks', 'fjord', 'dockyard'].includes(airspace.terrain)) {
    const corners = [[-extent * 2, -extent * 2], [extent * 2, -extent * 2], [extent * 2, extent * 2], [-extent * 2, extent * 2]]
      .map(([ox, oz]) => projectPoint(cam, { x: cx + ox, y: 9, z: cz + oz }));
    poly(ctx, corners, mixColor(airspace.palette.water, sky.fog, 0.25));
  }
  const quads = [];
  const heights = new Map();
  const heightAt = (x, z) => {
    const key = x + ',' + z;
    if (!heights.has(key)) heights.set(key, terrainHeightAt(airspace, x, z));
    return heights.get(key);
  };
  for (let gx = -extent; gx < extent; gx += step) {
    for (let gz = -extent; gz < extent; gz += step) {
      const x = cx + gx, z = cz + gz;
      const corners = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]]
        .map(([px, pz]) => ({ x: px, y: heightAt(px, pz), z: pz }));
      const mid = {
        x: x + step / 2, y: corners.reduce((a, c) => a + c.y, 0) / 4, z: z + step / 2,
      };
      const depth = Math.hypot(mid.x - cam.pos.x, mid.y - cam.pos.y, mid.z - cam.pos.z);
      if (depth > extent * 1.45) continue;
      const projected = corners.map((c) => projectPoint(cam, c));
      if (projected.some((p) => !p)) continue;
      quads.push({ corners, projected, mid, depth });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  const pal = airspace.palette;
  for (const q of quads) {
    const hNorm = Math.max(0, Math.min(1, (q.mid.y - 20) / (airspace.baseAlt + airspace.relief)));
    let color = hNorm < 0.34 ? mixColor(pal.low, pal.mid, hNorm / 0.34)
      : hNorm < 0.7 ? mixColor(pal.mid, pal.high, (hNorm - 0.34) / 0.36)
        : mixColor(pal.high, pal.cap, (hNorm - 0.7) / 0.3);
    // Slope shading from the height gradient toward the sun.
    const slope = (q.corners[1].y - q.corners[0].y + q.corners[2].y - q.corners[3].y) / step;
    const lit = (0.8 + Math.max(-0.3, Math.min(0.34, slope * 0.5))) * (0.9 + valueNoise2(q.mid.x / 120, q.mid.z / 120, 97) * 0.2);
    const fogT = Math.min(0.86, Math.max(0, (q.depth - 700) / 2400));
    const rgb = color.match(/\d+/g).map(Number);
    ctx.fillStyle = `rgb(${rgb.map((v, i) => Math.round((v * lit) * (1 - fogT) + hexRgb(sky.fog)[i] * fogT)).join(',')})`;
    ctx.beginPath();
    ctx.moveTo(q.projected[0].x, q.projected[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(q.projected[i].x, q.projected[i].y);
    ctx.closePath(); ctx.fill();
  }
}

// One anchor structure: copper pylon tower, balloon-buoy, or crane airship,
// plus the glowing target ring the pilot is hunting.
export function renderPylonAnchor(ctx, cam, pylon, anchor, sky, isTarget, timeSec, isFinish) {
  const ground = { x: pylon.x, y: pylon.groundY, z: pylon.z };
  const top = projectPoint(cam, anchor);
  if (!top || top.depth > 5200) return;
  const fogT = Math.min(0.8, Math.max(0, (top.depth - 800) / 2600));
  const copper = mixColor('#b06a34', sky.fog, fogT);
  const copperDark = mixColor('#7a4522', sky.fog, fogT);
  if (pylon.type === 'pylon') {
    // Copper lattice tower: wide feet and a thick crown so it reads as a
    // built anchor, but slim enough not to swallow the frame when the
    // chase camera passes close.
    const baseHalf = 13, topHalf = 5;
    const corners = [];
    for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corners.push({
        base: projectPoint(cam, { x: ground.x + ox * baseHalf, y: ground.y, z: ground.z + oz * baseHalf }),
        top: projectPoint(cam, { x: anchor.x + ox * topHalf, y: anchor.y - 6, z: anchor.z + oz * topHalf }),
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      poly(ctx, [a.base, b.base, b.top, a.top], i % 2 ? copper : copperDark,
        Math.max(0.8, top.scale * 0.9));
    }
    // Cross braces, two horizontal girts and a crown platform the cable
    // visibly anchors to.
    ctx.strokeStyle = copperDark; ctx.lineWidth = Math.max(1.4, top.scale * 2.2);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      if (a.base && b.top) { ctx.moveTo(a.base.x, a.base.y); ctx.lineTo(b.top.x, b.top.y); }
    }
    ctx.stroke();
    for (const t of [0.38, 0.68]) {
      const ringPts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([ox, oz]) => {
        const half = baseHalf + (topHalf - baseHalf) * t;
        return projectPoint(cam, {
          x: ground.x + ox * half, y: ground.y + (anchor.y - 6 - ground.y) * t, z: ground.z + oz * half,
        });
      });
      if (ringPts.every(Boolean)) {
        ctx.strokeStyle = copperDark; ctx.lineWidth = Math.max(1.6, top.scale * 2.6);
        ctx.beginPath();
        ringPts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.closePath(); ctx.stroke();
      }
    }
    const crown = [[-15, -15], [15, -15], [15, 15], [-15, 15]]
      .map(([ox, oz]) => projectPoint(cam, { x: anchor.x + ox, y: anchor.y - 7, z: anchor.z + oz }));
    poly(ctx, crown, copperDark, Math.max(0.8, top.scale));
  } else if (pylon.type === 'balloon') {
    // Striped balloon-buoy: gore stripes, equator band, rigging lines and
    // a gondola, so the anchor reads as a balloon at thumbnail size.
    const r = 34 * Math.min(top.scale, 2.3);
    const grad = ctx.createRadialGradient(top.x - r * 0.35, top.y - r * 0.4, r * 0.15, top.x, top.y, r);
    grad.addColorStop(0, mixColor('#ffb066', sky.fog, fogT));
    grad.addColorStop(1, mixColor('#b34a26', sky.fog, fogT));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(top.x, top.y, r * 0.84, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(top.x, top.y, r * 0.84, r, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = mixColor('#7a2e3e', sky.fog, fogT);
    for (const t of [-0.62, -0.21, 0.21, 0.62]) {
      ctx.fillRect(top.x + t * r * 0.84 - r * 0.1, top.y - r, r * 0.2, r * 2);
    }
    ctx.fillStyle = 'rgba(255,230,180,0.85)';
    ctx.fillRect(top.x - r, top.y - r * 0.1, r * 2, r * 0.16);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,26,18,0.7)'; ctx.lineWidth = Math.max(1.4, top.scale * 1.2);
    ctx.beginPath(); ctx.ellipse(top.x, top.y, r * 0.84, r, 0, 0, Math.PI * 2); ctx.stroke();
    const gondola = projectPoint(cam, { x: anchor.x, y: anchor.y - 46, z: anchor.z });
    if (gondola) {
      ctx.strokeStyle = copperDark; ctx.lineWidth = Math.max(1.4, top.scale * 1.4);
      ctx.beginPath();
      ctx.moveTo(top.x - r * 0.5, top.y + r * 0.78); ctx.lineTo(gondola.x - 10 * top.scale, gondola.y);
      ctx.moveTo(top.x + r * 0.5, top.y + r * 0.78); ctx.lineTo(gondola.x + 10 * top.scale, gondola.y);
      ctx.moveTo(top.x, top.y + r * 0.96); ctx.lineTo(gondola.x, gondola.y);
      ctx.stroke();
      poly(ctx, [
        { x: gondola.x - 14 * top.scale, y: gondola.y }, { x: gondola.x + 14 * top.scale, y: gondola.y },
        { x: gondola.x + 9 * top.scale, y: gondola.y + 15 * top.scale }, { x: gondola.x - 9 * top.scale, y: gondola.y + 15 * top.scale },
      ], copperDark, Math.max(0.8, top.scale));
    }
  } else { // crane airship
    // Substantial crane airship: striped envelope with tail fins, a lit
    // gondola and a crane arm whose hook is the latch point. The old flat
    // brown ellipse read as a UFO behind the target ring.
    const r = 58 * Math.min(top.scale, 2.2);
    const ey = top.y - r * 0.52;
    // Tail fins behind the envelope.
    ctx.fillStyle = mixColor('#8a3b2e', sky.fog, fogT);
    ctx.beginPath();
    ctx.moveTo(top.x - r * 0.86, ey);
    ctx.lineTo(top.x - r * 1.22, ey - r * 0.42); ctx.lineTo(top.x - r * 1.08, ey + r * 0.02);
    ctx.lineTo(top.x - r * 1.2, ey + r * 0.4); ctx.closePath(); ctx.fill();
    const grad = ctx.createLinearGradient(top.x, ey - r * 0.46, top.x, ey + r * 0.46);
    grad.addColorStop(0, mixColor('#e8a860', sky.fog, fogT));
    grad.addColorStop(0.55, mixColor('#b06a34', sky.fog, fogT));
    grad.addColorStop(1, mixColor('#6e3f22', sky.fog, fogT));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(top.x, ey, r, r * 0.46, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(top.x, ey, r, r * 0.46, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = mixColor('#7a2e3e', sky.fog, fogT);
    for (const t of [-0.58, -0.18, 0.22, 0.6]) ctx.fillRect(top.x + t * r - r * 0.07, ey - r * 0.5, r * 0.14, r);
    ctx.fillStyle = 'rgba(255,230,180,0.9)';
    ctx.fillRect(top.x - r, ey - r * 0.07, r * 2, r * 0.13);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,26,18,0.7)'; ctx.lineWidth = Math.max(1.4, top.scale * 1.2);
    ctx.beginPath(); ctx.ellipse(top.x, ey, r, r * 0.46, 0, 0, Math.PI * 2); ctx.stroke();
    // Gondola with lit windows under the envelope.
    const gy = ey + r * 0.52;
    poly(ctx, [
      { x: top.x - r * 0.34, y: gy }, { x: top.x + r * 0.34, y: gy },
      { x: top.x + r * 0.26, y: gy + r * 0.24 }, { x: top.x - r * 0.26, y: gy + r * 0.24 },
    ], copperDark, Math.max(0.8, top.scale));
    ctx.fillStyle = '#ffd98a';
    for (let i = -2; i <= 2; i++) ctx.fillRect(top.x + i * r * 0.12 - r * 0.035, gy + r * 0.07, r * 0.07, r * 0.09);
    // Crane arm from gondola down to the latch hook at the anchor point.
    ctx.strokeStyle = copperDark; ctx.lineWidth = Math.max(2, top.scale * 3);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(top.x - r * 0.2, gy + r * 0.1);
    ctx.lineTo(top.x + r * 0.34, gy + r * 0.34);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,217,138,0.9)'; ctx.lineWidth = Math.max(1.2, top.scale * 1.4);
    ctx.beginPath(); ctx.moveTo(top.x + r * 0.34, gy + r * 0.34); ctx.lineTo(top.x, top.y); ctx.stroke();
  }
  // Anchor hub + target ring.
  ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(2.4, 4.6 * top.scale), 0, Math.PI * 2);
  ctx.fillStyle = '#ffd98a'; ctx.fill();
  if (isTarget || isFinish) {
    // Calm ring: the old 102 px cap dwarfed the hero aircraft and ate
    // the callouts. The anchor hub + cable carry the read now.
    const pulse = 1 + Math.sin(timeSec * 4) * 0.05;
    const ringR = Math.min(isFinish ? 82 : 62, (isFinish ? 34 : 25) * top.scale) * pulse;
    ctx.strokeStyle = isFinish ? '#ffd94d' : '#53e9ff';
    ctx.lineWidth = Math.max(2, 2.8 * top.scale);
    ctx.beginPath(); ctx.arc(top.x, top.y, ringR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, 1.2 * top.scale);
    ctx.beginPath(); ctx.arc(top.x, top.y, ringR * 0.84, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = timeSec * 1.6 + i * Math.PI / 2;
      const cxp = top.x + Math.cos(a) * ringR, cyp = top.y + Math.sin(a) * ringR;
      ctx.fillStyle = isFinish ? '#ffd94d' : '#53e9ff';
      ctx.beginPath(); ctx.arc(cxp, cyp, Math.max(2, 3 * top.scale), 0, Math.PI * 2); ctx.fill();
    }
  }
}

export function renderPylonField(ctx, cam, pylons, sky, targetIndex, timeSec, weather) {
  const items = pylons.map((pylon) => {
    const anchor = pylonAnchorAt(pylon, timeSec, weather);
    const depth = Math.hypot(anchor.x - cam.pos.x, anchor.z - cam.pos.z);
    return { pylon, anchor, depth };
  }).sort((a, b) => b.depth - a.depth);
  for (const { pylon, anchor } of items) {
    renderPylonAnchor(ctx, cam, pylon, anchor, sky,
      pylon.index === targetIndex, timeSec, pylon.index === pylons.length - 1);
  }
}

// Faceted aircraft mesh built from the catalog's wing/fuselage parameters:
// tapered fuselage prism, swept wings, tail variant, glass canopy, jet glow.
export function buildAircraftMesh(spec) {
  const m = spec.mesh, L = m.fuselage, S = m.wingSpan / 2, sweep = m.wingSweep * S;
  // Long nose, deep fuselage: from the chase view the body must read as a
  // tapered tube with a canopy, not a crossing point between two wings.
  const nose = [L * 0.62, -0.08, 0], tailTop = [-L * 0.46, 0.62, 0];
  const ring = (x, r, yOff = 0) => [[x, yOff + r, 0], [x, yOff + r * 0.32, r], [x, yOff - r * 0.8, r * 0.58],
    [x, yOff - r * 0.8, -r * 0.58], [x, yOff + r * 0.32, -r]];
  const mid = ring(L * 0.1, 1.5), rear = ring(-L * 0.34, 0.98, 0.2);
  const faces = [];
  const quad = (a, b, c, d, part) => faces.push({ pts: [a, b, c, d], part });
  const tri = (a, b, c, part) => faces.push({ pts: [a, b, c], part });
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    tri(nose, mid[j], mid[i], 'body');
    quad(mid[i], mid[j], rear[j], rear[i], i === 0 ? 'accent' : 'body');
    tri(rear[i], rear[j], tailTop, 'body');
  }
  // Canopy bubble, tall enough to break the fuselage line.
  const can = [[L * 0.34, 0.85, 0], [L * 0.08, 1.78, 0.55], [-L * 0.16, 1.15, 0], [L * 0.08, 1.78, -0.55]];
  tri(can[0], can[1], can[2], 'canopy'); tri(can[0], can[2], can[3], 'canopy');
  // Wings with real chord and thickness: top face, bottom face, tip.
  for (const side of [1, -1]) {
    const rootF = [L * 0.17, -0.18, side * 0.85], rootB = [-L * 0.25, -0.18, side * 0.85];
    const tipF = [L * 0.13 - sweep - 1.15, 0.42, side * S], tipB = [-L * 0.2 - sweep + 0.35, 0.42, side * S];
    const lift = (p, dy) => [p[0], p[1] + dy, p[2]];
    quad(lift(rootF, 0.24), lift(tipF, 0.24), lift(tipB, 0.24), lift(rootB, 0.24), 'wing');
    quad(lift(rootB, -0.24), lift(tipB, -0.24), lift(tipF, -0.24), lift(rootF, -0.24), 'wingDark');
    quad(lift(tipF, 0.24), lift(tipF, -0.24), lift(tipB, -0.24), lift(tipB, 0.24), 'accent');
    // Tailplanes + fins by variant, sized to read at thumbnail scale.
    const tRoot = [-L * 0.33, 0.5, side * 0.5], tTip = [-L * 0.45, 0.85, side * S * 0.46];
    quad(tRoot, tTip, [tTip[0] - 1.6, tTip[1], tTip[2]], [-L * 0.47, 0.5, side * 0.5], 'wing');
    if (m.tail === 'twin-fin' || m.tail === 'twin-boom') {
      quad([-L * 0.29, 0.45, side * S * 0.42], [-L * 0.43, 2.6, side * S * 0.42],
        [-L * 0.54, 2.6, side * S * 0.42], [-L * 0.5, 0.45, side * S * 0.42], 'accent');
    }
  }
  if (m.tail !== 'twin-fin' && m.tail !== 'twin-boom') {
    quad([-L * 0.24, 0.65, 0], [-L * 0.41, 3.0, 0], [-L * 0.55, 3.0, 0], [-L * 0.51, 0.65, 0], 'accent');
  }
  return faces;
}

function rotatePoint(p, heading, pitch, roll) {
  // Local axes: x nose, y up, z right wing. Roll, then pitch, then heading.
  let [x, y, z] = p;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  [y, z] = [y * cr - z * sr, y * sr + z * cr];
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  [x, y] = [x * cp - y * sp, x * sp + y * cp];
  const ch = Math.cos(heading), sh = Math.sin(heading);
  return { x: x * ch - z * sh, y, z: x * sh + z * ch };
}

export function renderFacetedAircraft3D(ctx, cam, state, spec, liveryOverride, scaleBoost = 1) {
  const livery = liveryOverride || spec.livery;
  const faces = buildAircraftMesh(spec);
  const drawn = [];
  for (const face of faces) {
    const world = face.pts.map((p) => {
      const r = rotatePoint([p[0] * scaleBoost, p[1] * scaleBoost, p[2] * scaleBoost],
        state.heading, state.pitch, state.roll);
      return { x: state.pos.x + r.x, y: state.pos.y + r.y, z: state.pos.z + r.z };
    });
    const projected = world.map((p) => projectPoint(cam, p));
    if (projected.some((p) => !p)) continue;
    const depth = projected.reduce((a, p) => a + p.depth, 0) / projected.length;
    // Face normal for sun shading.
    const [a, b, c] = world;
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const lit = 0.94 + 0.46 * Math.max(0, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z);
    const base = face.part === 'canopy' ? '#9fd8ef'
      : face.part === 'accent' ? livery.accent
        : face.part === 'wing' ? livery.wing
          : face.part === 'wingDark' ? shade(livery.wing, 0.55)
            : livery.body;
    drawn.push({ projected, depth, color: shade(base.startsWith('#') ? base : livery.body, lit) });
  }
  drawn.sort((a, b) => b.depth - a.depth);
  for (const f of drawn) {
    poly(ctx, f.projected, f.color, Math.max(0.9, Math.min(3.2, 140 / f.depth)));
  }
  // Wingtip navigation lights: red/green beads that pin the wingspan and
  // bank angle in a still frame.
  for (const side of [1, -1]) {
    const tipLocal = [spec.mesh.fuselage * 0.02 - spec.mesh.wingSweep * spec.mesh.wingSpan * 0.5,
      0.66, side * spec.mesh.wingSpan * 0.5];
    const tip = rotatePoint(tipLocal.map((v) => v * scaleBoost), state.heading, state.pitch, state.roll);
    const pp = projectPoint(cam, { x: state.pos.x + tip.x, y: state.pos.y + tip.y, z: state.pos.z + tip.z });
    if (pp) {
      ctx.fillStyle = side > 0 ? '#3ddc84' : '#ff5470';
      ctx.beginPath(); ctx.arc(pp.x, pp.y, Math.max(2, Math.min(6, pp.scale * 0.32 * scaleBoost)), 0, Math.PI * 2); ctx.fill();
    }
  }
  // Engine glow at the tail: a tight exhaust flame, never a sun. The old
  // uncapped radius reached ~150 px on the hero and erased the fuselage.
  const tail = rotatePoint([-spec.mesh.fuselage * 0.52 * scaleBoost, 0.3 * scaleBoost, 0],
    state.heading, state.pitch, state.roll);
  const tp = projectPoint(cam, { x: state.pos.x + tail.x, y: state.pos.y + tail.y, z: state.pos.z + tail.z });
  if (tp) {
    const r = Math.min(13, Math.max(2, 0.85 * tp.scale * scaleBoost) * (0.7 + state.throttle * 0.7));
    const glow = ctx.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, r * 1.9);
    glow.addColorStop(0, 'rgba(255,220,150,0.9)');
    glow.addColorStop(0.45, 'rgba(255,140,60,0.4)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(tp.x, tp.y, r * 1.9, 0, Math.PI * 2); ctx.fill();
  }
}

// The signature frame: tether-tension glow — a thick cyan cable whose
// brightness and travelling tension pulses grow with G-load, bowing under
// wind — plus a bold dashed amber tangent arc with an arrowhead showing
// where a release right now would throw the aircraft.
export function renderTetherTensionGlow(ctx, cam, state, anchor, weather, charge, timeSec = 0) {
  const from = projectPoint(cam, state.pos);
  const to = projectPoint(cam, anchor);
  if (!from || !to) return;
  const bow = weather.windKt * 0.9;
  const midWorld = {
    x: (state.pos.x + anchor.x) / 2 - bow * 0.4,
    y: (state.pos.y + anchor.y) / 2 - Math.hypot(anchor.x - state.pos.x, anchor.z - state.pos.z) * 0.045,
    z: (state.pos.z + anchor.z) / 2 + bow * 0.55,
  };
  const mid = projectPoint(cam, midWorld);
  if (!mid) return;
  ctx.lineCap = 'round';
  const tension = Math.max(0, Math.min(1, ((state.gLoad || 1) - 1) / 3.8));
  const cablePath = () => {
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(mid.x, mid.y, to.x, to.y);
  };
  ctx.strokeStyle = charge > 0.05 ? 'rgba(190,140,255,0.4)' : 'rgba(83,233,255,0.38)';
  ctx.lineWidth = 13 + tension * 7;
  cablePath(); ctx.stroke();
  ctx.strokeStyle = charge > 0.05 ? '#d9b3ff' : '#53e9ff';
  ctx.lineWidth = 5 + tension * 2.4;
  cablePath(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 1.8;
  cablePath(); ctx.stroke();
  // Tension pulses racing from anchor to aircraft, faster under load.
  ctx.fillStyle = charge > 0.05 ? '#f0dcff' : '#c8f6ff';
  for (let i = 0; i < 5; i++) {
    const t = ((timeSec * (0.55 + tension * 0.9) + i / 5) % 1);
    const px = (1 - t) * (1 - t) * to.x + 2 * (1 - t) * t * mid.x + t * t * from.x;
    const py = (1 - t) * (1 - t) * to.y + 2 * (1 - t) * t * mid.y + t * t * from.y;
    ctx.beginPath(); ctx.arc(px, py, 3.4 + tension * 2.6, 0, Math.PI * 2); ctx.fill();
  }
  // Latch claw glow where the cable bites the airframe.
  const claw = ctx.createRadialGradient(from.x, from.y, 0, from.x, from.y, 26);
  claw.addColorStop(0, 'rgba(200,246,255,0.85)');
  claw.addColorStop(1, 'transparent');
  ctx.fillStyle = claw;
  ctx.beginPath(); ctx.arc(from.x, from.y, 26, 0, Math.PI * 2); ctx.fill();
  if (charge > 0.05) { // arc lightning crawling the cable
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const x = (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * mid.x + t * t * to.x
        + (valueNoise2(i * 3.3, Math.floor(timeSec * 11), 83) - 0.5) * 16;
      const y = (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * mid.y + t * t * to.y
        + (valueNoise2(i * 4.1, Math.floor(timeSec * 11), 89) - 0.5) * 16;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Bold dashed tangent release arc sweeping away from the nose, with a
  // dark underlay so the dashes survive bright terrain and an arrowhead
  // at the throw point.
  const nose = { x: Math.cos(state.heading), z: Math.sin(state.heading) };
  const arcPts = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, dist = t * 640;
    const p = projectPoint(cam, {
      x: state.pos.x + nose.x * dist,
      y: state.pos.y + Math.sin(state.pitch) * dist + t * t * 58,
      z: state.pos.z + nose.z * dist,
    });
    if (p) arcPts.push(p);
  }
  if (arcPts.length > 2) {
    for (const [style, width] of [['rgba(30,20,10,0.55)', 9], ['rgba(255,201,77,0.98)', 5.2]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.setLineDash([17, 11]);
      ctx.beginPath();
      arcPts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const end = arcPts[arcPts.length - 1], prev = arcPts[arcPts.length - 3];
    const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
    ctx.fillStyle = '#ffc94d';
    ctx.beginPath();
    ctx.moveTo(end.x + Math.cos(ang) * 22, end.y + Math.sin(ang) * 22);
    ctx.lineTo(end.x + Math.cos(ang + 2.55) * 17, end.y + Math.sin(ang + 2.55) * 17);
    ctx.lineTo(end.x + Math.cos(ang - 2.55) * 17, end.y + Math.sin(ang - 2.55) * 17);
    ctx.closePath(); ctx.fill();
  }
}
// Backwards-compatible alias for the tether renderer.
export const renderTetherAndTangentArc = renderTetherTensionGlow;

// Wake-ring impact: expanding sonic rings drawn as true circles in their
// own plane, double-walled with radial spokes so the hit on a rival reads
// as a shockwave, not a soap bubble.
export function renderWakeRingImpact(ctx, cam, wakeRings) {
  for (const ring of wakeRings) {
    const dir = { x: ring.dirX, y: ring.dirY, z: ring.dirZ };
    let u = { x: -dir.z, y: 0, z: dir.x };
    const ul = Math.hypot(u.x, u.z) || 1;
    u = { x: u.x / ul, y: 0, z: u.z / ul };
    const v = { x: u.y * dir.z - u.z * dir.y, y: u.z * dir.x - u.x * dir.z, z: u.x * dir.y - u.y * dir.x };
    const alpha = Math.max(0, 1 - ring.radius / ring.maxRadius);
    const ringPoint = (a, rScale) => projectPoint(cam, {
      x: ring.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * ring.radius * rScale,
      y: ring.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * ring.radius * rScale,
      z: ring.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * ring.radius * rScale,
    });
    for (const [rScale, width, aMul] of [[1, 5.4, 0.95], [0.78, 3, 0.6], [1.22, 2.2, 0.4]]) {
      ctx.strokeStyle = `rgba(160,240,255,${(0.2 + alpha * 0.75) * aMul})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 40; i++) {
        const p = ringPoint((i / 40) * Math.PI * 2, rScale);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    // Radial impact spokes between the inner and outer walls.
    ctx.strokeStyle = `rgba(200,248,255,${0.25 + alpha * 0.55})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + ring.age * 1.4;
      const p1 = ringPoint(a, 0.82), p2 = ringPoint(a, 1.18);
      if (p1 && p2) { ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); }
    }
    ctx.stroke();
  }
}
export const renderWakeRings = renderWakeRingImpact;

// Contrail ribbon behind an aircraft.
export function renderContrail(ctx, cam, trail, color) {
  if (trail.length < 2) return;
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = projectPoint(cam, trail[i - 1]);
    const b = projectPoint(cam, trail[i]);
    if (!a || !b) continue;
    const t = i / trail.length;
    ctx.strokeStyle = color.replace('A', String(0.06 + t * 0.5));
    ctx.lineWidth = 1.4 + t * 7.5 * Math.min(1.9, b.scale);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
}

// Airship Dockyard dressing: container stacks, harbour cranes and moored
// hulls on a deterministic lattice, so the biome reads as a working port.
export function renderDockyardStructures(ctx, cam, sky) {
  const cell = 340;
  const baseX = Math.floor(cam.pos.x / cell), baseZ = Math.floor(cam.pos.z / cell);
  const items = [];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const gx = baseX + i, gz = baseZ + j;
    const n = valueNoise2(gx * 1.9, gz * 1.9, 131);
    if (n < 0.38) continue;
    const x = gx * cell + n * 160, z = gz * cell + valueNoise2(gz, gx, 137) * 160;
    const depth = Math.hypot(x - cam.pos.x, z - cam.pos.z);
    // Nothing in the near foreground: stray container slabs under the
    // aircraft read as random colour blocks, not as a working port.
    if (depth > 720 && depth < 2600) items.push({ x, z, n, depth, crane: n > 0.78 });
  }
  items.sort((a, b) => b.depth - a.depth);
  const containerColors = ['#7a4a3a', '#3d5a6b', '#8a6b3f', '#4d6353', '#5c5266'];
  for (const item of items) {
    const fogT = Math.min(0.75, Math.max(0, (item.depth - 700) / 2200));
    if (item.crane) {
      const top = projectPoint(cam, { x: item.x, y: 190, z: item.z });
      const foot = projectPoint(cam, { x: item.x, y: 16, z: item.z });
      const jib = projectPoint(cam, { x: item.x + 130, y: 176, z: item.z + 30 });
      if (!top || !foot || !jib) continue;
      ctx.strokeStyle = mixColor('#8a5a34', sky.fog, fogT);
      ctx.lineWidth = Math.max(1.6, top.scale * 3.2);
      ctx.beginPath();
      ctx.moveTo(foot.x, foot.y); ctx.lineTo(top.x, top.y); ctx.lineTo(jib.x, jib.y);
      ctx.moveTo(jib.x, jib.y); ctx.lineTo(jib.x, jib.y + 46 * top.scale);
      ctx.stroke();
    } else {
      const stacks = 1 + Math.floor(item.n * 4);
      for (let sIdx = 0; sIdx < stacks; sIdx++) {
        const y0 = 16 + sIdx * 26;
        const corners = [[-46, -15], [46, -15], [46, 15], [-46, 15]]
          .map(([ox, oz]) => projectPoint(cam, { x: item.x + ox, y: y0 + 26, z: item.z + oz }));
        const base = [[-46, 15], [46, 15]]
          .map(([ox, oz]) => projectPoint(cam, { x: item.x + ox, y: y0, z: item.z + oz }));
        if (corners.some((c) => !c) || base.some((c) => !c)) continue;
        const color = containerColors[(Math.floor(item.n * 40) + sIdx) % containerColors.length];
        poly(ctx, [base[0], base[1], corners[2], corners[3]], mixColor(color, sky.fog, fogT));
        poly(ctx, corners, mixColor(shade(color, 1.25).startsWith('#') ? color : color, sky.fog, Math.min(1, fogT + 0.12)));
      }
    }
  }
}
