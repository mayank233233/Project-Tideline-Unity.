#!/usr/bin/env python3
"""Original, low-cost ZERO HOUR M0.9 industrial architecture authored in Blender."""
from __future__ import annotations
import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "source-assets" / "m09"
RUNTIME = ROOT / "public" / "assets" / "m09"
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


def _append_wedge(material, location, dimensions, top_scale, bevel, yaw):
    bm = BMS[material]
    created = bmesh.ops.create_cube(bm, size=1.0)
    verts = created.get("verts", [])
    faces = _faces_for_vertices(bm, verts)
    edges = _edges_for_vertices(bm, verts)
    if len(verts) != 8 or len(faces) != 6 or len(edges) != 12:
        raise RuntimeError("BMesh wedge primitive topology is invalid.")
    cx, cy, cz = location
    dx, dy, dz = dimensions
    c, s = math.cos(yaw), math.sin(yaw)
    for vert in verts:
        taper = top_scale if vert.co.y > 0 else 1.0
        x, y, z = vert.co.x * dx * taper, vert.co.y * dy, vert.co.z * dz
        game_x = cx + x * c + z * s
        game_z = cz - x * s + z * c
        vert.co = (game_x, -game_z, cy + y)
    for face in faces:
        face.material_index = 0
    if bevel > 0.002:
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, profile=0.5, clamp_overlap=True)

def wedge(name, loc, dims, mat="PaintedMetal", top_scale=0.82, bevel=0.025, yaw=0.0):
    _append_wedge(mat, loc, dims, top_scale, min(bevel, min(dims) * 0.10), yaw)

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
    box("Continuous reinforced slab", (0, -0.18, 0), (26.45, 0.34, 26.45), "Concrete", 0.05)
    box("Graphite epoxy floor", (0, 0.012, 0), (25.95, 0.055, 25.95), "Floor", 0.012)

    # Recessed perimeter drainage and painted boundaries.
    for side in (-1, 1):
        x = side * 11.55
        box("Recessed drain channel", (x, 0.025, 0), (0.34, 0.045, 24.8), "DarkMetal", 0.008)
        box("Drain steel lip", (x + side * 0.22, 0.042, 0), (0.055, 0.035, 25.0), "Metal", 0.006)
        for z in (-10, -6, -2, 2, 6, 10):
            for j in range(5):
                box("Drain grate crossbar", (x, 0.055, z + (j - 2) * 0.13), (0.30, 0.025, 0.035), "Metal", 0.004)
        box("Outer range boundary stripe", (side * 10.72, 0.047, 0), (0.12, 0.018, 23.8), "Warning", 0.002)
        box("Boundary dark reveal", (side * 10.86, 0.045, 0), (0.045, 0.018, 23.8), "DarkMetal", 0.002)

        # Broad, flush maintenance-lane rails remain legible at gameplay distance.
        box("Service lane recessed channel", (side * 5.9, 0.044, 0), (0.24, 0.018, 19.4), "DarkMetal", 0.003)
        box("Service lane inner paint", (side * 5.9, 0.058, 0), (0.13, 0.018, 18.8), "Signal", 0.002)
        box("Service lane outer paint", (side * 6.18, 0.052, 0), (0.075, 0.018, 18.8), "Warning", 0.002)
        for z in (-8.5, -3.7, 1.1, 5.9):
            box("Service lane amber index", (side * 5.9, 0.071, z), (0.16, 0.022, 0.72), "Warning", 0.002)

    # Expansion joints deliberately vary in spacing instead of making a tile grid.
    for z in (-10.2, -3.8, 3.1, 9.7):
        box("Transverse expansion joint", (0, 0.043, z), (20.2, 0.018, 0.075), "DarkMetal", 0.003)
    for z in (-11.2, 10.8):
        for i in range(9):
            box("Loading bay hazard dash", (-8.0 + i * 2.0, 0.051, z), (0.92, 0.022, 0.16), "Warning", 0.003)

    # Large flush access covers break up the foreground without a repeated grid.
    for x in (-8.8, 8.8):
        for z in (-8.2, 8.2):
            box("Floor hatch shadow", (x, 0.046, z), (1.55, 0.025, 1.18), "DarkMetal", 0.018)
            box("Floor hatch plate", (x, 0.064, z), (1.40, 0.032, 1.03), "Metal", 0.015)
            for dx in (-0.55, 0.55):
                for dz in (-0.38, 0.38):
                    cylinder("Hatch fixing", (x + dx, 0.091, z + dz), 0.035, 0.018, "DarkMetal", segments=8)
            box("Hatch centre recess", (x, 0.084, z), (0.48, 0.018, 0.16), "DarkMetal", 0.006)
            box("Hatch lifting tab", (x, 0.101, z), (0.16, 0.025, 0.06), "Metal", 0.004)

    # Short centre guide dashes and a wide painted staging bar.
    for z in (-9.0, -6.0, -3.0, 0.0, 3.0, 6.0):
        box("Range centre guide dash", (0, 0.052, z), (0.07, 0.018, 1.15), "Signal", 0.002)
    for x in (-3.4, 3.4):
        box("Front staging edge", (x, 0.052, 7.0), (0.10, 0.018, 2.5), "Warning", 0.002)
    box("Front staging crossbar", (0, 0.052, 8.8), (7.0, 0.018, 0.10), "Signal", 0.002)

    for z in (-9.5, 8.5):
        box("Turnaround pad inset", (0, 0.048, z), (4.8, 0.018, 2.2), "DarkMetal", 0.025)
        box("Turnaround pad surface", (0, 0.061, z), (4.55, 0.020, 1.95), "Floor", 0.02)
        for side in (-1, 1):
            box("Turnaround pad amber corner", (side * 2.08, 0.075, z), (0.16, 0.018, 1.55), "Warning", 0.004)

