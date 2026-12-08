# Continue: yuukapa-3d (prompt for the next agent)

You are continuing **yuukapa-3d**, a procedural three.js (r187, WebGPU + TSL) 3D recreation of the anime girl in `ref/yuukapa.png`. Ignore the cat in that image.
- **Character:** long indigo hair, a white fluffy headband with a bow, a halo, light-blue cat-print pyjamas and fluffy slippers. She has a pillow in her left hand and her right hand on her head.
- **Scene:** she walks naturally on a light-blue background with the label "Claude Opus 5.5" above her.
- **Progress:** the last session ended at iteration 41 with a score of 97/100. The goal is **98/100**.
- **Where to look:** `agent/status.md` for the current state, `agent/iterations/log.txt` for the history and `task.md` for the original task text.

## Rules (from the user; keep them)
- **Build from scratch.** No external assets, no files from outside the project dir and nothing from the internet. Do not use skill.md.
- **Compare by vision only.** Compare renders to the reference with your own vision and never analyse the reference image with code.
- **Side views must look natural.** Keep the light-blue background and the model-name label.
- **WebGPU first.** If it fails, prompt the user to switch to WebGL; never fall back automatically.
  - The settings UI chooses the backend and the resolution: default 900x1200, plus 480/1280/1080/2k/4k presets in portrait or landscape.
  - When the window is narrower than 900, halve the CSS width.
- **Each iteration:**
  - Bump `src/js/build.js` `{iter, score}`; it drives the badge at the bottom right.
  - Save `agent/iterations/iterNN.png` (a copy of `shots/iNN_front.png`).
  - Append `iterNN HH:MM score NN - notes` to `agent/iterations/log.txt`.
- **Monitor and time.** Record build and test times and investigate anything over 5 min. `shot.mjs` and `clip.mjs` log CPU and RAM every 1 s to `agent/perf.log`.
- **Git and naming.** Keep the code clean. Name outputs `final_claude-opus-5.5_claude-code_threejs_<view>.png`; showcase copies get the `showcase_` prefix and a black bar.
- **Secrets and privacy.** Never print large base64 strings. Do not save to or deploy on ChatGPT sites.

## Dev environment
- **Server:** `node tools/server.mjs &` serves `src/` on :8972. Set `DIR=dist` to serve dist.
- **Mesh build:** `node tools/build.mjs` runs SDF → surface nets → skin and writes `src/assets/char.{json,bin}` in about 2–3 min. Always run a full build: the `ONLY=` partial rebuild currently corrupts the asset.
- **Shots:** `node tools/shot.mjs shots/iNN tools/views.json` writes front, face, left, back and q34 stills plus a grid.
  - The views config is `tools/views.json`.
- **Debug stills:** `node tools/dbg.mjs "<js>" out.png`.
  - Hooks: `__pose(phase)`, `__setView('front'|'q34'|'left'|'back',{dist,y})`, `__step(dt,n)`.
  - Scene access: `__three.ch.meshes[name].{mesh,outline}`.
- **Media:**
  - Clip: `node tools/clip.mjs <dir> W H` renders a 30 s, 30 fps clip.
  - Video: `tools/video.sh W H <dir> out.mp4 <finalMinutes>` builds the 60 s showcase.
  - Stills: `tools/showcase.sh in.png out.png`.
- **Headless Chromium:** `/home/a/.local/archpkg/pacman/usr/bin/chromium` with `VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.json`. puppeteer-core is in `../node_modules`.

## Highest-value next steps (in order)
1. **Fuller hair silhouette.** In `src/js/hair.js` `chainDefs()`, widen the upper `Wx` values further, add outer locks that fan away from the shoulders, and add a slight outward flare on the side hair framing the face. This is runtime-only; no rebuild is needed.
2. **Softly rounded lapel tips.** In `collarRegion` in `tools/build.mjs`, round the pointed `low` cut with a small `smax` radius.
3. **Swept bangs from a side part.** In `bangs()` in `hair.js`, curve the clumps toward the character's left with a softer tip taper.
4. **Fix the `ONLY=` partial rebuild** in `tools/build.mjs` (merging into the previous asset breaks offsets).

## Deploy
Redeploy dist:
1. Copy `dist/` to a temp dir.
2. Run `git init -b gh-pages`, commit and force-push to `git@github.com:ecooxai/yuukapa3d-claude-opus-5.5.git` gh-pages.

Update the source from `/mnt/p3/project/demo3d/opus5.5`:
```
git subtree split --prefix=yuukapa-3d -b yk-split && git push yk yk-split:main
```
