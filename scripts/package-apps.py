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
LINUX_RUNNER_LIMIT = 128 * 1024 * 1024


def package_linux_codex(codex: Path, runtime: dict) -> None:
    """Fit the verified Codex runtime in the Linux runner's 128 MiB upload limit."""
    archive = codex / "codex-package.tar.zst"
    with tempfile.TemporaryDirectory(prefix="omni-codex-") as tmp:
        original = Path(tmp) / "original.tar"
        tools = Path(tmp) / "tools.tar"
        subprocess.run(["zstd", "-qd", archive, "-o", original], check=True)
        # Omni uses the app server over stdio. Only the optional voice stack
        # is omitted. Copy the upstream executables and their modes unchanged.
        with tarfile.open(original) as src, tarfile.open(tools, "w") as dest:
            for member in src:
                if member.name == "codex-resources/voice" or member.name.startswith("codex-resources/voice/"):
                    continue
                if not (member.isfile() or member.isdir()):
                    raise ValueError(f"Unexpected Codex entry {member.name!r}")
                dest.addfile(member, src.extractfile(member) if member.isfile() else None)
        subprocess.run(
            ["zstd", "-qf", "--ultra", "-22", "-T2", "--long=27", tools, "-o", archive],
            check=True,
        )
    runtime["upstreamSha256"] = runtime["sha256"]
    with archive.open("rb") as fh:
        runtime["sha256"] = hashlib.file_digest(fh, "sha256").hexdigest()
    (codex / "codex-release.json").write_text(json.dumps(runtime, separators=(",", ":")))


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
    expected_files = {
        "omni", "LICENSE", "plugins/codex/codex-package.tar.zst", "plugins/codex/codex-release.json",
        "plugins/codex/codex.LICENSE", "plugins/codex/codex.NOTICE",
    }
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

    codex = destination / "plugins" / "codex"
    runtime = json.loads((codex / "codex-release.json").read_text())
    with (codex / "codex-package.tar.zst").open("rb") as fh:
        if hashlib.file_digest(fh, "sha256").hexdigest() != runtime["sha256"]:
            raise ValueError(f"Codex checksum mismatch in {archive.name}")
    if not archive.name.endswith(f'-{runtime["target"].replace("linux-musl", "linux-gnu")}.tar.gz'):
        raise ValueError(f"Wrong Codex platform in {archive.name}")
    if runtime["target"].endswith("-linux-musl"):
        package_linux_codex(codex, runtime)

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
    parser.add_argument("--target", choices=TARGETS, help="Pack only this platform and its Codex CLI")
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
        if args.target:
            manifest["targets"] = {args.target: manifest["targets"][args.target]}
        (stage / "apps.yaml").write_text(json.dumps(manifest, indent=2) + "\n")

        for platform in manifest["targets"]:
            rust_target = TARGETS[platform]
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

    if args.target and args.target.startswith("linux-") and args.output.stat().st_size > LINUX_RUNNER_LIMIT:
        parser.error(f"{args.output} exceeds the Silicon Apps Linux runner's 128 MiB limit")
    print(f"Packed Silicon Apps bundle -> {args.output}")


if __name__ == "__main__":
    main()
