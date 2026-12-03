# ZERO HOUR — Browser FPS rebuild (M0.1)

This is a **new source implementation**, not a recovered copy of the earlier browser ZIP. It creates a local WebGL 1 training arena so camera controls and basic movement can be verified before larger gameplay systems are built.

## Requirements

- Node.js 18.20.8 or newer (Node 18 LTS is the intended target)
- npm 10 or newer
- A browser with WebGL 1 support

There are no npm runtime dependencies.

## Run

From this directory:

```sh
npm test
npm run check
npm start
```

Open `http://127.0.0.1:8080` in the browser. Press **Enter Training Bay**. Click the canvas to request Pointer Lock. If Pointer Lock is unavailable, hold the right mouse button and move to look.

## Controls

- `W A S D`: move relative to camera yaw
- Mouse: look up/down/left/right
- Right mouse + move: look fallback when Pointer Lock is unavailable
- Left click: fire a fictional Arc Pulse at a training target
- `Esc`: release Pointer Lock / pause

The camera's vertical input sign is inverted exactly once in `InputController.applyMouseDelta()`. Pointer Lock uses `movementX`/`movementY`; fallback uses relative `clientX`/`clientY` deltas. Both use the same sensitivity and pitch clamp. Input state is cleared on window blur and tab visibility loss.

## Scope and limitations

M0.1 is a local practice slice, not a complete multiplayer FPS. It establishes a source-controlled baseline for input and basic playability. It does not yet include multiplayer networking, server-authoritative hit validation, round progression, restart flow, animated opponents, production assets or final sound. The Arc Pulse and training targets are fictional arcade elements, not real-world weapon simulation.

The renderer uses a deliberately small WebGL 1 pipeline. Output resolution and internal canvas resolution are reported separately. Performance must be measured on the actual Pentium E5200 / Intel GMA 3100 / 3 GB / Windows 8.1 machine before making any FPS claim. A CI pass does not establish target-PC performance.

## Tests

`npm test` uses Node's built-in test runner against the input and procedural material modules. Tests cover both mouse modes, direction, sensitivity parity, mode transitions, yaw-relative movement, focus reset, pitch limits, six 64×64 texture uploads, repeat wrapping, mipmap generation and graceful fallback when texture allocation or the 2D canvas context fails. The static server smoke test covers the health endpoint, page/asset delivery and basic invalid-request handling.

## M0.2 — Industrial environment and material pass

M0.2 adds a compact industrial presentation pass to the existing WebGL 1 practice arena:

- Procedural 64×64 tileable concrete, floor, metal, painted-metal, rubber and hazard textures, generated once during startup without external downloads.
- WebGL 1 UV coordinates and a lightweight textured shader with a flat-colour shader fallback.
- Textured arena floor and perimeter walls, metal wall supports and pipe runs, a framed rear access panel, overhead beams and light strips, and floor safety markings. A follow-up visual pass raised material albedo multipliers and reduced floor tiling after inspecting the CI preview.
- Existing cover geometry, targets, controls, score system, pause flow and fictional Arc Pulse remain in place.
- Static industrial props and cover blocks are CPU-batched by material and colour into merged cube meshes, reducing separate draw calls while retaining shared cube and octahedron geometry. The first-person emitter is smaller and hidden on the title screen.
- Small power-of-two textures are reused; no real-time shadow or physically based rendering system was added.

### M0.2 launch and checks

Run the existing commands from this directory:

```sh
npm test
npm run check
npm start
```

The CI workflow now also opens a dedicated browser smoke page in headless Chromium with SwiftShader. It checks WebGL 1 context creation, a rendered frame, WebGL error state, JavaScript errors, starting the session and opening the pause panel. This is a software-rendered browser check, not a performance proxy for the E5200 / GMA 3100. Visual quality, Windows 8.1 driver behaviour and target-PC frame rate remain unverified.

### Known limitations

The material maps are procedural stylised surfaces, not scanned production textures. The arena remains a compact practice range with static low-poly props; it does not yet have character models, animation, sound, multiplayer, server-authoritative gameplay, full round flow, dynamic lighting or real-time shadows. The flat-colour fallback keeps the previous rendering path available when the textured shader or canvas texture creation is unavailable.

### M0.2.1 — Static scene batching and facility fixtures

A follow-up pass adds wall ventilation louvres, a wall-mounted range status console, additional overhead cross-members and structural corner uprights. Static cube props are merged into material/colour batches at initialisation. Their positions and UV repetition are baked into shared buffers, avoiding one draw call per static prop. A small Node test suite checks grouping, vertex transforms and UV scaling. The first-person fictional emitter is reduced and is not drawn behind the title menu.

These are source-level changes with automated unit tests. They do not establish frame rate on the legacy target computer. The CI preview uses software-rendered Chromium and is not a substitute for the E5200 / GMA 3100.


The CI screenshot now opens the normal game page with the `autostart=1` preview flag, so the artifact captures the active training view instead of the title overlay. This flag is intended for local/CI preview capture; it does not change the normal launch flow.


The nearest practice target was moved farther downrange and all target diamonds were reduced slightly to keep the centre of the view clear. The weapon panel is now anchored to the viewport bottom so it remains visible at common desktop/mobile sizes. CI preview mode suppresses mouse-lock requests and their fallback toast; the normal game controls are unchanged.


### M0.2.2 — Enclosed range and low-poly service pipes

The next scene pass adds a ceiling slab and axis-aligned eight-sided cylindrical pipes along the rear and side walls. Pipe meshes are generated once at startup and merged into static material batches. Their radial cross-sections use matching scale values so the existing axis-aligned vertex normals remain valid. Automated tests check cylinder bounds, finite vertex data and invalid parameter handling. Actual visual quality and frame time on the GMA 3100 remain unverified.