def walls_columns():
    for side in (-1, 1):
        x = side * 12.84
        box("Side cast concrete wall", (x, 2.24, 0), (0.38, 4.48, 26.0), "Concrete", 0.045)
        segments = [(-9.2, 4.7, "PaintedMetal"), (-3.0, 5.2, "Metal"), (3.5, 5.8, "PaintedMetal"), (9.7, 4.4, "Metal")]
        for index, (z, length, material) in enumerate(segments):
            box("Wall bay shadow reveal", (side * 12.595, 2.35, z), (0.075, 3.05, length), "DarkMetal", 0.015)
            box("Unequal recessed service panel", (side * 12.545, 2.34, z), (0.08, 2.76, length - 0.28), material, 0.025)
            box("Panel lower extrusion", (side * 12.485, 0.86, z), (0.055, 0.11, length - 0.18), "Metal", 0.008)
            box("Panel upper extrusion", (side * 12.485, 3.79, z), (0.055, 0.09, length - 0.18), "DarkMetal", 0.008)
            for offset in (-length * 0.40, length * 0.28):
                box("Wall panel stiffener", (side * 12.47, 2.34, z + offset), (0.085, 2.9, 0.10), "DarkMetal", 0.012)
            if index in (1, 3):
                box("Wall equipment recess", (side * 12.43, 2.05, z + 0.25), (0.12, 1.15, 0.86), "DarkMetal", 0.018)
                box("Equipment cabinet door", (side * 12.35, 2.05, z + 0.25), (0.055, 0.98, 0.68), "PaintedMetal", 0.015)
                box("Equipment status strip", (side * 12.315, 2.32, z + 0.25), (0.025, 0.10, 0.42), "Signal", 0.004)
                for bolt_y in (1.70, 2.40):
                    cylinder("Equipment cabinet fastener", (side * 12.30, bolt_y, z + 0.25), 0.025, 0.025, "Metal", (0, 0, math.pi / 2), 8)

        # Deep piers, footplates and long utility raceways.
        for z in (-10.6, -6.2, -1.6, 3.4, 8.2, 11.0):
            box("Deep structural pier", (side * 12.47, 2.2, z), (0.58, 4.55, 0.72), "DarkMetal", 0.045)
            box("Pier front flange", (side * 12.14, 2.2, z), (0.10, 3.55, 0.18), "Metal", 0.012)
            box("Wall pier base shoe", (side * 12.36, 0.20, z), (0.78, 0.30, 0.96), "Metal", 0.025)
        box("Wall base shadow plinth", (side * 12.55, 0.22, 0), (0.16, 0.34, 25.9), "DarkMetal", 0.018)
        box("High wall cable raceway", (side * 12.52, 4.02, 0), (0.20, 0.20, 24.8), "Metal", 0.018)
        box("Lower wall utility conduit", (side * 12.44, 0.62, 0), (0.12, 0.12, 23.4), "DarkMetal", 0.012)

    # Rear bays gain shallow layered equipment fascia and louvers rather than dark empty panels.
    for side in (-1, 1):
        bay_x = side * 8.50
        box("Rear concrete wing", (bay_x, 2.22, -12.84), (8.65, 4.44, 0.38), "Concrete", 0.045)
        box("Rear recessed cladding field", (bay_x, 2.35, -12.585), (7.75, 2.95, 0.075), "PaintedMetal", 0.025)
        box("Rear cladding reveal", (bay_x, 2.35, -12.535), (7.35, 2.65, 0.045), "DarkMetal", 0.01)

        # A segmented equipment fascia sits in front of the inset field.
        box("Rear equipment backing", (bay_x, 2.30, -12.475), (6.55, 2.22, 0.055), "Metal", 0.018)
        for dx in (-2.10, 0.0, 2.10):
            box("Rear equipment vertical divider", (bay_x + dx, 2.30, -12.425), (0.075, 2.08, 0.055), "DarkMetal", 0.008)
            box("Rear equipment panel inset", (bay_x + dx, 2.30, -12.420), (1.74, 1.72, 0.035), "PaintedMetal", 0.012)
            box("Rear equipment lower trim", (bay_x + dx, 1.34, -12.390), (1.68, 0.075, 0.045), "DarkMetal", 0.006)
        # Vent grille with distinct horizontal blades on each rear wing.
        box("Rear ventilation recess", (bay_x, 3.15, -12.395), (3.45, 0.60, 0.10), "DarkMetal", 0.012)
        for j in range(6):
            box("Rear vent louver", (bay_x, 2.91 + j * 0.095, -12.325), (3.24, 0.035, 0.045), "Metal", 0.004)
        box("Rear status panel", (bay_x - side * 2.48, 1.85, -12.365), (0.46, 0.34, 0.05), "Signal", 0.006)
        box("Rear caution label plate", (bay_x + side * 2.48, 1.85, -12.365), (0.46, 0.34, 0.05), "Warning", 0.006)
        for dx in (-2.85, 2.85):
            box("Rear fascia vertical rail", (bay_x + dx, 2.28, -12.36), (0.11, 2.42, 0.09), "DarkMetal", 0.01)

    box("Shutter header cast lintel", (0, 4.02, -12.79), (7.1, 0.80, 0.46), "Concrete", 0.04)
    box("Shutter header inset", (0, 4.0, -12.535), (5.75, 0.38, 0.08), "DarkMetal", 0.016)
    for side in (-1, 1):
        box("Shutter portal vertical column", (side * 2.75, 2.13, -12.48), (0.46, 4.25, 0.52), "DarkMetal", 0.04)
        box("Portal column face plate", (side * 2.50, 2.15, -12.18), (0.08, 3.5, 0.13), "Metal", 0.012)

    for side in (-1, 1):
        box("Front entrance concrete return", (side * 8.3, 2.2, 12.84), (9.0, 4.4, 0.38), "Concrete", 0.045)
        box("Front entrance return cladding", (side * 8.25, 2.25, 12.585), (8.0, 2.8, 0.08), "PaintedMetal", 0.024)
        box("Entry portal footing", (side * 3.3, 0.22, 12.58), (0.78, 0.42, 0.65), "Metal", 0.025)
        box("Entry portal upright", (side * 3.3, 2.22, 12.55), (0.34, 4.45, 0.36), "DarkMetal", 0.035)
    box("Entry portal cross beam", (0, 4.35, 12.55), (6.75, 0.30, 0.38), "Metal", 0.03)
    door_x = 12.60
    for z in (8.75, 11.86):
        box("Personnel door reveal", (door_x, 1.57, z), (0.33, 3.14, 0.20), "DarkMetal", 0.02)
    box("Personnel door head", (door_x, 3.12, 10.30), (0.35, 0.20, 3.40), "Metal", 0.02)
    box("Personnel door leaf", (12.76, 1.48, 10.30), (0.10, 2.82, 2.92), "PaintedMetal", 0.035)
    box("Personnel door inset shadow", (12.695, 1.50, 10.30), (0.045, 2.12, 2.18), "DarkMetal", 0.02)
    box("Personnel door inset face", (12.665, 1.50, 10.30), (0.035, 1.90, 1.96), "Metal", 0.018)
    box("Personnel door push bar", (12.62, 1.22, 10.72), (0.10, 0.07, 0.62), "DarkMetal", 0.006)
    box("Personnel door warning plate", (12.62, 2.55, 10.30), (0.08, 0.30, 0.68), "Warning", 0.008)

