#!/usr/bin/env python3
"""Build the original Kestrel Lock M1.4 competitive-map greybox.

Static preview only: no production collision/navigation mesh or round-flow claim.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
LAYOUT_PATH = ROOT / "maps" / "kestrel-lock" / "layout.json"
SOURCE_DIR = ROOT / "source-assets" / "m1.4"
RUNTIME_DIR = ROOT / "public" / "assets" / "kestrel"
BLEND_PATH = SOURCE_DIR / "kestrel_lock_greybox.blend"
GLTF_PATH = RUNTIME_DIR / "kestrel_lock_greybox.gltf"

MATERIAL_SPECS = {
    "Concrete": ((0.31, 0.36, 0.35, 1), 0.12, 0.90),
    "Floor": ((0.19, 0.25, 0.26, 1), 0.04, 0.96),
    "Metal": ((0.48, 0.56, 0.57, 1), 0.55, 0.62),
    "PaintedMetal": ((0.29, 0.40, 0.41, 1), 0.24, 0.78),
    "Rubber": ((0.055, 0.075, 0.08, 1), 0.0, 0.98),
    "Warning": ((0.82, 0.48, 0.18, 1), 0.08, 0.78),
    "Signal": ((0.16, 0.48, 0.42, 1), 0.06, 0.72),
    "DarkMetal": ((0.09, 0.13, 0.14, 1), 0.38, 0.84),
}
MATERIALS = {}
OBJECTS = []
BLOCKER_PROXIES = []
INTEGRATED_PROPS = []


def game_to_blender(point):
    """Convert project Y-up (x,y,z) into Blender Z-up (x,-z,y)."""
    x, y, z = point
    return (x, -z, y)


def create_materials():
    for name, (color, metallic, roughness) in MATERIAL_SPECS.items():
        material = bpy.data.materials.new(name)
        material.diffuse_color = color
        material.use_nodes = True
        shader = material.node_tree.nodes.get("Principled BSDF")
        if shader:
            shader.inputs["Base Color"].default_value = color
            shader.inputs["Metallic"].default_value = metallic
            shader.inputs["Roughness"].default_value = roughness
        MATERIALS[name] = material


def add_mesh(name, vertices, faces, material, walkable=False, walkable_face_index=None, blocker_box=None):
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata([game_to_blender(v) for v in vertices], [], faces)
    mesh.materials.append(MATERIALS[material])
    mesh.update()
    # World-aligned planar UVs keep each surface map tileable and consistent
    # across adjoining structural pieces without a per-object unwrap pass.
    uv_layer = mesh.uv_layers.new(name="UVMap")
    uv_scale = 0.22
    for polygon in mesh.polygons:
        normal = polygon.normal
        dominant_axis = max(range(3), key=lambda axis: abs(normal[axis]))
        axes = (1, 2) if dominant_axis == 0 else ((0, 2) if dominant_axis == 1 else (0, 1))
        for loop_index in polygon.loop_indices:
            vertex = mesh.vertices[mesh.loops[loop_index].vertex_index].co
            uv_layer.data[loop_index].uv = (
                float(vertex[axes[0]]) * uv_scale,
                float(vertex[axes[1]]) * uv_scale,
            )
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if walkable:
        obj["zero_hour_walkable"] = True
        obj["zero_hour_walkable_face_index"] = int(walkable_face_index)
    if blocker_box:
        obj["zero_hour_blocker_box"] = True
        obj["zero_hour_blocker_center"] = [float(value) for value in blocker_box["center"]]
        obj["zero_hour_blocker_half_extents"] = [float(value) / 2 for value in blocker_box["dimensions"]]
        obj["zero_hour_blocker_yaw"] = float(blocker_box["yaw"])
    OBJECTS.append(obj)
    return obj



def add_faceted_mound(name, footprint, base_y, shoulder_heights, crest, material):
    """Create a low-poly, collision-free valley landform from a closed footprint."""
    if (not isinstance(footprint, list) or len(footprint) < 6 or
            len(shoulder_heights) != len(footprint) or
            not math.isfinite(base_y) or
            any(len(point) != 2 or not all(math.isfinite(v) for v in point) for point in footprint) or
            any(not math.isfinite(value) or value <= base_y for value in shoulder_heights) or
            len(crest) != 3 or not all(math.isfinite(value) for value in crest) or
            crest[1] <= max(shoulder_heights)):
        raise ValueError("Faceted valley mound requires a finite closed footprint and raised crest.")

    count = len(footprint)
    vertices = (
        [(x, base_y, z) for x, z in footprint] +
        [(x, shoulder_heights[index], z) for index, (x, z) in enumerate(footprint)] +
        [tuple(crest)]
    )
    crest_index = count * 2
    faces = [tuple(reversed(range(count)))]
    for index in range(count):
        following = (index + 1) % count
        faces.append((index, following, count + following, count + index))
        faces.append((count + index, count + following, crest_index))
    return add_mesh(name, vertices, faces, material)


def add_water_surface(name, bounds, level, material="DarkMetal"):
    """Create a single visual-only water plane using an existing material batch."""
    x0, z0, x1, z1 = bounds
    values = (x0, z0, x1, z1, level)
    if not all(math.isfinite(value) for value in values) or x1 <= x0 or z1 <= z0:
        raise ValueError("Water surface bounds and level must be finite and non-empty.")
    return add_mesh(name, [
        (x0, level, z0), (x1, level, z0),
        (x1, level, z1), (x0, level, z1),
    ], [(0, 1, 2, 3)], material)


def build_environment_backdrop():
    """Add an exterior reservoir, valley escarpments and downstream outfall."""
    detail_start = len(OBJECTS)

    # All four landforms sit completely outside the 160 x 120 m playable
    # boundary. Their faceted silhouettes frame the facility without adding
    # collision, navigation surfaces, runtime lights or new material batches.
    add_faceted_mound(
        "North reservoir escarpment",
        [(-35, -48), (0, -78), (48, -94), (102, -90), (157, -60),
         (176, -34), (132, -22), (74, -24), (10, -22)],
        -10.0, [0.0, 1.5, 3.5, 3.0, 1.0, -0.5, -1.0, -0.5, 0.5],
        (72.0, 23.0, -58.0), "Concrete"
    )
    add_faceted_mound(
        "West valley escarpment",
        [(-92, -15), (-55, -44), (-22, -25), (-16, 18),
         (-18, 75), (-34, 126), (-78, 148), (-105, 91)],
        -10.0, [-1.0, 1.0, 2.5, 3.0, 2.0, 0.0, -1.5, -2.0],
        (-58.0, 25.0, 64.0), "DarkMetal"
    )
    add_faceted_mound(
        "South valley escarpment",
        [(-35, 142), (10, 126), (60, 132), (112, 125), (164, 143),
         (178, 180), (118, 204), (45, 202), (-8, 179)],
        -10.0, [-1.0, 0.0, 1.5, 1.0, 0.0, -1.0, -2.0, -1.5, -1.0],
        (72.0, 23.5, 166.0), "Concrete"
    )
    add_faceted_mound(
        "East downstream valley escarpment",
        [(214, 5), (254, 22), (273, 62), (262, 112),
         (229, 138), (208, 118), (210, 78), (204, 36)],
        -10.0, [-1.0, 0.5, 2.5, 2.0, 0.0, -1.5, -2.0, -1.0],
        (239.0, 28.0, 72.0), "DarkMetal"
    )

    # The upstream surface sits beyond the north retaining boundary. A sparse
    # set of thin highlights gives scale without animated water or transparency.
    add_water_surface("North reservoir water", (-4.0, -42.0, 170.0, -21.5), 3.45)
    add_box("North reservoir retaining lip", (82.0, 3.85, -21.0),
            (174.0, 0.8, 0.5), "Concrete")
    for index, (x, z, length) in enumerate((
        (12.0, -27.0, 8.0), (34.0, -34.0, 11.0), (63.0, -25.5, 7.0),
        (91.0, -36.0, 12.0), (119.0, -29.0, 9.0), (147.0, -38.0, 10.0),
    ), start=1):
        add_box("Reservoir surface ripple " + str(index),
                (x, 3.48, z), (length, 0.035, 0.10), "Metal", yaw=0.0)

    # A lower stilling basin and overflow sheet establish the downstream side
    # of the dam. They are below/outside the playable boundary and visual-only.
    add_water_surface("Downstream stilling basin water", (160.5, 34.0, 207.0, 111.0), -5.0)
    add_mesh("Downstream spillway overflow sheet", [
        (160.2, 2.6, 49.0), (160.2, 2.6, 92.0),
        (161.0, -4.9, 92.0), (161.0, -4.9, 49.0),
    ], [(0, 1, 2, 3)], "DarkMetal")
    add_box("Downstream outfall maintenance apron", (169.0, -4.15, 71.0),
            (19.0, 0.75, 35.0), "Concrete")
    add_box("Downstream basin divider", (181.0, -2.2, 71.0),
            (0.55, 3.0, 31.0), "DarkMetal", blocker=False)
    for index, (x, z, length) in enumerate((
        (166.0, 43.0, 12.0), (173.0, 58.0, 9.0),
        (165.0, 82.0, 13.0), (188.0, 96.0, 10.0),
    ), start=1):
        add_box("Downstream basin ripple " + str(index),
                (x, -4.96, z), (length, 0.025, 0.10), "Metal")

    details = OBJECTS[detail_start:]
    if len(details) < 20:
        raise RuntimeError("Kestrel valley backdrop did not create its expected visual geometry.")
    if any(obj.get("zero_hour_walkable") or obj.get("zero_hour_blocker_box")
           for obj in details):
        raise RuntimeError("Kestrel valley backdrop must remain outside collision exports.")
    print("ZERO_HOUR_KESTREL_BACKDROP " + json.dumps({
        "visualObjects": len(details),
        "materialBatches": len(MATERIALS),
        "collisionTaggedObjects": 0,
        "features": [
            "north reservoir and ripples",
            "faceted north/west/south/east valley escarpments",
            "downstream overflow sheet and stilling basin",
        ],
    }, sort_keys=True))


def add_box(name, center, dimensions, material="Concrete", yaw=0.0, walkable=False, blocker=False):
    cx, cy, cz = center
    dx, dy, dz = dimensions
    hx, hy, hz = dx / 2, dy / 2, dz / 2
    cosine, sine = math.cos(yaw), math.sin(yaw)
    vertices = []
    for y in (-hy, hy):
        for z in (-hz, hz):
            for x in (-hx, hx):
                world_x = cx + x * cosine + z * sine
                world_z = cz - x * sine + z * cosine
                vertices.append((world_x, cy + y, world_z))
    faces = [
        (0, 1, 3, 2), (4, 6, 7, 5),
        (0, 4, 5, 1), (1, 5, 7, 3),
        (3, 7, 6, 2), (2, 6, 4, 0),
    ]
    return add_mesh(name, vertices, faces, material, walkable=walkable,
                     walkable_face_index=1 if walkable else None,
                     blocker_box={"center": center, "dimensions": dimensions, "yaw": yaw} if blocker else None)


def add_cylinder(name, center, radius, height, material="Metal", segments=12):
    cx, cy, cz = center
    vertices = []
    for y in (-height / 2, height / 2):
        for index in range(segments):
            angle = index * math.tau / segments
            vertices.append((cx + math.cos(angle) * radius, cy + y,
                             cz + math.sin(angle) * radius))
    faces = [
        tuple(range(segments - 1, -1, -1)),
        tuple(range(segments, segments * 2)),
    ]
    for index in range(segments):
        nxt = (index + 1) % segments
        faces.append((index, nxt, segments + nxt, segments + index))
    return add_mesh(name, vertices, faces, material)


def add_cylinder_blocker_proxies(name, center, radius, height, segments=8):
    """Approximate a solid vertical cylinder with conservative OBB strips."""
    if (len(center) != 3 or not all(math.isfinite(value) for value in center) or
            not math.isfinite(radius) or radius <= 0 or
            not math.isfinite(height) or height <= 0 or
            not isinstance(segments, int) or segments < 4):
        raise ValueError("Cylinder blocker proxies require finite positive dimensions and at least four segments.")
    half_width = radius * math.sin(math.pi / (2 * segments))
    for index in range(segments):
        yaw = index * math.pi / segments
        BLOCKER_PROXIES.append({
            "name": name + " collision proxy " + str(index + 1),
            "center": [float(value) for value in center],
            "halfExtents": [float(radius), float(height) / 2, float(half_width)],
            "yaw": float(yaw),
        })


def add_ramp(name, start, end, width, material, thickness=0.9):
    """Build a solid sloped route deck between two Y-up graph nodes."""
    x0, y0, z0 = start
    x1, y1, z1 = end
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    if length < 0.01:
        return None
    nx, nz = -dz / length, dx / length
    half = width / 2
    top = [
        (x0 + nx * half, y0, z0 + nz * half),
        (x0 - nx * half, y0, z0 - nz * half),
        (x1 - nx * half, y1, z1 - nz * half),
        (x1 + nx * half, y1, z1 + nz * half),
    ]
    bottom = [(x, y - thickness, z) for x, y, z in top]
    vertices = top + bottom
    faces = [
        (0, 1, 2, 3), (7, 6, 5, 4),
        (0, 4, 5, 1), (1, 5, 6, 2),
        (2, 6, 7, 3), (3, 7, 4, 0),
    ]
    return add_mesh(name, vertices, faces, material, walkable=True, walkable_face_index=0)


def add_polygon_floor(name, boundary, y, material):
    center_x = sum(point[0] for point in boundary) / len(boundary)
    center_z = sum(point[1] for point in boundary) / len(boundary)
    vertices = [(center_x, y, center_z)] + [(x, y, z) for x, z in boundary]
    # A concave perimeter is represented as one polygon so Blender can
    # tessellate it correctly; a centre fan can cross outside the boundary.
    faces = [tuple(range(len(vertices)))]
    return add_mesh(name, vertices, faces, material)


def add_wall_segment(name, start, end, base_y, height, thickness, material="Concrete"):
    x0, z0 = start
    x1, z1 = end
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    if length < 0.05:
        return
    yaw = math.atan2(-dz, dx)
    add_box(name, ((x0 + x1) / 2, base_y + height / 2, (z0 + z1) / 2),
            (length, height, thickness), material, yaw, blocker=True)


def add_gate(name, position, base_y, span_axis="x", width=8.0, height=5.0,
             lintel_height=0.7):
    """Neutral industrial portal. span_axis is the axis along the opening."""
    if (not math.isfinite(lintel_height) or lintel_height <= 0 or
            not math.isfinite(height) or lintel_height >= height):
        raise ValueError("Gate lintel height must be finite, positive and smaller than its height.")
    x, z = position
    pillar = 1.15
    lintel_y = base_y + height - lintel_height / 2
    if span_axis == "x":
        for side in (-1, 1):
            add_box(name + "_pillar", (x + side * width / 2, base_y + height / 2, z),
                    (pillar, height, 1.4), "DarkMetal", blocker=True)
        add_box(name + "_lintel", (x, lintel_y, z),
                (width + 0.5, lintel_height, 1.5), "Warning", blocker=True)
        add_box(name + "_threshold", (x, base_y + 0.08, z),
                (width, 0.16, 1.8), "Signal")
    else:
        for side in (-1, 1):
            add_box(name + "_pillar", (x, base_y + height / 2, z + side * width / 2),
                    (1.4, height, pillar), "DarkMetal", blocker=True)
        add_box(name + "_lintel", (x, lintel_y, z),
                (1.5, lintel_height, width + 0.5), "Warning", blocker=True)
        add_box(name + "_threshold", (x, base_y + 0.08, z),
                (1.8, 0.16, width), "Signal")


def add_rail_along(name, start, end, offset, base_y, height, material):
    x0, z0 = start
    x1, z1 = end
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    if length < 1:
        return
    nx, nz = -dz / length, dx / length
    cx = (x0 + x1) / 2 + nx * offset
    cz = (z0 + z1) / 2 + nz * offset
    yaw = math.atan2(-dz, dx)
    add_box(name, (cx, base_y + height / 2, cz),
            (length, height, 0.45), material, yaw, blocker=True)


def add_rail_along_with_gap(name, start, end, offset, base_y, height, material,
                            gap_start_fraction, gap_end_fraction):
    """Build a retaining rail with one explicit crossing opening along its length."""
    if not (math.isfinite(gap_start_fraction) and math.isfinite(gap_end_fraction) and
            0 <= gap_start_fraction < gap_end_fraction <= 1):
        raise ValueError("Rail gap fractions must be finite and ordered within [0, 1].")
    x0, z0 = start
    x1, z1 = end
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    if length < 1:
        return
    nx, nz = -dz / length, dx / length

    def rail_point(fraction):
        return (x0 + dx * fraction + nx * offset,
                z0 + dz * fraction + nz * offset)

    add_rail_along(name + " before crossing", rail_point(0),
                   rail_point(gap_start_fraction), 0, base_y, height, material)
    add_rail_along(name + " after crossing", rail_point(gap_end_fraction),
                   rail_point(1), 0, base_y, height, material)


def build_boundary(layout):
    boundary = layout["boundary"]
    add_polygon_floor("Irregular flood-control plateau", boundary, -4.2, "Floor")
    for index, point in enumerate(boundary):
        nxt = boundary[(index + 1) % len(boundary)]
        add_wall_segment("Perimeter retaining wall", point, nxt, -2.0, 5.0, 1.8, "Concrete")


def build_route_network(layout):
    nodes = {node["id"]: node for node in layout["nodes"]}
    widths = {"ridge": 9.0, "central": 13.0, "drain": 7.0, "service": 5.0, "defender": 6.5}
    materials = {
        "ridge": "Metal",
        "central": "PaintedMetal",
        "drain": "DarkMetal",
        "service": "Warning",
        "defender": "Concrete",
    }
    for edge in layout["edges"]:
        start_node = nodes[edge["from"]]
        end_node = nodes[edge["to"]]
        start = (start_node["x"], start_node["elevationM"], start_node["z"])
        end = (end_node["x"], end_node["elevationM"], end_node["z"])
        route = edge["route"]
        width = widths[route]
        waypoints = edge.get("waypoints", [])
        if not isinstance(waypoints, list):
            raise ValueError("Route waypoints must be an ordered list: " + edge["from"] + " -> " + edge["to"])
        legacy_drain_gap = edge.get("drainRailGap")
        drain_gaps = edge.get("drainRailGaps")
        if drain_gaps is None:
            drain_gaps = [] if legacy_drain_gap is None else [legacy_drain_gap]
        elif legacy_drain_gap is not None:
            raise ValueError("Use drainRailGap or drainRailGaps, not both.")
        if not isinstance(drain_gaps, list):
            raise ValueError("Drain rail gaps must be an ordered list.")
        path = [start]
        for index, waypoint in enumerate(waypoints):
            if not isinstance(waypoint, list) or len(waypoint) != 3 or not all(
                isinstance(value, (int, float)) and math.isfinite(value) for value in waypoint
            ):
                raise ValueError("Route waypoint must be a finite [x, y, z] triple at index " + str(index))
            path.append(tuple(float(value) for value in waypoint))
        path.append(end)

        drain_gaps_by_segment = {}
        for drain_gap in drain_gaps:
            if route != "drain" or not isinstance(drain_gap, dict):
                raise ValueError("Drain rail gaps must belong to a drain route edge.")
            if drain_gap.get("side") not in ("left", "right"):
                raise ValueError("Drain rail gap side must be left or right.")
            start_fraction = drain_gap.get("startFraction")
            end_fraction = drain_gap.get("endFraction")
            if (not isinstance(start_fraction, (int, float)) or
                    not isinstance(end_fraction, (int, float)) or
                    not math.isfinite(start_fraction) or not math.isfinite(end_fraction) or
                    not 0 <= start_fraction < end_fraction <= 1):
                raise ValueError("Drain rail gap fractions must be finite and ordered within [0, 1].")
            drain_gap_segment = drain_gap.get("segmentIndex")
            if drain_gap_segment is None:
                if len(path) != 2:
                    raise ValueError("A drain rail gap on a waypointed edge requires segmentIndex.")
                drain_gap_segment = 1
            if (not isinstance(drain_gap_segment, int) or isinstance(drain_gap_segment, bool) or
                    drain_gap_segment < 1 or drain_gap_segment > len(path) - 1):
                raise ValueError("Drain rail gap segmentIndex must reference an authored route segment.")
            if drain_gap_segment in drain_gaps_by_segment:
                raise ValueError("Only one drain rail gap may be authored per route segment.")
            drain_gaps_by_segment[drain_gap_segment] = drain_gap

        for segment_index, (segment_start, segment_end) in enumerate(zip(path, path[1:]), start=1):
            segment_name = (
                "Route_" + route + "_" + edge["from"] + "_" + edge["to"] +
                "_segment_" + str(segment_index)
            )
            add_ramp(segment_name, segment_start, segment_end, width, materials[route])
            points_start = (segment_start[0], segment_start[2])
            points_end = (segment_end[0], segment_end[2])
            segment_suffix = "_" + str(segment_index)
            if route == "ridge":
                guardrail_segments = edge.get("guardrailSegments")
                if guardrail_segments is not None:
                    if (not isinstance(guardrail_segments, list) or
                            any(not isinstance(value, int) or isinstance(value, bool) or
                                value < 1 or value > len(path) - 1
                                for value in guardrail_segments) or
                            len(set(guardrail_segments)) != len(guardrail_segments)):
                        raise ValueError("Ridge guardrailSegments must contain unique valid segment indices.")
                if guardrail_segments is None or segment_index in guardrail_segments:
                    add_rail_along("Ridge gantry guardrail" + segment_suffix, points_start, points_end,
                                   width / 2, min(segment_start[1], segment_end[1]), 1.0, "Metal")
            elif route == "drain":
                rail_base_y = min(segment_start[1], segment_end[1])
                segment_drain_gap = drain_gaps_by_segment.get(segment_index)
                for side, offset in (("left", width / 2), ("right", -width / 2)):
                    rail_name = "Flood drain retaining curb" + segment_suffix
                    if segment_drain_gap and segment_drain_gap["side"] == side:
                        add_rail_along_with_gap(rail_name + " " + side, points_start, points_end,
                                                offset, rail_base_y, 2.2, "Concrete",
                                                segment_drain_gap["startFraction"], segment_drain_gap["endFraction"])
                    else:
                        add_rail_along(rail_name, points_start, points_end,
                                       offset, rail_base_y, 2.2, "Concrete")


def build_node_plazas(layout):
    site_lookup = {site["id"]: site for site in layout["sites"]}
    for node in layout["nodes"]:
        kind = node["kind"]
        x, z, elevation = node["x"], node["z"], node["elevationM"]
        if kind == "objective":
            footprint = site_lookup[node["id"]]["footprint"]
            width, depth = footprint["width"], footprint["depth"]
            material = "Floor"
        elif kind == "spawn":
            width, depth, material = 20, 18, "PaintedMetal"
        elif kind == "control":
            width, depth, material = 28, 22, "Floor"
        elif kind == "entry":
            width, depth, material = 10, 9, "Metal"
        else:
            width, depth, material = 13, 12, "Concrete"
        plaza_footprint = node.get("plazaFootprint")
        if plaza_footprint is not None:
            if (not isinstance(plaza_footprint, dict) or
                    isinstance(plaza_footprint.get("width"), bool) or
                    isinstance(plaza_footprint.get("depth"), bool) or
                    not isinstance(plaza_footprint.get("width"), (int, float)) or
                    not isinstance(plaza_footprint.get("depth"), (int, float)) or
                    not math.isfinite(plaza_footprint["width"]) or
                    not math.isfinite(plaza_footprint["depth"]) or
                    plaza_footprint["width"] <= 0 or plaza_footprint["depth"] <= 0):
                raise ValueError("Node plazaFootprint requires positive finite width and depth.")
            width = float(plaza_footprint["width"])
            depth = float(plaza_footprint["depth"])
        add_box("Node plaza " + node["id"],
                (x, elevation - 0.55, z), (width, 1.1, depth), material, walkable=True)
        add_box("Node marker " + node["id"],
                (x, elevation + 0.05, z), (3.0, 0.12, 3.0), "Signal")


def build_site_a(layout):
    site = next(item for item in layout["sites"] if item["id"] == "site_a")
    fp = site["footprint"]
    x0, z0 = fp["x"], fp["z"]
    x1, z1 = x0 + fp["width"], z0 + fp["depth"]
    base_y, wall_height = 1.0, 14.0
    add_wall_segment("Turbine north wall", (x0, z0), (x1, z0), base_y, wall_height, 1.8)
    add_wall_segment("Turbine south wall", (x0, z1), (x1, z1), base_y, wall_height, 1.8)
    add_wall_segment("Turbine west wall centre", (x0, 15.8), (x0, 29.2), base_y, wall_height, 1.8)
    add_wall_segment("Turbine west wall end", (x0, 35.5), (x0, z1), base_y, wall_height, 1.8)
    add_wall_segment("Turbine east wall upper", (x1, z0), (x1, 18.8), base_y, wall_height, 1.8)
    add_wall_segment("Turbine east wall lower", (x1, 27.2), (x1, z1), base_y, wall_height, 1.8)
    for z in (z0 + 1, z0 + 14, z1 - 1):
        add_box("Turbine roof girder", ((x0 + x1) / 2, base_y + wall_height, z),
                (fp["width"] + 2, 0.9, 1.2), "DarkMetal")
    add_cylinder("Turbine main plinth", (119, 4.2, 23), 5.0, 6.4, "Concrete", 16)
    add_cylinder_blocker_proxies("Turbine main plinth", (119, 4.2, 23), 5.0, 6.4)
    add_cylinder("Turbine upper housing", (119, 8.0, 23), 3.1, 2.0, "Metal", 12)
    add_cylinder_blocker_proxies("Turbine upper housing", (119, 8.0, 23), 3.1, 2.0)
    add_cylinder("Turbine rotor hub", (119, 9.8, 23), 1.6, 1.6, "Warning", 12)
    add_cylinder_blocker_proxies("Turbine rotor hub", (119, 9.8, 23), 1.6, 1.6)
    for angle in range(0, 360, 45):
        rad = math.radians(angle)
        add_box("Turbine radial brace",
                (119 + math.cos(rad) * 3.1, 5.2, 23 + math.sin(rad) * 3.1),
                (0.7, 3.2, 0.7), "DarkMetal", rad)
    for index, entry_id in enumerate(site["entries"]):
        entry = next(node for node in layout["nodes"] if node["id"] == entry_id)
        add_gate("Turbine entry " + str(index + 1),
                 (entry["x"], entry["z"]), base_y, "z", 7.5, 5.5)


def build_site_b(layout):
    site = next(item for item in layout["sites"] if item["id"] == "site_b")
    fp = site["footprint"]
    x0, z0 = fp["x"], fp["z"]
    x1, z1 = x0 + fp["width"], z0 + fp["depth"]
    base_y = 2.0
    add_wall_segment("Spillway north barrier left", (x0, z0), (104.0, z0), base_y, 2.2, 1.5)
    add_wall_segment("Spillway north barrier right", (112.0, z0), (x1, z0), base_y, 2.2, 1.5)
    add_wall_segment("Spillway south barrier left", (x0, z1), (104.0, z1), base_y, 2.2, 1.5)
    add_wall_segment("Spillway south barrier right", (112.0, z1), (x1, z1), base_y, 2.2, 1.5)
    add_wall_segment("Spillway west barrier north of drain gate",
                     (x0, z0), (x0, 99.0), base_y, 2.2, 1.5)
    add_wall_segment("Spillway west barrier south of drain gate",
                     (x0, 107.0), (x0, z1), base_y, 2.2, 1.5)
    add_gate("Spillway west drain gate", (x0, 103.0), base_y,
             "z", 8.0, 2.2, 0.3)
    add_wall_segment("Spillway east barrier north", (x1, z0), (x1, 94.0), base_y, 2.2, 1.5)
    add_wall_segment("Spillway east barrier south", (x1, 102.0), (x1, z1), base_y, 2.2, 1.5)
    for index, entry_id in enumerate(site["entries"]):
        entry = next(node for node in layout["nodes"] if node["id"] == entry_id)
        span = "z" if "perimeter" in entry_id else "x"
        add_gate("Spillway entry " + str(index + 1),
                 (entry["x"], entry["z"]), base_y, span, 7.5, 4.8)
    add_box("Spillway control kiosk", (118, 3.8, 98), (6.5, 3.6, 5.0), "PaintedMetal", blocker=True)
    add_box("Kiosk canopy", (118, 5.9, 98), (8.0, 0.65, 6.2), "Metal", blocker=True)
    add_box("Sluice actuator housing", (127, 3.1, 92), (4.5, 2.6, 6.0), "DarkMetal", blocker=True)
    add_box("Raised sluice control island", (126, 2.7, 105), (8.0, 1.4, 5.0), "Concrete", blocker=True)


def build_central_court():
    banks = [
        (63, 2.5, 53, 9.0, 4.0, 6.0),
        (82, 2.5, 66, 8.0, 4.0, 5.5),
        (91, 2.1, 52, 6.5, 3.2, 5.0),
    ]
    for index, (x, y, z, width, height, depth) in enumerate(banks):
        add_box("Transformer bank base " + str(index), (x, y, z),
                (width, height, depth), "DarkMetal", blocker=True)
        add_box("Transformer bank face " + str(index),
                (x, y + height * 0.46, z + depth / 2 + 0.08),
                (width * 0.72, height * 0.18, 0.16), "Signal")
        for offset in (-width * 0.30, -width * 0.10, width * 0.10, width * 0.30):
            add_box("Transformer cooling fin",
                    (x + offset, y + 0.25, z - depth / 2 - 0.12),
                    (0.22, height * 0.72, 0.32), "Metal")
            # Matching rear fins give the bank a readable industrial profile from either route.
            add_box("Transformer rear cooling fin",
                    (x + offset, y + 0.25, z + depth / 2 + 0.12),
                    (0.22, height * 0.72, 0.32), "Metal")
        # High-voltage insulator stacks and bus rails are visual-only details.
        # They remain untagged so they cannot silently enter player collision exports.
        for offset in (-width * 0.28, 0.0, width * 0.28):
            add_cylinder("Transformer ceramic insulator base",
                         (x + offset, y + height + 0.34, z), 0.34, 0.68, "PaintedMetal", 8)
            add_cylinder("Transformer ceramic insulator crown",
                         (x + offset, y + height + 0.78, z), 0.22, 0.24, "Rubber", 8)
        add_box("Transformer busbar front",
                (x, y + height + 0.94, z - depth * 0.20),
                (width * 0.78, 0.18, 0.22), "Warning")
        add_box("Transformer busbar rear",
                (x, y + height + 0.94, z + depth * 0.20),
                (width * 0.78, 0.18, 0.22), "Warning")
    add_box("Switch court overhead gantry", (76, 9.0, 60), (26, 0.7, 1.2), "Metal", blocker=True)
    for x in (64, 88):
        add_box("Switch court gantry support", (x, 4.5, 60), (0.9, 9, 0.9), "DarkMetal", blocker=True)
    for x, z, yaw in ((55, 68, 18), (95, 73, -18), (69, 48, -12), (90, 46, 15)):
        add_box("Switch court angled cover", (x, 1.25, z), (6.0, 2.5, 2.6),
                "Concrete", math.radians(yaw), blocker=True)


def build_spawn_pockets(layout):
    for spawn_id in ("attacker_spawn", "defender_spawn"):
        node = next(n for n in layout["nodes"] if n["id"] == spawn_id)
        x, z, y = node["x"], node["z"], node["elevationM"]
        add_box(spawn_id + " protected backstop", (x, y + 2.0, z - 8),
                (20, 4.0, 1.6), "Concrete", blocker=True)
        for side in (-1, 1):
            add_box(spawn_id + " side cheek", (x + side * 9, y + 1.7, z),
                    (1.4, 3.4, 15), "DarkMetal", blocker=True)
        add_box(spawn_id + " floor marker", (x, y + 0.12, z),
                (6, 0.18, 6), "Signal")


def build_landmarks():
    # The dam stays visually continuous, but a controlled service portal
    # connects the defender apron to the west side without deleting the wall.
    add_box("Kestrel dam face", (147, 9, 53), (3.0, 19.0, 30.0), "Concrete", blocker=True)
    add_box("Kestrel dam face south", (147, 9, 81), (3.0, 19.0, 10.0), "Concrete", blocker=True)
    add_box("Kestrel dam service header", (147, 12.0, 72), (3.0, 13.0, 8.0), "Concrete", blocker=True)
    add_gate("Defender dam service gate", (147, 72), 0, "z", 8.0, 5.5)
    for z in (43, 54, 66, 78):
        add_box("Dam buttress", (144.6, 5.5, z), (4.0, 11.0, 2.4), "DarkMetal", blocker=True)
    # West-facing flood-level gauge: a readable landmark from the lower deck.
    add_box("Dam flood gauge backplate", (145.32, 9.0, 47.0), (0.14, 10.8, 2.0), "DarkMetal")
    add_box("Dam flood gauge signal column", (145.20, 8.6, 47.0), (0.10, 7.2, 0.34), "Signal")
    for y in (4.0, 5.5, 7.0, 8.5, 10.0, 11.5, 13.0, 14.5):
        add_box("Dam flood gauge tick", (145.17, y, 47.75), (0.12, 0.10, 0.72), "Warning")
    # Repeated maintenance status plates establish scale and give the dam a human-built rhythm.
    for z in (60.0, 74.0):
        add_box("Dam maintenance plate", (145.30, 13.0, z), (0.16, 2.2, 3.8), "PaintedMetal")
        add_box("Dam maintenance plate signal", (145.18, 13.0, z - 1.25), (0.10, 1.15, 0.22), "Signal")
        for y in (12.25, 13.0, 13.75):
            add_box("Dam maintenance plate marking", (145.17, y, z + 0.35), (0.10, 0.09, 1.45), "Warning")
    add_box("High ridge service mast foot", (55, 6.4245, 14), (4.5, 2.4, 4.5), "DarkMetal", blocker=True)
    add_box("High ridge service mast", (55, 13.8745, 14), (0.9, 12.5, 0.9), "Metal", blocker=True)
    for y in (10.0, 14.5, 18.0):
        add_box("Ridge mast crossbar", (55, y, 14), (5.5, 0.35, 0.35), "Warning", blocker=True)
    add_box("Flood drain overhead lintel", (64, -0.1, 104), (18, 0.6, 2.2), "DarkMetal")
    # The sluice kiosk receives a compact instrument fascia; the existing kiosk remains cover.
    add_box("Sluice kiosk instrument fascia", (118, 4.25, 100.58), (3.4, 1.25, 0.12), "DarkMetal")
    add_box("Sluice kiosk status strip", (118, 4.18, 100.49), (2.6, 0.16, 0.08), "Signal")
    for x in (117.0, 117.6, 118.2, 118.8, 119.4):
        add_box("Sluice kiosk instrument mark", (x, 4.55, 100.48), (0.10, 0.22, 0.08), "Warning")
    for x, z in ((61, 52), (65, 52), (85, 65), (89, 65)):
        add_cylinder("Machinery isolator", (x, 0.55, z), 0.42, 0.7, "Rubber", 10)




def import_cc0_visual_prop(slug, display_name, author, source_url,
                           relative_gltf_path, position, yaw, scale, material_name):
    """Import one retained CC0 static prop and fold it into an existing material batch."""
    if material_name not in MATERIALS:
        raise ValueError("Unknown Kestrel prop material: " + material_name)

    gltf_path = ROOT / "public" / "assets" / "m07" / relative_gltf_path
    if not gltf_path.is_file():
        raise FileNotFoundError("Missing retained CC0 prop glTF: " + str(gltf_path))

    before = {obj.as_pointer() for obj in bpy.data.objects}
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.import_scene.gltf(filepath=str(gltf_path))
    imported = [obj for obj in bpy.data.objects if obj.as_pointer() not in before]
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("CC0 prop import produced no mesh geometry: " + slug)

    # Preserve full imported hierarchy transforms before detaching mesh objects.
    mesh_world = [(obj, obj.matrix_world.copy()) for obj in meshes]
    placement = (
        Matrix.Translation(Vector(game_to_blender(position))) @
        Matrix.Rotation(float(yaw), 4, "Z") @
        Matrix.Scale(float(scale), 4)
    )

    triangle_count = 0
    name_prefix = "CC0 " + slug.replace("_", " ")
    for mesh_obj, world_matrix in mesh_world:
        if not mesh_obj.data.uv_layers:
            raise RuntimeError("CC0 prop is missing UV coordinates: " + mesh_obj.name)
        if len(mesh_obj.data.uv_layers[0].data) != len(mesh_obj.data.loops):
            raise RuntimeError("CC0 prop has incomplete UV coordinates: " + mesh_obj.name)

        mesh_obj.data = mesh_obj.data.copy()
        mesh_obj.data.transform(placement @ world_matrix)
        mesh_obj.parent = None
        mesh_obj.matrix_world = Matrix.Identity(4)
        mesh_obj.name = name_prefix + " " + mesh_obj.name
        mesh_obj.data.name = name_prefix + " mesh"

        # One of the map's existing materials per mesh keeps the eight-batch limit.
        mesh_obj.data.materials.clear()
        mesh_obj.data.materials.append(MATERIALS[material_name])
        for polygon in mesh_obj.data.polygons:
            polygon.material_index = 0
            triangle_count += max(0, len(polygon.vertices) - 2)
        mesh_obj.data.update()
        OBJECTS.append(mesh_obj)

    # Imported empty parent nodes are redundant after baking world transforms.
    for obj in imported:
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)

    if triangle_count <= 0:
        raise RuntimeError("CC0 prop has no triangles after import: " + slug)

    INTEGRATED_PROPS.append({
        "slug": slug,
        "name": display_name,
        "author": author,
        "license": "CC0 1.0 Universal",
        "sourceUrl": source_url,
        "sourceGltf": "public/assets/m07/" + relative_gltf_path,
        "triangleCount": triangle_count,
        "runtimeMaterial": material_name,
        "collisionTagged": False,
    })
    print("ZERO_HOUR_KESTREL_CC0_PROP " + json.dumps({
        "slug": slug,
        "meshObjects": len(meshes),
        "triangles": triangle_count,
        "runtimeMaterial": material_name,
    }, sort_keys=True))
    return triangle_count


def build_location_art_details():
    """Add restrained, visual-only industrial architecture using the existing eight material batches."""
    detail_start = len(OBJECTS)

    # Turbine Hall: tall wall ribs and overhead trusses establish the room's
    # 14 m scale without adding a continuous roof or reducing entry clearance.
    for index, x in enumerate((105.0, 112.0, 119.0, 126.0, 130.0), start=1):
        add_box("Turbine hall north rib " + str(index),
                (x, 7.5, 10.18), (0.42, 12.8, 0.42), "DarkMetal")
        add_box("Turbine hall south rib " + str(index),
                (x, 7.5, 36.82), (0.42, 12.8, 0.42), "DarkMetal")
    for index, x in enumerate((108.0, 118.0, 128.0), start=1):
        add_box("Turbine hall roof truss " + str(index),
                (x, 14.35, 23.5), (0.72, 0.62, 25.0), "Metal")
        add_box("Turbine hall roof tie " + str(index),
                (x, 13.9, 23.5), (0.34, 0.22, 24.4), "DarkMetal")

    # Exposed service conduit follows the south wall, safely outside all
    # authored player routes. Brackets and access panels remain visual-only.
    add_box("Turbine hall service conduit upper",
            (117.0, 4.55, 36.38), (22.0, 0.24, 0.24), "Metal")
    add_box("Turbine hall service conduit lower",
            (117.0, 4.05, 36.38), (22.0, 0.16, 0.16), "DarkMetal")
    for index, x in enumerate((107.0, 112.0, 117.0, 122.0, 127.0), start=1):
        add_box("Turbine hall conduit bracket " + str(index),
                (x, 4.3, 36.15), (0.22, 0.76, 0.34), "PaintedMetal")
    add_box("Turbine hall maintenance cabinet",
            (129.9, 5.0, 34.7), (1.25, 2.25, 0.22), "PaintedMetal")
    add_box("Turbine hall cabinet status strip",
            (129.76, 5.65, 34.55), (0.08, 0.16, 0.72), "Signal")
    for y in (4.25, 4.65, 5.05):
        add_box("Turbine hall cabinet indicator",
                (129.75, y, 34.55), (0.08, 0.08, 0.24), "Warning")

    # Transformer foundations, face louvers and the upper busbar frame give
    # each bank a layered electrical identity while preserving the cover OBBs.
    banks = (
        (63.0, 2.5, 53.0, 9.0, 4.0, 6.0),
        (82.0, 2.5, 66.0, 8.0, 4.0, 5.5),
        (91.0, 2.1, 52.0, 6.5, 3.2, 5.0),
    )
    for bank_index, (x, y, z, width, height, depth) in enumerate(banks, start=1):
        add_box("Transformer bank service footing " + str(bank_index),
                (x, 0.32, z), (width + 0.55, 0.32, depth + 0.55), "Concrete")
        face_z = z + depth / 2 + 0.19
        for louver_index, offset in enumerate((-0.30, -0.10, 0.10, 0.30), start=1):
            add_box("Transformer bank face louver " + str(bank_index) + "_" + str(louver_index),
                    (x + width * offset, y + height * 0.46, face_z),
                    (0.12, max(0.42, height * 0.12), 0.08), "Metal")
        add_box("Transformer bank service label " + str(bank_index),
                (x, y + height * 0.46 + 0.48, face_z),
                (width * 0.24, 0.12, 0.08), "Warning")

    for rail_index, z in enumerate((55.5, 60.0, 64.5), start=1):
        add_box("Switch court upper busbar " + str(rail_index),
                (76.0, 10.1, z), (25.0, 0.20, 0.20), "DarkMetal")
    for index, x in enumerate((68.0, 76.0, 84.0), start=1):
        add_cylinder("Switch court busbar insulator " + str(index),
                     (x, 10.55, 60.0), 0.24, 0.72, "PaintedMetal", 8)
        add_box("Switch court busbar saddle " + str(index),
                (x, 10.25, 60.0), (0.75, 0.16, 1.0), "Metal")

    # Flood Drain: twin raised service pipes stay outside the 7 m route deck.
    # The 2.4 m underside clearance keeps the narrow lane readable and clear.
    drain_yaw = math.atan2(6.0, 30.0)
    for index, (y, z_offset) in enumerate(((-0.55, 0.0), (-0.18, 0.82)), start=1):
        add_box("Flood drain high-level service pipe " + str(index),
                (79.82, y, 105.20 + z_offset), (30.8, 0.20, 0.20),
                "DarkMetal" if index == 1 else "Metal", drain_yaw)
    for index, t in enumerate((0.14, 0.32, 0.50, 0.68, 0.86), start=1):
        x = 64.0 + 30.0 * t + 0.82
        z = 104.0 - 6.0 * t + 4.12
        add_box("Flood drain pipe hanger " + str(index),
                (x, -0.42, z), (0.28, 0.62, 0.34), "PaintedMetal")

    # Spillway Control: vertical dam-face stiffeners, expansion joints and
    # downpipes make the dam read as engineered concrete rather than a flat wall.
    for index, z in enumerate((44.0, 52.0, 60.0, 68.0, 76.0, 84.0), start=1):
        add_box("Dam face vertical stiffener " + str(index),
                (145.43, 9.0, z), (0.16, 17.0, 0.42), "Concrete")
    for index, y in enumerate((4.0, 9.0, 14.0), start=1):
        add_box("Dam face expansion joint " + str(index),
                (145.38, y, 65.0), (0.18, 0.16, 48.0), "DarkMetal")
    for index, z in enumerate((43.5, 87.0), start=1):
        add_box("Dam face service downpipe " + str(index),
                (145.20, 8.0, z), (0.22, 13.0, 0.22), "Metal")
        for band_index, y in enumerate((3.0, 7.0, 11.0, 15.0), start=1):
            add_box("Dam downpipe clamp " + str(index) + "_" + str(band_index),
                    (145.02, y, z), (0.48, 0.18, 0.48), "PaintedMetal")

    # Artist-authored service props add scale and recognizable facility detail.
    # Their meshes are visual-only and deliberately receive no collision tags.
    import_cc0_visual_prop(
        "utility_box_02", "Utility Box 02", "James Ray Cock",
        "https://polyhaven.com/a/utility_box_02",
        "utility_box_02/utility_box_02.gltf",
        (124.5, 1.0, 37.02), math.pi, 1.0, "PaintedMetal"
    )
    import_cc0_visual_prop(
        "fire_alarm", "Fire Alarm", "Slinc",
        "https://polyhaven.com/a/fire_alarm",
        "fire_alarm/fire_alarm.gltf",
        (114.5, 3.2, 10.82), 0.0, 4.0, "Warning"
    )
    import_cc0_visual_prop(
        "security_light", "Security Light", "Maximilian Schuster",
        "https://polyhaven.com/a/security_light",
        "security_light/security_light.gltf",
        (131.08, 8.2, 15.4), -math.pi / 2, 1.5, "Metal"
    )

    detail_objects = OBJECTS[detail_start:]
    if not detail_objects:
        raise RuntimeError("Kestrel location art pass produced no visual details.")
    if any(obj.get("zero_hour_walkable") or obj.get("zero_hour_blocker_box")
           for obj in detail_objects):
        raise RuntimeError("Kestrel visual details must never enter walkable or blocker exports.")
    if len(MATERIALS) != 8 or set(MATERIALS) != set(MATERIAL_SPECS):
        raise RuntimeError("Kestrel art pass must keep the existing eight material batches.")
    required = (
        "Turbine hall north rib",
        "Turbine hall roof truss",
        "Transformer bank service footing",
        "Switch court upper busbar",
        "Flood drain high-level service pipe",
        "Dam face vertical stiffener",
        "CC0 utility box 02",
        "CC0 fire alarm",
        "CC0 security light",
    )
    missing = [prefix for prefix in required
               if not any(obj.name.startswith(prefix) for obj in detail_objects)]
    if missing:
        raise RuntimeError("Kestrel art pass is missing required location details: " + ", ".join(missing))
    print("ZERO_HOUR_KESTREL_ART " + json.dumps({
        "visualDetailObjects": len(detail_objects),
        "materialBatches": len(MATERIALS),
        "integratedProps": [prop["slug"] for prop in INTEGRATED_PROPS],
        "collisionTaggedDetails": 0,
        "categories": ["Turbine Hall", "Transformer Court", "Flood Drain", "Spillway Control"],
    }, sort_keys=True))



def export_walkable_surfaces():
    """Export collision walkable tops before render meshes are joined by material.

    Coordinates in the JSON use the runtime's Y-up (x, y, z) convention.
    Only explicitly tagged route decks and node plazas are exported. Decorative
    geometry is never inferred to be walkable from its material or appearance.
    """
    triangles = []
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.get("zero_hour_walkable"):
            continue
        mesh = obj.data
        mesh.update()
        top_face_index = obj.get("zero_hour_walkable_face_index")
        for polygon in mesh.polygons:
            # The builder explicitly identifies the top face: face 1 for boxes,
            # face 0 for sloped route decks. Never infer it from material/normals.
            if polygon.index != top_face_index:
                continue
            indices = list(polygon.vertices)
            if len(indices) < 3:
                continue
            # Authored top surfaces are convex quads; a fan is deterministic.
            for index in range(1, len(indices) - 1):
                points = [mesh.vertices[indices[k]].co for k in (0, index, index + 1)]
                triangles.append([
                    [round(float(point.x), 5), round(float(point.z), 5), round(float(-point.y), 5)]
                    for point in points
                ])
    if not triangles:
        raise RuntimeError("Kestrel collision export found no explicitly tagged walkable surfaces.")
    output = {
        "schemaVersion": 1,
        "mapId": "kestrel-lock",
        "coordinateSystem": "Y-up; metres; x east, z south",
        "source": "Explicit walkable tags on original Blender route decks and node plazas",
        "triangleCount": len(triangles),
        "triangles": triangles,
    }
    path = RUNTIME_DIR / "kestrel_lock_collision.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8")
    print("ZERO_HOUR_KESTREL_COLLISION " + json.dumps({
        "file": str(path), "triangleCount": len(triangles),
        "walkableObjects": sum(1 for obj in bpy.data.objects if obj.type == "MESH" and obj.get("zero_hour_walkable")),
    }, sort_keys=True))


def export_blocker_boxes():
    """Export explicitly tagged structural/cover OBBs in Y-up metre coordinates."""
    boxes = list(BLOCKER_PROXIES)
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.get("zero_hour_blocker_box"):
            continue
        boxes.append({
            "name": obj.name,
            "center": [round(float(value), 5) for value in obj["zero_hour_blocker_center"]],
            "halfExtents": [round(float(value), 5) for value in obj["zero_hour_blocker_half_extents"]],
            "yaw": round(float(obj["zero_hour_blocker_yaw"]), 7),
        })
    if not boxes:
        raise RuntimeError("Kestrel blocker export found no explicitly tagged boxes.")
    output = {
        "schemaVersion": 1,
        "mapId": "kestrel-lock",
        "coordinateSystem": "Y-up; metres; x east, z south",
        "source": "Explicit structural and cover blocker tags plus conservative OBB proxies for cylindrical turbine equipment",
        "boxCount": len(boxes),
        "boxes": boxes,
    }
    path = RUNTIME_DIR / "kestrel_lock_blockers.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8")
    print("ZERO_HOUR_KESTREL_BLOCKERS " + json.dumps({
        "file": str(path), "boxCount": len(boxes)
    }, sort_keys=True))


def join_material_batches():
    batches = []
    for name in MATERIAL_SPECS:
        # bpy.ops.object.join() removes its source objects. Re-scan Blender's
        # live datablock collection instead of dereferencing stale wrappers
        # retained in OBJECTS from earlier material batches.
        members = [obj for obj in bpy.data.objects
                   if obj.type == "MESH" and obj.data.materials and obj.data.materials[0].name == name]
        if not members:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in members:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = members[0]
        bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        joined.name = "Kestrel_" + name
        joined.data.name = "Kestrel_" + name + "_mesh"
        bm = bmesh.new()
        bm.from_mesh(joined.data)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(joined.data)
        bm.free()
        joined.data.validate(verbose=True)
        joined.data.update()
        if not joined.data.uv_layers or len(joined.data.uv_layers[0].data) != len(joined.data.loops):
            raise RuntimeError("Kestrel material batch is missing complete UV coordinates: " + joined.name)
        batches.append(joined)
    if not 6 <= len(batches) <= 8:
        raise RuntimeError("Kestrel greybox must export six to eight material batches; got " + str(len(batches)))
    return batches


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
    gltf = json.loads(GLTF_PATH.read_text(encoding="utf-8"))
    accessors = gltf.get("accessors", [])
    triangles = 0
    primitive_count = 0
    missing_uv_primitives = []
    for mesh in gltf.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            if primitive.get("mode", 4) != 4:
                continue
            accessor = accessors[primitive["indices"]] if "indices" in primitive else accessors[primitive["attributes"]["POSITION"]]
            triangles += accessor["count"] // 3
            primitive_count += 1
            if "TEXCOORD_0" not in primitive.get("attributes", {}):
                missing_uv_primitives.append(mesh.get("name", "unnamed"))
    if missing_uv_primitives:
        raise RuntimeError("Kestrel glTF primitives are missing TEXCOORD_0: " + ", ".join(missing_uv_primitives))
    if not 1000 <= triangles <= 40000 or primitive_count > 8:
        raise RuntimeError("Kestrel greybox static budget exceeded: " +
                           str(triangles) + " triangles / " + str(primitive_count) + " primitives.")
    if gltf.get("images"):
        raise RuntimeError("Kestrel greybox must not add external texture dependencies in this preview build.")
    entry_count = sum(len(site.get("entries", [])) for site in layout["sites"])
    manifest = {
        "schemaVersion": 1,
        "milestone": "M1.4",
        "mapId": layout["id"],
        "name": "Kestrel Lock — competitive-map greybox",
        "assetOrigin": "Original Blender geometry plus retained CC0 Poly Haven prop meshes",
        "runtimeRenderer": "Babylon.js 9.38.1 / WebGL 1",
        "playable": False,
        "collisionData": "kestrel_lock_collision.json",
        "collisionDataSchemaVersion": 1,
        "collisionDataIsWalkableSurfaceOnly": True,
        "blockerData": "kestrel_lock_blockers.json",
        "blockerDataSchemaVersion": 1,
        "blockerDataShape": "oriented-boxes",
        "previewOnlyReason": "Kestrel has CI-tested ten-player 5v5, server-authoritative movement, rounds, relay objectives, ready-up and a shared synchronized round countdown. The authored route graph passes 29/29 edge checks and selected production-spawn ingress passes 35/35 route cases. Kestrel remains a greybox preview: complete map-wide obstacle/shot-occlusion coverage, live objective acceptance from production spawns, first-person sightline review, production deployment and physical PC/Android validation are not accepted.",
        "layoutFile": "maps/kestrel-lock/layout.json",
        "dimensions": layout["dimensions"],
        "routeCount": len(layout["routes"]),
        "routeEdgeCount": len(layout["edges"]),
        "nodeCount": len(layout["nodes"]),
        "siteCount": len(layout["sites"]),
        "entryCount": entry_count,
        "assets": [{
            "name": "Kestrel Lock greybox",
            "gltfFile": GLTF_PATH.name,
            "blendSource": BLEND_PATH.name,
            "meshCount": len(gltf.get("meshes", [])),
            "primitiveDrawCalls": primitive_count,
            "triangleCount": triangles,
            "materialNames": list(MATERIAL_SPECS),
            "moduleCount": 8,
            "routeNodeCount": len(layout["nodes"]),
            "routeEdgeCount": len(layout["edges"]),
            "referencedImages": 0,
            "license": "Original project geometry plus CC0 1.0 Universal Poly Haven prop meshes; no runtime external images",
            "integratedProps": INTEGRATED_PROPS,
        "environmentBackdrop": {
            "version": 1,
            "visualOnly": True,
            "outsidePlayableBoundary": True,
            "features": [
                "north reservoir and ripples",
                "faceted north/west/south/east valley escarpments",
                "downstream overflow sheet and stilling basin",
            ],
            "usesExistingMaterialBatches": True,
            "addsRuntimeLights": False,
        },
        }],
    }
    (RUNTIME_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    credits = [
        "# Kestrel Lock — original Blender greybox",
        "",
        "This is a project-authored M1.4 static greybox preview generated from maps/kestrel-lock/layout.json.",
        "Editable source: source-assets/m1.4/kestrel_lock_greybox.blend.",
        "WebGL 1 runtime: public/assets/kestrel/kestrel_lock_greybox.gltf and its binary buffer.",
        "Three retained CC0 1.0 Universal Poly Haven models are integrated as static geometry: Utility Box 02 (James Ray Cock), Fire Alarm (Slinc), and Security Light (Maximilian Schuster). Original artist source projects and full credits remain under source-assets/polyhaven/m07/. Runtime prop meshes use the existing eight Kestrel material families.",
        "No additional runtime texture images or CDN dependencies are introduced by this prop pass.",
        "Kestrel has a CI-tested ten-player 5v5 roster, server-authoritative fictional pulse damage, team-wipe/time/forfeit rounds, squad scoring, authored-spawn respawns and two server-owned relay objectives. Live WebSocket tests verify attackers restore and defenders isolate both sites from test-seeded active relays; same-round attacker restore, withdrawal and defender counterplay at both sites use authoritative movement and near-site test-only spawn fixtures. Separately, CI verifies 29/29 authored route polylines and 35/35 fixed-heading production-spawn ingress cases across seven route variants. This confirms selected route access from every team spawn to both sites, not live objective play from those spawns. It is not a playable competitive match: ready-up, matchmaking and production acceptance remain unverified, while complete collision/shot-occlusion coverage is incomplete.",
        "Explicit walkable route-deck and node-plaza triangles are exported to public/assets/kestrel/kestrel_lock_collision.json.",
        "Explicit structural and cover blocker boxes are exported to public/assets/kestrel/kestrel_lock_blockers.json.",
        "Walkable and blocker geometry is exported and used by shared authoritative/predicted 3D movement. Continuous swept blocker collision, Kestrel ready-up and the shared round countdown are implemented and CI-tested. Complete obstacle/shot-occlusion coverage, full live objective validation from production spawns, deployment and physical-device validation remain future work.",
        "",
        "Route graph nodes: " + str(len(layout["nodes"])),
        "Route graph edges: " + str(len(layout["edges"])),
        "Objective entries: " + str(entry_count),
        "Material batches: " + str(len(gltf.get("meshes", []))),
        "Triangle count: " + str(triangles),
        "",
    ]
    (SOURCE_DIR / "ASSET_CREDITS.md").write_text("\n".join(credits), encoding="utf-8")
    print("ZERO_HOUR_KESTREL_BUILD " + json.dumps({
        "blend": str(BLEND_PATH),
        "gltf": str(GLTF_PATH),
        "meshCount": len(gltf.get("meshes", [])),
        "primitiveDrawCalls": primitive_count,
        "triangles": triangles,
        "integratedPropCount": len(INTEGRATED_PROPS),
        "integratedPropTriangles": sum(prop["triangleCount"] for prop in INTEGRATED_PROPS),
        "routeNodes": len(layout["nodes"]),
        "routeEdges": len(layout["edges"]),
        "siteEntries": entry_count,
        "playable": False,
    }, sort_keys=True))


def main():
    layout = json.loads(LAYOUT_PATH.read_text(encoding="utf-8"))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    create_materials()
    build_boundary(layout)
    build_node_plazas(layout)
    build_route_network(layout)
    build_site_a(layout)
    build_site_b(layout)
    build_central_court()
    build_spawn_pockets(layout)
    build_landmarks()
    build_location_art_details()
    build_environment_backdrop()
    export_walkable_surfaces()
    export_blocker_boxes()
    batches = join_material_batches()
    export_scene(layout, batches)


if __name__ == "__main__":
    main()
