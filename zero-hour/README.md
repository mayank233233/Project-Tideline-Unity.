# ZERO HOUR — Cross-platform competitive FPS (project status)

ZERO HOUR's full target is an original tactical multiplayer FPS for Windows PC and Android, with **private 1v1 friend duels** and a **core 5v5 competitive mode**. PC and mobile players must share the same live matches, server-authoritative simulation, maps, rounds and objectives. The finished game is intended to have responsive first-person controls, believable weapon sounds and animations, original competitive maps, grounded realistic graphics and a polished audio/visual identity. The low-end performance goal is 30 FPS sustained on the Pentium Dual-Core E5200 / Intel GMA 3100 / 3 GB RAM system, but this is unmeasured and may require a reduced internal render resolution. The graphics target is maximum grounded realism within that hardware—not a claim that this PC can reproduce modern CS2/Call of Duty fidelity or effects. The shooting range remains a development test environment, and Kestrel Lock remains a greybox prototype with `playable:false`.

Latest accepted CI evidence (12 December 2026): gameplay acceptance [#55](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203055) and automated/browser tests [#439](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203037) both passed on source commit `274848b`. The automated workflow passed 193/193 Node tests, Blender rebuild and retained-source validation, Chromium WebGL 1 smoke, the ten-player Kestrel 5v5 ready/countdown gate, the mobile-emulated 5v5 session (5 attackers / 5 defenders, nine remote avatars, 10/10 countdown acknowledgements and one shared three-second start deadline), the two-browser private 1v1 flow, compatibility-page initialization and matched-condition visual checks. Gameplay acceptance also passed its rendered Chromium/WebGL 1, multiplayer and visual-capture checks. These are CI/software-rendered checks; they do not establish physical PC↔Android cross-play, GMA 3100 hardware acceleration or sustained 30 FPS on the E5200.

M0.3–M0.9 are historical renderer and environment-prototype milestones. They do not constitute acceptance of the final game.

## M1.18 — Performance and production acceptance

The branch now includes a rolling 60-second active-gameplay performance summary. Inspect window.__zeroHour.performance during play for average FPS, P50/P95 frame intervals, CPU-side render instrumentation, draw calls and active meshes. The evidence includes map/mode, render scale, output/internal resolution, browser and graphics-driver details; save it with window.__zeroHour.downloadPerformanceReport(). A 30 FPS status is withheld until the full continuous 60-second active-gameplay window is available. This is a measurement tool, not a verified result on the E5200/GMA 3100; physical hardware acceptance remains open.

The Arc Pulse device and pulse action are explicitly placeholders. The final weapon system must use original, grounded tactical-style game assets and meet the same performance, multiplayer and presentation acceptance gates as the rest of the game. See the M1.18 milestone document for the full acceptance criteria.

A dedicated local test is available at `http://127.0.0.1:8080/compatibility.html`. It forces Babylon.js WebGL 1, checks a minimal GLSL ES 1.00 shader and draw, renders a simple scene, records a 60-second graphics-only profile, and exports a JSON report. Follow `docs/GMA_3100_COMPATIBILITY_TEST.md`. This is a compatibility gate, not a gameplay benchmark.

The target PC also has a browser/API compatibility risk: Windows 8.1 and its supported Chrome builds are legacy, and Intel lists G31/G33-era graphics at OpenGL 1.4 while WebGL 1 exposes the OpenGL ES 2.0 feature set. The game now reports actual WebGL vendor/renderer and capability limits. A physical WebGL 1 check is required before performance work can be considered viable on that system.

## M1.19 — Kestrel 5v5 server-authoritative ready-up

The Kestrel 5v5 lobby exposes a server-owned `readyCount` in snapshots. Each connected player must send `{ type: 'ready' }`; the server starts round 1 only when the ten-player roster is full and all ten current members have readied. Readiness persists across normal intermissions. A replacement player joins unready and must ready before the next round begins. The lobby displays the player and ready counts, and the connected Kestrel start button acts as **READY UP**.

M1.19 adds the 10/10 server-owned ready gate; M1.20 adds the separate pre-round countdown described below. The existing 1v1 countdown/acknowledgement remains separate and unchanged. No unready/cancel control, reconnect-persistent readiness or matchmaking is included.

Verification on commit `86ac95c`: gameplay acceptance [#52](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48803161202) and automated/browser tests [#434](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48803161116) passed. Node tests passed 193/193; the mobile-emulated browser smoke verified the 9/10 waiting state and 10/10 transition to live round 1. Duel Yard's separate two-browser ready/countdown smoke also passed. This is CI evidence, not physical Android/PC validation or a playable-map acceptance.

# M1.20 — Kestrel 5v5 server-authoritative round countdown

**Status:** Implemented and CI-tested. Kestrel Lock remains playable:false.

## Scope

M1.20 extends the M1.19 ten-player ready gate with a shared pre-round synchronization countdown. It applies to round 1 and each subsequent Kestrel 5v5 round, including the round-seven attacker/defender role swap. The separate Duel Yard 1v1 countdown remains unchanged.

## Server-owned lifecycle

1. The server waits until all ten roster slots are occupied and all ten current players are ready.
2. The server prepares the new round and publishes the countdown phase. Each client acknowledges that exact round number with a countdown-ack message.
3. The server does not set a start deadline with only nine acknowledgements. Once all ten have acknowledged, it publishes one startsAt deadline three seconds in the future using the server's monotonic clock.
4. Every client reads the same deadline from authoritative snapshots. The client countdown display is presentation only; clients cannot start the round or change the deadline.
5. The server changes the phase to live at the deadline. Movement, relay interaction and firing remain locked in waiting, countdown and intermission. A fire request during countdown is rejected with ROUND_NOT_LIVE.

The server resets each player's countdown acknowledgement when preparing the next round. Existing players' ready state persists across normal intermissions, but every player must acknowledge each new countdown. A replacement player enters unready and must ready before a replacement round starts. A disconnect during countdown is scored as a forfeit.

## Client and protocol changes

- Kestrel snapshots include countdownReadyCount while the round is in countdown.
- The browser automatically acknowledges each new Kestrel round once, using the shared round number.
- The HUD shows the acknowledgement count while synchronizing and displays the remaining server deadline after all ten acknowledgements arrive.
- The existing countdown-ack protocol is shared with Duel Yard but stores the Kestrel acknowledgement separately from 1v1 state.
- The 5v5 snapshot validator now accepts the additional countdown phase and startsAt field.

## Regression coverage

- Pure state-machine tests verify that nine acknowledgements cannot arm the deadline, that the tenth creates a three-second deadline, that the round remains locked until that deadline and that acknowledgements reset between rounds.
- Tests cover the next-round countdown, round-seven side swap and disconnect forfeit during countdown.
- The live ten-client WebSocket integration test checks the 9/10 acknowledgement hold, identical deadlines delivered to two observers, firing rejection before live, and the replacement-player ready/countdown cycle.
- The mobile-emulated Chromium smoke verifies a 10-player 5v5 roster, 10/10 acknowledgements, a finite shared deadline, live round 1, nine rendered remote avatars, touch movement/look/interact, and portrait/landscape controls.

## Verification — 12 December 2026

Source commit: 274848b

- Gameplay acceptance workflow #55 passed: https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203055
- Automated/browser workflow #439 passed: https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203037
- 193/193 Node tests passed.
- Blender rebuild and retained-source validation passed.
- Chromium Babylon.js WebGL 1/network smoke, compatibility-page initialization, Kestrel 5v5 mobile-emulated session, two-browser private duel and matched-condition visual checks passed.
- The mobile smoke recorded countdownReadyCount 10 and one finite startsAt value before the round reached live.

These are CI and browser-emulation results, not physical Android-to-PC testing, E5200/GMA 3100 performance validation or competitive map acceptance. Unready/cancel controls, reconnect-persistent readiness, matchmaking and full production deployment remain out of scope. Kestrel remains playable:false.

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

Open `http://127.0.0.1:8080` for the industrial practice range, `http://127.0.0.1:8080/?map=kestrel-lock` for the Kestrel 5v5 map test, or `http://127.0.0.1:8080/?map=duel-yard&mode=duel-1v1` for the private Duel Yard arena. Both players must use the same map URL when creating/joining a session. Babylon.js and its glTF loader are installed locally by npm and served from `node_modules`; the running game does not fetch the engine from a third-party CDN. The server exposes only the two required engine bundle paths and the public game assets.

## Controls

- `W A S D`: move relative to camera yaw
- Mouse: look up/down/left/right
- Right mouse + move: look fallback when Pointer Lock is unavailable
- Left click: activate the fictional Arc Pulse target-practice interaction
- `Esc`: release Pointer Lock / pause
- Touch devices: left virtual joystick, right-side drag-look, and FIRE button

The camera-mounted Arc Pulse device and synthesized pulse audio are temporary development placeholders. They are not production weapons and do not satisfy the final grounded tactical visual target. Training-range target practice is local-only; Kestrel's server-authoritative pulse action is an abstract multiplayer combat test, not a finished weapon roster or final first-person presentation. The production direction is documented in M1.18_PERFORMANCE_AND_PRODUCTION_ACCEPTANCE.md.

The camera's vertical input sign is inverted exactly once in `InputController.applyMouseDelta()`. Pointer Lock and right-mouse fallback share the same sensitivity and pitch clamp. Touch movement is combined with keyboard movement; touch look uses the same look-delta path. Input state is cleared on focus loss, tab visibility loss, pause and disconnect. The touch FIRE control uses local target practice in the training range and sends a server-authoritative abstract fire request in Kestrel sessions. Neither path is the final production weapon system.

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

## Current implementation boundary

The local practice scene remains a renderer/input/performance test. The Kestrel map connects ten-player sessions with balanced attacker/defender roles, shared server-authoritative movement, pulse damage, team-wipe/forfeit/time rounds, authored-spawn respawns and Site A/Site B relay objectives. The client predicts movement and reconciles against server snapshots; objective progress and match results are computed on the server. Live ten-client WebSocket tests verify attacker arming and defender isolation at both sites from seeded states, plus same-round attacker-restore/withdrawal/defender-counter sequences at both sites. Those same-round counterplay tests use near-site fixtures; separately, the 35/35 production-spawn ingress gate verifies all ten authored team spawns can reach both relay sites through selected authored routes and the shared movement solver. The expanded Kestrel collision pass blocks the turbine assembly and transformer bases, but complete map-wide obstacle/shot-occlusion coverage remains unverified. Kestrel movement sweeps the player footprint continuously against authored oriented-box blockers during axis-separated movement; this is not full 3D capsule physics. Kestrel 5v5 server-authoritative ready-up (M1.19) and a three-second shared server-authoritative pre-round countdown with per-client acknowledgement (M1.20) are implemented and CI-tested. All ten current players must ready, then acknowledge each round countdown; replacement players must ready separately. Matchmaking, economy, production characters/animation, lag compensation, public-server security and a fully accepted competitive match remain unimplemented. Kestrel remains explicitly `playable:false`. The old `materials.js` and `geometry.js` modules remain only for isolated regression tests; the Babylon renderer does not use the old raw-WebGL pipeline.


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


## M0.9 — Art-directed range rebuild

M0.9 retains M0.8 as a selectable baseline through `?scene=m08` and adds a separate original Blender scene under `public/assets/m09`. The rebuild removes the repetitive floor cassette pattern and checkerboard ceiling; it adds unequal recessed service bays, structural piers, a deeper shutter portal, ceiling extraction pipes and cable trays. Eleven cover footprints remain aligned with the existing movement-collision layout, but the visible shapes are rebuilt as tapered shields, upright barriers, an equipment plinth, staggered crates and low blast blocks.

The eight surface families use one project-authored 1024×512 SVG atlas. UVs map to material-specific cells with narrow gutters. The browser shares a single atlas texture across the StandardMaterial instances. The renderer remains Babylon.js 9.38.1 / WebGL 1; no WebGL 2, PBR-only shader path, real-time shadow-map or post-processing dependency has been added.

The menu exposes five internal render scales: 1.0×, 1.5×, 2.0×, 2.5× and 3.0×. The 2.0× default remains 720×450 internal at 1440×900 output; 1.0× is full resolution. The selection is stored locally where browser storage is available. CI overrides it with `scale=2`.

### Matched-condition visual evidence

CI captures M0.8 and M0.9 in the same browser run at 1440×900 output, device scale factor 1, 2.0× internal scale, same camera position/orientation/FOV, gameplay start state, fixed target poses and same lighting/exposure. The only intended difference is the environment version. The `zero-hour-m0.9-visual-comparison` artifact contains both actual Chromium screenshots. They are SwiftShader software renders and do not validate GMA 3100 performance.

### Evidence status

- Static glTF/atlas profile: CI-generated; M0.9 capped at 42,000 triangles and eight material batches.
- WebGL 1 load/render/start/pause: CI-tested with SwiftShader.
- Matched-condition before/after screenshots: reviewed from CI run [47544323614](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/47544323614); genuine visual improvement over M0.8 accepted, with remaining low-poly/plain-floor limitations documented in `docs/M0.9_ACCEPTANCE.md`.
- Static M0.9 environment profile: 22,896 triangles, 8 mesh batches, 8 materials, one 1024×512 atlas.
- E5200/Intel GMA 3100 FPS, frame pacing, memory and driver compatibility: unverified; CI uses SwiftShader and is not hardware performance acceptance.

## M1.0 — Authoritative multiplayer session foundation

The Node server exposes `/ws` using pinned `ws` 8.18.3. It owns session membership, player IDs, canonical positions and yaw, accepts bounded movement commands, and publishes 20 Hz snapshots. Private sessions use twelve-character hexadecimal codes, are limited to four players, and clean up disconnected clients. Client-supplied positions and unknown message types are rejected.

The main Babylon.js page exposes CREATE/JOIN/LEAVE controls and renders networked player placeholders. The separate `/multiplayer-test.html` page remains a lower-level protocol utility. Automated Node integration tests exercise two independent WebSocket clients; the CI browser smoke test additionally opens the actual Babylon.js client, creates a session, sends movement input, checks the authoritative acknowledgement/reconciliation path, and verifies pause/neutral input. This is a prototype session slice, not a public matchmaking or competitive match service.

## M1.1 — Networked 3D player integration

The main scene uses the authoritative session service. Remote players appear as low-cost capsule placeholders and interpolate 20 Hz snapshots. The local player's movement is predicted against the same shared movement/collision function used by the server. This improves local responsiveness but does not yet add production character models, animation, weapons, teams, rounds, objectives, or a playable competitive map. The fixed-step scheduling and acknowledgement/replay contract are documented in M1.2 below.

## M1.2 — Fixed-step client prediction and reconciliation

Client and server now share the same pure movement/collision implementation. The browser simulates one 50 ms command immediately and retains it in a bounded pending-input history. A bounded frame-time accumulator keeps the local simulation at 20 Hz even when rendering does not line up exactly with 50 ms intervals; catch-up is limited to four ticks per frame. Every command has a strictly increasing sequence number.

The server accepts strictly consecutive commands into a bounded FIFO, consumes at most one command per 20 Hz tick, and publishes `lastProcessedInputSequence` in that player's snapshots. Commands that remain queued for more than 250 ms are consumed and acknowledged without applying movement. This prevents stale bursts from moving a player after a long stall. The client reconciles to the authoritative snapshot, removes commands through the acknowledgement, then replays all still-pending commands with the same shared movement function. Stale acknowledgements are ignored; acknowledgements for unsent commands are rejected.

Automated tests cover prediction, correction/replay, monotonic acknowledgement behavior, future acknowledgements, sequence gaps, bounded pending history, FIFO server processing, one-tick movement semantics, stale queued-command expiry, duplicate sequence rejection, two-client replication, and existing browser smoke checks. CI results use SwiftShader and do not demonstrate hardware frame rate or internet latency performance.


## M1.3 — Connection health and slow-consumer bounds

The WebSocket server sends ping heartbeats every 30 seconds and terminates connections that fail to answer the prior heartbeat. Server-to-client buffered output is capped at 64 KiB per connection; a slow consumer is closed with a retry-later status instead of accumulating an unbounded snapshot backlog. Deterministic tests cover the heartbeat decision and backpressure threshold. See [M1.3 connection-health design](docs/M1.3_CONNECTION_HEALTH.md). This remains prototype connection hygiene, not production authentication, internet-scale capacity or anti-cheat.


## M1.6 — Historical Kestrel two-player movement test

This records the original M1.6 checkpoint, not the current game-mode roster. At that stage, `/?map=kestrel-lock` loaded the 160 × 120 m Blender greybox with a 102-triangle walkable-surface payload and 77 blocker boxes. It supported a two-player movement/replication test only; there were no competitive teams, weapons, rounds or objectives.

M1.6 was superseded by M1.9–M1.12, which expanded Kestrel to the strict ten-player 5v5 roster, server-authoritative pulse combat and rounds, and relay objectives. A separate selectable 1v1 duel mode was added in M1.13 below. M1.17 adds a continuous horizontal circular-footprint sweep against the authored oriented-box blockers. This does not prove complete static-object collision or full 3D capsule physics; CI does not test the E5200/GMA 3100.


## M1.13 — Private 1v1 friend duel

Select **PRIVATE FRIEND DUEL · 1V1** in the multiplayer lobby, or open `/?map=duel-yard&mode=duel-1v1`. Create a private session and share its 12-character code; the joining player must use the same mode. The server enforces a two-player room and rejects wrong-mode joins and additional players. The same session protocol works from desktop or mobile browsers; physical cross-device play has not yet been verified.

The duel has independent server-owned round state: 90-second rounds, five-second intermission, one point per round, attacker/defender swap after round four, first to five wins, and a maximum of eight regulation rounds. A disconnect during a live round awards a forfeit to the remaining player. Movement, firing validation, damage and health remain server-authoritative. The duel does not run the 5v5 relay objective or change the ten-player 5v5 roster/round rules.

The duel is being moved to a separate `duel-yard` map so the 5v5 Kestrel layout stays dedicated to the ten-player objective mode. The first authored Duel Yard prototype is a symmetric 48×32 m industrial arena with a central firing lane, two flank routes, two opposing spawn gates and separately exported walkable/blocker geometry. Its map build, flank movement, spawn clearance and shot-occlusion gates are being added to CI; the manifest deliberately remains `playable:false` until those gates and later gameplay-balance/device checks pass. The previously verified duel round/protocol behaviour remains the baseline: workflow [#350](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/47967590084) passed 147/147 Node tests, and workflow [#353](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/47969049854) passed the existing Chromium browser host + protocol-peer smoke. That is not two independent browser clients or a physical PC↔Android match. Kestrel remains `playable:false`.

## M1.15 — Arcade Arc Pulse targeting feedback

The training bay resolves target practice with a center-screen Babylon raycast against active target discs. While moving, a deterministic focus-stability rule tightens the valid target-disc area based on measured horizontal world-position change; the crosshair expands with actual movement, not button input. This is an abstract arcade readability rule, not a simulated firearm spread pattern. The Arc Pulse does not shift camera aim or accumulate an upward spray pattern. The existing Kestrel player-vs-player action remains server-authoritative and is not changed by this practice-range targeting module.

A charge-ready two-tone cue plays after the Arc Pulse's 260 ms recharge interval. It is an energy-device recharge cue, not a magazine reload sound.
