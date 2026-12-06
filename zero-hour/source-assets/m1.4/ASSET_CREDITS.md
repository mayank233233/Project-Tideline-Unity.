# Kestrel Lock — original Blender greybox

This is a project-authored M1.4 static greybox preview generated from maps/kestrel-lock/layout.json.
Editable source: source-assets/m1.4/kestrel_lock_greybox.blend.
WebGL 1 runtime: public/assets/kestrel/kestrel_lock_greybox.gltf and its binary buffer.
No third-party models, textures, AI-generated image assets or runtime CDN dependencies are used.
This is a two-player movement test, not a playable competitive match: Kestrel 3D movement and client prediction are integrated, but collision coverage is incomplete and teams, objectives, weapons, damage and round rules are absent.
Explicit walkable route-deck and node-plaza triangles are exported to public/assets/kestrel/kestrel_lock_collision.json.
Explicit structural and cover blocker boxes are exported to public/assets/kestrel/kestrel_lock_blockers.json.
Walkable and blocker geometry is exported and used by shared authoritative/predicted 3D movement. Continuous swept collision, complete obstacle coverage, player-player collision, navigation validation and competitive match rules remain future work.

Route graph nodes: 22
Route graph edges: 29
Objective entries: 6
Material batches: 8
Triangle count: 3686
