#!/usr/bin/env python3
"""Independent topology test for M0.9 tapered covers and game-space axes."""
from __future__ import annotations
import importlib.util
from pathlib import Path
import bmesh

SCRIPT = Path(__file__).with_name("build-m09-environment-blender.py")
SPEC = importlib.util.spec_from_file_location("m09_environment_generator", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("Could not load M0.9 environment generator.")
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)

def main():
    GENERATOR.setup()
    try:
        GENERATOR.wedge("Taper topology test", (1.0, 2.0, 3.0), (2.0, 1.0, 1.5),
                        "Concrete", 0.75, 0.0, 0.0)
        bm = GENERATOR.BMS["Concrete"]
        if len(bm.verts) != 8 or len(bm.faces) != 6:
            raise RuntimeError("Wedge topology invalid.")
        coords = [v.co for v in bm.verts]
        actual = (max(v.x for v in coords) - min(v.x for v in coords),
                  max(v.y for v in coords) - min(v.y for v in coords),
                  max(v.z for v in coords) - min(v.z for v in coords))
        expected = (1.75, 1.5, 1.0)
        if any(abs(a - b) > 1e-5 for a, b in zip(actual, expected)):
            raise RuntimeError(f"Wedge axis/taper mismatch: expected={expected}, actual={actual}.")
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        if any(face.normal.length < 0.99 for face in bm.faces):
            raise RuntimeError("Wedge normal validation failed.")
        print("M09_WEDGE_TOPOLOGY_TEST passed.")
    finally:
        for item in GENERATOR.BMS.values():
            if item.is_valid:
                item.free()

if __name__ == "__main__":
    main()
