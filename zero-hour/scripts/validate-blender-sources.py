#!/usr/bin/env python3
"""Open every retained Poly Haven .blend source in Blender background mode."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOTS = (
    ROOT / "source-assets" / "polyhaven",
    ROOT / "source-assets" / "m08",
)


def main() -> int:
    blender = shutil.which("blender")
    if not blender:
        raise RuntimeError("Blender executable is required for source-project validation.")

    sources = sorted(
        source
        for root in SOURCE_ROOTS if root.exists()
        for source in root.rglob("*.blend")
    )
    if not sources:
        roots = ", ".join(str(root) for root in SOURCE_ROOTS)
        raise RuntimeError(f"No retained Blender source files found under: {roots}")

    records = []
    expression = (
        "import bpy, json; "
        "meshes=[obj for obj in bpy.context.scene.objects if obj.type == 'MESH']; "
        "triangles=sum(sum(max(0, len(poly.vertices)-2) for poly in obj.data.polygons) for obj in meshes); "
        "record={'file': bpy.data.filepath, 'meshObjects': len(meshes), "
        "'triangles': triangles, 'materials': len(bpy.data.materials)}; "
        "print('ZERO_HOUR_BLEND_VALIDATION ' + json.dumps(record)); "
        "assert meshes and triangles > 0, 'Blend file contains no renderable mesh geometry'"
    )

    for source in sources:
        result = subprocess.run(
            [blender, "--background", str(source), "--python-exit-code", "1", "--python-expr", expression],
            check=False,
            capture_output=True,
            text=True,
            timeout=180,
        )
        if result.returncode != 0:
            sys.stderr.write(result.stdout)
            sys.stderr.write(result.stderr)
            raise RuntimeError(f"Blender could not validate source project: {source}")
        markers = [line for line in result.stdout.splitlines() if line.startswith("ZERO_HOUR_BLEND_VALIDATION ")]
        if not markers:
            raise RuntimeError(f"Blender did not emit validation metrics for: {source}")
        record = json.loads(markers[-1].split(" ", 1)[1])
        records.append(record)
        print(json.dumps(record, sort_keys=True))

    print(f"Validated {len(records)} retained Blender source projects in Blender background mode.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Blender source validation failed: {error}", file=sys.stderr)
        raise
