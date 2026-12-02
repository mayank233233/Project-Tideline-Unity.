# ZERO HOUR — realism redesign roadmap

## Non-negotiable engineering truth

The target computer previously specified for this project is a Pentium Dual-Core E5200, Intel GMA 3100 and 3 GB RAM, with 32-bit Windows 8.1. A CS2-class renderer and stable 60 FPS on that hardware are not realistic expectations. The target browser's WebGL support must also be verified before choosing a renderer.

For comparison, Steam currently lists the Windows minimum for Counter-Strike 2 as Windows 10, a CPU with 4 hardware threads, 8 GB RAM, and a graphics card with at least 1 GB that supports DirectX 11 and Shader Model 5.0. The Intel GMA 3100 platform specification lists DirectX 9.0c / OpenGL 1.4, hardware Pixel Shader 2.0 and Vertex Shader Model 2.0. These are materially different capability levels; a browser game on the target PC cannot be promised equivalent rendering quality. See [Steam system requirements](https://store.steampowered.com/app/730/Counter-Strike_2/) and [Intel's GMA 3100 product brief](https://www.intel.com/Assets/PDF/prodbrief/317311.pdf).

The project therefore uses two explicit quality targets rather than promising impossible parity:

1. **Legacy compatibility:** attempt to run at low resolution with very simple geometry, baked lighting and strict CPU/GPU budgets. 60 FPS is a measurement goal, not a guarantee.
2. **Modern fidelity:** a separate higher-quality rendering path for newer GPUs and browsers. This is where detailed materials, higher-resolution assets and advanced lighting can be evaluated.

Do not silently degrade the modern renderer and claim that the legacy PC has equivalent visuals.

## M0 baseline truth

The archived M0 is a small WebGL 1 prototype. It includes a basic arena, practice bots and an experimental WebSocket room. It is not a realistic tactical shooter and has not been tested in a real browser session or on the target PC.

## Milestones

### M1 — Target compatibility and profiling

- Verify a WebGL 1 context on the actual Windows 8.1 browser/GMA 3100 driver.
- Add a renderer capability report and a graceful unsupported-device message.
- Add an in-game frame-time graph and capture average FPS, 1% lows and long stalls.
- Establish repeatable test scenes at 640x400 and 800x600.
- Measure browser CPU/RAM footprint before adding visual features.

**Exit gate:** a repeatable benchmark on the target PC, with recorded browser/driver versions. No 60 FPS claim until this gate passes.

### M2 — Simulation foundation

- Move gameplay to a fixed-step simulation with bounded catch-up.
- Separate simulation, networking and rendering clocks.
- Use velocity/acceleration-based movement, tunable drag and collision-safe movement.
- Use capsule-vs-world collision and swept checks for fast movement.
- Add deterministic unit tests for movement, collision, respawn and round state.
- Keep online scoring and authoritative match outcomes on the server.

Initial integration convention:

`v[n+1] = v[n] + a[n] * dt`

`p[n+1] = p[n] + v[n+1] * dt`

### M3 — Grounded visual direction

**Legacy profile**
- Restrained colour palette and realistic scale/proportions.
- Reusable texture atlases and baked/static lighting.
- No real-time shadow maps, bloom, volumetrics or expensive screen-space effects.
- Low vertex counts, minimal draw calls and capped texture memory.
- Render-scale control and an emergency low-detail mode.

**Modern profile**
- Separate higher-detail material and lighting path.
- Higher-resolution texture sets, more complex geometry and optional shadowing.
- Capability checks before enabling advanced features.
- Performance presets based on measured GPU capability, not guessed device names.

### M4 — Competitive combat systems

- Server-validated shot events and consistent hit registration.
- Clear line-of-sight and world-collision rules.
- Game-designed cooldown, accuracy, recovery and feedback curves.
- Explicit team, round, respawn and score rules.
- Network interpolation, input sequencing and lag measurements.

All combat parameters are fictional game-balance values. Do not copy real firearm specifications, operating procedures or real-world ballistic profiles.

### M5 — Online reliability

- Private room codes and server-owned round lifecycle.
- Input validation, packet rate limits and disconnect recovery.
- Snapshot interpolation and bounded client prediction.
- Automated multi-client tests and load tests.
- Security review before any public server deployment.

## Performance acceptance criteria

60 FPS corresponds to a frame budget of about 16.67 ms. Track frame-time percentiles, not just a momentary FPS counter. A stable-performance claim requires a sustained repeatable target-PC test and published results. If the GMA 3100 cannot achieve the target, reduce scene complexity and state the measured outcome; do not fabricate a pass.

## Scope boundary

This roadmap describes a competitive video game. Its shot and recoil systems are game-only abstractions and are not intended to train real-world weapon use.