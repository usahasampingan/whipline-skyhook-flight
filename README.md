# WHIPLINE — Hold Too Long and the Cable Snaps, Release on the Tangent and Your Wake Stalls Rivals

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/usahasampingan/whipline-skyhook-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/usahasampingan/whipline-skyhook-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**6 aircraft × 4 upgrades · 18 routes in 6 biomes · 6 weather systems ·
6 rival pilots · 12 missions · 4 modes**

WHIPLINE is a flight game built around one mechanic with a price: the
skyhook whip. Fire your tether at a copper pylon, balloon-buoy or crane
airship and bank around the cable while centripetal G builds (1.2–4.8G).
Every extra degree of bank buys speed — and pushes the cable toward the
over-G snap that tears it off your airframe and damages the hull. Release
exactly on the tangent instead and the stored G becomes a Mach Surge of
+80–220 knots plus a Sonic Wake Ring that stalls any rival it washes
over, so the same whip that risks your cable is how you steal a rival's
line. Updrafts lift the tether for free; a lightning squall charges the
conductive cable with ARC-CHARGE for a bigger surge.

## Fly it

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

No build step, no network, no libraries: Canvas2D deterministic 3D with a
fixed-timestep flight model and procedural WebAudio.

- **W/S or ↑/↓** pitch · **A/D or ←/→** bank and turn · mouse steers too
- **Shift/Ctrl or mouse wheel** throttle
- **Space / click** latch the skyhook, press again to release on the tangent
- **P** pause · **R** restart · **H** help

## Modes

- **Skyway Race** — chain every anchor, beat 6 rival pilots to the finish ring
- **Storm Courier** — snatch the cargo pod, whip-release onto the moving carrier deck
- **Wake Duel** — hold the apex pylon, wake-stall rivals off their line
- **Daily Shear** — one seeded course and weather per day, same wind for everyone

Fuel, hull damage, stall, crosswind shear, ice-mist drag and microburst
downdrafts turn every sortie into decisions; 12 contracts grade you
bronze/silver/gold.

## Verify

```sh
node verify_flight_engine.mjs   # headless: determinism, route solver, weather
                                # deltas, upgrade monotonicity, rival finishes,
                                # mission reachability, tether physics numbers
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in dossier
```

## Layout

- `game/src/flight_physics_tether.js` — flight model, tether constraint, G, surge, wake rings
- `game/src/aircraft_catalog_6.js` — 6 airframes × 4 upgrade systems
- `game/src/routes_biomes_18.js` — 6 biomes, 18 routes, pylon fields, route solver
- `game/src/weather_systems_6.js` — 6 weather systems, wind/thermal sampling
- `game/src/rival_pilots_ai_6.js` — 6 rival policies on the same physics
- `game/src/missions_modes_12x4.js` — 4 modes, 12 missions, daily seed
- `game/src/sky_renderer_3d.js` — deterministic Canvas2D 3D: hero framing, sky parallax layers, tether-tension glow, wake-ring impact
- `game/src/hud_telemetry.js` — broadcast HUD: KT/FT/heading, G-tension arc, radar
- `game/src/audio_engine_procedural.js`, `game/src/input_controls.js`, `game/src/main.js`

Original game, art, names and sound. MIT licensed.
