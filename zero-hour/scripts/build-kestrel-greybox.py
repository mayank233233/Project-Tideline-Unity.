#!/usr/bin/env python3
"""Run the Kestrel Lock M1.4 Blender greybox builder."""
from __future__ import annotations
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build-kestrel-greybox-blender.py"


def main() -> int:
    blender = shutil.which("blender")
    if not blender:
        raise RuntimeError("Blender is required to build the Kestrel Lock greybox.")
    result = subprocess.run(
        [blender, "--background", "--factory-startup", "--python-exit-code", "1", "--python", str(SCRIPT)],
        check=False, text=True
    )
    if result.returncode:
        raise RuntimeError("Kestrel Lock greybox build failed with exit code " + str(result.returncode))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print("Kestrel Lock build failed: " + str(error), file=sys.stderr)
        raise
