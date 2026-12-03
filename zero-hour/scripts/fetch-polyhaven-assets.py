#!/usr/bin/env python3
"""Import artist-authored Poly Haven CC0 models for ZERO HOUR M0.6.

The official Blender sources are retained in the source-assets tree. The runtime
uses the official 1K glTF exports with base-colour maps reduced to 512 pixels
maximum and an inexpensive material profile for legacy WebGL 1 hardware.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path, PurePosixPath
from urllib.parse import unquote

from PIL import Image
import io
import zstandard

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_ROOT = ROOT / "public" / "assets" / "m06"
SOURCE_ROOT = ROOT / "source-assets" / "polyhaven"
PUBLIC_M07_ROOT = ROOT / "public" / "assets" / "m07"
SOURCE_M07_ROOT = SOURCE_ROOT / "m07"
USER_AGENT = "ZERO-HOUR-M06-AssetBuild/1.0 (https://github.com/mayank233233/Project-Tideline-Unity.)"
ASSETS = (
    {
        "slug": "portable_generator",
        "name": "Portable Generator",
        "source_url": "https://polyhaven.com/a/portable_generator",
        "author_fallback": "James Ray Cock",
        "placement": {"position": [-3.5, 0.0, 0.0], "yaw": -1.57079632679, "scale": 1.5},
    },
    {
        "slug": "power_box_01",
        "name": "Power Box 01",
        "source_url": "https://polyhaven.com/a/power_box_01",
        "author_fallback": "Rico Cilliers and Yann Kervran",
        "placement": {"position": [3.5, 0.0, 0.0], "yaw": 1.57079632679, "scale": 1.65},
    },
)


M07_ASSETS = (
    {
        "slug": "concrete_road_barrier_02",
        "name": "Concrete Road Barrier 02",
        "source_url": "https://polyhaven.com/a/concrete_road_barrier_02",
        "author_fallback": "Amal Kumar",
        "placement": {"position": [-4.2, 0.0, -3.1], "yaw": 1.57079632679, "scale": 1.2},
    },
    {
        "slug": "utility_box_02",
        "name": "Utility Box 02",
        "source_url": "https://polyhaven.com/a/utility_box_02",
        "author_fallback": "James Ray Cock",
        "placement": {"position": [10.15, 0.0, -6.2], "yaw": 1.57079632679, "scale": 1.0},
    },
    {
        "slug": "fire_alarm",
        "name": "Fire Alarm",
        "source_url": "https://polyhaven.com/a/fire_alarm",
        "author_fallback": "Slinc",
        "placement": {"position": [-12.55, 2.05, -4.1], "yaw": -1.57079632679, "scale": 1.0, "floorAlign": False},
    },
    {
        "slug": "security_light",
        "name": "Security Light",
        "source_url": "https://polyhaven.com/a/security_light",
        "author_fallback": "Maximilian Schuster",
        "placement": {"position": [12.55, 3.15, 4.4], "yaw": 1.57079632679, "scale": 1.0, "floorAlign": False},
    },
    {
        "slug": "steel_frame_shelves_01",
        "name": "Steel Frame Shelves 01",
        "source_url": "https://polyhaven.com/a/steel_frame_shelves_01",
        "author_fallback": "James Ray Cock",
        "placement": {"position": [-7.9, 0.0, -1.7], "yaw": 0.0, "scale": 1.2},
    },
    {
        "slug": "steel_frame_shelves_02",
        "name": "Steel Frame Shelves 02",
        "source_url": "https://polyhaven.com/a/steel_frame_shelves_02",
        "author_fallback": "James Ray Cock",
        "placement": {"position": [7.9, 0.0, -1.7], "yaw": 0.0, "scale": 1.2},
    },
    {
        "slug": "modular_airduct_circular_01",
        "name": "Modular Airduct Circular 01",
        "source_url": "https://polyhaven.com/a/modular_airduct_circular_01",
        "author_fallback": "Riley Queen",
        "placement": {"position": [0.0, 3.0, -11.25], "yaw": 0.0, "scale": 0.65, "floorAlign": False},
    },
)


def request_bytes(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=90) as response:
        return response.read()


def get_json(url: str) -> dict:
    return json.loads(request_bytes(url).decode("utf-8"))


def safe_target(root: Path, relative: str) -> Path:
    decoded = unquote(relative.replace("\\", "/"))
    posix = PurePosixPath(decoded)
    if posix.is_absolute() or any(part in ("", ".", "..") for part in posix.parts):
        raise ValueError(f"Unsafe model dependency path: {relative!r}")
    target = (root / Path(*posix.parts)).resolve()
    target.relative_to(root.resolve())
    return target


def download_record(record: dict, target: Path) -> None:
    url = record.get("url")
    if not url:
        raise ValueError(f"Model file record has no download URL: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    data = request_bytes(url)
    expected_size = record.get("size")
    if expected_size and len(data) != int(expected_size):
        raise ValueError(f"Size mismatch for {target}: expected {expected_size}, got {len(data)}")
    expected_md5 = record.get("md5")
    if expected_md5 and hashlib.md5(data).hexdigest().lower() != str(expected_md5).lower():
        raise ValueError(f"MD5 mismatch for {target}")
    target.write_bytes(data)


def choose_format_record(files: dict, fmt: str) -> tuple[str, dict]:
    variants = files.get(fmt)
    if not isinstance(variants, dict) or not variants:
        raise RuntimeError(f"Poly Haven did not publish a {fmt} export")
    def sort_key(item: str) -> tuple[int, str]:
        match = re.match(r"^(\d+)(k)?$", item.lower())
        return (int(match.group(1)) if match else 999999, item)
    resolutions = sorted(variants, key=sort_key)
    selected = "1k" if "1k" in variants else resolutions[0]
    format_record = variants[selected].get(fmt)
    if not isinstance(format_record, dict) or not format_record.get("url"):
        raise RuntimeError(f"Missing {fmt} export at resolution {selected}")
    return selected, format_record


def download_with_includes(record: dict, folder: Path, main_name: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    main_path = folder / main_name
    download_record(record, main_path)
    includes = record.get("include") or {}
    if not isinstance(includes, dict):
        raise ValueError(f"Unexpected dependency manifest for {main_name}")
    for relative, dependency in includes.items():
        download_record(dependency, safe_target(folder, relative))
    return main_path


def base_colour_image_uris(document: dict) -> set[str]:
    textures = document.get("textures", [])
    images = document.get("images", [])
    result: set[str] = set()
    for material in document.get("materials", []):
        info = material.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        if not info:
            continue
        texture_index = int(info["index"])
        if texture_index >= len(textures):
            raise ValueError("Invalid base-colour texture index in glTF")
        image_index = int(textures[texture_index]["source"])
        if image_index >= len(images):
            raise ValueError("Invalid image index in glTF")
        uri = images[image_index].get("uri")
        if uri and not uri.startswith("data:"):
            result.add(uri)
    return result


def simplify_materials_for_webgl1(gltf_path: Path) -> int:
    document = json.loads(gltf_path.read_text(encoding="utf-8"))
    if document.get("asset", {}).get("version") != "2.0":
        raise ValueError(f"Not a glTF 2.0 document: {gltf_path}")

    image_uris = base_colour_image_uris(document)
    for material in document.get("materials", []):
        pbr = material.setdefault("pbrMetallicRoughness", {})
        pbr.pop("metallicRoughnessTexture", None)
        pbr["metallicFactor"] = 0.0
        pbr["roughnessFactor"] = 0.92
        material.pop("normalTexture", None)
        material.pop("occlusionTexture", None)
        material.pop("emissiveTexture", None)
        material.pop("extensions", None)

    for field in ("extensionsUsed", "extensionsRequired"):
        if field in document:
            document[field] = [
                extension for extension in document[field]
                if not extension.startswith("KHR_materials_")
            ]
            if not document[field]:
                document.pop(field)

    resized = 0
    for uri in image_uris:
        if uri.startswith(("http:", "https:", "/", "\\")):
            raise ValueError(f"External or absolute texture URI is not supported: {uri}")
        texture_path = safe_target(gltf_path.parent, uri)
        if not texture_path.is_file():
            raise FileNotFoundError(f"Missing image dependency: {texture_path}")
        with Image.open(texture_path) as original:
            image = original.copy()
        if max(image.size) <= 512:
            continue
        image.thumbnail((512, 512), Image.Resampling.LANCZOS)
        suffix = texture_path.suffix.lower()
        if suffix in (".jpg", ".jpeg"):
            image.convert("RGB").save(texture_path, quality=88, optimize=True)
        elif suffix == ".png":
            image.save(texture_path, optimize=True)
        else:
            raise ValueError(f"Unsupported base-colour image format: {texture_path}")
        resized += 1

    gltf_path.write_text(json.dumps(document, separators=(",", ":")), encoding="utf-8")
    return resized


def validate_blender_source(path: Path) -> None:
    if not path.is_file() or path.stat().st_size < 1024:
        raise ValueError(f"Blender source is missing or too small: {path}")
    data = path.read_bytes()
    # Poly Haven distributes Blender sources as raw, Zstandard-compressed or gzip-wrapped files.
    if data[:4] == b"\x28\xb5\x2f\xfd":
        with zstandard.ZstdDecompressor().stream_reader(io.BytesIO(data)) as reader:
            data = reader.read()
        path.write_bytes(data)
    elif data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
        path.write_bytes(data)
    if data[:7] != b"BLENDER":
        raise ValueError(
            f"Downloaded source is not a valid Blender project: {path}; "
            f"size={len(data)}; signature={data[:16]!r}"
        )


def validate_gltf(gltf_path: Path) -> dict:
    document = json.loads(gltf_path.read_text(encoding="utf-8"))
    if document.get("asset", {}).get("version") != "2.0" or not document.get("meshes"):
        raise ValueError(f"Invalid or empty glTF: {gltf_path}")
    dependencies = []
    for item in document.get("buffers", []) + document.get("images", []):
        uri = item.get("uri")
        if not uri or uri.startswith("data:"):
            continue
        target = safe_target(gltf_path.parent, uri)
        if not target.is_file():
            raise FileNotFoundError(f"Missing glTF dependency: {target}")
        dependencies.append(target)
    triangles = 0
    accessors = document.get("accessors", [])
    for mesh in document["meshes"]:
        for primitive in mesh.get("primitives", []):
            if primitive.get("mode", 4) != 4:
                continue
            if "indices" in primitive:
                triangles += int(accessors[primitive["indices"]]["count"]) // 3
            else:
                triangles += int(accessors[primitive["attributes"]["POSITION"]]["count"]) // 3
    if triangles < 100:
        raise ValueError(f"Unexpectedly low triangle count: {triangles}")
    return {"triangles": triangles, "meshCount": len(document["meshes"]), "dependencyCount": len(dependencies)}


def _asset_set_is_complete(assets: tuple, public_root: Path, source_root: Path, manifest_name: str) -> bool:
    try:
        manifest = json.loads((source_root / manifest_name).read_text(encoding="utf-8"))
        if len(manifest.get("assets", [])) != len(assets):
            return False
        existing_by_slug = {item.get("slug"): item for item in manifest.get("assets", [])}
        for asset in assets:
            slug = asset["slug"]
            if existing_by_slug.get(slug, {}).get("placement") != asset.get("placement"):
                return False
            runtime = public_root / slug / f"{slug}.gltf"
            source = source_root / slug / f"{slug}.blend"
            if not runtime.is_file() or not source.is_file():
                return False
            validate_blender_source(source)
            validate_gltf(runtime)
        return True
    except (OSError, ValueError, KeyError, json.JSONDecodeError):
        return False


def existing_import_is_complete() -> bool:
    return (
        _asset_set_is_complete(ASSETS, PUBLIC_ROOT, SOURCE_ROOT, "manifest.json")
        and _asset_set_is_complete(M07_ASSETS, PUBLIC_M07_ROOT, SOURCE_M07_ROOT, "manifest.json")
    )

def main() -> int:
    if existing_import_is_complete():
        print("M0.6 artist assets already exist and passed local dependency checks; keeping the committed files.")
        return 0

    public_manifest = {"schemaVersion": 1, "license": "CC0 1.0", "assets": []}
    source_manifest = {"schemaVersion": 1, "license": "CC0 1.0", "assets": []}
    credits = [
        "# ZERO HOUR M0.6 — Artist asset credits",
        "",
        "The following original Poly Haven artist contributions are released under CC0 1.0 Universal.",
        "The official Blender source projects are retained alongside the reduced runtime glTF exports.",
        "",
    ]

    for asset in ASSETS:
        slug = asset["slug"]
        print(f"Downloading Poly Haven asset: {asset['name']} ({slug})")
        info = get_json(f"https://api.polyhaven.com/info/{slug}")
        files = get_json(f"https://api.polyhaven.com/files/{slug}")
        runtime_folder = PUBLIC_ROOT / slug
        source_folder = SOURCE_ROOT / slug

        gltf_resolution, gltf_record = choose_format_record(files, "gltf")
        blend_resolution, blend_record = choose_format_record(files, "blend")
        gltf_path = download_with_includes(gltf_record, runtime_folder, f"{slug}.gltf")
        blend_path = download_with_includes(blend_record, source_folder, f"{slug}.blend")
        validate_blender_source(blend_path)
        resized_maps = simplify_materials_for_webgl1(gltf_path)
        stats = validate_gltf(gltf_path)

        author_data = info.get("authors") or {}
        authors = list(author_data.keys()) if isinstance(author_data, dict) else list(author_data)
        author_text = ", ".join(authors) or asset["author_fallback"]
        record = {
            "slug": slug,
            "name": info.get("name", asset["name"]),
            "author": author_text,
            "sourceUrl": asset["source_url"],
            "license": "CC0 1.0 Universal",
            "publishedTriangleCount": info.get("polycount"),
            "dimensions": info.get("dimensions"),
            "gltfResolution": gltf_resolution,
            "blendResolution": blend_resolution,
            "gltfFile": f"{slug}/{slug}.gltf",
            "blendSource": f"{slug}/{slug}.blend",
            "runtimeTriangleCount": stats["triangles"],
            "meshCount": stats["meshCount"],
            "externalDependencyCount": stats["dependencyCount"],
            "baseColourMapsReducedTo512": resized_maps,
            "placement": asset["placement"],
        }
        public_manifest["assets"].append({
            "slug": slug,
            "name": record["name"],
            "author": author_text,
            "license": record["license"],
            "sourceUrl": record["sourceUrl"],
            "gltfFile": record["gltfFile"],
            "triangleCount": stats["triangles"],
            "placement": asset["placement"],
        })
        source_manifest["assets"].append(record)
        credits.extend([
            f"## {record['name']}",
            f"- Artist(s): {author_text}",
            f"- Source: {asset['source_url']}",
            "- License: CC0 1.0 Universal",
            f"- Runtime file: public/assets/m06/{slug}/",
            f"- Blender source: source-assets/polyhaven/{slug}/",
            "",
        ])
        print(json.dumps(record, sort_keys=True))

    PUBLIC_ROOT.mkdir(parents=True, exist_ok=True)
    SOURCE_ROOT.mkdir(parents=True, exist_ok=True)
    (PUBLIC_ROOT / "manifest.json").write_text(json.dumps(public_manifest, indent=2) + "\n", encoding="utf-8")
    (SOURCE_ROOT / "manifest.json").write_text(json.dumps(source_manifest, indent=2) + "\n", encoding="utf-8")
    (SOURCE_ROOT / "ASSET_CREDITS.md").write_text("\n".join(credits), encoding="utf-8")
    public_m07_manifest = {"schemaVersion": 1, "license": "CC0 1.0", "assets": []}
    source_m07_manifest = {"schemaVersion": 1, "license": "CC0 1.0", "assets": []}
    m07_credits = [
        "# ZERO HOUR M0.7 — Artist asset credits",
        "",
        "All listed Poly Haven models are released under CC0 1.0 Universal.",
        "Official Blender source projects and dependencies are retained with the optimised WebGL 1 glTF exports.",
        "",
    ]
    for asset in M07_ASSETS:
        slug = asset["slug"]
        print(f"Downloading Poly Haven M0.7 asset: {asset['name']} ({slug})")
        info = get_json(f"https://api.polyhaven.com/info/{slug}")
        files = get_json(f"https://api.polyhaven.com/files/{slug}")
        runtime_folder = PUBLIC_M07_ROOT / slug
        source_folder = SOURCE_M07_ROOT / slug
        gltf_resolution, gltf_record = choose_format_record(files, "gltf")
        blend_resolution, blend_record = choose_format_record(files, "blend")
        gltf_path = download_with_includes(gltf_record, runtime_folder, f"{slug}.gltf")
        blend_path = download_with_includes(blend_record, source_folder, f"{slug}.blend")
        validate_blender_source(blend_path)
        resized_maps = simplify_materials_for_webgl1(gltf_path)
        stats = validate_gltf(gltf_path)
        author_data = info.get("authors") or {}
        authors = list(author_data.keys()) if isinstance(author_data, dict) else list(author_data)
        author_text = ", ".join(authors) or asset["author_fallback"]
        record = {
            "slug": slug,
            "name": info.get("name", asset["name"]),
            "author": author_text,
            "sourceUrl": asset["source_url"],
            "license": "CC0 1.0 Universal",
            "publishedTriangleCount": info.get("polycount"),
            "dimensions": info.get("dimensions"),
            "gltfResolution": gltf_resolution,
            "blendResolution": blend_resolution,
            "gltfFile": f"{slug}/{slug}.gltf",
            "blendSource": f"{slug}/{slug}.blend",
            "runtimeTriangleCount": stats["triangles"],
            "meshCount": stats["meshCount"],
            "externalDependencyCount": stats["dependencyCount"],
            "baseColourMapsReducedTo512": resized_maps,
            "placement": asset["placement"],
        }
        public_m07_manifest["assets"].append({
            "slug": slug,
            "name": record["name"],
            "author": author_text,
            "license": record["license"],
            "sourceUrl": record["sourceUrl"],
            "gltfFile": record["gltfFile"],
            "triangleCount": stats["triangles"],
            "placement": asset["placement"],
        })
        source_m07_manifest["assets"].append(record)
        m07_credits.extend([
            f"## {record['name']}",
            f"- Artist(s): {author_text}",
            f"- Source: {asset['source_url']}",
            "- License: CC0 1.0 Universal",
            f"- Runtime file: public/assets/m07/{slug}/",
            f"- Blender source: source-assets/polyhaven/m07/{slug}/",
            "",
        ])
        print(json.dumps(record, sort_keys=True))

    PUBLIC_M07_ROOT.mkdir(parents=True, exist_ok=True)
    SOURCE_M07_ROOT.mkdir(parents=True, exist_ok=True)
    (PUBLIC_M07_ROOT / "manifest.json").write_text(json.dumps(public_m07_manifest, indent=2) + "\n", encoding="utf-8")
    (SOURCE_M07_ROOT / "manifest.json").write_text(json.dumps(source_m07_manifest, indent=2) + "\n", encoding="utf-8")
    (SOURCE_M07_ROOT / "ASSET_CREDITS.md").write_text("\n".join(m07_credits), encoding="utf-8")
    print("M0.6 and M0.7 artist asset import and validation completed.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"M0.6/M0.7 asset import failed: {error}", file=sys.stderr)
        raise
