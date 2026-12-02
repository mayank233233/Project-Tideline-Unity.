# ZERO HOUR — browser prototype status

This folder tracks the isolated browser-FPS prototype, its performance profile and the engineering reset after the first target-PC run.

## Current design and audit documents

- `DEVELOPMENT-RESET-2026-12-02.md` — observed target-PC failure, acceptance status and required repair sequence.
- `REALISM-REDESIGN-ROADMAP.md` — staged implementation plan and platform limitations.
- `PERFORMANCE_PROFILE_1440x900.md` — adaptive internal resolution and required benchmark.
- `TARGET-HARDWARE-AND-REALISM.md` — target hardware limits and separate legacy/modern quality targets.

## Current source snapshot

The updated source archive was distributed in the earlier ChatGPT conversation as `zero-hour-1440x900-prototype.zip`.

- Reported size: 26 KB.
- Reported SHA-256: `30905c03b3c9eeb463271e8b67f03b58c83d3c771d746d5866e9ecf187a64256`
- Earlier reported JavaScript syntax checks and ZIP integrity checks passed.
- Those checks did not verify browser gameplay or target-PC performance.

**The ZIP payload itself has not yet been committed to this GitHub branch.** This branch contains documentation, not the actual browser client or Node.js server source. The exact source must be supplied and committed before code-level repairs can be made reproducibly.

## First target-PC run: failed acceptance

The user's screenshot shows approximately 30 FPS, 29 FPS 1% low, 33.3 ms frame time and a 720×450 internal render size. The scene is mostly empty grey space; the user reports controls do not work. There is no demonstrated weapon presentation, sound, complete game loop or working multiplayer in this run.

This is not a 60 FPS result or a finished game. See `DEVELOPMENT-RESET-2026-12-02.md` for the gates and evidence.

## Graphics profile

- Display target: 1440×900; browser fullscreen recommended.
- At 50% linear internal scale, the scene is rendered at 720×450 and upscaled.
- Muted industrial palette, simple geometry, distance fog, no post-processing or dynamic shadows.

1440×900 output is not the same as native 1440×900 scene rendering. This is a performance experiment, not a verified 60 FPS result. Testing on the actual Pentium E5200 / Intel GMA 3100 / 3 GB Windows 8.1 PC is required.


## 2026-12-02 code patch status

A reviewable source patch is now committed at `patches/2026-12-02-render-input-fix.patch`. It corrects the render-scale calculation (the previous code divided dimensions by two even at 100% scale), adds a delayed right-mouse fallback when legacy Pointer Lock requests silently fail, and makes the canvas focusable.

Tracking issue: https://github.com/mayank233233/Project-Tideline-Unity./issues/1

The patched local archive is available as `zero-hour-repair-build-v2.zip` (SHA-256 `e0d69aef9cace95c04441c861141d766f5b63bb7118291fe68a2f7dd257c49d1`). JavaScript syntax checks and ZIP integrity passed. It has not been tested in the target browser/PC.

The complete game source tree is still not committed as individual repository files. The patch artifact is not a substitute for source import or target-PC validation.


## Open input bug

- Issue [#2 — Fix inverted vertical mouse look](https://github.com/mayank233233/Project-Tideline-Unity./issues/2) tracks the required correction for Pointer Lock and right-mouse fallback.
- This is not yet a code fix. The referenced browser source file `zero-hour/public/game.js` is absent from this branch, so the actual mouse handler cannot currently be patched or tested here.
