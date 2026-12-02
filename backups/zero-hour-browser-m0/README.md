# ZERO HOUR — browser prototype status

This folder tracks the isolated browser-FPS prototype and its 1440×900 performance profile.

## Current design documents

- `REALISM-REDESIGN-ROADMAP.md` — staged implementation plan and platform limitations.
- `PERFORMANCE_PROFILE_1440x900.md` — native-size initial rendering, adaptive internal resolution, reduced-effects legacy profile and required target-PC benchmark.

## Current source snapshot

The updated source archive is available in the current ChatGPT conversation as `zero-hour-1440x900-prototype.zip`.

- Size: 26 KB.
- SHA-256: `30905c03b3c9eeb463271e8b67f03b58c83d3c771d746d5866e9ecf187a64256`
- JavaScript syntax checks: passed.
- ZIP integrity: passed.

**The ZIP payload itself has not yet been committed to this GitHub branch.** This branch contains the design and performance documentation, not a complete source-code backup. The downloadable archive is the current source snapshot.

## Graphics profile

- Display target: 1440×900, 16:10; browser fullscreen recommended.
- Initial render target: viewport pixel dimensions.
- Dynamic internal resolution: steps down by 10% if measured performance misses the threshold for a sustained period, down to 50%.
- At 50% linear scale, the scene is rendered internally at 720×450 and upscaled to the 1440×900 display.
- Muted industrial palette, low-poly character silhouettes, distance fog, compact geometry, no post-processing or dynamic shadows.

This is a performance experiment, not a verified 60 FPS result. Testing on the actual Pentium E5200 / Intel GMA 3100 / 3 GB Windows 8.1 computer is still required.