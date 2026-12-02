# ZERO HOUR — realism scope and target hardware limits

## The requested quality target

The intended game direction is a serious, grounded tactical FPS with clean competitive readability, convincing environments, coherent movement simulation, consistent hit registration and online play. It should not use cartoon character proportions or bright toy-like presentation.

That direction is not the same as promising a CS2-equivalent renderer or performance on every computer.

## Target PC reality

The previously specified target PC is an Intel Pentium Dual-Core E5200, Intel GMA 3100 integrated graphics and 3 GB RAM, running 32-bit Windows 8.1. Its browser/WebGL path is not yet verified.

A stable 60 FPS with modern high-fidelity materials, dynamic shadows, advanced lighting, detailed models and dense environments is not a credible promise for this GPU/CPU combination. The current prototype's WebGL 1 renderer is deliberately simple; it is not capable of CS2-level visual fidelity.

The practical options are separate quality targets:

### Legacy-PC profile

- Treat 640x400 internal rendering as a compatibility experiment, not a guaranteed frame rate.
- Prefer static/baked lighting, compact texture atlases, simple materials and very low draw-call counts.
- Disable dynamic shadows, post-processing, volumetric effects and expensive transparency.
- Keep geometry, animation and network update work tightly bounded.
- Try for 60 FPS only after profiling; otherwise report the measured result honestly.
- First verify that the actual browser can create a working WebGL context on the GMA 3100 driver.

This profile may look grounded through subdued colours, restrained materials, careful composition and baked light, but it cannot deliver modern AAA realism.

### Modern-PC profile

A separate higher-quality renderer can use a WebGL 2-capable browser/GPU, higher-resolution textures, more detailed meshes, normal/specular material maps, shadow maps and more advanced lighting. This profile is for newer hardware and is not the target-PC configuration.

## Simulation architecture

The engineering goal is deterministic, testable game simulation—not pretending that a browser game reproduces every physical detail of the real world.

- Use a fixed simulation timestep, initially 1/60 second for local movement.
- Integrate movement with explicit velocity and acceleration; avoid frame-rate-dependent movement.
- Apply tunable friction/drag and acceleration limits.
- Use a capsule player collider against simple static arena colliders.
- Use swept collision checks for fast movement to reduce tunnelling.
- Keep simulation coordinates in metres as a game-world convention.
- Keep server-owned match state, scoring and hit outcomes in online play.
- Render at the browser's available frame rate, interpolating between authoritative snapshots.

For a basic semi-implicit integration step:

`v[n+1] = v[n] + a[n] * dt`

`p[n+1] = p[n] + v[n+1] * dt`

A drag term can be applied as a bounded, configurable game parameter. These equations are a foundation for stable game movement, not a claim of full real-world human biomechanics.

## Competitive shooting-system boundary

The game can support server-validated shot events, line-of-sight checks, hit registration, cooldowns, team rules, damage or tag values, and carefully tuned game-only accuracy/recovery curves.

Weapon parameters and feedback curves must be invented for game balance. They will not be copied from real firearms or presented as real-world operating instructions. The game should not become a real firearm training simulator.

## Defining a meaningful 60 FPS target

60 FPS means a frame budget of approximately 16.67 ms. It must be measured, not assumed.

A target-PC test should record:
- Average FPS and frame time.
- 1% low FPS / frame-time spikes.
- CPU time and GPU time where available.
- RAM use and page-file/disk activity.
- Test resolution, render scale, browser version and driver.
- A repeatable 10-minute arena workload.

A provisional pass criterion for a *stable* 60 FPS claim is a sustained test with 1% lows near 60 FPS and no recurring long frame stalls. If the system cannot achieve that, the project must publish the actual measured performance and reduce the target rather than fabricate results.

## Current status

The backed-up M0 prototype uses simple geometric art and abstract energy-tag effects. It does not yet implement the upgraded visual direction, fixed-step movement architecture, robust interpolation, production hit validation or the performance test harness. This document records the direction and constraints; it does not claim those features are implemented.