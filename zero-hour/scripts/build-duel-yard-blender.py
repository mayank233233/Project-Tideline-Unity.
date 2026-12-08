#!/usr/bin/env python3
"""Build the original Duel Yard 1v1 arena, Blender source, glTF and collision payloads."""
from __future__ import annotations

import importlib.util
import json
import math
from pathlib import Path

import bpy
import bmesh

ROOT = Path(__file__).resolve().parents[1]
LAYOUT_PATH = ROOT / "maps" / "duel-yard" / "layout.json"
SOURCE_DIR = ROOT / "source-assets" / "m1.13"
RUNTIME_DIR = ROOT / "public" / "assets" / "duel-yard"
BLEND_PATH = SOURCE_DIR / "duel_yard.blend"
GLTF_PATH = RUNTIME_DIR / "duel_yard.gltf"

# Reuse the verified coordinate, material, UV and collision-proxy primitives.
SPEC = importlib.util.spec_from_file_location(
    "zero_hour_kestrel_builder",
    ROOT / "scripts" / "build-kestrel-greybox-blender.py"
)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("Could not load the verified shared Blender primitive library.")
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
BUILDER.ROOT = ROOT
BUILDER.MATERIALS = {}
BUILDER.OBJECTS = []
BUILDER.BLOCKER_PROXIES = []


def add_box(name, center, dimensions, material="Concrete", yaw=0.0,
            blocker=True, walkable=False):
    return BUILDER.add_box(
        name, center, dimensions, material=material, yaw=yaw,
        blocker=blocker, walkable=walkable
    )


def add_mirrored_box(name, center, dimensions, material="Concrete",
                     yaw=0.0, blocker=True):
    x, y, z = center
    add_box(name + " A", center, dimensions, material, yaw, blocker)
    add_box(name + " B", (-x, y, -z), dimensions, material,
            yaw + math.pi, blocker)


def add_wall(name, x0, z0, x1, z1, height=5.6, thickness=1.1):
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    yaw = math.atan2(-dz, dx)
    add_box(
        name,
        ((x0 + x1) / 2, height / 2, (z0 + z1) / 2),
        (length, height, thickness),
        "Concrete", yaw, True
    )


def add_gate_details(sign, end_name):
    z = sign * 16.05
    # Tall jambs, dark inset channels and a heavy lintel frame the central entry.
    for side in (-1, 1):
        x = side * 6.0
        add_box(end_name + " gate jamb", (x, 2.8, z), (1.15, 5.6, 1.4),
                "DarkMetal", blocker=True)
        add_box(end_name + " jamb face", (x, 2.8, z - sign * 0.78),
                (0.18, 4.9, 0.12), "PaintedMetal", blocker=False)
        add_box(end_name + " gate signal", (x, 4.75, z - sign * 0.88),
                (0.34, 0.38, 0.12), "Signal", blocker=False)
    add_box(end_name + " lintel", (0, 5.25, z), (12.5, 0.7, 1.4),
            "Warning", blocker=True)
    add_box(end_name + " lintel inset", (0, 5.22, z - sign * 0.76),
            (7.8, 0.12, 0.08), "DarkMetal", blocker=False)


