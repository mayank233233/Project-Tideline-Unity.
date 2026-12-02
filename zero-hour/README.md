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

`npm test` uses Node's built-in test runner against the same input module used by the browser client. Tests cover both mouse modes, direction, sensitivity parity, mode transitions, yaw-relative movement, focus reset and pitch limits. The static server smoke test covers the health endpoint, page/asset delivery and basic invalid-request handling.
