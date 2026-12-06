# ZERO HOUR — Cross-platform multiplayer requirements

## Product requirement

ZERO HOUR must support one shared live match with a Windows desktop player using keyboard/mouse and a mobile browser player using touch controls. The mobile player is not a spectator and must run the same game client, map, authoritative simulation, and match state.

## Current baseline (2026-12-06)

- The browser client and Node.js WebSocket server use one shared protocol.
- The client derives the WebSocket endpoint from the page origin (`ws://` on HTTP, `wss://` on HTTPS), so a correctly deployed HTTPS origin naturally selects secure WebSockets.
- The server owns player movement and broadcasts snapshots; client prediction/reconciliation is already present.
- Kestrel sessions currently cap at two players.
- M1.7 initial touch-control implementation is now present on the development branch: analog movement pad, drag-look surface, and dedicated fire button. Input state is cleared on pause, pointer cancellation, and disconnect.
- Mobile controls are enabled for coarse-pointer devices while playing; desktop retains keyboard/mouse.
- Mobile layout has safe-area-aware controls and dynamic viewport sizing, but device-specific usability and browser compatibility remain unverified.
- The local server defaults to `127.0.0.1`; that is suitable for same-machine development, not a remote player's connection.
- The 12-character session code is an invite token, not account authentication.

## Required implementation

### M1.7 — Mobile input and responsive play

**Implementation status:** initial controls and automated input-unit coverage are committed; real-device validation and full responsive QA remain open.

1. Add a touch movement pad with normalized analog/digital forward and strafe axes.
2. Add a right-side drag-look surface with pointer capture and stable sensitivity; prevent page scrolling/zoom gestures while actively playing.
3. Add a dedicated fire/action button; do not depend on mouse events being synthesized from touch.
4. Clear all touch state on pointer cancellation, focus loss, pause, visibility loss, and disconnect.
5. Keep touch controls hidden on desktop and keyboard/mouse controls available there.
6. Ensure HUD, lobby, session code, pause panel, and controls fit narrow portrait and landscape viewports without blocking essential play space.
7. Respect safe-area insets and handle mobile browser address-bar/viewport resizing.
8. Avoid per-frame DOM work and avoid allocating new movement objects from touch handlers.

### M1.8 — Cross-device network deployment

1. Deploy the same Node.js authoritative server behind HTTPS and WSS on a reachable public host.
2. Configure reverse-proxy WebSocket upgrade forwarding, connection timeouts, payload limits, and health checks.
3. Do not expose the development server by changing its bind address alone; that does not provide TLS, secure hosting, NAT traversal, or production protection.
4. Keep the browser client origin and WebSocket origin aligned; reject untrusted origins.
5. Make the public server URL configurable for staging/testing while retaining same-origin as the production default.
6. Treat invite codes as bearer secrets: use secure random generation, rate limits, expiry/cleanup, and avoid logging codes. Add abuse controls before public release.
7. Test reconnect, background-tab suspension, mobile network changes, and stale-session cleanup.

## Acceptance gates

- Desktop Chrome/Firefox/Edge can create a Kestrel session and move with WASD/mouse.
- Android Chrome can join the same session by code, move/look/fire with touch, and see the desktop player's interpolated position.
- Desktop can join a session created on mobile, not only the reverse.
- Both clients receive the same map ID and server snapshot sequence; movement remains server-authoritative.
- Disconnecting either client removes its player; reconnecting requires a valid active session code.
- Verify on a real phone over cellular or a different Wi-Fi network, not only two tabs on localhost.
- Run at least one 2-client automated browser test and one real PC-to-phone manual test before marking cross-platform multiplayer verified.
- Test mobile portrait and landscape, touch cancellation, app switching, and network interruption.
- No claim of 30 FPS on the user's PC or any phone without measured device evidence.

## Release gate

Cross-platform multiplayer is not complete until M1.7 and M1.8 are implemented and the acceptance gates pass. The current Kestrel `playable:false` status must remain until the competitive match systems and map/collision gates are also complete.
