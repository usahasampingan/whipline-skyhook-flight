// WHIPLINE — skyhook slingshot aviation (Node 22, standard library only).
// Latch a sky-pylon, bank around the tether until centripetal G builds
// (1.2-4.8G), release on the tangent for a Mach Surge and a Sonic Wake Ring
// that stalls rivals. 6 aircraft x 4 upgrades, 18 routes in 6 biomes,
// 6 weather systems, 6 rival pilots, 12 missions, 4 modes. The game is the
// static game/ folder (Canvas2D deterministic 3D, no library, no network);
// this program copies game/ and screenshots/ to /output and writes
// /output/dossier.json with the vendored make.fun library.
//
// Serve locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: dossier text 160 KiB, at most 4 screenshots of
// 256 KiB, at most 993 game entries and 48 MiB of game files.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('WHIPLINE dossier written to', join(out, 'dossier.json'));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
