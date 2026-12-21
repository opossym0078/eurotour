#!/usr/bin/env python3
"""Generate deterministic ota-manifest.json for Eurotour Android WebView OTA updates.

Zero third-party dependencies (Python 3.10+ stdlib only).
Scans a built web directory (e.g. _site/), computes SHA-256 & byte size for every
web asset (excluding sw.js and ota-manifest.json itself), and computes a deterministic
bundleHash over the sorted path:sha256 pairs so builds with unchanged web assets
never trigger redundant OTA downloads.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

SAFE_REL_RE = re.compile(r"^[A-Za-z0-9._/-]+$")
SKIP_NAMES = {"sw.js", "ota-manifest.json", "Thumbs.db", ".DS_Store"}


def sha256_file(path: Path) -> tuple[str, int]:
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def detect_shell_version(web_dir: Path) -> str:
    sw_path = web_dir / "sw.js"
    if not sw_path.is_file():
        return "unknown"
    text = sw_path.read_text(encoding="utf-8", errors="replace")
    m = re.search(r"""const\s+V\s*=\s*['"]([^'"]+)['"]""", text)
    return m.group(1) if m else "unknown"


def build_manifest(
    web_dir: Path,
    build_number: int,
    native_version: int,
    commit: str,
) -> dict:
    if not web_dir.is_dir():
        raise FileNotFoundError(f"Web directory does not exist: {web_dir}")

    files: dict[str, dict[str, object]] = {}
    for fp in sorted(web_dir.rglob("*")):
        if not fp.is_file():
            continue
        if fp.name in SKIP_NAMES or fp.name.startswith("."):
            continue
        rel = fp.relative_to(web_dir).as_posix()
        if any(part.startswith(".") or part == ".." for part in rel.split("/")):
            continue
        if not SAFE_REL_RE.fullmatch(rel):
            raise ValueError(f"Unsafe relative path for OTA manifest: {rel!r}")
        digest, size = sha256_file(fp)
        files[rel] = {"sha256": digest, "size": size}

    if "index.html" not in files:
        raise ValueError(f"index.html not found in {web_dir}")

    bundle_hasher = hashlib.sha256()
    for rel in sorted(files):
        bundle_hasher.update(f"{rel}:{files[rel]['sha256']}\n".encode("utf-8"))
    bundle_hash = bundle_hasher.hexdigest()

    shell_version = detect_shell_version(web_dir)
    short_commit = (commit or "").strip()[:12]

    return {
        "schema": 1,
        "bundleHash": bundle_hash,
        "buildNumber": int(build_number),
        "nativeVersion": int(native_version),
        "shellVersion": shell_version,
        "commit": short_commit,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fileCount": len(files),
        "files": files,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build ota-manifest.json for Eurotour Android OTA.")
    parser.add_argument("--dir", required=True, type=Path, help="Built web root (e.g. _site)")
    parser.add_argument("--output", required=True, type=Path, help="Primary output path (e.g. _site/ota-manifest.json)")
    parser.add_argument("--copy-to", action="append", default=[], type=Path, help="Optional extra output path(s)")
    parser.add_argument("--build-number", type=int, default=1, help="Monotonic CI build number")
    parser.add_argument("--native-version", type=int, default=1, help="Native APK bridge/shell compatibility version")
    parser.add_argument("--commit", default="", help="Git commit SHA")
    args = parser.parse_args(argv)

    manifest = build_manifest(
        web_dir=args.dir.resolve(),
        build_number=args.build_number,
        native_version=args.native_version,
        commit=args.commit,
    )

    payload = json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=False) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(payload, encoding="utf-8")

    for extra in args.copy_to:
        extra.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(args.output, extra)

    print(
        f"OTA manifest written: {args.output} "
        f"(build={manifest['buildNumber']}, native={manifest['nativeVersion']}, "
        f"shell={manifest['shellVersion']}, files={manifest['fileCount']}, "
        f"hash={manifest['bundleHash'][:12]})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