def build_arena(layout):
    # Single grounded floor; all traversable routes sit on this exported surface.
    add_box("Duel Yard continuous concrete floor", (0, -0.18, 0),
            (48, 0.36, 32), "Floor", blocker=False, walkable=True)

    # Closed side boundaries and paired end walls leave identical 12 m spawn exits.
    add_wall("West retaining wall", -24, -16, -24, 16)
    add_wall("East retaining wall", 24, -16, 24, 16)
    for sign, name in [(-1, "North"), (1, "South")]:
        z = sign * 16
        add_wall(name + " wall west wing", -24, z, -6.55, z)
        add_wall(name + " wall east wing", 6.55, z, 24, z)
        add_gate_details(sign, name)

    # Repeating wall stiffeners create a readable industrial rhythm without
    # adding runtime lights, shadow maps or post-processing.
    for x in (-21.5, -17.5, -13.5, -9.5, 9.5, 13.5, 17.5, 21.5):
        add_box("West-east side wall pier", (x, 2.9, -15.35),
                (0.35, 5.8, 0.55), "DarkMetal", blocker=False)
        add_box("West-east side wall pier", (x, 2.9, 15.35),
                (0.35, 5.8, 0.55), "DarkMetal", blocker=False)
    for sign in (-1, 1):
        for x in (-3.8, -2.6, 2.6, 3.8):
            add_box("Gate threshold wear strip", (x, 0.025, sign * 14.5),
                    (0.55, 0.05, 1.7), "Rubber", blocker=False)

    # Matched compressor and valve banks occupy the side lanes. The 6.1 m
    # centre firing corridor remains open, while the outer paths provide
    # a longer route around each bank.
    for sign, side in [(-1, "West"), (1, "East")]:
        x = sign * 13
        add_box(side + " compressor foundation", (x, 0.28, 0),
                (4.2, 0.56, 5.4), "Concrete", blocker=True)
        add_box(side + " compressor casing", (x, 1.55, 0),
                (3.55, 2.55, 4.4), "Metal", blocker=True)
        add_box(side + " service cabinet", (x, 1.35, sign * 3.05),
                (2.5, 2.4, 0.65), "PaintedMetal", blocker=True)
        add_box(side + " lower service fascia", (x, 0.95, -sign * 2.28),
                (3.2, 0.42, 0.16), "DarkMetal", blocker=False)
        add_box(side + " warning panel", (x, 1.93, sign * 2.27),
                (1.3, 0.48, 0.08), "Warning", blocker=False)
        for offset in (-1.0, -0.35, 0.35, 1.0):
            add_box(side + " ventilation fin", (x + offset, 1.48, sign * 2.24),
                    (0.12, 1.25, 0.08), "DarkMetal", blocker=False)
        add_box(side + " pipe saddle", (x, 2.95, 0),
                (3.9, 0.18, 4.8), "DarkMetal", blocker=False)
        for offset in (-1.55, 1.55):
            add_box(side + " pipe upright", (x + offset, 3.5, 0),
                    (0.22, 1.0, 0.22), "Metal", blocker=False)

    # Two central shield cabinets define the edges of the straight firing lane.
    add_mirrored_box("Central shield cabinet",
        (-4.25, 1.32, 0), (2.4, 2.64, 3.8), "PaintedMetal", 0.0, True)
    add_mirrored_box("Shield cabinet concrete footing",
        (-4.25, 0.22, 0), (3.0, 0.44, 4.35), "Concrete", 0.0, True)
    add_mirrored_box("Shield cabinet upper rail",
        (-4.25, 2.78, 0), (2.55, 0.16, 4.05), "DarkMetal", 0.0, False)

    # Mirrored waist-high shields sit on alternating sides of the flanks.
    add_mirrored_box("West east low shield",
        (-7.3, 0.76, -5.6), (4.2, 1.52, 0.95), "Concrete", 0.12, True)
    add_mirrored_box("West east shield cap",
        (-7.3, 1.57, -5.6), (4.35, 0.12, 1.05), "PaintedMetal", 0.12, False)
    add_mirrored_box("Maintenance crate",
        (-19.0, 0.9, -7.5), (2.4, 1.8, 2.2), "Concrete", 0.0, True)
    add_mirrored_box("Crate steel band",
        (-19.0, 1.25, -7.5), (2.48, 0.16, 2.28), "DarkMetal", 0.0, False)
    add_mirrored_box("Low service bollard",
        (-18.6, 0.55, 5.5), (0.7, 1.1, 0.7), "Warning", 0.0, True)

    # Overhead cable bridges and extraction ducts add authored depth but stay
    # above player movement and do not create invisible low-height blockers.
    for z in (-10.5, 10.5):
        add_box("Overhead transverse cable bridge", (0, 5.45, z),
                (34, 0.28, 0.5), "DarkMetal", blocker=False)
        add_box("Bridge painted safety band", (0, 5.28, z),
                (32, 0.08, 0.16), "Warning", blocker=False)
        for x in (-15, -10, 10, 15):
            add_box("Bridge suspension hanger", (x, 4.92, z),
                    (0.18, 0.78, 0.18), "Metal", blocker=False)
    for sign in (-1, 1):
        add_box("Upper extraction duct", (sign * 19.4, 5.3, 0),
                (0.42, 0.42, 25.0), "Metal", blocker=False)
        for z in (-9, -3, 3, 9):
            add_box("Duct service hanger", (sign * 19.4, 4.95, z),
                    (0.52, 0.18, 0.2), "DarkMetal", blocker=False)

    # Safety markings, grated service pads and compact light housings improve
    # floor readability without changing the walkable/collision contract.
    for sign in (-1, 1):
        add_box("Spawn zone tactile strip", (0, 0.018, sign * 10.8),
                (8.6, 0.036, 0.22), "Rubber", blocker=False)
        for x in (-4.8, 4.8):
            add_box("Gate floor warning stripe", (x, 0.022, sign * 14.3),
                    (0.16, 0.044, 2.4), "Warning", blocker=False)
        for x in (-22.5, 22.5):
            add_box("Flank drainage grate", (x, 0.02, sign * 4.0),
                    (0.38, 0.04, 4.0), "DarkMetal", blocker=False)

    for x in (-5.8, 5.8):
        for z in (-2.8, 2.8):
            add_box("Central floor datum plate", (x, 0.022, z),
                    (0.22, 0.044, 0.22), "Signal", blocker=False)

    # Small authored electrical cabinets on the perimeter walls.
    for sign in (-1, 1):
        add_box("Perimeter switch cabinet", (sign * 22.75, 1.2, sign * 9.2),
                (0.48, 2.0, 2.0), "PaintedMetal", blocker=True)
        for y in (0.75, 1.15, 1.55):
            add_box("Cabinet indicator", (sign * 22.48, y, sign * 9.2),
                    (0.06, 0.12, 0.35), "Signal", blocker=False)



