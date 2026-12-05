#!/usr/bin/env python3
"""Original, low-cost ZERO HOUR M0.8 industrial architecture authored in Blender."""
from __future__ import annotations
import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "source-assets" / "m08"
RUNTIME = ROOT / "public" / "assets" / "m08"
BLEND_PATH = SOURCE / "industrial_training_bay.blend"
GLTF_PATH = RUNTIME / "industrial_training_bay.gltf"

MATERIALS = {
    "Concrete": ((0.39, 0.42, 0.40, 1), 0.0, 0.94),
    "Floor": ((0.28, 0.32, 0.30, 1), 0.05, 0.88),
    "Metal": ((0.57, 0.63, 0.60, 1), 0.42, 0.62),
    "PaintedMetal": ((0.24, 0.31, 0.29, 1), 0.18, 0.76),
    "Rubber": ((0.07, 0.085, 0.08, 1), 0.0, 0.98),
    "Warning": ((0.91, 0.51, 0.14, 1), 0.06, 0.72),
    "Signal": ((0.18, 0.55, 0.42, 1), 0.08, 0.62),
    "DarkMetal": ((0.10, 0.135, 0.125, 1), 0.30, 0.82),
}
MAT = {}
BMS = {}

def setup():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)
    for name, (color, metallic, roughness) in MATERIALS.items():
        material = bpy.data.materials.new(name)
        material.diffuse_color = color
        material.use_nodes = True
        bsdf = material.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = color
            bsdf.inputs["Metallic"].default_value = metallic
            bsdf.inputs["Roughness"].default_value = roughness
        MAT[name] = material
        BMS[name] = bmesh.new()

def _faces_for_vertices(bm, vertices):
    """Return only faces created from this operator's vertices.

    Blender's BMesh create operators do not consistently expose a "faces"
    result key across supported Blender releases. The BMesh itself is the
    authoritative topology source.
    """
    vertex_set = set(vertices)
    return [face for face in bm.faces if all(vertex in vertex_set for vertex in face.verts)]


def _edges_for_vertices(bm, vertices):
    """Return only edges whose endpoints belong to the newly-created geometry."""
    vertex_set = set(vertices)
    return [edge for edge in bm.edges if all(vertex in vertex_set for vertex in edge.verts)]


def _append_box(material, location, dimensions, bevel, yaw):
    bm = BMS[material]
    created = bmesh.ops.create_cube(bm, size=1.0)
    verts = created.get("verts", [])
    faces = _faces_for_vertices(bm, verts)
    edges = _edges_for_vertices(bm, verts)
    if len(verts) != 8 or len(faces) != 6 or len(edges) != 12:
        raise RuntimeError(
            "BMesh cube topology is invalid: "
            f"{len(verts)} vertices, {len(edges)} edges, {len(faces)} faces"
        )
    cx, cy, cz = location
    dx, dy, dz = dimensions
    c, s = math.cos(yaw), math.sin(yaw)
    for vert in verts:
        x, y, z = vert.co.x * dx, vert.co.y * dy, vert.co.z * dz
        game_x = cx + x * c + z * s
        game_y = cy + y
        game_z = cz - x * s + z * c
        # Game coordinates are Y-up. Blender is Z-up; map game (x,y,z)
        # to Blender (x,-z,y), so glTF's Z-up -> Y-up conversion restores
        # the exact original game-space coordinates.
        vert.co = (game_x, -game_z, game_y)
    for face in faces:
        face.material_index = 0
    if bevel > 0.002:
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, profile=0.5, clamp_overlap=True)
def box(name, loc, dims, mat="Concrete", bevel=0.018, yaw=0.0):
    _append_box(mat, loc, dims, min(bevel, min(dims) * 0.12), yaw)

