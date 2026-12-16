#!/usr/bin/env python3
"""Build Kestrel Lock and verify geometry, walkable-surface and blocker exports."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build-kestrel-greybox-blender.py"
RUNTIME_DIR = ROOT / "public" / "assets" / "kestrel"
BLEND_PATH = ROOT / "source-assets" / "m1.4" / "kestrel_lock_greybox.blend"
COLLISION_PATHS = (
    RUNTIME_DIR / "kestrel_lock_collision.json",
    RUNTIME_DIR / "kestrel_lock_blockers.json",
)


def main() -> int:
    blender = shutil.which("blender")
    if not blender:
        raise RuntimeError("Blender is required to build the Kestrel Lock greybox.")

    result = subprocess.run(
        [blender, "--background", "--factory-startup", "--python-exit-code", "1",
         "--python", str(SCRIPT)],
        check=False, text=True, capture_output=True
    )
    if result.stdout:
        sys.stdout.write(result.stdout)
    if result.stderr:
        sys.stderr.write(result.stderr)
    if result.returncode:
        raise RuntimeError("Kestrel Lock greybox build failed with exit code " + str(result.returncode))

    marker = next((line for line in result.stdout.splitlines()
                   if line.startswith("ZERO_HOUR_KESTREL_BUILD ")), None)
    if marker is None:
        raise RuntimeError("Blender exited successfully without emitting the Kestrel build completion marker.")
    try:
        build = json.loads(marker.split(" ", 1)[1])
    except (IndexError, json.JSONDecodeError) as error:
        raise RuntimeError("Kestrel build completion marker is malformed.") from error

    expected_files = (
        BLEND_PATH,
        RUNTIME_DIR / "kestrel_lock_greybox.gltf",
        RUNTIME_DIR / "kestrel_lock_collision.json",
        RUNTIME_DIR / "kestrel_lock_blockers.json",
        RUNTIME_DIR / "manifest.json",
    )
    for path in expected_files:
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError("Kestrel build did not create a non-empty required asset: " + str(path))

    collision = json.loads((RUNTIME_DIR / "kestrel_lock_collision.json").read_text(encoding="utf-8"))
    blockers = json.loads((RUNTIME_DIR / "kestrel_lock_blockers.json").read_text(encoding="utf-8"))
    manifest = json.loads((RUNTIME_DIR / "manifest.json").read_text(encoding="utf-8"))
    if (collision.get("schemaVersion") != 1 or
            collision.get("mapId") != "kestrel-lock" or
            collision.get("coordinateSystem") != "Y-up; metres; x east, z south" or
            collision.get("triangleCount") != 160 or
            collision.get("triangleCount") != len(collision.get("triangles", []))):
        raise RuntimeError("Kestrel walkable-surface export failed its versioned geometry contract.")
    expected_mast_blockers = {
        "High ridge service mast foot": ([55, 7.2, 14], [2.25, 1.2, 2.25]),
        "High ridge service mast": ([55, 13.5, 14], [0.45, 6.25, 0.45]),
        "Ridge mast crossbar": ([55, 10, 14], [2.75, 0.175, 0.175]),
        "Ridge mast crossbar.001": ([55, 14.5, 14], [2.75, 0.175, 0.175]),
        "Ridge mast crossbar.002": ([55, 18, 14], [2.75, 0.175, 0.175]),
    }
    actual_mast_blockers = {box.get("name"): box for box in blockers.get("boxes", [])
                            if box.get("name") in expected_mast_blockers}
    if len(actual_mast_blockers) != len(expected_mast_blockers):
        raise RuntimeError("Kestrel collision export is missing one or more ridge mast blockers.")
    for name, (center, half_extents) in expected_mast_blockers.items():
        box = actual_mast_blockers[name]
        if box.get("center") != center or box.get("halfExtents") != half_extents or box.get("yaw") != 0:
            raise RuntimeError("Kestrel ridge mast blocker has incorrect collision dimensions: " + name)
    if blockers.get("boxCount") != 127:
        raise RuntimeError("Kestrel blocker export must contain the 127 accepted oriented boxes.")
    print("ZERO_HOUR_KESTREL_COLLISION_ACCEPTANCE " + json.dumps({
        "walkableTriangles": collision["triangleCount"],
        "orientedBlockers": blockers["boxCount"],
        "ridgeMastBlockers": len(actual_mast_blockers),
        "collisionRevision": "ridge-gantry-mast-and-plaza"
    }, sort_keys=True))

    expected_props = {"utility_box_02", "fire_alarm", "security_light"}
    integrated_props = {
        prop.get("slug") for prop in manifest.get("assets", [{}])[0].get("integratedProps", [])
    }
    if not expected_props.issubset(integrated_props):
        raise RuntimeError("Kestrel build is missing required CC0 artist props: " +
                           ", ".join(sorted(expected_props - integrated_props)))

    if collision.get("triangleCount") != len(collision.get("triangles", [])):
        raise RuntimeError("Kestrel collision export triangle count does not match its data.")
    if blockers.get("boxCount") != len(blockers.get("boxes", [])):
        raise RuntimeError("Kestrel blocker export box count does not match its data.")
    if manifest.get("mapId") != "kestrel-lock" or manifest.get("playable") is not False:
        raise RuntimeError("Kestrel manifest must identify this map and keep playable=false.")
    if (manifest.get("routeEdgeCount") != build.get("routeEdges") or
            manifest.get("nodeCount") != build.get("routeNodes") or
            manifest.get("assets", [{}])[0].get("triangleCount") != build.get("triangles")):
        raise RuntimeError("Kestrel manifest statistics do not match the completed build marker.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print("Kestrel Lock build failed: " + str(error), file=sys.stderr)
        raise
