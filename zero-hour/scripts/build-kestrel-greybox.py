#!/usr/bin/env python3
"""Build Kestrel Lock and verify that Blender produced the expected assets."""
from __future__ import annotations

import hashlib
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


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    missing_baselines = [str(path) for path in COLLISION_PATHS if not path.is_file()]
    if missing_baselines:
        raise RuntimeError("Kestrel visual rebuild requires committed collision baselines: " + ", ".join(missing_baselines))
    collision_baselines = {path.name: sha256(path) for path in COLLISION_PATHS}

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
    for path in COLLISION_PATHS:
        actual_hash = sha256(path)
        if actual_hash != collision_baselines[path.name]:
            raise RuntimeError("Visual-only Kestrel rebuild changed gameplay collision data: " + path.name)
    print("ZERO_HOUR_KESTREL_COLLISION_INVARIANT " + json.dumps(collision_baselines, sort_keys=True))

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
