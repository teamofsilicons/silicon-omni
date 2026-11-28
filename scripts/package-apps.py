#!/usr/bin/env python3
"""Assemble a Silicon Apps .tar.gz package from verified GitHub release archives."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import tarfile
import tempfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

TARGETS = {
    "linux-x86_64": "x86_64-unknown-linux-gnu",
    "linux-aarch64": "aarch64-unknown-linux-gnu",
    "macos-x86_64": "x86_64-apple-darwin",
    "macos-aarch64": "aarch64-apple-darwin",
}

PLUGINS = ("claude-code", "codex", "antigravity", "opencode", "pi", "mock")


def load_checksums(path: Path) -> dict[str, str]:
    sums: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line:
            continue
        digest, name = line.split(None, 1)
        sums[name.lstrip("*").strip()] = digest.strip()
    return sums


def extract_verified_archive(archive: Path, destination: Path) -> None:
    expected_files = {"omni", "LICENSE"}
    for plugin in PLUGINS:
        expected_files.add(f"plugins/{plugin}/plugin.toml")
        expected_files.add(f"plugins/{plugin}/omni-plugin-{plugin}")

    found: set[str] = set()
    with tarfile.open(archive, "r:gz") as source:
        for member in source.getmembers():
            rel = member.name.lstrip("./")
            if not rel or member.isdir():
                continue
            if rel not in expected_files:
                raise ValueError(f"Unexpected entry {rel!r} in {archive.name}")
            if not member.isfile() or member.size == 0:
                raise ValueError(f"Non-regular or empty file {rel!r} in {archive.name}")
            out_path = destination / rel
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with source.extractfile(member) as src, out_path.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            found.add(rel)

    missing = expected_files - found
    if missing:
        raise ValueError(f"{archive.name} is missing required files: {sorted(missing)}")

    (destination / "omni").chmod(0o755)
    for plugin in PLUGINS:
        (destination / "plugins" / plugin / f"omni-plugin-{plugin}").chmod(0o755)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--assets",
        type=Path,
        required=True,
        help="Directory containing GitHub release tar.gz archives and SHA256SUMS",
    )
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="Output Silicon Apps .tar.gz archive path",
    )
    parser.add_argument(
        "--apps",
        default="silicon-apps",
        help="Installed Silicon Apps CLI executable",
    )
    args = parser.parse_args()

    if args.output.exists():
        parser.error("output already exists; immutable releases must use a new path")

    manifest = json.loads((ROOT / "apps.yaml").read_text())
    version = manifest["version"]

    workspace_toml = tomllib.loads((ROOT / "Cargo.toml").read_text())
    cargo_version = workspace_toml["workspace"]["package"]["version"]
    if cargo_version != version:
        parser.error(f"apps.yaml version ({version}) != Cargo workspace version ({cargo_version})")

    sums = load_checksums(args.assets / "SHA256SUMS")

    with tempfile.TemporaryDirectory(prefix="omni-apps-") as directory:
        stage = Path(directory)
        shutil.copyfile(ROOT / "apps.yaml", stage / "apps.yaml")

        for platform, rust_target in TARGETS.items():
            archive = args.assets / f"omni-v{version}-{rust_target}.tar.gz"
            if not archive.is_file():
                parser.error(f"missing release archive: {archive}")
            with archive.open("rb") as fh:
                actual = hashlib.file_digest(fh, "sha256").hexdigest()
            if sums.get(archive.name) != actual:
                parser.error(f"checksum mismatch for {archive.name}")

            entry = manifest["targets"][platform]
            destination = stage / Path(entry["binary"]).parent
            destination.mkdir(parents=True, exist_ok=True)
            extract_verified_archive(archive, destination)

        subprocess.run([args.apps, "validate", str(stage), "--json"], check=True)
        subprocess.run(
            [args.apps, "pack", str(stage), "--output", str(args.output.resolve()), "--json"],
            check=True,
        )

    print(f"Packed Silicon Apps bundle -> {args.output}")


if __name__ == "__main__":
    main()