def cylinder(name, loc, radius, depth, mat="DarkMetal", rotation=(0.0, 0.0, 0.0), segments=8):
    bm = BMS[mat]
    result = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=depth
    )
    rot = Euler(rotation, "XYZ").to_matrix()
    for vert in result.get("verts", []):
        game_point = rot @ vert.co + Vector(loc)
        # Keep cylinder rotations expressed in game space, then convert their
        # completed vertices into Blender's native Z-up coordinate system.
        vert.co = (game_point.x, -game_point.z, game_point.y)
    faces = _faces_for_vertices(bm, result.get("verts", []))
    if not faces:
        raise RuntimeError("BMesh cylinder creation produced no recoverable faces.")
    for face in faces:
        face.material_index = 0

def local_point(cx, cz, x, z, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return cx + x * c + z * s, cz - x * s + z * c

def local_box(label, cx, cz, yaw, local, dims, mat, bevel=0.02):
    x, y, z = local
    wx, wz = local_point(cx, cz, x, z, yaw)
    box(label, (wx, y, wz), dims, mat, bevel, yaw)

def floor():
    box("Foundation slab", (0, -0.18, 0), (26.45, 0.26, 26.45), "Concrete", 0.04)
    for ix in range(13):
        for iz in range(13):
            x, z = -12 + ix * 2, -12 + iz * 2
            box("Modular floor cassette", (x, -0.025, z), (1.925, 0.055, 1.925), "Floor", 0.012)
    for i in range(14):
        p = -13 + i * 2
        box("Floor expansion joint", (p, -0.031, 0), (0.032, 0.024, 25.95), "DarkMetal", 0.003)
        box("Floor expansion joint", (0, -0.031, p), (25.95, 0.024, 0.032), "DarkMetal", 0.003)
    for side in (-1, 1):
        box("Perimeter amber safety line", (side * 11.9, 0.013, 0), (0.075, 0.025, 24.3), "Warning", 0.004)
        box("Perimeter line inset", (side * 11.78, 0.012, 0), (0.035, 0.025, 24.3), "DarkMetal", 0.003)
    for x in (-10, -6, -2, 2, 6, 10):
        for z in (-10, -6, -2, 2, 6, 10):
            for dx in (-0.82, 0.82):
                for dz in (-0.82, 0.82):
                    cylinder("Recessed floor cassette lock", (x + dx, 0.008, z + dz),
                             0.028, 0.016, "DarkMetal", (math.pi / 2, 0, 0), 8)

def walls_columns():
    for side in (-1, 1):
        x = side * 12.84
        for i, z in enumerate((-10.5, -7, -3.5, 0, 3.5, 10.5)):
            if side == 1 and i == 5:
                continue
            box("Side modular concrete wall bay", (x, 2.20, z), (0.34, 4.40, 3.36), "Concrete", 0.035)
            box("Side inset cladding panel", (side * 12.635, 2.20, z), (0.075, 2.86, 2.74), "PaintedMetal", 0.025)
            for off in (-1.49, 1.49):
                box("Wall vertical panel joint", (side * 12.575, 2.20, z + off), (0.065, 3.05, 0.075), "Metal", 0.01)
            box("Wall lower service rail", (side * 12.56, 0.57, z), (0.085, 0.12, 3.23), "DarkMetal", 0.01)
            box("Wall upper reveal", (side * 12.56, 3.82, z), (0.085, 0.075, 3.23), "Metal", 0.008)
        box("Side wall kick plate", (side * 12.57, 0.20, 0), (0.12, 0.28, 25.8), "DarkMetal", 0.015)
        box("Side wall upper channel", (side * 12.56, 4.15, 0), (0.18, 0.18, 25.8), "Metal", 0.02)

    for side in (-1, 1):
        x = side * 8
        box("Rear modular concrete wall bay", (x, 2.2, -12.84), (9.45, 4.4, 0.34), "Concrete", 0.035)
        box("Rear inset industrial panel", (x, 2.15, -12.625), (7.85, 2.75, 0.075), "PaintedMetal", 0.02)
        for offset in (-4.05, 4.05):
            box("Rear wall vertical joint trim", (x + offset, 2.2, -12.56), (0.07, 3.1, 0.08), "Metal", 0.01)
    box("Rear shutter transom", (0, 4.0, -12.82), (6.35, 0.8, 0.36), "Concrete", 0.03)
    box("Rear shutter upper inset", (0, 4.08, -12.60), (5.2, 0.38, 0.08), "PaintedMetal", 0.015)

    for side in (-1, 1):
        box("Front entry wall module", (side * 7.8, 2.2, 12.84), (10, 4.4, 0.34), "Concrete", 0.035)
        box("Front inset panel", (side * 7.8, 2.2, 12.625), (8.2, 2.8, 0.075), "PaintedMetal", 0.02)

    for side in (-1, 1):
        for z in (-10.5, -7, -3.5, 0, 3.5, 7, 10.5):
            if side == 1 and z == 10.5:
                continue
            x = side * 12.48
            box("Structural steel column", (x, 2.2, z), (0.42, 4.46, 0.42), "DarkMetal", 0.04)
            box("Column foot shoe", (x, 0.18, z), (0.58, 0.30, 0.58), "Metal", 0.02)
            box("Column head plate", (x, 4.36, z), (0.62, 0.16, 0.62), "Metal", 0.02)
            box("Column painted inner web", (side * 12.245, 2.2, z), (0.055, 3.35, 0.18), "PaintedMetal", 0.006)
    for x in (-11, -5.5, 5.5, 11):
        box("Rear shutter portal column", (x, 2.2, -12.45), (0.42, 4.46, 0.5), "DarkMetal", 0.04)
        box("Rear portal base plate", (x, 0.18, -12.45), (0.6, 0.3, 0.66), "Metal", 0.02)

def ceiling_services():
    for ix, x in enumerate((-10, -5, 0, 5, 10)):
        for iz, z in enumerate((-10, -5, 0, 5, 10)):
            box("Ceiling structural cassette", (x, 4.36, z), (4.76, 0.14, 4.76), "Concrete", 0.02)
            box("Ceiling acoustic inset panel", (x, 4.265, z), (4.22, 0.045, 4.22), "PaintedMetal", 0.006)
    for z in (-12, -8, -4, 0, 4, 8, 12):
        box("Ceiling transverse I beam", (0, 4.12, z), (25.6, 0.30, 0.30), "DarkMetal", 0.02)
    for x in (-10, 0, 10):
        box("Ceiling longitudinal I beam", (x, 4.10, 0), (0.30, 0.30, 25.6), "DarkMetal", 0.02)
    for x in (-7, 0, 7):
        for z in (-8, 0, 8):
            box("Linear luminaire housing", (x, 4.015, z), (1.95, 0.13, 0.56), "DarkMetal", 0.025)
            box("Linear luminaire diffuser", (x, 3.938, z), (1.68, 0.035, 0.37), "Signal", 0.01)
            for side in (-1, 1):
                box("Luminaire service end cap", (x + side * 0.84, 3.94, z), (0.10, 0.04, 0.40), "Warning", 0.006)
    box("HVAC rectangular main trunk", (-2.2, 3.72, 0), (0.82, 0.60, 18.8), "Metal", 0.035)
    box("HVAC service seam", (-2.2, 4.035, 0), (0.72, 0.035, 18.2), "DarkMetal", 0.005)
    for z in (-7, 0, 7):
        box("HVAC lateral branch", (2.5, 3.72, z), (9.6, 0.50, 0.58), "Metal", 0.03)
        box("HVAC branch seam", (2.5, 3.985, z), (9.3, 0.028, 0.50), "DarkMetal", 0.004)
        for x in (-1, 4, 7):
            box("HVAC hanger bracket", (x, 3.98, z), (0.055, 0.36, 0.055), "DarkMetal", 0.004)
    for z in (-8, -4, 0, 4, 8):
        box("HVAC trunk joint collar", (-2.2, 3.72, z), (0.9, 0.68, 0.09), "DarkMetal", 0.008)
    for x in (-9, 9):
        box("Overhead cable bus", (x, 3.88, 0), (0.16, 0.16, 22.8), "DarkMetal", 0.012)
        for z in (-9, -3, 3, 9):
            box("Cable bus support saddle", (x, 4.0, z), (0.32, 0.08, 0.32), "Metal", 0.008)

def doors():
    door_z = -12.43
    for x in (-2.34, 2.34):
        box("Roller shutter side jamb", (x, 1.83, door_z), (0.22, 3.66, 0.34), "DarkMetal", 0.02)
        box("Roller shutter guide channel", (x + (0.15 if x < 0 else -0.15), 1.78, -12.22), (0.07, 3.30, 0.10), "Metal", 0.008)
        for y in (0.35, 0.70, 1.05, 1.40, 1.75, 2.10, 2.45, 2.80, 3.15):
            box("Shutter amber safety marker", (x, y, -12.205), (0.12, 0.12, 0.045), "Warning", 0.003)
    for index in range(12):
        y = 0.28 + index * 0.275
        box("Roller shutter slat", (0, y, door_z + 0.10), (4.42, 0.235, 0.12),
            "PaintedMetal" if index % 2 else "Metal", 0.012)
        box("Roller shutter slat highlight", (0, y + 0.105, door_z + 0.025), (4.16, 0.025, 0.025), "DarkMetal", 0.003)
    box("Shutter reinforced lower rail", (0, 0.12, door_z + 0.03), (4.58, 0.18, 0.23), "DarkMetal", 0.015)
    cylinder("Roller shutter drive barrel", (0, 3.52, -12.55), 0.13, 4.72, "Metal", (0, math.pi / 2, 0), 12)
    box("Shutter lintel fascia", (0, 3.78, -12.42), (5.10, 0.24, 0.38), "PaintedMetal", 0.025)
    box("Shutter caution lintel", (0, 3.65, -12.19), (4.56, 0.07, 0.035), "Warning", 0.003)
    box("Door threshold plate", (0, 0.035, -12.20), (4.58, 0.07, 0.46), "Metal", 0.008)

    side_x = 12.61
    for z in (8.72, 11.88):
        box("Personnel door side frame", (side_x, 1.55, z), (0.34, 3.10, 0.18), "DarkMetal", 0.02)
    box("Personnel door header", (side_x, 3.10, 10.30), (0.34, 0.20, 3.34), "Metal", 0.02)
    box("Personnel door leaf", (12.76, 1.48, 10.30), (0.10, 2.82, 2.90), "PaintedMetal", 0.03)
    box("Personnel door inset panel", (12.695, 1.50, 10.30), (0.045, 2.12, 1.92), "Metal", 0.02)
    box("Personnel door push bar", (12.64, 1.22, 10.72), (0.10, 0.07, 0.62), "DarkMetal", 0.006)
    box("Personnel door warning plate", (12.64, 2.55, 10.30), (0.08, 0.30, 0.68), "Warning", 0.008)

def cover_modules():
    covers = [
        (-4.2, -3.1, 3.4, 1.6, 1.20, "A"),
        (3.9, -4.7, 3.2, 1.6, 1.12, "B"),
        (-7.4, 3.0, 1.7, 3.4, 1.32, "C"),
        (7.4, 2.0, 1.7, 3.6, 1.32, "D"),
        (0.0, -1.0, 2.2, 1.25, 1.15, "E"),
        (-9.8, -6.0, 2.4, 2.4, 1.36, "F"),
        (9.8, -6.0, 2.4, 2.4, 1.36, "G"),
        (-7.9, -1.7, 2.6, 1.95, 1.08, "H"),
        (7.9, -1.7, 2.6, 1.95, 1.08, "J"),
        (-3.5, 0.0, 1.95, 1.55, 1.02, "K"),
        (3.5, 0.0, 1.4, 1.35, 0.98, "L"),
    ]
    for cx, cz, raw_w, raw_d, h, label in covers:
        yaw = math.pi / 2 if raw_w < raw_d else 0
        width, depth = max(raw_w, raw_d) - 0.12, min(raw_w, raw_d) - 0.12
        name = "Armoured cover module " + label
        local_box(name + " steel shoe", cx, cz, yaw, (0, 0.11, 0), (width + 0.20, 0.20, depth + 0.20), "DarkMetal", 0.025)
        local_box(name + " armoured core", cx, cz, yaw, (0, h * 0.51, 0), (width, h - 0.18, depth), "PaintedMetal", 0.045)
        local_box(name + " top cap", cx, cz, yaw, (0, h - 0.015, 0), (width + 0.12, 0.12, depth + 0.12), "Metal", 0.025)
        local_box(name + " inset front plate", cx, cz, yaw, (0, h * 0.55, depth * 0.505), (width * 0.78, h * 0.52, 0.045), "Metal", 0.018)
        local_box(name + " inset rear plate", cx, cz, yaw, (0, h * 0.55, -depth * 0.505), (width * 0.78, h * 0.52, 0.045), "Metal", 0.018)
        for side in (-1, 1):
            for face in (-1, 1):
                local_box(name + " vertical face rib", cx, cz, yaw,
                          (side * width * 0.29, h * 0.54, face * depth * 0.535),
                          (0.065, h * 0.62, 0.065), "DarkMetal", 0.008)
            local_box(name + " amber corner plate", cx, cz, yaw,
                      (side * width * 0.43, h * 0.55, depth * 0.53),
                      (0.14, h * 0.48, 0.055), "Warning", 0.006)
            local_box(name + " lower brace", cx, cz, yaw,
                      (side * width * 0.34, 0.28, 0),
                      (0.11, 0.28, depth + 0.08), "Metal", 0.006)
        local_box(name + " center ID strip", cx, cz, yaw,
                  (0, h * 0.31, depth * 0.535), (width * 0.40, 0.065, 0.055), "Signal", 0.005)
        for side in (-1, 1):
            for level in (0.30, h - 0.25):
                wx, wz = local_point(cx, cz, side * width * 0.39, depth * 0.55, yaw)
                cylinder(name + " captive screw", (wx, level, wz), 0.028, 0.035,
                         "DarkMetal", (0, 0, 0), 8)

def build_objects():
    floor()
    walls_columns()
    ceiling_services()
    doors()
    cover_modules()

def export_batches():
    objects = []
    total_triangles = 0
    total_primitives = 0
    material_names = []
    for name, bm in BMS.items():
        if not bm.faces:
            bm.free()
            continue
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        mesh = bpy.data.meshes.new("M08_" + name + "_mesh")
        bm.normal_update()
        uv = bm.loops.layers.uv.verify()
        for face in bm.faces:
            n = face.normal
            axis = max(range(3), key=lambda i: abs(n[i]))
            for loop in face.loops:
                v = loop.vert.co
                if axis == 2:
                    loop[uv].uv = (v.x * 0.5, v.y * 0.5)
                elif axis == 1:
                    loop[uv].uv = (v.x * 0.5, v.z * 0.5)
                else:
                    loop[uv].uv = (v.y * 0.5, v.z * 0.5)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new("M08_" + name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.materials.append(MAT[name])
        objects.append(obj)
        material_names.append(name)
        total_triangles += sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)
        total_primitives += 1

    if len(objects) < 6 or len(objects) > 8:
        raise RuntimeError("M0.8 must produce six to eight material-batched meshes.")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    SOURCE.mkdir(parents=True, exist_ok=True)
    RUNTIME.mkdir(parents=True, exist_ok=True)
    # Keep the generated source folder clean: Blender's default versioned
    # saves create an unnecessary .blend1 copy on every CI rebuild.
    backup_path = BLEND_PATH.with_suffix(".blend1")
    if backup_path.exists():
        backup_path.unlink()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    if backup_path.exists():
        backup_path.unlink()
    bpy.ops.export_scene.gltf(
        filepath=str(GLTF_PATH),
        export_format="GLTF_SEPARATE",
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_draco_mesh_compression_enable=False,
    )

    doc = json.loads(GLTF_PATH.read_text(encoding="utf-8"))
    accessors = doc.get("accessors", [])
    triangles = 0
    submissions = 0
    for mi, mesh in enumerate(doc.get("meshes", [])):
        for primitive in mesh.get("primitives", []):
            accessor = accessors[primitive["indices"]] if "indices" in primitive else accessors[primitive["attributes"]["POSITION"]]
            triangles += accessor["count"] // 3
            submissions += 1
    if triangles < 1000 or triangles > 40000 or submissions > 8:
        raise RuntimeError(f"M0.8 budget exceeded: {triangles} triangles / {submissions} primitives.")
    if doc.get("images"):
        raise RuntimeError("M0.8 runtime export must use the shared eight SVG maps, not embedded images.")

    module_groups = [
        "13x13 modular floor cassettes, expansion joints and recessed fixings",
        "concrete wall bays with inset cladding, service rails and panel joints",
        "structural steel columns, foot shoes, cap plates and rear portal supports",
        "framed ceiling panels, acoustic insets, I-beams and linear luminaires",
        "rear roller shutter, guides, barrel, threshold and side personnel door",
        "rectangular HVAC trunk, three branches, collars, hangers and cable buses",
        "11 collision-aligned armoured cover modules with ribs, plates and warning strips",
    ]
    manifest = {
        "schemaVersion": 1,
        "milestone": "M0.8",
        "assetOrigin": "Original project-authored Blender geometry",
        "runtimeRenderer": "Babylon.js 9.38.1 / WebGL 1",
        "assets": [{
            "name": "Industrial Training Bay",
            "gltfFile": "industrial_training_bay.gltf",
            "blendSource": "industrial_training_bay.blend",
            "moduleGroups": module_groups,
            "moduleCount": len(module_groups),
            "meshCount": len(doc.get("meshes", [])),
            "primitiveDrawCalls": submissions,
            "triangleCount": triangles,
            "materialNames": material_names,
            "referencedImages": 0,
            "license": "Original project-authored geometry; no third-party models or image assets",
        }],
    }
    (RUNTIME / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    credits = [
        "# ZERO HOUR M0.8 — Original Blender environment",
        "",
        "M0.8 is original project-authored geometry, generated by scripts/build-m08-environment-blender.py.",
        "Editable Blender project: source-assets/m08/industrial_training_bay.blend.",
        "WebGL 1 runtime export: public/assets/m08/industrial_training_bay.gltf and its .bin buffer.",
        "No third-party models, texture images, AI-generated imagery, or external runtime assets are used.",
        "The eight existing project surface-map SVGs are shared by the renderer.",
        "",
        "## Runtime profile",
        f"- Material batches / meshes: {len(doc.get('meshes', []))}",
        f"- Primitive submissions: {submissions}",
        f"- Triangles: {triangles}",
        f"- External image files in glTF: 0",
        f"- Authored module groups: {len(module_groups)}",
        "",
    ]
    (SOURCE / "ASSET_CREDITS.md").write_text("\n".join(credits), encoding="utf-8")
    print("ZERO_HOUR_M08_BUILD " + json.dumps({
        "blend": str(BLEND_PATH), "gltf": str(GLTF_PATH),
        "meshCount": len(doc.get("meshes", [])), "primitiveDrawCalls": submissions,
        "triangles": triangles, "materialNames": material_names,
        "moduleCount": len(module_groups)
    }, sort_keys=True))

def main():
    setup()
    build_objects()
    export_batches()
    for bm in BMS.values():
        if bm.is_valid:
            bm.free()

if __name__ == "__main__":
    main()
