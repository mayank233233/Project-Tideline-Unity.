#!/usr/bin/env python3
"""Original, low-cost ZERO HOUR M0.8 industrial service hall authored in Blender."""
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
BLEND_PATH = SOURCE / "industrial_service_hall.blend"
GLTF_PATH = RUNTIME / "industrial_service_hall.gltf"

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

def _append_box(material, location, dimensions, bevel, yaw):
    bm = BMS[material]
    # Explicit cuboid construction avoids Blender-version-dependent operator returns.
    points = [
        (-0.5, -0.5, -0.5), (0.5, -0.5, -0.5),
        (0.5, -0.5, 0.5), (-0.5, -0.5, 0.5),
        (-0.5, 0.5, -0.5), (0.5, 0.5, -0.5),
        (0.5, 0.5, 0.5), (-0.5, 0.5, 0.5),
    ]
    verts = [bm.verts.new(point) for point in points]
    faces = [
        bm.faces.new([verts[i] for i in face])
        for face in (
            (0, 1, 2, 3), (4, 7, 6, 5),
            (0, 4, 5, 1), (3, 2, 6, 7),
            (0, 3, 7, 4), (1, 5, 6, 2),
        )
    ]
    cx, cy, cz = location
    dx, dy, dz = dimensions
    c, s = math.cos(yaw), math.sin(yaw)
    for vert in verts:
        x, y, z = vert.co.x * dx, vert.co.y * dy, vert.co.z * dz
        vert.co = (cx + x * c + z * s, cy + y, cz - x * s + z * c)
    for face in faces:
        face.material_index = 0
    edges = list({edge for face in faces for edge in face.edges})
    if bevel > 0.002:
        bmesh.ops.bevel(
            bm, geom=edges, offset=bevel, segments=1,
            profile=0.5, clamp_overlap=True
        )

def box(name, loc, dims, mat="Concrete", bevel=0.018, yaw=0.0):
    _append_box(mat, loc, dims, min(bevel, min(dims) * 0.12), yaw)

def cylinder(name, loc, radius, depth, mat="DarkMetal", rotation=(0.0, 0.0, 0.0), segments=8):
    bm = BMS[mat]
    rotation_matrix = Euler(rotation, "XYZ").to_matrix()
    lower, upper = [], []
    for index in range(segments):
        angle = (index / segments) * math.tau
        x, z = math.cos(angle) * radius, math.sin(angle) * radius
        lower.append(bm.verts.new((x, -depth * 0.5, z)))
        upper.append(bm.verts.new((x, depth * 0.5, z)))
    for index in range(segments):
        nxt = (index + 1) % segments
        face = bm.faces.new([lower[index], lower[nxt], upper[nxt], upper[index]])
        face.material_index = 0
    bm.faces.new(list(reversed(lower))).material_index = 0
    bm.faces.new(upper).material_index = 0
    offset = Vector(loc)
    for vert in lower + upper:
        vert.co = rotation_matrix @ vert.co + offset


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

    # A shallow grated service drain breaks up the large foreground floor plane.
    box("Recessed floor drain surround", (0, -0.004, 5.2), (4.4, 0.014, 0.32), "DarkMetal", 0.003)
    for index in range(22):
        x = -2.0 + index * 0.18
        box("Floor drain grate crossbar", (x, 0.004, 5.2), (0.032, 0.012, 0.27), "Metal", 0.002)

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
            # Four flush fasteners make each cladding bay read as bolted sheet metal.
            for y in (1.02, 3.35):
                for off in (-1.23, 1.23):
                    cylinder("Wall cladding flush fastener", (side * 12.606, y, z + off),
                             0.026, 0.020, "Metal", (0, 0, math.pi / 2), 8)
        box("Side wall kick plate", (side * 12.57, 0.20, 0), (0.12, 0.28, 25.8), "DarkMetal", 0.015)
        box("Side wall upper channel", (side * 12.56, 4.15, 0), (0.18, 0.18, 25.8), "Metal", 0.02)

    for side in (-1, 1):
        x = side * 8
        box("Rear modular concrete wall bay", (x, 2.2, -12.84), (9.45, 4.4, 0.34), "Concrete", 0.035)
        box("Rear inset industrial panel", (x, 2.15, -12.625), (7.85, 2.75, 0.075), "PaintedMetal", 0.02)
        for offset in (-4.05, 4.05):
            box("Rear wall vertical joint trim", (x + offset, 2.2, -12.56), (0.07, 3.1, 0.08), "Metal", 0.01)
        for bolt_x in (x - 3.7, x + 3.7):
            for bolt_y in (1.0, 3.38):
                cylinder("Rear cladding panel fastener", (bolt_x, bolt_y, -12.576),
                         0.026, 0.020, "Metal", (math.pi / 2, 0, 0), 8)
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
            for side in (-1, 1):
                box("Luminaire diffuser retaining rail", (x + side * 0.84, 3.934, z),
                    (0.045, 0.052, 0.42), "Metal", 0.006)
    box("HVAC rectangular main trunk", (-2.2, 3.72, 0), (0.82, 0.60, 18.8), "Metal", 0.035)
    box("HVAC service seam", (-2.2, 4.035, 0), (0.72, 0.035, 18.2), "DarkMetal", 0.005)
    # Repeated side louvers add readable ventilation depth at very low geometry cost.
    for side in (-1, 1):
        for z in range(-8, 9, 2):
            box("HVAC side louver recess", (-2.2 + side * 0.414, 3.72, z),
                (0.018, 0.25, 0.58), "DarkMetal", 0.003)
            box("HVAC side louver fin", (-2.2 + side * 0.430, 3.72, z),
                (0.018, 0.17, 0.50), "Metal", 0.004)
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

