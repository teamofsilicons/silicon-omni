#!/usr/bin/env python3
"""Verify GitHub assets and optionally stage standalone plugin folders for normal organization publication."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parents[1]
REPO = "teamofsilicons/silicon-omni"
PLUGINS = ["claude-code", "codex", "antigravity", "opencode", "pi"]
PLATFORMS = {"linux-x86_64": "x86_64-unknown-linux-musl", "linux-aarch64": "aarch64-unknown-linux-musl",
             "macos-aarch64": "aarch64-apple-darwin", "macos-x86_64": "x86_64-apple-darwin"}


def verify(archive, plugin, platform, version, stage):
    with tarfile.open(archive, "r:gz") as source:
        entries = {m.name.removeprefix("./"): m for m in source if not m.isdir()}
        if len(entries) != sum(not m.isdir() for m in source.getmembers()):
            raise ValueError("Duplicate archive entry")
        for member in entries.values():
            if not member.isfile() or not member.size:
                raise ValueError(f"Bad archive entry in {archive.name}")
        raw = source.extractfile(entries["plugin.toml"]).read()
        if raw != (ROOT / "plugins" / plugin / "plugin.toml").read_bytes():
            raise ValueError(f"Manifest mismatch for {archive.name}")
        manifest = tomllib.loads(raw.decode())
        binary = "omni-plugin-" + plugin
        expected = {"plugin.toml", binary, *manifest.get("assets", [])}
        if (manifest["id"] != plugin or manifest["version"] != version or
                manifest["entrypoint"].removeprefix("./") != binary or
                entries.keys() != expected or not entries[binary].mode & 0o100):
            raise ValueError(f"Wrong plugin contents in {archive.name}")
        if plugin == "codex":
            runtime = json.load(source.extractfile(entries["codex-release.json"]))
            checksum = hashlib.file_digest(source.extractfile(entries["codex-package.tar.zst"]), "sha256")
            if runtime["sha256"] != checksum.hexdigest() or runtime["target"] != PLATFORMS[platform]:
                raise ValueError(f"Wrong Codex runtime in {archive.name}")
        if stage:
            dest = stage/plugin/platform
            dest.mkdir(parents=True)
            for name, member in entries.items():
                if Path(name).name != name or name in (".", ".."):
                    raise ValueError("Expected flat package contents")
                with source.extractfile(member) as stream, (dest/name).open("xb") as output:
                    shutil.copyfileobj(stream, output)
                (dest/name).chmod(0o755 if name == binary else 0o644)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path, help="Directory with release archives and SHA256SUMS")
    parser.add_argument("--stage", type=Path, help="New directory to hold verified plugin folders. Does not publish.")
    args = parser.parse_args()
    version = json.loads((ROOT / "apps.yaml").read_text())["version"]
    release = json.loads(subprocess.check_output([
        "gh", "release", "view", "v" + version, "-R", REPO, "--json", "assets,tagName",
    ]))
    assets = {a["name"]: a for a in release["assets"]}
    cli = {f"omni-v{version}-{target.replace('-linux-musl', '-linux-gnu')}.tar.gz"
           for target in PLATFORMS.values()}
    expected = cli | {f"omni-plugin-{plugin}-v{version}-{platform}.tar.gz"
                      for plugin in PLUGINS for platform in PLATFORMS}
    if release["tagName"] != "v" + version or assets.keys() != expected | {"SHA256SUMS"}:
        raise ValueError("Unexpected release inventory")
    checksums = {name: digest for digest, name in (line.split() for line in (args.assets / "SHA256SUMS").read_text().splitlines())}
    if checksums.keys() != expected:
        raise ValueError("Unexpected release checksums")
    for name, asset in assets.items():
        path = args.assets/name
        with path.open("rb") as handle:
            digest = hashlib.file_digest(handle, "sha256").hexdigest()
        if (asset["digest"] != "sha256:" + digest or
                not 0 < path.stat().st_size == asset["size"] <= 256 * 1024 * 1024 or
                (name != "SHA256SUMS" and checksums.get(name) != digest)):
            raise ValueError(f"Checksum or size mismatch for {name}")
    for name in cli:
        with tarfile.open(args.assets/name, "r:gz") as source:
            files = [m for m in source if not m.isdir()]
            if (len(files) != 2 or {m.name.removeprefix("./") for m in files} != {"LICENSE", "omni"} or
                    any(not m.isfile() or not m.size or (m.name.endswith("omni") and not m.mode & 0o100) for m in files)):
                raise ValueError(f"Unexpected CLI archive contents in {name}")
    if args.stage:
        args.stage.mkdir(parents=True, exist_ok=False)
    for plugin in PLUGINS:
        for platform in PLATFORMS:
            filename = f"omni-plugin-{plugin}-v{version}-{platform}.tar.gz"
            verify(args.assets/filename, plugin, platform, version, args.stage)
        print("Verified", plugin, version, "for", len(PLATFORMS), "platforms")
    if args.stage:
        sums = []
        for path in sorted(args.stage.rglob("*")):
            if path.is_file():
                with path.open("rb") as handle:
                    digest = hashlib.file_digest(handle, "sha256").hexdigest()
                sums.append(f"{digest}  {path.relative_to(args.stage)}")
        (args.stage/"SHA256SUMS").write_text("\n".join(sums) + "\n")
        shutil.copy2(ROOT/"scripts/publish-plugins.sh", args.stage)
        print("Prepared", args.stage, "for an authorized organization publisher.")


if __name__ == "__main__":
    main()
