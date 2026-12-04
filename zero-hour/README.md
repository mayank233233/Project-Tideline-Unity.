# ZERO HOUR — Babylon.js browser build (M0.8)

ZERO HOUR is a fictional, single-player browser-based arcade FPS. It uses Babylon.js 9.38.1, WebGL 1, and Blender-authored glTF environment art. The current branch is an actively developed vertical slice, not a finished commercial release.

## Requirements

- Node.js 18.20.8 or newer
- npm 10 or newer
- A browser and graphics driver that expose WebGL 1
- Internet access for the first npm install, unless the two npm packages are already cached

## Install and run

From this directory:

```sh
npm install
npm test
npm run check
npm start
```

Open `http://127.0.0.1:8080`. Babylon.js and its glTF loader are installed locally by npm and served from `node_modules`; the running game does not fetch the engine from a third-party CDN. The server exposes only the two required engine bundle paths and the public game assets.

## Controls

- `W A S D`: move relative to camera yaw
- Mouse: look up/down/left/right
- Right mouse + move: look fallback when Pointer Lock is unavailable
- Left click: scan a floating signal beacon during the timed survey
- `Esc`: release Pointer Lock / pause

The camera's vertical input sign is inverted exactly once in `InputController.applyMouseDelta()`. Pointer Lock and right-mouse fallback share the same sensitivity and pitch clamp. Input state is cleared on focus loss and tab visibility loss.

## M0.3 renderer and environment

- Renderer: Babylon.js 9.38.1, configured to create WebGL 1 only. WebGL 2 is deliberately disabled so the tested renderer path matches the legacy graphics requirement.
- Asset pipeline: Babylon.js glTF loader imports `public/assets/training-bay.gltf`, an original locally stored glTF 2.0 scene with separate material meshes.
- Environment: enclosed industrial training bay with segmented wall cladding, reinforced structural frames, overhead ducts and pipe runs, service lights, louvred ventilation, framed rolling doors, a control station, floor panel seams and safety markings, plus the existing cover layout.
- Materials: small 128×128 repeatable canvas textures for concrete, floor plating, brushed metal, painted metal, rubber, warning paint, signal panels and dark metal. These are stylised procedural materials, not scanned photo textures.
- Lighting: one hemispheric light and one directional light; no real-time shadows, SSAO, bloom, PBR post-processing, WebGPU or WebGL 2-only features.
- Performance profile: antialiasing off, fixed 0.5 internal render scale, low-cost standard materials, static imported mesh world matrices and no physics engine.

The environment is now an imported asset rather than a long list of runtime cube calls. It is still a custom low-poly game environment, not photorealistic art or CS2/Valorant-level content. Character models, animation, sound, multiplayer, server-authoritative gameplay, round progression and a production asset library are not implemented.

## M0.4 — Detailed industrial prop pack and image-based materials

M0.4 adds `public/assets/training-bay-props.gltf`, a separate glTF 2.0 prop scene with ten placements built from five reusable authored assemblies: axial ventilation/fan modules, electrical control cabinets, pressure-pump/valve skids, overhead cable trays, and rear bulkhead door drives. These models include fan blades and machined intake rings, cooling fins, inset instrument faces, tactile switches, cable glands, insulated hoses, pressure gauges, valve handwheels, cable bundles, clamp rings and fasteners. The prop meshes are not runtime cube decorations.

The prop pack embeds three PNG image maps: base colour, tangent-space normal, and metallic/roughness. Each glTF PBR material references the complete map set. The game retains these imported maps and uses conservative material response, one ambient light and one directional light. This visibility pass relocates the side-wall fans, cabinets and floor pump skids into the actual gameplay camera frustum, brightens their PBR response, and reduces the nearest target so it no longer hides the range. The existing room shell remains a separate asset.

The map images are original tiling textures created by the project asset builder; they are not scanned or photogrammetry textures. The environment remains stylised low-poly artwork, not photorealistic production art. The maps add surface response and fine variation without adding expensive real-time post-processing.

Verification checks the prop pack's five authored mesh types, ten placements, five PBR materials, three embedded image maps, modeled vertex count, camera-visible placement bounds, and successful Babylon import in CI. CI still uses SwiftShader and does not verify performance on the E5200/GMA 3100.

## M0.5 — Visible machinery and authored image-based surface maps

M0.5 builds on the M0.4 glTF prop assemblies rather than recreating them. The fan modules, electrical cabinets and pressure-pump skids have been repositioned into the normal gameplay camera frustum and away from the existing cover blockers. The fan housings are angled toward the player view; the pump skids sit at the edge of the practice lanes. The imported machinery remains a separate glTF scene.

