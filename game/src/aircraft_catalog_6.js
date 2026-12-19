// WHIPLINE aircraft catalog: 6 faceted airframes x 4 upgrade systems (24 steps).
// Every number feeds the flight model: wing loading sets stall speed and turn
// rate, maxG sets the tether snap limit, latchConeDeg sets how far off-axis a
// skyhook shot may grab, surgeGain scales the Mach Surge on tether release,
// tankMinutes and hull set the fuel/damage decisions of a sortie.
export const AIRCRAFT_FLEET_6 = [
  { id: 'kestrel', name: 'KESTREL K-9', role: 'Forward-swept racer', wingLoading: 118, maxG: 4.6, latchConeDeg: 34, surgeGain: 1.18, cruiseKt: 212, tankMinutes: 6.5, hull: 80,
    mesh: { wingSpan: 11.5, wingSweep: -0.55, fuselage: 13.5, tail: 'twin-fin', canopy: 0.32 }, livery: { body: '#e8b13c', accent: '#20242e', wing: '#c73e2e' } },
  { id: 'albatross', name: 'ALBATROSS A-2', role: 'Long-wing thermal glider', wingLoading: 62, maxG: 3.4, latchConeDeg: 46, surgeGain: 0.94, cruiseKt: 158, tankMinutes: 11, hull: 70,
    mesh: { wingSpan: 19, wingSweep: 0.18, fuselage: 12, tail: 't-tail', canopy: 0.26 }, livery: { body: '#eef2f4', accent: '#1d6f8e', wing: '#37a6c9' } },
  { id: 'mule', name: 'MULE M-40', role: 'Twin-boom cargo hauler', wingLoading: 132, maxG: 3.9, latchConeDeg: 40, surgeGain: 1.02, cruiseKt: 176, tankMinutes: 9, hull: 130,
    mesh: { wingSpan: 15, wingSweep: 0.05, fuselage: 15, tail: 'twin-boom', canopy: 0.22 }, livery: { body: '#7d8c5c', accent: '#2e3324', wing: '#a8b47e' } },
  { id: 'volt', name: 'VOLT V-7', role: 'Electro-jet storm runner', wingLoading: 104, maxG: 4.2, latchConeDeg: 38, surgeGain: 1.26, cruiseKt: 228, tankMinutes: 5.5, hull: 75,
    mesh: { wingSpan: 10.5, wingSweep: 0.62, fuselage: 14, tail: 'v-tail', canopy: 0.36 }, livery: { body: '#3b4a8f', accent: '#ffd94d', wing: '#5f74d6' } },
  { id: 'osprey', name: 'OSPREY O-5', role: 'Carrier-deck courier', wingLoading: 96, maxG: 4.0, latchConeDeg: 44, surgeGain: 1.08, cruiseKt: 194, tankMinutes: 8, hull: 105,
    mesh: { wingSpan: 13.5, wingSweep: 0.3, fuselage: 13, tail: 'cruciform', canopy: 0.3 }, livery: { body: '#d8dde2', accent: '#b3402a', wing: '#8fa3b0' } },
  { id: 'dart', name: 'DART D-1', role: 'Needle interceptor', wingLoading: 148, maxG: 4.8, latchConeDeg: 28, surgeGain: 1.34, cruiseKt: 252, tankMinutes: 4.5, hull: 60,
    mesh: { wingSpan: 8.5, wingSweep: 0.85, fuselage: 15.5, tail: 'delta', canopy: 0.38 }, livery: { body: '#23262f', accent: '#e33e5a', wing: '#3a3f4d' } },
];

// 4 upgrade systems, 3 tiers each. applyUpgrades folds the chosen tiers into
// the airframe numbers the physics step reads, so every step is measurable.
export const UPGRADE_SYSTEMS_4 = [
  { id: 'winch', name: 'Winch Capacitor', blurb: 'Wider latch cone, longer cable', tiers: [
    { latchConeDeg: 0, cableMeters: 195 }, { latchConeDeg: 6, cableMeters: 225 }, { latchConeDeg: 12, cableMeters: 260 }, { latchConeDeg: 18, cableMeters: 300 } ] },
  { id: 'trim', name: 'Control Trim', blurb: 'Lower wing loading, crisper roll', tiers: [
    { wingLoadingScale: 1, rollRate: 1 }, { wingLoadingScale: 0.94, rollRate: 1.15 }, { wingLoadingScale: 0.88, rollRate: 1.3 }, { wingLoadingScale: 0.82, rollRate: 1.48 } ] },
  { id: 'burner', name: 'Afterburner', blurb: 'Bigger Mach Surge, thirstier tank', tiers: [
    { surgeGainScale: 1, fuelBurnScale: 1 }, { surgeGainScale: 1.14, fuelBurnScale: 1.1 }, { surgeGainScale: 1.3, fuelBurnScale: 1.22 }, { surgeGainScale: 1.48, fuelBurnScale: 1.36 } ] },
  { id: 'avionics', name: 'Storm Avionics', blurb: 'Higher G limit, arc-proof hull', tiers: [
    { maxGBonus: 0, arcShield: 0 }, { maxGBonus: 0.3, arcShield: 0.35 }, { maxGBonus: 0.6, arcShield: 0.65 }, { maxGBonus: 0.95, arcShield: 0.9 } ] },
];

export function applyUpgrades(aircraft, tiers = [0, 0, 0, 0]) {
  const winch = UPGRADE_SYSTEMS_4[0].tiers[tiers[0] | 0];
  const trim = UPGRADE_SYSTEMS_4[1].tiers[tiers[1] | 0];
  const burner = UPGRADE_SYSTEMS_4[2].tiers[tiers[2] | 0];
  const avionics = UPGRADE_SYSTEMS_4[3].tiers[tiers[3] | 0];
  const wingLoading = aircraft.wingLoading * trim.wingLoadingScale;
  return {
    ...aircraft,
    tiers: [...tiers],
    wingLoading,
    stallKt: Math.round(38 + wingLoading * 0.42),
    maxG: aircraft.maxG + avionics.maxGBonus,
    latchConeDeg: aircraft.latchConeDeg + winch.latchConeDeg,
    cableMeters: winch.cableMeters,
    surgeGain: aircraft.surgeGain * burner.surgeGainScale,
    fuelBurnScale: burner.fuelBurnScale,
    rollRate: trim.rollRate,
    arcShield: avionics.arcShield,
  };
}

// One scalar the hangar shows and the verifier checks for monotonic growth:
// every upgrade tier must raise it, for every airframe.
export function performanceIndex(spec) {
  return spec.surgeGain * 40 + spec.maxG * 12 + spec.latchConeDeg * 0.8
    + spec.cableMeters * 0.06 + spec.rollRate * 18 - spec.stallKt * 0.35;
}
