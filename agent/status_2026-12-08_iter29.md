# Status: yuukapa-3d (Claude Opus 5.5 · Claude Code · three.js WebGPU)

**Goal:** a 3D web recreation of the anime girl in `ref/yuukapa.png`. She has long indigo hair, a white fluffy headband with a bow, a halo, light-blue cat-print pyjamas and fluffy slippers. She carries a pillow in her left hand and holds her right hand to her head, and walks naturally on a light-blue background. The label "Claude Opus 5.5" floats above her. Target score: 98/100.

**Session:** 2026-12-08 06:22 to ~11:22 PST (5 h budget).

**Result:** iteration 29, score **97/100**. The 98 goal was not reached; see `continue.md`.

## What exists
- **Renderer:** three r187 WebGPU with TSL toon materials and inverted-hull outlines. WebGL is opt-in from the settings panel; a WebGPU failure shows a prompt instead of an automatic fallback.
- **Resolution:** default 900x1200; presets 480/1280/1080/2k/4k in portrait or landscape.
- **Mesh:** the whole character is generated procedurally by `tools/build.mjs`, which runs SDF → surface nets → skin weights. It takes about 100 s and writes a 36 MB `src/assets/char.bin`. There are no external assets.
- **Hair:** chain-simulated locks (`src/js/hair.js`), with an angel-ring and streak highlight shader.
- **Motion:** procedural walk (`src/js/rig.js`) with a natural gait. All 8 checked phases look natural from front, side and back. The right hand stays on the head; the pillow swings in the left hand.
- **Face:** canvas-painted texture (`src/js/textures.js`) with sleepy half-lidded eyes, blush hatching and a small mouth.
- **Clothes:** broad shirt-blue pyjama lapels with a white piping band (separate `collarPipe` mesh), a rounded pocket with a piped opening, painted cloth folds on the shirt and shorts, and puffy bloomer shorts.
- **Iterations:** history in `agent/iterations/` (iter01–iter29 and log.txt).

## Known gaps (why 97 rather than 98)
- **Collar:** the lapels are rounded rather than truly notched. In the 3/4 view the far lapel's piping shows a slight zigzag where it is seen edge-on.
- **Bangs:** softer now (hair-tone outlines), but the clumps are still a little straight compared with the reference's swept side part.
- **Close-up jaggies:** the shirt neck cut and the shorts hem still show faint surface-net stair-steps up close.
- **Partial rebuilds are broken:** `ONLY=<mesh> node tools/build.mjs` produces a corrupt asset (a slab over the neck, print lost). Always run a full build (about 2–3 min).

## Deploy
- **Live:** https://ecooxai.github.io/yuukapa3d-claude-opus-5.5/ (gh-pages = `dist/`)
- **Source:** https://github.com/ecooxai/yuukapa3d-claude-opus-5.5 (main = subtree of `yuukapa-3d/`). The local branch is `opus-5.5_claude-code_yuukapa-3d-walk` in `/mnt/p3/project/demo3d/opus5.5`.