The main environment now uses eight local, tileable 256×256 albedo image maps for concrete, floor plating, steel, painted steel, rubber, hazard paint, control panels and dark metal. These replace the runtime-generated DynamicTexture material surfaces. The imported M0.4 prop pack continues to use its embedded base-colour, tangent-space normal and metallic/roughness PNG maps.

The material conversion no longer multiplies an already-coloured image map by the original low glTF albedo factor a second time. Lighting has been raised modestly for readability without adding real-time shadows or post-processing. All images are served locally; no third-party texture CDN is used.

The browser smoke test now checks that all eight environment surface maps load in addition to the three embedded prop maps and the detailed glTF meshes. CI remains a software-rendered check and does not establish E5200/GMA 3100 performance or driver compatibility.

## M0.6 — Artist-authored industrial assets

M0.6 introduces two external artist-authored industrial models from Poly Haven: Portable Generator and Power Box 01. Both are released under CC0 1.0 Universal. Their official Blender source projects and dependencies are retained under source-assets/polyhaven; the browser uses the official glTF exports under public/assets/m06.

The runtime import is deliberately restricted to a WebGL 1-compatible material path. Base-colour maps are reduced to 512 pixels maximum; normal, occlusion and metallic/roughness maps are removed from these two runtime exports, and the PBR materials are converted to StandardMaterial instances. This reduces shader complexity but does not claim the assets are fully physically based. Their detailed geometry remains artist-authored, rather than regenerated from application code.

The current pair adds the documented source triangle count of the two models to the scene. The runtime loader measures triangles after import and rejects the pair if the total exceeds 60,000. It uses static meshes, two camera-visible foreground placements in the open side lanes, with approximate collision bounds. This is an art-quality milestone, not a measured 60-FPS result.

Asset names, authors, source URLs, licence and runtime paths are stored in public/assets/m06/manifest.json. The original Blender projects are retained for future editing and retopology. CI validates both Blender file signatures, glTF dependencies, the lightweight material profile, the real browser import and the captured gameplay view.


## Verification status

The CI workflow installs the pinned npm packages, runs Node tests and opens the game in headless Chromium with SwiftShader. The browser smoke test checks WebGL 1, Babylon's reported WebGL version, glTF import, scene rendering, start/pause and uncaught browser errors.

A passing SwiftShader check is not a GMA 3100 test. Windows 8.1 browser compatibility, the installed Intel driver, actual target-PC frame rate, visual quality on the physical monitor and memory use remain unverified. Do not interpret the in-game FPS counter or CI result as a target-PC performance guarantee.

## Scope

This remains a local practice prototype, not a complete multiplayer FPS. The floating beacons and signal scanner are fictional, nonviolent arcade elements. The old `materials.js` and `geometry.js` modules remain only for their isolated regression tests; the Babylon renderer does not use the old raw-WebGL pipeline.


## M0.7 — Environment art overhaul (focused service-bay section)

M0.7 adds a small, curated set of artist-authored Poly Haven models to the existing training bay. The first section focuses on the forward service/cover lane, side storage bays and overhead ventilation rather than adding a large, unmeasured environment pack.

The new CC0 1.0 assets are:
- **Concrete Road Barrier 02** — Amal Kumar; replaces part of the left-side cover silhouette with a weathered concrete barrier.
- **Utility Box 02** — James Ray Cock; adds a detailed electrical distribution cabinet to the right service bay.
- **Fire Alarm** — Slinc; adds a wall-mounted emergency alarm station.
- **Security Light** — Maximilian Schuster; adds a weathered industrial wall light.
- **Steel Frame Shelves 01 and 02** — James Ray Cock; adds two authored storage racks over the existing left/right cover bays.
- **Modular Airduct Circular 01** — Riley Queen; adds a suspended modular ventilation assembly over the rear service lane.

Official Poly Haven Blender projects are retained below `source-assets/polyhaven/m07/`. Their glTF 2.0 exports and required dependencies are served locally below `public/assets/m07/`. The runtime importer uses the CC0 manifest placements, converts materials to Babylon StandardMaterial for the existing WebGL 1 path, removes normal/occlusion/metallic-roughness channels from the M0.7 runtime materials, and reduces referenced base-colour images to at most 512 pixels. No runtime CDN dependency or graphics API migration is introduced.

The M0.6 shell, props, generator and utility power box are retained. The new cover and wall props do not change the existing player start, camera, input handling, obstacle collision, target positions, score rules, or pause/resume flow. Static imported meshes are frozen after placement; Babylon's standard camera-frustum selection remains enabled. This is a first focused art pass, not a claim that every wall, floor, door or cover module is now production art.

