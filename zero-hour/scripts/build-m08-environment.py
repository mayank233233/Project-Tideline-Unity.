#!/usr/bin/env python3
"""Build the original M0.8 industrial environment in Blender background mode."""
from __future__ import annotations
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build-m08-environment-blender.py"

def main() -> int:
    blender = shutil.which("blender")
    if not blender:
        raise RuntimeError("Blender is required to build the M0.8 source project and runtime glTF.")
    result = subprocess.run(
        [blender, "--background", "--factory-startup", "--python-exit-code", "1", "--python", str(SCRIPT)],
        check=False,
        text=True
    )
    if result.returncode:
        raise RuntimeError(f"Blender M0.8 environment build failed with exit code {result.returncode}")
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"M0.8 build failed: {error}", file=sys.stderr)
        raise
