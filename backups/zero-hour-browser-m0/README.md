# ZERO HOUR — browser prototype status

This folder tracks the isolated browser-FPS prototype and its 1440×900 performance profile.

## Current design documents

- `REALISM-REDESIGN-ROADMAP.md` — staged implementation plan and platform limitations.
- `PERFORMANCE_PROFILE_1440x900.md` — native-size initial rendering, adaptive internal resolution, reduced-effects legacy profile and required target-PC benchmark.

## Current local source snapshot

The updated source archive is available in the current ChatGPT conversation as `zero-hour-1440x900-prototype.zip`. Its SHA-256 is:

`1f0fe4cb68b79cfec0f589520619c03074856972f0847188c4a092c2c0d0ff08`

This archive has passed JavaScript syntax checks and ZIP integrity validation. **The ZIP payload itself has not yet been committed to this GitHub branch.** Do not treat this branch as a complete source-code backup until the archive or extracted source files are added.

## Graphics profile

- Display target: 1440×900, 16:10; browser fullscreen recommended.
- Initial render target: viewport pixel dimensions.
- Dynamic internal resolution: 90%, 80% ... down to 50% if measured frame performance misses the target.
- At 50% linear scale, the scene is rendered internally at 720×450 and upscaled to the 1440×900 display.
- Muted industrial palette, low-poly character silhouettes, distance fog, compact geometry, no post-processing or dynamic shadows.

This profile is a performance experiment, not a verified 60 FPS result. Testing on the actual Pentium E5200 / Intel GMA 3100 / 3 GB Windows 8.1 computer is still required.