// WHIPLINE modes and missions: 4 ways to fly the whip, 12 contracts with
// bronze/silver/gold thresholds. evaluateMission reads the sortie stats the
// physics step already tracks, so every medal is earned in the simulation.
export const GAME_MODES_4 = [
  { id: 'race', name: 'Skyway Race', blurb: 'Chain every anchor, beat 6 rivals to the finish ring',
    objective: 'Latch each pylon in order and cross the finish ring first' },
  { id: 'courier', name: 'Storm Courier', blurb: 'Snatch the cargo pod, whip-release onto the carrier deck',
    objective: 'Pick up the pod, deliver it to the moving deck, land gentle' },
  { id: 'duel', name: 'Wake Duel', blurb: 'Rebut the apex pylon, wake-stall rivals off their line',
    objective: 'Score wake stalls and hold the apex anchor longest' },
  { id: 'daily', name: 'Daily Shear', blurb: 'One seeded course a day: same wind for every pilot',
    objective: 'Beat par on today\u2019s seeded route and weather' },
];

// check(stats) -> 0 none, 1 bronze, 2 silver, 3 gold. stats carries timeSec,
// parSeconds, whipCount, bestG, wakeStalls, cargo, landingQuality, hull,
// fuel, finished, position, arcReleases, snapCount.
const medal = (value, bronze, silver, gold, lowerBetter = false) => {
  if (lowerBetter) return value <= gold ? 3 : value <= silver ? 2 : value <= bronze ? 1 : 0;
  return value >= gold ? 3 : value >= silver ? 2 : value >= bronze ? 1 : 0;
};

export const MISSIONS_12 = [
  { id: 'first-whip', mode: 'race', name: 'First Whip', goal: 'Release at 2.5G / 3.2G / 3.9G', check: (s) => medal(s.bestG, 2.5, 3.2, 3.9) },
  { id: 'chain-master', mode: 'race', name: 'Chain Master', goal: 'Whip 6 / 9 / 12 anchors in one sortie', check: (s) => medal(s.whipCount, 6, 9, 12) },
  { id: 'par-breaker', mode: 'race', name: 'Par Breaker', goal: 'Finish within 115% / 100% / 88% of par', check: (s) => s.finished ? medal(s.timeSec / s.parSeconds, 1.15, 1.0, 0.88, true) : 0 },
  { id: 'podium', mode: 'race', name: 'Podium Finish', goal: 'Place 3rd / 2nd / 1st against the field', check: (s) => s.finished ? medal(4 - s.position, 1, 2, 3) : 0 },
  { id: 'gentle-hands', mode: 'courier', name: 'Gentle Hands', goal: 'Deck landing quality 0.45 / 0.65 / 0.85', check: (s) => s.cargo ? medal(s.landingQuality, 0.45, 0.65, 0.85) : 0 },
  { id: 'storm-post', mode: 'courier', name: 'Storm Post', goal: 'Deliver the pod with hull above 40% / 65% / 85%', check: (s) => s.cargo ? medal(s.hull, 0.4, 0.65, 0.85) : 0 },
  { id: 'arc-rider', mode: 'courier', name: 'Arc Rider', goal: 'Release ARC-charged 1 / 2 / 3 times', check: (s) => medal(s.arcReleases, 1, 2, 3) },
  { id: 'wake-hunter', mode: 'duel', name: 'Wake Hunter', goal: 'Wake-stall rivals 1 / 3 / 5 times', check: (s) => medal(s.wakeStalls, 1, 3, 5) },
  { id: 'apex-keeper', mode: 'duel', name: 'Apex Keeper', goal: 'Hold the apex anchor 8s / 15s / 24s', check: (s) => medal(s.apexSeconds, 8, 15, 24) },
  { id: 'clean-cable', mode: 'duel', name: 'Clean Cable', goal: 'Finish a duel with 2 / 1 / 0 cable snaps', check: (s) => s.finished ? medal(2 - s.snapCount, 0, 1, 2) : 0 },
  { id: 'shear-survivor', mode: 'daily', name: 'Shear Survivor', goal: 'Finish the daily with fuel above 10% / 25% / 40%', check: (s) => s.finished ? medal(s.fuel, 0.1, 0.25, 0.4) : 0 },
  { id: 'golden-hour', mode: 'daily', name: 'Golden Hour', goal: 'Daily: beat par, 3.4G whip, no snaps', check: (s) => (s.finished && s.timeSec <= s.parSeconds && s.bestG >= 3.4 && s.snapCount === 0) ? 3
      : (s.finished && s.bestG >= 3.0) ? 2 : s.finished ? 1 : 0 },
];

export const MEDAL_NAMES = ['—', 'BRONZE', 'SILVER', 'GOLD'];

export function evaluateMission(mission, stats) {
  const level = mission.check(stats);
  return { mission: mission.id, name: mission.name, level, medal: MEDAL_NAMES[level] };
}
export function evaluateAllMissions(stats) {
  return MISSIONS_12.map((m) => evaluateMission(m, stats));
}

// Daily Shear seed: same course and weather for everyone on a given date.
export function dailyShearSeed(date = new Date()) {
  return date.getUTCFullYear() * 372 + (date.getUTCMonth() + 1) * 31 + date.getUTCDate();
}
export function dailyShearCourse(seed) {
  return { routeIndex: seed % 18, weatherIndex: Math.floor(seed / 18) % 6, seed };
}
