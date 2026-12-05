#!/usr/bin/env python3
"""Independent topology regression test for the M0.8 Blender geometry helpers."""
from __future__ import annotations
import importlib.util
from pathlib import Path

import bmesh

SCRIPT = Path(__file__).with_name("build-m08-environment-blender.py")
SPEC = importlib.util.spec_from_file_location("m08_environment_generator", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("Could not load M0.8 Blender environment generator.")
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)


def main():
    GENERATOR.setup()
    try:
        GENERATOR._append_box("Concrete", (1, 2, 3), (2, 1, 3), 0.0, 0.0)
        box_bm = GENERATOR.BMS["Concrete"]
        if (len(box_bm.verts), len(box_bm.edges), len(box_bm.faces)) != (8, 12, 6):
            raise RuntimeError("Box regression failed: expected an 8-vertex, 12-edge, 6-face cube.")
        if any(face.material_index != 0 for face in box_bm.faces):
            raise RuntimeError("Box material assignment regression failed.")

        def bounds(bm):
            coordinates = [vertex.co for vertex in bm.verts]
            return tuple(
                max(getattr(point, axis) for point in coordinates)
                - min(getattr(point, axis) for point in coordinates)
                for axis in ("x", "y", "z")
            )

        def center(bm):
            coordinates = [vertex.co for vertex in bm.verts]
            count = len(coordinates)
            return tuple(
                sum(getattr(point, axis) for point in coordinates) / count
                for axis in ("x", "y", "z")
            )

        box_extent = bounds(box_bm)
        box_center = center(box_bm)
        if any(abs(actual - expected) > 1e-5 for actual, expected in zip(box_extent, (2, 3, 1))):
            raise RuntimeError(f"Game-to-Blender box axis conversion failed: extents={box_extent}.")
        if any(abs(actual - expected) > 1e-5 for actual, expected in zip(box_center, (1, -3, 2))):
            raise RuntimeError(f"Game-to-Blender box location conversion failed: center={box_center}.")

        GENERATOR.cylinder("Primitive regression", (0, 0, 0), 0.25, 1.0,
                           "Metal", (0.0, 0.0, 0.0), 8)
        cylinder_bm = GENERATOR.BMS["Metal"]
        if len(cylinder_bm.verts) < 16 or len(cylinder_bm.faces) < 10:
            raise RuntimeError(
                f"Cylinder regression failed: {len(cylinder_bm.verts)} vertices / "
                f"{len(cylinder_bm.faces)} faces."
            )
        if any(face.material_index != 0 for face in cylinder_bm.faces):
            raise RuntimeError("Cylinder material assignment regression failed.")
        cylinder_extent = bounds(cylinder_bm)
        if any(abs(actual - expected) > 1e-5 for actual, expected in zip(cylinder_extent, (0.5, 1.0, 0.5))):
            raise RuntimeError(f"Game-space cylinder axis conversion failed: extents={cylinder_extent}.")

        for bm in (box_bm, cylinder_bm):
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            bm.normal_update()
            if any(face.normal.length < 0.99 for face in bm.faces):
                raise RuntimeError("Primitive normal validation failed.")

        print("M08_BLENDER_PRIMITIVE_TEST passed: cube/cylinder topology, Y-up game axes, Blender Z-up conversion, normals and materials.")
    finally:
        for bm in GENERATOR.BMS.values():
            if bm.is_valid:
                bm.free()


if __name__ == "__main__":
    main()
