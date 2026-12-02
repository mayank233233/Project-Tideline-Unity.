# ZERO HOUR — engineering reset and observed M0 failure
Date: 2026-12-02
Branch: zero-hour-realism-dev

## Why this reset exists

The first local run on the target PC reached the browser and displayed the arena, but the user-reported result does not meet the requested game standard. The prototype must not be described as a finished or properly playable tactical FPS.

## Evidence from the target-PC screenshot

Observed on the user's Windows 8.1 PC:

- FPS counter: approximately 30.
- 1% low counter: approximately 29.
- Frame time: approximately 33.3 ms.
- Internal render size: 720x450.
- Display/output size shown by overlay: approximately 1934x646 (the photo is angled; confirm actual browser viewport in a controlled test).
- Scene: mostly empty grey floor/wall space with a crosshair and practice timer.
- No visible weapon model or developed environment.
- User reports controls do not work.

This is a failed acceptance run. It is not evidence of stable 60 FPS, functional controls, complete shooting mechanics, or realistic visuals.

## Repository/source integrity

At the time of this reset, `backups/zero-hour-browser-m0/` on this branch contains design/status Markdown files only. It does not contain the browser client or Node.js server source. The locally downloaded ZIP was run by the user, but its source payload is not present in this Git branch.

Do not claim that a working source backup, reproducible build, or code-level fix has been committed until the actual source files are added and reviewed.

## Hard target constraints

Target PC: Pentium Dual-Core E5200, Intel GMA 3100, 3 GB RAM, Windows 8.1 32-bit, 1440x900 monitor.

60 FPS means every frame averages within a 16.67 ms budget, with frame-time spikes controlled. The screenshot's approximately 33.3 ms corresponds to roughly 30 FPS. Lowering internal resolution may help GPU-bound rendering but cannot fix CPU-bound simulation, broken input handling, or missing gameplay.

A CS2-equivalent renderer and stable 60 FPS on this machine are not credible promises. The project can aim for a grounded art direction and a tightly budgeted legacy mode, but fidelity and performance must be measured separately. Modern-PC visual quality must be a separate target.

## Required engineering order (do not skip gates)

### Gate 0 — recover and commit the exact source
- Obtain the exact ZIP/source folder that produced the screenshot.
- Commit the complete source tree to this branch, excluding node_modules and generated caches.
- Record archive SHA-256, package versions, start commands and browser requirements.
- Confirm a clean install and reproducible launch from the committed tree.

### Gate 1 — repair basic playability
- Verify canvas sizing and focus.
- Repair keyboard event handling and pointer-lock lifecycle; provide a visible click-to-focus instruction and a non-pointer-lock fallback if the browser does not support pointer lock.
- Verify WASD movement, mouse look, pause/escape behavior and input release on focus loss.
- Add a clear input/debug indicator and automated tests for input state transitions.
- No weapon/visual expansion until basic controls pass.

### Gate 2 — establish a real game loop
- Fixed-step simulation with bounded catch-up, independent render/network clocks and interpolation.
- Collision-safe movement against a small, authored arena with meaningful cover and boundaries.
- A visible fictional game weapon representation, animation states, crosshair feedback, reload/cooldown state and original non-realistic sound effects.
- Game-only projectile or hitscan/tag resolution with server-side validation; fictional balance values only.
- Practice targets/bots with readable feedback, round start/end and restart.
- Unit tests for movement, collision, shot validation and round state.

### Gate 3 — build the environment and visual identity
- Replace the empty grey test space with a compact, coherent industrial map: floor/wall material variation, doors, cover, props, lighting baked or approximated for WebGL 1.
- Use original low-memory texture atlases, restrained material response, simple geometry and distance culling.
- No expensive dynamic shadows, bloom, volumetrics or post-processing on the GMA 3100 profile.
- Do not use placeholder cubes as final art and do not claim AAA/CS2 visual parity.

### Gate 4 — profile and optimize
- Capture CPU frame time, render frame time, draw calls, triangles, texture memory, RAM and frame-time percentiles.
- Test at 640x400 and 720x450 internal resolutions first; report output and internal resolutions separately.
- Profile before optimizing. Reduce bottlenecks based on measured evidence rather than blindly lowering resolution.
- Run repeatable 10-minute tests. Publish average FPS, 1% low and frame-time distribution.
- A 60 FPS claim is allowed only if the target PC passes a repeatable sustained test. Otherwise publish the measured ceiling.

### Gate 5 — online multiplayer
- Only after the local game loop is stable: server-authoritative rounds, validated inputs, rate limits, snapshot interpolation, disconnect recovery and multi-client tests.
- Test on LAN first; do not equate a listening WebSocket port with working multiplayer.

## Acceptance status

| Area | Status after observed run |
|---|---|
| Node.js server starts | Passed locally, according to console output |
| Browser page loads | Passed locally, according to screenshot |
| 60 FPS | Failed: screenshot shows ~30 FPS |
| Controls | Failed/unverified: user reports they do not work |
| Developed environment | Failed: screenshot shows mostly empty grey space |
| Weapon presentation/audio | Not demonstrated |
| Complete game mechanics | Not demonstrated |
| Online multiplayer | Not demonstrated by this run |
| Reproducible GitHub source build | Failed: source payload is absent from this branch |
| Target-PC sustained benchmark | Not completed |

## Next required input

The exact ZIP or extracted source folder used for the local run must be attached or otherwise made available for code review. Without the source, code-level repairs cannot be safely implemented: guessing filenames or rewriting a different project would risk producing another disconnected prototype.