### M0.7 profiling

Run `npm run profile` after the artist-asset import step. The script writes `docs/M0.7_SCENE_PROFILE.json` with per-glTF mesh instances, primitive submissions, triangle counts, material definitions, referenced image dimensions, geometry buffer bytes, and an RGBA8 texture-memory estimate. The texture estimate is a static lower-bound approximation; it excludes GPU driver padding, mipmaps and implementation-specific allocations.

The running Babylon scene also exposes `window.__zeroHour.profile`: runtime mesh and triangle counts, material and texture counts, estimated RGBA8 texture memory with mip-chain allowance, exact Babylon SceneInstrumentation draw calls, asset-load duration, frame-time and render-time averages, and browser frame-interval P50/P95. CI captures these values in the smoke-test output. SwiftShader measurements are CI diagnostics only; they are not representative of the Intel GMA 3100.

### CC0 source pages

- [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02)
- [Utility Box 02](https://polyhaven.com/a/utility_box_02)
- [Fire Alarm](https://polyhaven.com/a/fire_alarm)
- [Security Light](https://polyhaven.com/a/security_light)
- [Steel Frame Shelves 01](https://polyhaven.com/a/steel_frame_shelves_01)
- [Steel Frame Shelves 02](https://polyhaven.com/a/steel_frame_shelves_02)
- [Modular Airduct Circular 01](https://polyhaven.com/a/modular_airduct_circular_01)

The machine-readable source, author, licence, placement and runtime paths are in `public/assets/m07/manifest.json`; the source-side credits are in `source-assets/polyhaven/m07/ASSET_CREDITS.md`.

CI validates glTF 2.0 files and dependencies, opens each retained .blend source in Blender background mode and checks that it contains mesh geometry, enforces the M0.7 triangle budget, runs all Node tests, launches Babylon.js 9.38.1 in Chromium using WebGL 1 with SwiftShader, checks scene rendering and start/pause behaviour, and captures a 1440×900 gameplay screenshot only after the smoke tests pass. SwiftShader is not physical-GPU verification.


## M0.8 — Blender-authored industrial service hall

M0.8 replaces the previous blockout shell with an original Blender-authored environment. The editable source is `source-assets/m08/industrial_service_hall.blend`; the runtime asset is `public/assets/m08/industrial_service_hall.gltf` plus its binary buffer. The scene is assembled into seven material batches covering modular floor cassettes, concrete wall bays, steel columns, ceiling framing and lights, cargo/personnel doors, HVAC/cable services, and wall-mounted electrical cabinets.

The verified Blender 5.0.1 export contains **30,256 triangles**, **7 mesh/material batches**, **7 primitive submissions**, and a **1,775,904-byte geometry buffer**. It uses the eight shared SVG albedo maps rather than embedding duplicate images. The generated source, glTF, manifest, credits and static profile are committed to this branch.

### M0.8 Chromium validation baseline

GitHub Actions run #51 passed the Blender source validation, glTF build, Node tests, static asset profile, and Chromium WebGL 1 smoke test using SwiftShader. The captured runtime profile reported:

- 100 renderable meshes and 153,986 runtime triangles.
- 68 Babylon draw calls and 104 active meshes on the sampled frame.
- 47 materials and 37 textures.
- 15,794,190 bytes estimated RGBA8 texture allocation including a mip-chain allowance.
- 505.7 ms from client startup to completion of asset loading.
- No WebGL errors, uncaught browser errors or failed environment imports.

These are reproducible CI/SwiftShader diagnostics, not target-PC frame-rate benchmarks. The screenshot path renders the preview at native resolution; the normal game keeps a 0.5 internal render scale for lower-end GPUs. The FPS counter displays `--` when no valid frame sample exists instead of reporting a false zero.

### Release status and known gaps

The game remains single-player and local. Multiplayer, server-authoritative sessions, production save/progression, expanded campaign content, character animation, production audio, accessibility review, browser/device compatibility matrix, and final release packaging remain future work. No test on the user's physical PC has been performed or is assumed. Do not interpret SwiftShader success as proof of Intel GMA 3100 performance.


## M0.9 — First-person interaction tool

M0.9 introduced a camera-attached low-poly interaction model and small status panel. This prototype has since been reworked into a compact signal scanner with a flat display and no weapon-like handle or barrel geometry.


## M0.8.2 — Correct Y-up export and floor-orientation regression guards

The M0.8 source generator uses Y as its vertical axis. Its glTF export now disables Blender's default axis conversion so the already-Y-up geometry is not rotated a second time. The Blender build, static glTF profiler, Babylon runtime loader and Chromium smoke test all verify that the floor spans X/Z and remains thin on Y. A sideways environment now fails validation before a preview can be accepted.


## M0.10 — Timed signal-beacon survey

The first-person interaction is now a compact four-mesh signal scanner with a flat display, status light and short sweep animation. The six floating objects are signal beacons: left-click performs a scan, a confirmed beacon awards 100 points, and a missed sweep is counted separately.

Each survey lasts 90 seconds. The clock freezes while paused, the result screen records score, verified beacons, scans attempted and scan rate, and the player can immediately start a new survey. Session timing and scorekeeping are isolated in `public/js/session.js` and covered by deterministic Node tests. Chromium checks session creation, pause-safe timing, scanner visibility and results UI availability. SwiftShader remains a browser-rendering validation only; it is not a target-PC benchmark.


### M0.10.1 — Full session lifecycle verification

The regular survey duration remains 90 seconds. Chromium CI uses a bounded short duration only when the explicit `ci-smoke=1` query is present. The browser test now starts, pauses, resumes, waits for timeout, checks the results values, and restarts the session. The beacon HUD now consistently reports verified beacon count rather than temporarily switching back to active-object count.


M0.10.2 keeps the production 90-second timer tied to the actual render loop. The headless Chromium test uses a CI-only completion hook after exercising pause/resume because virtual-time dump-dom may suspend animation frames; it verifies the real results-panel population and restart handler without changing normal gameplay timing.


## M0.11 — Relative beacon navigation

A small HUD locator now points to the nearest active beacon. It calculates an eight-way bearing relative to the player's current facing direction and shows rounded world-unit distance. The label rotates correctly with player yaw and changes to CLEAR when no beacons are active. The locator uses a pure JavaScript helper rather than 3D compass geometry, so it adds no render meshes or draw calls.

The navigation helper is covered by six Node tests for nearest-beacon selection, direction sectors, yaw rotation, empty/invalid targets and input validation. Chromium smoke checks the live locator output against the helper result.


## M0.12 — Industrial graphics pass

M0.12 upgrades the existing WebGL 1 scene without adding post-processing pipelines or runtime material samplers. The shared 256px albedo maps now contain material-specific concrete aggregate, floor abrasion, brushed metal, painted-surface chips, rubber tread, worn caution striping, control-panel detail and graphite-steel grain. Lighting uses a stronger cool key / darker hemispheric fill balance, a shorter linear fog range and subtle CSS edge falloff.

The original seven material-batched Blender environment meshes now include a shallow floor drain, cladding fasteners, HVAC side louvers and luminaire retaining rails. These details are merged into existing material batches, preserving the 6–8 environment draw-submission budget. Signal beacons use more faceted cores and vertical animated halos. Normal gameplay remains at half-resolution scaling; the 1440×900 Chromium preview is a quality capture, not a hardware FPS benchmark.


### M0.12.1 — Preserve the full-scene triangle ceiling

The first Chromium graphics pass measured 160,006 total scene triangles, narrowly exceeding the existing 160,000 guardrail. One redundant floor-drain grate bar was removed (12 triangles) without changing the core texture, lighting or beacon work. The full scene must now remain at or below 160,000 triangles.


### M0.12.2 — Beacon halo and shelf composition correction

The M0.12 preview exposed two placement issues. Babylon's torus defaults to a horizontal XZ plane, so the beacon halo now rotates 90 degrees around X before its animated sweep. The M07 steel-frame shelf asset measured 21.4 world units tall at its old 1.2 scale; it is now scaled to 0.18 (about 3.85 units tall) and moved beside the left wall so it no longer dominates the center-right view. Its geometry and draw-call count are unchanged.


## M0.13 — Static industrial light variation

M0.13 adds low-frequency vertex-colour lighting variation to the seven existing M0.8 material batches. The floor receives subtle pools beneath the ceiling luminaires, small amber-biased accents around beacon locations, and darker perimeter falloff. Concrete and painted wall surfaces receive a restrained vertical brightness gradient; exposed metal receives a cooler highlight bias.

The variation is generated from existing mesh positions when the environment loads. It adds no geometry, no renderable meshes, no dynamic lights, no image maps, no post-processing pass and no additional draw calls. The browser smoke test verifies that all seven M0.8 batches receive vertex-colour data. The extra vertex buffer is reported separately from the texture-memory estimate. Visual output and performance are still validated only through Chromium/SwiftShader until tested on the target PC.
