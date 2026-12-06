# Kestrel Lock — original Blender greybox

This is a project-authored M1.4 static greybox preview generated from maps/kestrel-lock/layout.json.
Editable source: source-assets/m1.4/kestrel_lock_greybox.blend.
WebGL 1 runtime: public/assets/kestrel/kestrel_lock_greybox.gltf and its binary buffer.
No third-party models, textures, AI-generated image assets or runtime CDN dependencies are used.
Kestrel has an implemented ten-player team-assigned 5v5 roster, but it is not a playable competitive match: objectives, weapons, damage, rounds and scoring are absent and collision coverage is incomplete.
Explicit walkable route-deck and node-plaza triangles are exported to public/assets/kestrel/kestrel_lock_collision.json.
Explicit structural and cover blocker boxes are exported to public/assets/kestrel/kestrel_lock_blockers.json.
Walkable and blocker geometry is exported and used by shared authoritative/predicted 3D movement. Player contact uses conservative server rollback; continuous swept collision, complete obstacle coverage, objective interactions and competitive match rules remain future work.

Route graph nodes: 22
Route graph edges: 29
Objective entries: 6
Material batches: 8
Triangle count: 4154
