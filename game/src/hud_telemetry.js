// WHIPLINE broadcast HUD: lit instruments over the chase view. Big KT / FT /
// heading numerals, a compass tape, the G-tension arc that is the heart of
// the whip, fuel and hull bars, a mini radar of anchors and rivals, and
// diegetic callouts ("3.6G WHIP", "WAKE STALL") anchored to the action.
import { speedKt, headingDeg } from './flight_physics_tether.js';

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
export const DEPTH_STRIP = '6 AIRCRAFT · 18 ROUTES · 6 WEATHER · 6 RIVALS · 12 MISSIONS · 4 MODES';

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(10,16,28,0.8)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function label(ctx, text, x, y, size, color, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Slim top pill: title + the depth numbers, never covering the aircraft.
export function renderTitlePill(ctx, W, subtitle) {
  const w = Math.min(W - 40, 880), x = (W - w) / 2;
  panel(ctx, x, 14, w, 52, 26);
  label(ctx, 'WHIPLINE', x + 30, 50, 30, '#ffd94d', 'left', 900);
  label(ctx, subtitle || DEPTH_STRIP, x + w - 28, 47, 17.5, '#d9f2ff', 'right', 700);
}

// Compass tape across the top centre: heading always readable.
export function renderCompassTape(ctx, W, heading) {
  const w = 420, x = W / 2 - w / 2, y = 78;
  panel(ctx, x, y, w, 34, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, 34, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(heading / 5) * 5 + d) % 360 + 360) % 360;
    const px = W / 2 + d * 2.9;
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? '#ffd94d' : 'rgba(200,230,255,0.6)';
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath(); ctx.moveTo(px, y + 31); ctx.lineTo(px, y + (major ? 21 : 25)); ctx.stroke();
    if (major) label(ctx, names[deg], px, y + 17, 12.5, '#ffe9a8', 'center', 800);
  }
  ctx.restore();
  ctx.fillStyle = '#53e9ff';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 7, y); ctx.lineTo(W / 2 + 7, y); ctx.lineTo(W / 2, y + 10);
  ctx.closePath(); ctx.fill();
  // Degree readout centred under the lubber mark on its own dark chip:
  // at the tape's right edge it collided with the SE/S cardinal labels.
  ctx.fillStyle = 'rgba(10,16,28,0.92)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 34, y + 12, 68, 22, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.45)'; ctx.lineWidth = 1; ctx.stroke();
  label(ctx, `${String(Math.round(heading)).padStart(3, '0')}°`, W / 2, y + 28, 15, '#ffffff', 'center', 800);
}

// G-tension arc: green whip zone, amber caution, red snap zone at maxG.
export function renderGTensionArc(ctx, cx, cy, r, gLoad, maxG, latched) {
  ctx.lineCap = 'round';
  const start = Math.PI * 0.78, sweep = Math.PI * 1.44;
  const zones = [[0, 0.55, '#3ddc84'], [0.55, 0.82, '#ffc94d'], [0.82, 1, '#ff5470']];
  for (const [a, b, color] of zones) {
    ctx.strokeStyle = color + '55';
    ctx.lineWidth = 13;
    ctx.beginPath(); ctx.arc(cx, cy, r, start + sweep * a, start + sweep * b); ctx.stroke();
  }
  const frac = Math.max(0, Math.min(1, (gLoad - 0.8) / (maxG + 0.6 - 0.8)));
  ctx.strokeStyle = gLoad > maxG ? '#ff5470' : gLoad > maxG * 0.82 ? '#ffc94d' : '#53e9ff';
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.arc(cx, cy, r, start, start + sweep * frac); ctx.stroke();
  label(ctx, gLoad.toFixed(1) + 'G', cx, cy + 12, 40, '#ffffff', 'center', 900);
  label(ctx, latched ? 'WHIP TENSION' : 'G-LOAD', cx, cy + 36, 13, '#a8d8f0', 'center', 700);
}

