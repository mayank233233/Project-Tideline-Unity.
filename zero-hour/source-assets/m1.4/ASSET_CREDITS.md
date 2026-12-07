# Kestrel Lock — original Blender greybox

This is a project-authored M1.4 static greybox preview generated from maps/kestrel-lock/layout.json.
Editable source: source-assets/m1.4/kestrel_lock_greybox.blend.
WebGL 1 runtime: public/assets/kestrel/kestrel_lock_greybox.gltf and its binary buffer.
No third-party models, textures, AI-generated image assets or runtime CDN dependencies are used.
Kestrel has a CI-tested ten-player 5v5 roster, server-authoritative fictional pulse damage, team-wipe/time/forfeit rounds, squad scoring, authored-spawn respawns and two server-owned relay objectives. Live WebSocket tests verify attackers restore and defenders isolate both sites from test-seeded active relays; additional tests verify same-round attacker restore, withdrawal and defender counterplay at both sites using authoritative movement and near-site test-only spawn fixtures. Those tests do not prove ingress from normal team spawns. It is not a playable competitive match: ready-up, matchmaking and production acceptance remain unverified, while collision/shot-occlusion coverage is incomplete.
Explicit walkable route-deck and node-plaza triangles are exported to public/assets/kestrel/kestrel_lock_collision.json.
Explicit structural and cover blocker boxes are exported to public/assets/kestrel/kestrel_lock_blockers.json.
Walkable and blocker geometry is exported and used by shared authoritative/predicted 3D movement and the current ray-hit blocker test. Player contact uses conservative server rollback; continuous swept collision, complete obstacle/shot-occlusion coverage, production-spawn ingress validation, ready-up, production deployment and physical-device validation remain future work.

Route graph nodes: 22
Route graph edges: 29
Objective entries: 6
Material batches: 8
Triangle count: 4202
