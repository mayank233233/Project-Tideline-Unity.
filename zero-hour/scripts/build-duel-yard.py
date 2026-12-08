#!/usr/bin/env python3
"""Build Duel Yard and validate its generated runtime/collision contracts."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build-duel-yard-blender.py"
LAYOUT = ROOT / "maps" / "duel-yard" / "layout.json"
RUNTIME = ROOT / "public" / "assets" / "duel-yard"
BLEND = ROOT / "source-assets" / "m1.13" / "duel_yard.blend"


def main() -> int:
    blender = shutil.which("blender")
    if not blender:
        raise RuntimeError("Blender is required to build the Duel Yard arena.")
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
        raise RuntimeError("Duel Yard Blender build failed with exit code " + str(result.returncode))
    marker = next((line for line in result.stdout.splitlines()
                   if line.startswith("ZERO_HOUR_DUEL_YARD_BUILD ")), None)
    if marker is None:
        raise RuntimeError("Blender exited without a Duel Yard completion marker.")
    build = json.loads(marker.split(" ", 1)[1])
    required = (
        BLEND,
        RUNTIME / "duel_yard.gltf",
        RUNTIME / "duel_yard_collision.json",
        RUNTIME / "duel_yard_blockers.json",
        RUNTIME / "manifest.json",
    )
    for path in required:
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError("Duel Yard build did not create a required asset: " + str(path))
    layout = json.loads(LAYOUT.read_text(encoding="utf-8"))
    collision = json.loads((RUNTIME / "duel_yard_collision.json").read_text(encoding="utf-8"))
    blockers = json.loads((RUNTIME / "duel_yard_blockers.json").read_text(encoding="utf-8"))
    manifest = json.loads((RUNTIME / "manifest.json").read_text(encoding="utf-8"))
    if layout.get("id") != "duel-yard" or len(layout.get("spawnPoints", [])) != 2:
        raise RuntimeError("Duel Yard layout must declare exactly two authored spawn points.")
    if collision.get("mapId") != "duel-yard" or collision.get("triangleCount") != len(collision.get("triangles", [])):
        raise RuntimeError("Duel Yard walkable collision export is inconsistent.")
    if blockers.get("mapId") != "duel-yard" or blockers.get("boxCount") != len(blockers.get("boxes", [])):
        raise RuntimeError("Duel Yard blocker export is inconsistent.")
    if manifest.get("mapId") != "duel-yard" or manifest.get("playable") is not False:
        raise RuntimeError("Duel Yard manifest must keep playable=false until acceptance.")
    if manifest.get("assets", [{}])[0].get("triangleCount") != build.get("triangles"):
        raise RuntimeError("Duel Yard manifest triangle count does not match the build marker.")
    if blockers.get("boxCount") != build.get("blockers"):
        raise RuntimeError("Duel Yard blocker count does not match the exported build marker.")
    print("Duel Yard generated assets verified: " + json.dumps(build, sort_keys=True))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print("Duel Yard build failed: " + str(error), file=sys.stderr)
        raise
