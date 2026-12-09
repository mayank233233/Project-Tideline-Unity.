# Kestrel Lock — original Blender greybox

This is a project-authored M1.4 static greybox preview generated from maps/kestrel-lock/layout.json.
Editable source: source-assets/m1.4/kestrel_lock_greybox.blend.
WebGL 1 runtime: public/assets/kestrel/kestrel_lock_greybox.gltf and its binary buffer.
Three retained CC0 1.0 Universal Poly Haven models are integrated as static geometry: Utility Box 02 (James Ray Cock), Fire Alarm (Slinc), and Security Light (Maximilian Schuster). Original artist source projects and full credits remain under source-assets/polyhaven/m07/. Runtime prop meshes use the existing eight Kestrel material families.
No additional runtime texture images or CDN dependencies are introduced by this prop pass.
Kestrel has a CI-tested ten-player 5v5 roster, server-authoritative fictional pulse damage, team-wipe/time/forfeit rounds, squad scoring, authored-spawn respawns and two server-owned relay objectives. Live WebSocket tests verify attackers restore and defenders isolate both sites from test-seeded active relays; same-round attacker restore, withdrawal and defender counterplay at both sites use authoritative movement and near-site test-only spawn fixtures. Separately, CI verifies 29/29 authored route polylines and 35/35 fixed-heading production-spawn ingress cases across seven route variants. This confirms selected route access from every team spawn to both sites, not live objective play from those spawns. It is not a playable competitive match: ready-up, matchmaking and production acceptance remain unverified, while complete collision/shot-occlusion coverage is incomplete.
Explicit walkable route-deck and node-plaza triangles are exported to public/assets/kestrel/kestrel_lock_collision.json.
Explicit structural and cover blocker boxes are exported to public/assets/kestrel/kestrel_lock_blockers.json.
Walkable and blocker geometry is exported and used by shared authoritative/predicted 3D movement and the current ray-hit blocker test. Selected production-spawn ingress routes are CI-tested; player contact still uses conservative server rollback, while continuous swept collision, complete obstacle/shot-occlusion coverage, ready-up, production deployment and physical-device validation remain future work.

Route graph nodes: 22
Route graph edges: 29
Objective entries: 6
Material batches: 8
Triangle count: 18911
