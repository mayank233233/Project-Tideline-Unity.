# ZERO HOUR — 1440×900 legacy graphics profile

## Target

- Display target: 1440×900 (16:10), browser fullscreen recommended.
- Initial scene render target: 1440×900.
- Graphics: WebGL 1, no multisample antialiasing, no post-processing, no dynamic shadows, simple directional lighting, distance fog, merged low-poly character meshes and a compact industrial arena.
- Performance goal: stable 60 FPS (16.67 ms frame budget). This is a test goal, not a verified result.

## Adaptive internal resolution

The display canvas remains fitted to the available 16:10 viewport. The WebGL drawing buffer initially matches the viewport. During an active match, the performance governor evaluates a rolling frame-time sample window:

- If average FPS falls below 59 or the approximate 1% low falls below 55 for at least 1.8 seconds, internal render scale decreases by 10 percentage points.
- Minimum internal scale is 50% per axis. At 1440×900 output, this is a 720×450 drawing buffer, or 25% of the native pixel count.
- If average FPS sustains at least 60 and approximate 1% low is at least 58 for eight seconds, scale increases by five percentage points, up to 100%.
- The overlay reports display/output dimensions separately from internal drawing-buffer dimensions.

Therefore, **1440×900 output is not always native 1440×900 scene rendering**. If the PC cannot hold the frame budget, the game trades internal image detail for frame rate while retaining a 1440×900 display canvas. Image upscaling cannot create detail that was not rendered.

## Visual choices

- Restrained industrial colours and proportions instead of cartoon proportions.
- Merged low-poly field-uniform silhouettes, limiting each visible character to two draw calls.
- Static geometry and solid cover; no skeletal animation or physics middleware in this prototype.
- One directional diffuse light and inexpensive distance fog.
- Minimal HUD effects and no heavy blur, bloom, ambient occlusion, volumetrics or real-time shadows.
- Small arena and distance culling.

This improves visual tone, not AAA asset fidelity. Realistic materials, detailed environment assets and complex animation are outside the current rendering budget.

## Validation required on the actual PC

The target machine previously specified is the Pentium Dual-Core E5200 / Intel GMA 3100 / 3 GB RAM / Windows 8.1 32-bit. No 60 FPS claim should be made until the actual browser successfully creates a WebGL 1 context and completes a repeatable 10-minute match benchmark.

Record:
- Browser name and version.
- WebGL renderer string and graphics driver version (when exposed).
- Display and internal render dimensions.
- Average FPS, approximate 1% low and frame time.
- CPU and RAM use, plus disk/page-file activity.
- Whether performance drops after several minutes.

The FPS overlay measures browser animation-frame timing; it does not yet isolate CPU time from GPU time. It is a useful first benchmark, not a complete profiler.
