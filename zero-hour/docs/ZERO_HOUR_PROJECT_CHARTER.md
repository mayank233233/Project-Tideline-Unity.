# ZERO HOUR — Project Charter

**Status:** Active project definition  
**Final product:** Original cross-platform competitive first-person shooter  
**Primary competitive format:** 5v5 tactical attack/defend  
**Additional social format:** Private 1v1 friend duels  
**Platforms:** Windows desktop and Android mobile, playing in the same live matches  
**Low-end performance target:** 30 FPS sustained on the Pentium Dual-Core E5200 / Intel GMA 3100 / 3 GB RAM PC, subject to real-device measurement

## Full product target

ZERO HOUR is intended to become a complete, original, competitive multiplayer FPS—not merely a browser renderer, shooting range, or map demo.

The design target takes inspiration from different strengths of games such as Counter-Strike 2, Valorant and Call of Duty: readable competitive maps and tactical round structure, clear visual communication, responsive first-person controls, convincing weapon presentation, substantial environments, and polished sound design. These are design references, not assets, maps, characters, interfaces, or systems to copy. ZERO HOUR must have its own identity and coherent rules.

The shooting range is a developer test environment only. Kestrel Lock is the first competitive map prototype, not the final game.

## Modes and social play

### Private 1v1 friend duel

The first private-duel implementation is now present as a selectable `duel-1v1` session on its own `duel-yard` map. A player creates a room and shares the existing 12-character invite code; one friend joins. The server enforces a two-player limit, mode-matched joins, server-authoritative movement and pulse damage, stable Alpha/Bravo identities, 90-second rounds, first-to-five scoring, a side swap after round four, and a disconnect-forfeit result. The implementation has CI coverage for server creation/join, capacity, mode mismatch, spawn validation, damage and forfeit scoring; the duel round-state module also has tests for scoring and side swapping.

Duel Yard is the first dedicated arena prototype: a symmetric 48×32 m service hall with a central firing lane, paired machinery banks, two flank routes and opposing spawn gates. Render geometry, walkable floor and blocker boxes are authored separately and use the existing WebGL 1 atlas/material budget. The map is not yet accepted as playable: CI must verify both flank paths, spawn clearance and intended shot occlusion, followed by real balance and independent-client testing. Finished duel loadouts and weapon presentation are still absent. The browser mode selector and session protocol are implemented; the lobby routes 1v1 to Duel Yard while leaving Kestrel assigned to 5v5. Workflow #352 also passed a Chromium duel-client smoke in which the browser created the room, a second protocol peer joined, the first round became live and the forfeit result appeared in the HUD. This is one browser client plus a protocol peer, not two independent browser clients or a physical phone. Physical PC↔Android matches in both host/join directions and production deployment remain unverified.

The 1v1 mode is an additional social/duel mode. It does not replace the main competitive format.

Future match-size targets include 2v2, 3v3 and 4v4 team formats, plus an optional private 1v2 asymmetric format. These are planned formats, not current implemented or accepted modes. They should reuse shared session infrastructure with explicit team-size, round and map validation rather than create separate networking stacks.

### Core 5v5 competitive mode

The main competitive target is 5v5, with two stable squads, attacker/defender role swaps, rounds, score, respawns only where the mode rules allow them, objective interactions, clear victory conditions and balanced purpose-built maps. The server—not the client—owns teams, movement, damage, round flow, objective state and match results.

A full 5v5 PC/mobile match must use the same map and authoritative session. Input method differences must be considered in controls, interface and competitive fairness.

## First-person gameplay and audiovisual target

- Responsive keyboard/mouse controls on PC and dedicated touch controls on Android.
- Server-authoritative movement, firing validation, damage, health and match state, with client prediction/reconciliation where appropriate.
- An original, balanced weapon roster with distinct handling and gameplay roles. Weapon tuning must be tested for fairness, not copied from another title.
- Believable first-person weapon models and animations: equip, idle, fire, reload, switch and other required interaction states. Character movement and team silhouettes must remain readable to opponents.
- Convincing, distinct weapon reports and handling sounds, plus footsteps, surface-dependent movement audio, impacts, environmental ambience and interface feedback. Audio must help players understand events and direction without overwhelming communication.
- Responsive hit feedback and readable effects. Avoid gratuitous gore; competitive clarity comes first.
- Original maps with distinct architecture, landmarks, cover, sightlines, vertical variation, objective spaces and environmental storytelling.

Realistic gun sounds and animations are part of the intended product, not optional decoration. They are not yet accepted as implemented merely because the current prototype has a firing action.

**Placeholder classification:** the camera-mounted Arc Pulse device, its synthesized audio and the pulse-based training/combat interaction are temporary development systems. They are not accepted production weapons, final weapon visuals or a final weapon roster. The production target is original, grounded contemporary tactical-style game art with polished first-person presentation, clear audio/visual feedback and strict performance budgets. No CS2 or Call of Duty assets or proprietary designs are to be copied.

## Graphics target and hardware reality

The visual goal is the most convincing grounded realism the supported devices can actually render—not photorealistic AAA graphics at any cost. The game must not look like a plastic, repetitive, box-built demo. It needs authored architecture, believable scale, material variation, convincing contact depth, controlled lighting, readable atmosphere, quality first-person models and carefully chosen environmental detail.

The low-end PC target is:
- Pentium Dual-Core E5200, 2.50 GHz
- Intel GMA 3100 / G33-G31 integrated graphics
- 3 GB RAM, Windows 8.1 x86
- WebGL 1 compatibility
- 1440×900 display; internal render resolution may need to be lower and upscaled

