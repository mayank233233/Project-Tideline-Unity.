# ZERO HOUR — Competitive multiplayer FPS (project status)

ZERO HOUR is being developed as a competitive multiplayer first-person shooter. The industrial shooting range is a development and testing environment, not the intended game. The current browser build connects the Babylon.js WebGL 1 renderer to an early authoritative WebSocket session service, with server-owned movement, remote snapshot interpolation, client prediction and input-acknowledged reconciliation. The current slice is still a prototype: production character models, animation, matchmaking, teams, rounds, objectives, competitive maps, combat replication and public-server security are not implemented. See [the project charter](docs/ZERO_HOUR_PROJECT_CHARTER.md), [M1.0 multiplayer foundation plan](docs/M1.0_MULTIPLAYER_FOUNDATION.md), and [M1.2 prediction/reconciliation design](docs/M1.2_PREDICTION_RECONCILIATION.md).

M0.3–M0.9 are historical renderer and environment-prototype milestones. They do not constitute acceptance of the final game.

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
- Left click: activate the fictional Arc Pulse target-practice interaction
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

## Current implementation boundary

The main Babylon.js practice scene is connected to the authoritative WebSocket session service. It predicts the local player's fixed-step movement, replays unacknowledged inputs after server snapshots, and interpolates remote-player snapshots. The separate two-client network-test page remains a protocol utility. Matchmaking, teams, rounds, objectives, production maps, combat replication, lag compensation, production-ready character/animation replication, and public-server security remain unimplemented. The old `materials.js` and `geometry.js` modules remain only for isolated regression tests; the Babylon renderer does not use the old raw-WebGL pipeline.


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

## M1.0 — Authoritative session prototype (implementation in progress)

The Node server exposes `/ws` using pinned `ws` 8.18.3. Clients can create a private six-character session or join an existing session. The server owns player IDs, positions, yaw, movement integration, session membership, and sequenced 20 Hz snapshots. Clients send bounded movement intent only; client-supplied positions and unknown message types are rejected. Sessions support up to four players, message-size limits, basic per-connection rate limiting, and disconnect cleanup.

Open `/multiplayer-test.html` in two independent browser tabs. Create a session in one tab, enter its code in the other, and use WASD in either tab. This is a network demonstration, not the final gameplay map. The Babylon.js range renderer is not yet wired to network player entities.

Automated tests cover two-client session creation/join, server-side movement integration, rejection of client position mutation, and disconnect cleanup. M1.0 acceptance remains pending CI and real-browser inspection. Public matchmaking, ranked queues, teams, rounds, objectives, combat state, and anti-cheat are not implemented.

## M1.0 — Authoritative multiplayer session prototype

The Node server exposes `/ws` using the pinned `ws` 8.18.3 dependency. Clients can create a private six-character session or join an existing session. The server owns player IDs, positions, yaw, movement integration, session membership and sequenced 20 Hz snapshots. Clients send movement intent rather than positions. The server normalizes diagonal input to prevent a speed advantage, accepts full-turn yaw values, expires stale movement input after 250 ms, limits sessions to four players, bounds message size and per-connection message rate, and removes disconnected players.

Open `/multiplayer-test.html` in two independent browser tabs. Create a session in one tab, enter its code in the other, and use WASD in either tab. This is a network demonstration, not the final gameplay map. The Babylon.js range renderer is not yet wired to network player entities.

Automated tests cover two-client session creation/join, server-side movement integration, normalized diagonal speed, full-turn yaw, stale-input expiry, rejection of client position mutation, health status and disconnect cleanup. CI success does not establish performance on the E5200/GMA 3100. Public matchmaking, ranked queues, teams, rounds, objectives, combat state and anti-cheat are not implemented.

## M1.1 — Babylon.js networked player prototype

The main Babylon.js page exposes create/join/leave controls for private six-character sessions. The browser sends one sequenced movement command per 50 ms simulation tick; it does not submit player positions. The server integrates one queued command per tick using the shared movement/collision module and publishes the last processed input sequence in each player's snapshot. The client predicts the local position immediately, drops acknowledged commands on snapshots, and replays the remaining commands from the authoritative position. Other session members appear as low-cost capsule placeholders and interpolate toward 20 Hz server snapshots.

The existing offline practice mode remains available when no session is connected. The separate `/multiplayer-test.html` page remains a protocol test utility. This milestone proves basic shared player presence and movement in the 3D renderer only; it does not implement production character models, animation, weapons, teams, rounds, objectives, matchmaking, lag compensation, prediction/reconciliation, or secure public hosting.

To test locally, open the main game in two tabs. In the first, choose CREATE SESSION; copy the six-character code into the second tab and choose JOIN. Press ENTER TRAINING BAY in both tabs and move with WASD. The server is currently bound to localhost by default, so this is a same-machine test unless the host is deliberately configured for a trusted LAN.


## M1.2 — Fixed-step client prediction and reconciliation

Client and server now share the same pure movement/collision implementation. The browser simulates one 50 ms command immediately and retains it in a bounded pending-input history. A bounded frame-time accumulator keeps the local simulation at 20 Hz even when rendering does not line up exactly with 50 ms intervals; catch-up is limited to four ticks per frame. Every command has a strictly increasing sequence number.

The server accepts strictly consecutive commands into a bounded FIFO, consumes at most one command per 20 Hz tick, and publishes `lastProcessedInputSequence` in that player's snapshots. Commands that remain queued for more than 250 ms are consumed and acknowledged without applying movement. This prevents stale bursts from moving a player after a long stall. The client reconciles to the authoritative snapshot, removes commands through the acknowledgement, then replays all still-pending commands with the same shared movement function. Stale acknowledgements are ignored; acknowledgements for unsent commands are rejected.

Automated tests cover prediction, correction/replay, monotonic acknowledgement behavior, future acknowledgements, sequence gaps, bounded pending history, FIFO server processing, one-tick movement semantics, stale queued-command expiry, duplicate sequence rejection, two-client replication, and existing browser smoke checks. CI results use SwiftShader and do not demonstrate hardware frame rate or internet latency performance.


## M1.3 — Connection health and slow-consumer bounds

The WebSocket server sends ping heartbeats every 30 seconds and terminates connections that fail to answer the prior heartbeat. Server-to-client buffered output is capped at 64 KiB per connection; when a client falls behind, the server closes it with a retry-later status rather than allowing an unbounded snapshot backlog. The pure backpressure threshold is unit-tested. This is connection hygiene for the local prototype, not production authentication, internet-scale capacity or anti-cheat.


The connection-health checks include deterministic unit coverage for the heartbeat decision (ping a live socket, terminate a missed-pong socket, ignore closed sockets) and for the 64 KiB slow-consumer threshold. The actual 30-second interval is kept out of unit-test timing to avoid a slow/flaky suite.