def remap_material_atlas_uvs():
    atlas_tiles = {
        "Concrete": (0, 1), "Floor": (1, 1), "Metal": (2, 1), "PaintedMetal": (3, 1),
        "Rubber": (0, 0), "Warning": (1, 0), "Signal": (2, 0), "DarkMetal": (3, 0),
    }
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.data.materials:
            continue
        material_name = obj.data.materials[0].name
        if material_name not in atlas_tiles:
            raise RuntimeError("Duel Yard mesh uses an unknown atlas material: " + material_name)
        tile_x, tile_y = atlas_tiles[material_name]
        uv_layer = obj.data.uv_layers.active or obj.data.uv_layers.new(name="UVMap")
        for polygon in obj.data.polygons:
            normal = polygon.normal
            axis = max(range(3), key=lambda value: abs(normal[value]))
            coords = []
            for loop_index in polygon.loop_indices:
                vertex = obj.data.vertices[obj.data.loops[loop_index].vertex_index].co
                if axis == 2:
                    coords.append((vertex.x, vertex.y))
                elif axis == 1:
                    coords.append((vertex.x, vertex.z))
                else:
                    coords.append((vertex.y, vertex.z))
            min_u = min(point[0] for point in coords)
            max_u = max(point[0] for point in coords)
            min_v = min(point[1] for point in coords)
            max_v = max(point[1] for point in coords)
            span_u = max(max_u - min_u, 1e-5)
            span_v = max(max_v - min_v, 1e-5)
            for loop_index, (u, v) in zip(polygon.loop_indices, coords):
                local_u = 0.012 + 0.976 * ((u - min_u) / span_u)
                local_v = 0.020 + 0.960 * ((v - min_v) / span_v)
                uv_layer.data[loop_index].uv = (
                    tile_x * 0.25 + local_u * 0.25,
                    tile_y * 0.50 + local_v * 0.50
                )