def ceiling_services():
    box("Continuous roof soffit", (0, 4.55, 0), (26.2, 0.28, 26.2), "Concrete", 0.035)

    # Four primary girders define the building span; thin service rails break up the soffit.
    for z in (-10.2, -3.6, 3.6, 10.2):
        box("Primary transverse roof girder", (0, 4.28, z), (25.8, 0.32, 0.38), "DarkMetal", 0.035)
        for side in (-1, 1):
            box("Girder web flange", (side * 0.24, 4.28, z), (0.045, 0.27, 0.34), "Metal", 0.008)
    for x in (-9.8, -4.8, 4.8, 9.8):
        thickness = 0.24 if abs(x) > 8 else 0.16
        box("Longitudinal roof rail", (x, 4.32, 0), (thickness, 0.20, 25.5), "DarkMetal", 0.02)

    # Three long access-panel bands add roof depth without returning to a checkerboard.
    for x in (-3.8, 0.0, 3.8):
        box("Ceiling service panel shadow", (x, 4.385, 0), (2.4, 0.06, 21.8), "DarkMetal", 0.018)
        box("Ceiling service panel face", (x, 4.345, 0), (2.18, 0.045, 21.4), "Metal", 0.018)
        for z in (-8.8, -4.4, 0.0, 4.4, 8.8):
            box("Ceiling access panel seam", (x, 4.315, z), (2.08, 0.018, 0.035), "DarkMetal", 0.003)
        for z in (-7.8, -2.6, 2.6, 7.8):
            box("Ceiling panel fixing rail", (x, 4.305, z), (2.12, 0.022, 0.045), "DarkMetal", 0.004)

    box("Main HVAC supply trunk", (-3.1, 3.94, 0), (0.72, 0.48, 18.6), "Metal", 0.04)
    box("HVAC lower shadow seam", (-3.1, 3.68, 0), (0.62, 0.045, 18.0), "DarkMetal", 0.006)
    for z in (-8.0, -1.5, 5.0, 9.0):
        box("HVAC expansion collar", (-3.1, 3.94, z), (0.80, 0.54, 0.13), "DarkMetal", 0.01)

    for side in (-1, 1):
        cylinder("Overhead extraction pipe", (side * 7.8, 4.02, 0), 0.18, 22.0, "DarkMetal", segments=12)
        cylinder("Pipe green ID band", (side * 7.8, 4.02, -6.4), 0.205, 0.10, "Signal", segments=12)
        cylinder("Pipe amber ID band", (side * 7.8, 4.02, 6.4), 0.205, 0.10, "Warning", segments=12)
        box("Cable tray spine", (side * 10.3, 4.08, 0), (0.20, 0.15, 23.5), "Metal", 0.01)
        for z in (-9, -4, 1, 6, 10):
            box("Cable tray rung", (side * 10.3, 4.0, z), (0.28, 0.05, 0.07), "DarkMetal", 0.004)

    # Broad diffusers and deep housings provide visible overhead structure.
    for x in (-5.8, 5.8):
        for z in (-7.0, 6.5):
            box("Recessed luminaire housing", (x * 0.85, 4.15, z), (3.8, 0.12, 0.78), "DarkMetal", 0.025)
            box("Diffuser luminous panel", (x * 0.85, 4.073, z), (3.45, 0.035, 0.60), "Signal", 0.012)
            for side in (-1, 1):
                box("Luminaire end cap", (x * 0.85 + side * 1.72, 4.10, z), (0.13, 0.05, 0.68), "Warning", 0.006)
    box("Rear cable manifold", (0, 4.10, -11.7), (7.0, 0.12, 0.20), "Metal", 0.012)