def wall_service_panels():
    # Flush-mounted electrical cabinets and cable raceways are static set dressing,
    # not freestanding gameplay obstacles.
    for side in (-1, 1):
        wall_x = side * 12.38
        for z in (-7.4, 0.0, 7.4):
            box("Wall-mounted electrical service cabinet",
                (wall_x, 1.62, z), (0.28, 1.10, 1.48), "PaintedMetal", 0.028)
            face_x = wall_x - side * 0.165
            box("Service cabinet inset bezel",
                (face_x, 1.62, z), (0.045, 0.86, 1.20), "Metal", 0.014)
            box("Service cabinet status display",
                (face_x - side * 0.028, 1.91, z + 0.22),
                (0.018, 0.28, 0.38), "Signal", 0.004)
            for level in (-0.29, -0.04, 0.21):
                box("Service cabinet ventilation slot",
                    (face_x - side * 0.029, 1.36, z + level),
                    (0.018, 0.035, 0.48), "DarkMetal", 0.003)
            for button_index in range(3):
                box("Service cabinet indicator",
                    (face_x - side * 0.030, 2.20, z - 0.34 + button_index * 0.13),
                    (0.018, 0.055, 0.055),
                    "Warning" if button_index == 0 else "Signal", 0.003)
        box("Perimeter wall cable raceway",
            (side * 12.39, 2.82, 0), (0.11, 0.12, 21.8), "DarkMetal", 0.012)
        for z in (-9.0, -3.0, 3.0, 9.0):
            box("Cable raceway junction cover",
                (side * 12.30, 2.82, z), (0.10, 0.24, 0.34), "Metal", 0.008)


def build_objects():
    floor()
    walls_columns()
    ceiling_services()
    doors()
    wall_service_panels()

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
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLTF_PATH),
        export_format="GLTF_SEPARATE",
        # The source is authored with Y as vertical; do not rotate it a second time.
        export_yup=False,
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

    # Floor must span X/Z and remain thin on Y. This catches a duplicate axis conversion.
    floor_mesh = next((mesh for mesh in doc.get("meshes", []) if mesh.get("name") == "M08_Floor_mesh"), None)
    floor_primitive = next(iter(floor_mesh.get("primitives", [])), None) if floor_mesh else None
    floor_accessor_index = floor_primitive.get("attributes", {}).get("POSITION") if floor_primitive else None
    floor_accessor = accessors[floor_accessor_index] if isinstance(floor_accessor_index, int) and floor_accessor_index < len(accessors) else {}
    floor_min = floor_accessor.get("min", [])
    floor_max = floor_accessor.get("max", [])
    if len(floor_min) != 3 or len(floor_max) != 3:
        raise RuntimeError("M0.8 floor POSITION accessor is missing XYZ bounds.")
    floor_spans = [floor_max[index] - floor_min[index] for index in range(3)]
    if floor_spans[0] < 24.0 or floor_spans[1] > 0.5 or floor_spans[2] < 24.0:
        raise RuntimeError(
            "M0.8 floor must be horizontal in X/Z with a thin Y extent; "
            f"got spans {floor_spans}."
        )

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
        "modular floor cassettes, expansion joints and recessed fixings",
        "concrete wall bays with inset cladding, service rails and panel joints",
        "structural steel columns, foot shoes, cap plates and rear portal supports",
        "framed ceiling panels, acoustic insets, I-beams and linear luminaires",
        "cargo roller shutter, guide channels, threshold and personnel door",
        "rectangular HVAC trunk, branch ducts, collars, hangers and cable buses",
        "wall-mounted electrical cabinets, status panels and perimeter cable raceways",
    ]
    manifest = {
        "schemaVersion": 1,
        "milestone": "M0.8",
        "assetOrigin": "Original project-authored Blender geometry",
        "runtimeRenderer": "Babylon.js 9.38.1 / WebGL 1",
        "coordinateSystem": "Y-up",
        "assets": [{
            "name": "Industrial Service Hall",
            "gltfFile": "industrial_service_hall.gltf",
            "blendSource": "industrial_service_hall.blend",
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
        "# ZERO HOUR M0.8 — Industrial Service Hall",
        "",
        "M0.8 is original project-authored geometry, generated by scripts/build-m08-environment-blender.py.",
        "Editable Blender project: source-assets/m08/industrial_service_hall.blend.",
        "WebGL 1 runtime export: public/assets/m08/industrial_service_hall.gltf and its .bin buffer.",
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
        "moduleCount": len(module_groups), "coordinateSystem": "Y-up"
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