def export_collision():
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    triangles = []
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.get("zero_hour_walkable"):
            continue
        obj.data.update()
        top_index = obj.get("zero_hour_walkable_face_index")
        for polygon in obj.data.polygons:
            if polygon.index != top_index:
                continue
            indices = list(polygon.vertices)
            for index in range(1, len(indices) - 1):
                points = [obj.data.vertices[indices[k]].co for k in (0, index, index + 1)]
                triangles.append([
                    [round(float(p.x), 5), round(float(p.z), 5), round(float(-p.y), 5)]
                    for p in points
                ])
    if len(triangles) < 2:
        raise RuntimeError("Duel Yard must export its explicitly tagged ground surface.")
    output = {
        "schemaVersion": 1, "mapId": "duel-yard",
        "coordinateSystem": "Y-up; metres; x east, z south",
        "source": "Explicit ground-surface tag on the original Duel Yard Blender floor",
        "triangleCount": len(triangles), "triangles": triangles
    }
    (RUNTIME_DIR / "duel_yard_collision.json").write_text(
        json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    boxes = list(BUILDER.BLOCKER_PROXIES)
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.get("zero_hour_blocker_box"):
            continue
        boxes.append({
            "name": obj.name,
            "center": [round(float(value), 5) for value in obj["zero_hour_blocker_center"]],
            "halfExtents": [round(float(value), 5) for value in obj["zero_hour_blocker_half_extents"]],
            "yaw": round(float(obj["zero_hour_blocker_yaw"]), 7)
        })
    if len(boxes) < 20:
        raise RuntimeError("Duel Yard blocker export is unexpectedly sparse.")
    blocker_output = {
        "schemaVersion": 1, "mapId": "duel-yard",
        "coordinateSystem": "Y-up; metres; x east, z south",
        "source": "Explicit structural, machinery and cover OBBs from the original Duel Yard Blender scene",
        "boxCount": len(boxes), "boxes": boxes
    }
    (RUNTIME_DIR / "duel_yard_blockers.json").write_text(
        json.dumps(blocker_output, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    print("ZERO_HOUR_DUEL_YARD_COLLISION " + json.dumps({
        "triangles": len(triangles), "blockers": len(boxes)
    }, sort_keys=True))


def export_scene(layout, batches):
    SOURCE_DIR.mkdir(parents=True, exist_ok=True)
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    backup = BLEND_PATH.with_suffix(".blend1")
    if backup.exists():
        backup.unlink()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in batches:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = batches[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLTF_PATH), export_format="GLTF_SEPARATE",
        export_apply=True, export_texcoords=True, export_normals=True,
        export_materials="EXPORT", export_image_format="AUTO",
        export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_draco_mesh_compression_enable=False
    )
    gltf = json.loads(GLTF_PATH.read_text(encoding="utf-8"))
    accessors = gltf.get("accessors", [])
    triangles = 0
    primitive_count = 0
    missing_uv = []
    for mesh in gltf.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            if primitive.get("mode", 4) != 4:
                continue
            accessor = accessors[primitive["indices"]] if "indices" in primitive else accessors[primitive["attributes"]["POSITION"]]
            triangles += accessor["count"] // 3
            primitive_count += 1
            if "TEXCOORD_0" not in primitive.get("attributes", {}):
                missing_uv.append(mesh.get("name", "unnamed"))
    if missing_uv:
        raise RuntimeError("Duel Yard glTF meshes are missing TEXCOORD_0: " + ", ".join(missing_uv))
    if not 1000 <= triangles <= 12000 or not 6 <= primitive_count <= 8:
        raise RuntimeError("Duel Yard draw/triangle budget failed: " +
                           str(triangles) + " triangles / " + str(primitive_count) + " batches.")
    if gltf.get("images"):
        raise RuntimeError("Duel Yard geometry must use the shared project atlas, not external glTF images.")

    manifest = {
        "schemaVersion": 1,
        "milestone": "M1.13",
        "mapId": "duel-yard",
        "name": "Duel Yard — compact private 1v1 arena prototype",
        "assetOrigin": "Original project-authored Blender geometry",
        "runtimeRenderer": "Babylon.js 9.38.1 / WebGL 1",
        "playable": False,
        "collisionData": "duel_yard_collision.json",
        "collisionDataSchemaVersion": 1,
        "collisionDataIsWalkableSurfaceOnly": True,
        "blockerData": "duel_yard_blockers.json",
        "blockerDataSchemaVersion": 1,
        "blockerDataShape": "oriented-boxes",
        "layoutFile": "maps/duel-yard/layout.json",
        "dimensions": layout["dimensions"],
        "lanes": len(layout["lanes"]),
        "spawnCount": len(layout["spawnPoints"]),
        "previewOnlyReason": "This is the first authored duel environment and collision pass. Spawn clearance, three fixed ground-level routes, blocker coverage and central spawn-to-spawn shot occlusion are CI-checked; live physical-device play, final sightline balance, full obstacle/shot-occlusion audit and final audiovisual presentation remain open.",
        "assets": [{
            "name": "Duel Yard industrial duel arena",
            "gltfFile": GLTF_PATH.name,
            "blendSource": BLEND_PATH.name,
            "meshCount": len(gltf.get("meshes", [])),
            "primitiveDrawCalls": primitive_count,
            "triangleCount": triangles,
            "materialNames": list(BUILDER.MATERIAL_SPECS),
            "referencedImages": 0,
            "license": "Original project-authored geometry; no third-party models or image assets"
        }]
    }
    (RUNTIME_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (SOURCE_DIR / "ASSET_CREDITS.md").write_text(
        "# Duel Yard — original Blender arena\n\n"
        "Project-authored Blender scene generated from maps/duel-yard/layout.json.\n"
        "Editable source: source-assets/m1.13/duel_yard.blend.\n"
        "Runtime scene: public/assets/duel-yard/duel_yard.gltf and its binary buffer.\n"
        "Walkable and blocker data are exported from explicit Blender tags; no collision is inferred from render meshes.\n"
        "No third-party models, images, textures or runtime CDN assets are used. Surface shading reuses the existing M0.9 project atlas.\n",
        encoding="utf-8"
    )
    print("ZERO_HOUR_DUEL_YARD_BUILD " + json.dumps({
        "blend": str(BLEND_PATH), "gltf": str(GLTF_PATH),
        "triangles": triangles, "batches": primitive_count,
        "spawns": len(layout["spawnPoints"]), "blockers": len(BUILDER.BLOCKER_PROXIES) +
        sum(1 for obj in bpy.data.objects if obj.type == "MESH" and obj.get("zero_hour_blocker_box")),
        "playable": False
    }, sort_keys=True))


def main():
    layout = json.loads(LAYOUT_PATH.read_text(encoding="utf-8"))
    if layout.get("id") != "duel-yard" or len(layout.get("spawnPoints", [])) != 2:
        raise RuntimeError("Duel Yard layout must declare its map id and exactly two spawn points.")
    if [spawn.get("team") for spawn in layout["spawnPoints"]] != ["attackers", "defenders"]:
        raise RuntimeError("Duel Yard spawn order must be attackers then defenders.")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    BUILDER.MATERIALS = {}
    BUILDER.OBJECTS = []
    BUILDER.BLOCKER_PROXIES = []
    BUILDER.create_materials()
    build_arena(layout)
    remap_material_atlas_uvs()
    export_collision()
    batches = BUILDER.join_material_batches()
    export_scene(layout, batches)


if __name__ == "__main__":
    main()