def doors():
    door_z = -12.43
    for x in (-2.42, 2.42):
        box("Roller shutter jamb shadow", (x, 1.88, door_z), (0.30, 3.76, 0.42), "DarkMetal", 0.025)
        box("Roller shutter guide channel", (x + (0.16 if x < 0 else -0.16), 1.82, -12.15), (0.08, 3.38, 0.12), "Metal", 0.009)
        for y in (0.42, 0.78, 1.14, 1.50, 1.86, 2.22, 2.58, 2.94, 3.30):
            box("Shutter safety marker", (x, y, -12.115), (0.16, 0.12, 0.045), "Warning", 0.004)
    for index in range(12):
        y = 0.27 + index * 0.275
        box("Industrial shutter slat", (0, y, door_z + 0.12), (4.50, 0.235, 0.13), "PaintedMetal" if index % 3 else "Metal", 0.016)
        box("Shutter slat shadow groove", (0, y + 0.104, door_z + 0.047), (4.25, 0.028, 0.03), "DarkMetal", 0.004)
    box("Shutter lower impact rail", (0, 0.13, door_z + 0.025), (4.72, 0.21, 0.26), "DarkMetal", 0.018)
    cylinder("Shutter drive barrel", (0, 3.60, -12.56), 0.15, 4.82, "Metal", (0, math.pi / 2, 0), 12)
    box("Shutter lintel fascia", (0, 3.92, -12.40), (5.55, 0.28, 0.42), "PaintedMetal", 0.03)
    box("Shutter caution strip", (0, 3.73, -12.15), (4.8, 0.065, 0.035), "Warning", 0.003)
    box("Shutter threshold recess", (0, 0.04, -12.18), (4.82, 0.08, 0.52), "DarkMetal", 0.01)
    box("Shutter steel threshold", (0, 0.09, -12.08), (4.48, 0.07, 0.36), "Metal", 0.01)
    box("Rear emergency hatch frame", (5.25, 1.45, -12.48), (1.56, 2.9, 0.22), "DarkMetal", 0.035)
    box("Rear emergency hatch leaf", (5.25, 1.45, -12.32), (1.30, 2.65, 0.12), "PaintedMetal", 0.025)
    box("Rear emergency hatch inset", (5.25, 1.48, -12.245), (0.92, 1.76, 0.035), "Metal", 0.018)
    box("Rear hatch push bar", (5.25, 1.25, -12.19), (0.72, 0.08, 0.055), "DarkMetal", 0.008)

