# ZERO HOUR — Cross-platform multiplayer requirements

## Product requirement

ZERO HOUR must support one shared live match with a Windows desktop player using keyboard/mouse and a mobile browser player using touch controls. The mobile player is not a spectator and must run the same game client, map, authoritative simulation, and match state.

## Current baseline (verified through workflow #352, 8 December 2026)

- The browser client and Node.js WebSocket server use one shared protocol.
- The client derives the WebSocket endpoint from the page origin (`ws://` on HTTP, `wss://` on HTTPS), so a correctly deployed HTTPS origin naturally selects secure WebSockets.
- The server owns player movement and broadcasts snapshots; client prediction/reconciliation is already present.
- Kestrel retains a strict ten-player `competitive-5v5` mode with its own round/objective rules. A separate `duel-1v1` mode is now implemented and CI-tested at the server/protocol layer; it has its own two-player capacity, spawn assignment, round rules and scoring. The duel currently uses two central-court positions on Kestrel, not a dedicated duel map.
- M1.7 touch controls are implemented: analog movement pad, drag-look surface, and dedicated fire button. Input state is cleared on pause, pointer cancellation, and disconnect.
- Automated CI mobile-browser emulation passed on 2026-12-06: a mobile-emulated Kestrel client created a session, a second WebSocket protocol peer joined, the mobile client rendered the remote player, joystick movement changed predicted and server-authoritative position, drag-look rotated the camera, and touch-fire received input.
- Portrait and landscape mobile-emulation layouts both passed viewport-boundary checks. This is browser-emulation evidence, not a physical Android device test or a second full desktop browser client.
- Mobile controls are enabled for coarse-pointer devices while playing; desktop retains keyboard/mouse. Real Android validation remains open.
- The local server defaults to `127.0.0.1`; that is suitable for same-machine development, not a remote player's connection.
- The 12-character session code is an invite token, not account authentication.

 
## Required cross-platform modes

### Private 1v1 friend duel — first end-to-end target

A desktop or Android player creates a private duel and shares an invite code; one friend joins from either supported platform. Both host directions must work: PC-host/mobile-join and mobile-host/PC-join. The server owns player positions, firing validation, health, round state and results. This is a real match, not a local bot test or a second protocol-only peer.

**Implementation slice:** the lobby has a selectable `duel-1v1` mode. Kestrel duel sessions use the existing 12-character invite code, enforce exactly two players and reject joins using the wrong mode or a third player. The server owns movement, pulse damage, health, round state and results. Duel rounds last 90 seconds, use a five-second intermission, award a point per round, swap attacker/defender sides after round four, and finish at five wins or after eight regulation rounds. A disconnect during a live round awards the remaining player a forfeit round. This path uses authored central-court spawn positions and does not run the 5v5 relay objective.

Workflow [#350](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/47967590084) passed 147/147 Node tests, including the duel round-state tests and server integration test for invite-code creation/join, two-player capacity, mode mismatch, grounded authored spawns, server-authoritative damage and disconnect-forfeit scoring. Workflow [#352](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/47968488052) additionally passed a Chromium duel-client smoke: the actual browser client selected `duel-1v1`, created the room, accepted a second protocol peer, displayed the live round, and displayed the forfeit result after that peer disconnected. The smoke uses a browser host plus a WebSocket protocol peer, not two independent browser clients or a physical Android phone. Physical PC↔Android testing in both host directions remains open.

### Core 5v5 competitive mode

The production target remains 5 attackers versus 5 defenders with round flow, objectives and scoring. Mixed desktop/mobile teams must be supported in the same session. The 1v1 mode is an additional private social mode, not a replacement for 5v5.

## Required implementation

### M1.7 — Mobile input and responsive play

**Implementation status:** touch controls, automated input-unit coverage, and CI mobile-browser emulation are passing; physical-device validation and public deployment remain open.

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

- [x] CI mobile-browser emulation: a touch client creates a Kestrel session, a second protocol peer joins the same session, the remote player is rendered, touch joystick movement is reconciled by the server, drag-look changes camera yaw, and the fire control receives touch input.
- [x] Mobile portrait and landscape emulation: touch controls remain visible and inside the viewport.
- Desktop Chrome/Firefox/Edge can create a Kestrel session and move with WASD/mouse.
- Android Chrome can join the same session by code, move/look/fire with touch, and see the desktop player's interpolated position.
- Desktop can join a session created on mobile, not only the reverse.
- Both clients receive the same map ID and server snapshot sequence; movement remains server-authoritative.
- Disconnecting either client removes its player; reconnecting requires a valid active session code.
- Verify on a real phone over cellular or a different Wi-Fi network, not only two tabs on localhost.
- [ ] Implement and manually verify a real private 1v1 PC-browser-to-Android-phone match in both host/join directions before marking cross-play verified.
- [x] CI server integration: the private 1v1 mode starts with exactly two players, rejects a third player and wrong-mode joins, applies server-authoritative damage, and scores a disconnect forfeit without weakening the 5v5 roster/round rules.
- [x] CI Chromium duel-client smoke: select `duel-1v1`, create a room, join a second protocol peer, display the live round, and render the disconnect-forfeit result in the browser HUD.
- [ ] Test two independent browser clients and complete a full private duel from creation through match result.
- [ ] A mixed PC/Android 5v5 match completes a full round and objective cycle on physical devices.
- Test mobile portrait and landscape, touch cancellation, app switching, and network interruption.
- No claim of 30 FPS on the user's PC or any phone without measured device evidence.

## Release gate

Cross-platform multiplayer is not complete until M1.7 and M1.8 are implemented and the acceptance gates pass. The current Kestrel `playable:false` status must remain until the competitive match systems and map/collision gates are also complete.
