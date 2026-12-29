# Project state

Last updated 29 December 2026.

## Working and tested

Tested headlessly in Chromium with a software renderer, and with `npm test`.

- Three surveyed routes: The Corniche 4.3 km, Serpentine 3.9 km, Headland Run 4.7 km.
- Free ride, time trial (checkpoints, splits, ghost, records), race against three AI rivals. Trial and race were ridden start to finish by the AI through the player code path.
- 120 Hz board physics: slope gravity, drag by posture, rolling loss, grip budget with banking and damp, roll inertia, slides, speed wobble, guardrail and roadside contact, crash and respawn.
- Skinned rider with IK, five blended postures, ragdoll crashes.
- Cameras: chase, helmet, asphalt, drone, replay director. Photo mode. Replay with slow motion.
- Five graphics presets. First launch times real frames behind the loading screen and picks a preset and resolution; both keep adapting while riding.
- Title and loading screen are in the HTML, and a browser without WebGL 2 gets instructions instead of a blank page. Menus fit windows down to 300 px tall.

## Not verified

- Frame rate on an M2 MacBook Air. No GPU was available during development. Turn on Settings > Performance readout to measure.
- Audio by ear. It is synthesised and wired to speed, surface and slip, but nobody has listened to it yet.
- Safari and Firefox.

## Differences from the brief

- WebGL 2 only. There is no WebGPU path.
- Textures are WebP, not GPU-compressed (KTX2).
- Global illumination is approximated with sky lighting and ambient occlusion. Wet asphalt reflects the sky, not nearby objects.
- Clothing movement is a small shader flutter, not cloth simulation.
- Streams are limited to the roadside waterfalls.

## Architecture

- `src/world/gen.ts` geography. The mountain is generated first, then an agent surveys a road down it at a target grade, then terrain is cut and filled around the road. Pure and deterministic, shared by main thread, workers and tests.
- `src/world/worker.ts`, `pool.ts` build terrain tiles, grass and plant scatter off the main thread.
- `terrain.ts` quadtree, 1 m cells near the road. `vegetation.ts` billboard-cloud plants up close, 8-view impostors far away.
- `src/game/sim.ts` physics, racing line, AI. `src/main.ts` game modes, replay, photo mode.
- `src/render/engine.ts` scene, three sun cascades, presets. `atmosphere.ts` bakes the sky progressively; dome, sea, haze and image lighting share it. `post.ts` HDR chain.
- `src/rider/` pose solver, ragdoll, board. `tools/` offline asset pipeline (Python); its outputs are committed in `src/assets`.
- `#test` in the URL stops the frame loop so tests can step `window.__ls.frame(dt)`.

## Performance notes

- Terrain, road, ocean and rock shaders read noise from one baked texture (`noiseTex` in `chunks.ts`). Do not go back to per-pixel hash noise there; it doubled frame time.
- Rough surfaces take ambient light from a six-value cube (`cheapAmbient`), not the environment map.
- `tools/shrink.py` is the last asset step. It cut the download from 17 MB to 12 MB.

## Next steps

1. Measure on the M2 and tune the presets in `PRESETS` (`engine.ts`).
2. Listen to and balance the audio mix.
3. Screen-space reflections for wet asphalt.
4. Gamepad and touch input.
