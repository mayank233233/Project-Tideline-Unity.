# ZERO HOUR — Project Charter

**Status:** Active project definition  
**Current implementation:** Server-authoritative ten-player Kestrel 5v5 roster, movement, fictional pulse damage, team-wipe rounds/respawns, and two-site relay objectives, with mobile touch controls and a textured WebGL 1 map greybox  
**Final product direction:** Competitive multiplayer FPS

## Product definition

ZERO HOUR is a competitive multiplayer first-person shooter. The shooting range exists only as a development, input, rendering, and performance test environment. It is not the main game and must not determine the final game's map structure or gameplay loop.

The intended experience combines:
- The readable competitive map language and round-based tactical structure associated with CS2.
- The clear visual communication and disciplined competitive presentation associated with Valorant.
- The environmental scale and location variety that can be studied in PUBG.
- The accessible, quick-to-read match flow that can be studied in Free Fire.

These are references for distinct design qualities, not a requirement to combine their full game modes or copy their maps, assets, characters, interfaces, or identities. ZERO HOUR must establish its own coherent art direction, rules, maps, and identity.

## Priority order

1. **Competitive gameplay:** authoritative server simulation, fair state validation, responsive controls, stable match flow, teams, rounds, objectives, scoring, and a foundation for spectator/replay support.
2. **Purpose-built maps:** memorable locations with distinct landmarks, meaningful route choices, controlled sightlines, cover, vertical variation, objective spaces, and competitive balance. Generic square rooms and repeated modular boxes are not acceptable final maps.
3. **Believable visual quality:** material-specific surface detail, authored architecture, carefully constructed props, convincing lighting and contact depth, coherent scale, and environmental storytelling. Avoid flat single-colour plastic-looking assets.
4. **Performance:** preserve the intended visual identity while profiling and optimizing for the known low-end target: Pentium Dual-Core E5200, Intel GMA 3100, 3 GB RAM, Windows 8.1 x86, WebGL 1. A 30 FPS minimum is a target to test, not a promise.
5. **Evidence-based acceptance:** automated tests, real gameplay captures, explicit acceptance criteria, and separate physical-target-PC measurements.

## Technical constraints and honesty

- Keep the current WebGL 1 compatibility path unless a measured, documented alternative is justified.
- Prefer authored geometry, texture atlases, material maps where affordable, baked lighting and baked ambient/contact shading over assuming expensive real-time PBR, shadow maps, or post-processing are viable on the GMA 3100.
- Do not reduce meaningful map detail or delete important props as the default optimization strategy. Profile first; optimize overdraw, material/state changes, visibility, texture size, geometry, and update frequency with evidence.
- CI software rendering (including SwiftShader) verifies code paths and rendering smoke tests only. It does not establish Intel GMA 3100 frame rate, frame pacing, driver stability, or visual quality on the target PC.
- Do not describe a milestone as complete merely because it builds, passes CI, or looks better than an earlier prototype. It must satisfy its own acceptance criteria.

## Non-goals

- Recreating CS2, Valorant, PUBG, or Free Fire.
- Treating the shooting range as the finished game.
- Claiming photorealism or high-end rendering features unsupported by evidence.
- Claiming a target-PC performance result from CI or another machine.

## Current status

M0.9 remains the industrial practice-range renderer baseline. Kestrel now has shared server/client movement, all 29 authored route polylines passing the shared solver, ten authored and route-tested team spawns, server-assigned balanced 5v5 admission, distinct team rendering, server-authoritative fictional pulse damage, a server-owned round/respawn lifecycle, and two server-authoritative relay objectives at Site A (Turbine Hall) and Site B (Spillway Control). Attackers can hold either relay; defenders can interrupt arming or isolate an active relay. Workflow #322 passed **137/137 Node tests**, Blender source/build validation, Chromium WebGL 1/network smoke and the mobile 5v5 browser smoke. Four live ten-client WebSocket tests verify attacker restoration at Site A and Site B, plus defender isolation at both sites using test-only active-objective seeds. A fifth live test verifies a natural same-round Site B arm/withdraw/defender-advance/disarm sequence using real server-authoritative movement. Pure tests cover a defender arriving during arming and attacker contest interruption. The mobile-emulated browser verified a real touch hold and release, 5v5 session membership, nine remote avatars, round HUD, joystick, drag-look, authoritative movement reconciliation and portrait/landscape control bounds. These are CI/Chromium-emulation results, not a physical Android-to-PC browser match or target-PC performance measurement. Kestrel remains marked playable:false. A natural same-round counter sequence at Site A, ready-up, matchmaking, complete obstacle/shot-occlusion coverage, continuous collision, physical desktop-browser/Android play, public HTTPS/WSS deployment, and E5200/GMA 3100 performance measurement remain open. The current system is still not a complete competitive match. The README and milestone records must keep implemented, CI-tested, physical-device-tested and production-ready states separate.