function bar(ctx, x, y, w, frac, color, text) {
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 12, 6); ctx.fill();
  ctx.fillStyle = frac < 0.25 ? '#ff5470' : color;
  ctx.beginPath(); ctx.roundRect(x, y, Math.max(6, w * Math.max(0, Math.min(1, frac))), 12, 6); ctx.fill();
  label(ctx, text, x, y - 6, 13, '#d9f2ff', 'left', 700);
}

// Mini radar: anchors as rings, rivals as darts, player centre, north up.
export function renderMiniRadar(ctx, cx, cy, r, state, pylons, rivals, targetIndex) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8,20,32,0.66)'; ctx.fill();
  ctx.strokeStyle = 'rgba(120,220,255,0.5)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.strokeStyle = 'rgba(120,220,255,0.22)';
  for (const rr of [r * 0.45, r * 0.75]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
  }
  label(ctx, 'N', cx, cy - r + 15, 12, '#a8d8f0', 'center', 800);
  const range = 2600;
  const plot = (p) => {
    let dx = (p.x - state.pos.x) / range * r, dz = (p.z - state.pos.z) / range * r;
    const d = Math.hypot(dx, dz);
    if (d > r - 6) { dx *= (r - 6) / d; dz *= (r - 6) / d; }
    return [cx + dx, cy + dz];
  };
  pylons.forEach((pylon, i) => {
    const [x, y] = plot(pylon);
    ctx.beginPath(); ctx.arc(x, y, i === targetIndex ? 6 : 3.6, 0, Math.PI * 2);
    ctx.strokeStyle = i === pylons.length - 1 ? '#ffd94d' : i === targetIndex ? '#53e9ff' : 'rgba(200,230,255,0.75)';
    ctx.lineWidth = 2; ctx.stroke();
  });
  for (const rival of rivals) {
    const [x, y] = plot(rival.state.pos);
    ctx.fillStyle = rival.pilot.livery.body;
    ctx.beginPath(); ctx.arc(x, y, 4.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 5.5, cy + 6); ctx.lineTo(cx - 5.5, cy + 6);
  ctx.closePath(); ctx.fill();
}

// The full instrument cluster. view: { spec, modeName, objective, timeSec,
// parSeconds, position, fieldSize, charge, message }.
export function renderBroadcastHUD(ctx, W, H, state, view, pylons, rivals, targetIndex) {
  renderTitlePill(ctx, W);
  renderCompassTape(ctx, W, headingDeg(state));

  // Left cluster: airspeed + altitude, huge but in a slim panel so the
  // aircraft and terrain own the lower frame.
  panel(ctx, 22, H - 158, 238, 136);
  label(ctx, 'AIRSPEED', 42, H - 128, 13.5, '#a8d8f0');
  label(ctx, `${Math.round(speedKt(state))}`, 42, H - 80, 56, '#ffffff', 'left', 900);
  label(ctx, 'KT', 162, H - 80, 22, '#53e9ff', 'left', 800);
  label(ctx, 'ALTITUDE', 42, H - 58, 13.5, '#a8d8f0');
  label(ctx, `${Math.max(0, Math.round(state.pos.y * 3.281)).toLocaleString('en-US')}`, 42, H - 30, 34, '#ffffff', 'left', 900);
  label(ctx, 'FT', 188, H - 30, 19, '#53e9ff', 'left', 800);
  if (state.stalled) label(ctx, '⚠ STALL', 150, H - 128, 18, '#ff5470', 'left', 900);

  // Centre-bottom: G arc.
  renderGTensionArc(ctx, W / 2, H - 88, 62, state.gLoad, view.spec.maxG, !!state.latched);

  // Right cluster: fuel, hull, throttle, radar.
  panel(ctx, W - 260, H - 158, 238, 136);
  bar(ctx, W - 240, H - 118, 198, state.fuel, '#3ddc84', `FUEL ${Math.round(state.fuel * 100)}%`);
  bar(ctx, W - 240, H - 80, 198, state.hull, '#53e9ff', `HULL ${Math.round(state.hull * 100)}%`);
  bar(ctx, W - 240, H - 42, 198, state.throttle, '#ffc94d', `THROTTLE ${Math.round(state.throttle * 100)}%`);
  renderMiniRadar(ctx, W - 104, 232, 78, state, pylons, rivals, targetIndex);

  // Objective + clock, left under the pill.
  panel(ctx, 22, 78, 330, 74);
  label(ctx, view.modeName.toUpperCase(), 40, 106, 17, '#ffd94d', 'left', 900);
  label(ctx, view.objective, 40, 132, 14.5, '#d9f2ff', 'left', 600);
  const t = view.timeSec;
  const clock = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  label(ctx, `${clock} / PAR ${Math.floor(view.parSeconds / 60)}:${String(view.parSeconds % 60).padStart(2, '0')}`,
    W - 40, 106, 19, '#ffffff', 'right', 800);
  if (view.position) {
    label(ctx, `POSITION ${view.position}/${view.fieldSize}`, W - 40, 134, 16, '#a8d8f0', 'right', 700);
  }
  if (state.latched && state.latched.charge > 0.03 && !view.hideChargeLabel) {
    label(ctx, `ARC-CHARGE +${Math.round(state.latched.charge * 45)}%`, W / 2, H - 214, 24, '#d9b3ff', 'center', 900);
  }
  if (view.message) {
    label(ctx, view.message, W / 2, 158, 27, '#ffffff', 'center', 900);
  }
}