A sustained 30 FPS is a **goal to measure**, not a current capability claim. The GMA 3100 is a severe constraint. Matching the visual fidelity or effects of modern CS2/Call of Duty on this machine is not a realistic promise. The engineering target is to preserve strong art direction and as much detail as possible through efficient techniques:

- Authored low-poly geometry with strong silhouettes and restrained detail density.
- Small, efficient texture sets and atlases; baked contact shading, ambient occlusion and lighting where possible.
- Static batching, limited material changes, conservative overdraw and carefully controlled visibility.
- No dependence on WebGL 2, expensive real-time shadows, SSAO, bloom, volumetric effects or heavy post-processing on the legacy preset.
- Scalable quality settings so stronger PCs and phones can use improved settings without changing gameplay rules.
- Optimizations must be based on profiling. Do not remove important landmarks or flatten the art direction simply to chase a number.

Acceptance on the E5200 requires a physical-PC test in representative gameplay, with resolution/render scale, frame-time distribution, memory use and scene conditions recorded. CI and SwiftShader screenshots do not prove GMA 3100 performance. If native 1440×900 cannot sustain 30 FPS, test lower internal render scales/resolutions and report the actual result instead of pretending the target was met.

## Cross-platform requirement

Windows desktop and Android mobile users must play together in the same match, not separate platform pools or spectator sessions. They must share the same map, server-authoritative state, match lifecycle and protocol. Desktop uses keyboard/mouse; mobile uses touch controls.

A private PC↔Android 1v1 duel is the first manual end-to-end cross-play gate. Both host/join directions must work. The next gate is a full 5v5 session with desktop and mobile clients together. CI mobile emulation is useful evidence, but it is not a physical phone test. Public play also requires HTTPS/WSS, secure session handling, reconnection behaviour and server-side abuse controls.

## Priority order

1. Establish repeatable performance measurements for the training range, Duel Yard and Kestrel Lock before adding further rendering cost.
2. Preserve the authoritative simulation and fair movement/combat baseline.
3. Complete and physically validate the private 1v1 PC↔Android friend match in both host directions.
4. Complete 5v5 round, objective, map-collision and match acceptance.
5. Replace the Arc Pulse placeholder with an original grounded tactical-style weapon presentation and a complete server-authoritative, game-balanced weapon system.
6. Build distinctive competitive maps and grounded environment art without breaking the measured rendering budgets.
7. Validate sustained 30 FPS on the physical E5200/GMA 3100 and profile Android devices separately.
8. Add and validate smaller formats (2v2, 3v3 and 4v4) plus optional private asymmetric formats only after shared match-size rules are stable.
9. Complete staging/production deployment, reconnect, moderation/abuse protection and release acceptance.

Performance and visual-quality work continue together. Neither may silently sacrifice competitive readability, cross-platform parity or the accepted networking/movement baseline. M1.18 defines the current performance and production acceptance process.

## Current implementation and evidence boundary

The current project has a Babylon.js 9.38.1 WebGL 1 client, a Node.js WebSocket server, shared server/client movement, a ten-player Kestrel `competitive-5v5` roster with server-authoritative ready-up and a per-round countdown requiring all ten client acknowledgements, a separate CI-tested `duel-1v1` session mode with shared countdown acknowledgement, server-authoritative fictional pulse damage, round/respawn logic, two relay objectives, touch controls and authored Kestrel geometry. Latest accepted CI evidence on 12 December 2026 is gameplay acceptance [#55](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203055) and automated/browser tests [#439](https://github.com/mayank233233/Project-Tideline-Unity./actions/runs/48927203037), both successful on source commit `274848b`. The automated workflow passed 193/193 Node tests, Blender rebuild/source validation, Chromium WebGL 1 smoke, the ten-player Kestrel 5v5 lobby/countdown gate, the two-browser private-duel flow, compatibility-page initialization and matched-condition visual checks. Its mobile-emulated Kestrel session confirmed a 5/5 roster, 10/10 countdown acknowledgements, one shared three-second start deadline and transition to live round 1. Gameplay acceptance also passed rendered gameplay, multiplayer and visual-capture gates. This confirms CI behaviour, not final map quality: Kestrel remains a greybox with `playable:false`, and none of these software-rendered checks establishes physical GMA 3100 performance, PC↔Android cross-play or a sustained 30 FPS target-PC result.

The following are **not yet accepted**: physical PC-to-Android play in either host direction, production cross-play/deployment, final Duel Yard balance/acceptance and finished duel loadout, final first-person weapon models/animation/audio, complete map-wide collision and shot-occlusion coverage, continuous full 3D capsule physics, unready/cancel controls, matchmaking/map voting, reconnect readiness continuity, real target-PC 30 FPS and physical Android performance. M1.19 implements the Kestrel 5v5 ready gate; M1.20 adds a CI-tested three-second server-authoritative pre-round countdown. Existing ready states persist through normal intermissions, but there is no unready/cancel control or reconnect-persistent readiness. An earlier swept-collision experiment after #342 failed at module import and was rolled back. M1.17 later added a limited continuous horizontal circular-footprint sweep against the authored oriented-box blocker set, with unit coverage for thin-wall crossings, rotated boxes, vertical separation and rounded-corner misses. This is not full 3D capsule physics; complete map-wide obstacle and shot-occlusion coverage remains unverified.

Kestrel must remain `playable:false` until its actual playability and release gates pass. Every status report must separate implemented, CI-tested, physical-device-tested and production-ready work.