def cover_modules():
    covers = [
        (-4.2, -3.1, 3.4, 1.6, 1.20, "A"), (3.9, -4.7, 3.2, 1.6, 1.12, "B"),
        (-7.4, 3.0, 1.7, 3.4, 1.32, "C"), (7.4, 2.0, 1.7, 3.6, 1.32, "D"),
        (0.0, -1.0, 2.2, 1.25, 1.15, "E"), (-9.8, -6.0, 2.4, 2.4, 1.36, "F"),
        (9.8, -6.0, 2.4, 2.4, 1.36, "G"), (-7.9, -1.7, 2.6, 1.95, 1.08, "H"),
        (7.9, -1.7, 2.6, 1.95, 1.08, "J"), (-3.5, 0.0, 1.95, 1.55, 1.02, "K"),
        (3.5, 0.0, 1.4, 1.35, 0.98, "L"),
    ]
    for index, (cx, cz, raw_w, raw_d, height, label) in enumerate(covers):
        yaw = math.pi / 2 if raw_w < raw_d else 0.0
        width = max(raw_w, raw_d) - 0.10
        depth = min(raw_w, raw_d) - 0.10
        if index in (0, 1, 7, 8):
            wedge("Tapered ballistic shield " + label, (cx, height * 0.50, cz), (width, height, depth), "PaintedMetal", 0.80, 0.035, yaw)
            local_box("Armour crown " + label, cx, cz, yaw, (0.10, height - 0.015, 0), (width * 0.84, 0.12, depth + 0.12), "Metal", 0.025)
            for side in (-1, 1):
                local_box("Shield side cheek " + label, cx, cz, yaw, (side * width * 0.43, height * 0.49, depth * 0.18), (0.16, height * 0.82, depth * 0.42), "DarkMetal", 0.012)
                local_box("Shield amber edge " + label, cx, cz, yaw, (side * width * 0.39, height * 0.52, depth * 0.505), (0.10, height * 0.48, 0.045), "Warning", 0.004)
            local_box("Shield face inset " + label, cx, cz, yaw, (0, height * 0.54, depth * 0.525), (width * 0.58, height * 0.40, 0.035), "Metal", 0.014)
        elif index in (2, 3):
            wedge("Reinforced upright cover " + label, (cx, height * 0.50, cz), (width, height, depth), "Concrete", 0.88, 0.035, yaw)
            local_box("Upright steel face " + label, cx, cz, yaw, (0, height * 0.53, depth * 0.54), (width * 0.68, height * 0.56, 0.06), "PaintedMetal", 0.018)
            local_box("Upright centre spine " + label, cx, cz, yaw, (0, height * 0.50, depth * 0.59), (0.14, height * 0.88, 0.08), "DarkMetal", 0.01)
            for side in (-1, 1):
                local_box("Upright lower brace " + label, cx, cz, yaw, (side * width * 0.34, 0.27, 0), (0.10, 0.24, depth + 0.10), "Metal", 0.008)
        elif index == 4:
            box("Central console plinth shadow", (cx, 0.10, cz), (width + 0.24, 0.20, depth + 0.24), "DarkMetal", 0.025)
            wedge("Central equipment plinth", (cx, 0.58, cz), (width, 1.12, depth), "PaintedMetal", 0.88, 0.035, yaw)
            box("Central console top", (cx, 1.16, cz), (width * 0.82, 0.08, depth * 0.82), "Metal", 0.02)
            box("Central console inset", (cx, 0.80, cz + depth * 0.52), (width * 0.48, 0.24, 0.035), "DarkMetal", 0.008)
            box("Central console signal strip", (cx, 0.81, cz + depth * 0.545), (width * 0.28, 0.045, 0.025), "Signal", 0.004)
        elif index in (5, 6):
            box("Equipment crate shoe " + label, (cx, 0.12, cz), (width + 0.18, 0.24, depth + 0.16), "DarkMetal", 0.025)
            box("Equipment crate lower shell " + label, (cx, 0.48, cz), (width, 0.52, depth), "PaintedMetal", 0.035)
            box("Equipment crate offset upper shell " + label, (cx + (0.12 if index == 5 else -0.12), 0.91, cz), (width * 0.76, 0.35, depth * 0.78), "Metal", 0.028)
            box("Equipment crate lifting rail " + label, (cx, 1.13, cz), (width * 0.62, 0.07, 0.08), "DarkMetal", 0.008)
            for side in (-1, 1):
                cylinder("Crate rubber mount " + label, (cx + side * width * 0.42, 0.20, cz), 0.09, 0.12, "Rubber", segments=10)
        else:
            wedge("Low perimeter blast block " + label, (cx, height * 0.47, cz), (width, height * 0.94, depth), "Concrete", 0.76, 0.035, yaw)
            local_box("Low block top rail " + label, cx, cz, yaw, (0, height * 0.91, 0), (width * 0.82, 0.10, depth + 0.12), "Metal", 0.018)
            local_box("Low block inset " + label, cx, cz, yaw, (0, height * 0.42, depth * 0.52), (width * 0.48, 0.28, 0.05), "DarkMetal", 0.01)
            local_box("Low block hazard corner " + label, cx, cz, yaw, (width * 0.35, height * 0.20, depth * 0.53), (0.12, 0.25, 0.05), "Warning", 0.004)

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
        mesh = bpy.data.meshes.new("M09_" + name + "_mesh")
        bm.normal_update()
        uv = bm.loops.layers.uv.verify()
        atlas_tiles = {
            "Concrete": (0, 1), "Floor": (1, 1), "Metal": (2, 1), "PaintedMetal": (3, 1),
            "Rubber": (0, 0), "Warning": (1, 0), "Signal": (2, 0), "DarkMetal": (3, 0),
        }
        tile_x, tile_y = atlas_tiles[name]
        for face in bm.faces:
            n = face.normal
            axis = max(range(3), key=lambda i: abs(n[i]))
            coords = []
            for loop in face.loops:
                v = loop.vert.co
                if axis == 2:
                    coords.append((v.x, v.y))
                elif axis == 1:
                    coords.append((v.x, v.z))
                else:
                    coords.append((v.y, v.z))
            min_u = min(p[0] for p in coords)
            max_u = max(p[0] for p in coords)
            min_v = min(p[1] for p in coords)
            max_v = max(p[1] for p in coords)
            span_u = max(max_u - min_u, 1e-5)
            span_v = max(max_v - min_v, 1e-5)
            for loop, (u, v) in zip(face.loops, coords):
                local_u = 0.012 + 0.976 * ((u - min_u) / span_u)
                local_v = 0.020 + 0.960 * ((v - min_v) / span_v)
                loop[uv].uv = (tile_x * 0.25 + local_u * 0.25,
                               tile_y * 0.50 + local_v * 0.50)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new("M09_" + name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.materials.append(MAT[name])
        objects.append(obj)
        material_names.append(name)
        total_triangles += sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)
        total_primitives += 1

    if len(objects) < 6 or len(objects) > 8:
        raise RuntimeError("M0.9 must produce six to eight material-batched meshes.")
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
    if triangles < 1000 or triangles > 42000 or submissions > 8:
        raise RuntimeError(f"M0.9 budget exceeded: {triangles} triangles / {submissions} primitives.")
    if doc.get("images"):
        raise RuntimeError("M0.9 runtime export must use the shared material atlas outside the glTF.")

    module_groups = [
        "continuous epoxy floor, recessed drains, inspection hatches and sparse range markings",
        "unequal concrete service bays, deep wall recesses, equipment niches and structural pilasters",
        "deep structural wall piers, portal columns, flanges and layered access frames",
        "continuous roof soffit, primary girders, extraction pipes, cable trays and recessed luminaires",
        "deep shutter portal, industrial slats, rear emergency hatch and personnel access",
        "large HVAC supply trunk, circular extraction pipes, expansion collars and cable trays",
        "11 collision-aligned tapered shields, upright barriers, equipment crates and low blast blocks",
    ]
    manifest = {
        "schemaVersion": 1,
        "milestone": "M0.9",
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
            "textureAtlas": "textures/industrial_atlas.svg",
            "textureAtlasDimensions": [1024, 512],
            "license": "Original project-authored geometry; no third-party models or image assets",
        }],
    }
    if not (RUNTIME / "textures" / "industrial_atlas.svg").exists():
        raise RuntimeError("M0.9 shared material atlas is missing from the runtime asset folder.")
    (RUNTIME / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    credits = [
        "# ZERO HOUR M0.9 — Original Blender environment",
        "",
        "M0.9 is original project-authored geometry, generated by scripts/build-m09-environment-blender.py.",
        "Editable Blender project: source-assets/m09/industrial_training_bay.blend.",
        "WebGL 1 runtime export: public/assets/m09/industrial_training_bay.gltf and its .bin buffer.",
        "No third-party models, AI-generated imagery, or external runtime assets are used.",
        "The single project-authored 1024x512 SVG atlas is shared by all eight runtime materials.",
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
    print("ZERO_HOUR_M09_BUILD " + json.dumps({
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