// Big anchored callout with a leader line, e.g. "3.6G WHIP • +185 KT".
export function renderDiegeticCallout(ctx, x, y, text, color = '#ffd94d', size = 40) {
  ctx.font = `900 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + 48;
  panel(ctx, x - w / 2, y - size - 15, w, size + 32, 16);
  // Accent keyline in the callout colour: the stakes read at thumbnail.
  ctx.strokeStyle = color; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - size - 15, w, size + 32, 16); ctx.stroke();
  label(ctx, text, x, y + 8, size, color, 'center', 900);
}
export function renderLeaderLine(ctx, x1, y1, x2, y2, color = '#ffd94d') {
  ctx.strokeStyle = color; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x2, y2, 4.5, 0, Math.PI * 2); ctx.fill();
}

export function renderHelpOverlay(ctx, W, H) {
  const lines = [
    'W/S or ↑/↓  pitch      A/D or ←/→  bank & turn',
    'SHIFT/CTRL or mouse wheel  throttle',
    'SPACE / click  latch skyhook · release on the tangent',
    'Mouse steer · P pause · R restart · H help',
  ];
  panel(ctx, W / 2 - 300, H - 318, 600, 104);
  lines.forEach((line, i) => label(ctx, line, W / 2, H - 282 + i * 25, 16.5, '#d9f2ff', 'center', 600));
}

export function renderCentreBanner(ctx, W, H, title, subtitle, color = '#ffd94d', compact = false) {
  // Backed banner: bare text over pylons/rings/terrain lost its subtitle.
  // The dark plate guarantees the result line reads at thumbnail size.
  // Compact form rides high and slim so a mission-clear banner crowns the
  // action instead of swallowing the aircraft mid-surge.
  const titleSize = compact ? 50 : 68;
  const subSize = compact ? 22 : 25;
  ctx.font = `900 ${titleSize}px ${FONT}`;
  const titleW = ctx.measureText(title).width;
  ctx.font = `700 ${subSize}px ${FONT}`;
  const subW = subtitle ? ctx.measureText(subtitle).width : 0;
  const w = Math.max(titleW, subW) + 64;
  const top = compact ? H * 0.185 : H * 0.265;
  panel(ctx, W / 2 - w / 2, top, w, subtitle ? (compact ? 104 : 138) : 96, 20);
  label(ctx, title, W / 2, top + (compact ? 54 : 72), titleSize, color, 'center', 900);
  if (subtitle) label(ctx, subtitle, W / 2, top + (compact ? 88 : 116), subSize, '#ffffff', 'center', 700);
}
