#!/usr/bin/env python3
"""Pin reviewed, native plugin downloads from the project's GitHub Release to the web catalog."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parents[1]
REPO = "teamofsilicons/silicon-omni"
PLUGINS = ["claude-code", "codex", "antigravity", "opencode", "pi"]
PLATFORMS = {"linux-x86_64": "x86_64-unknown-linux-musl", "linux-aarch64": "aarch64-unknown-linux-musl",
             "macos-aarch64": "aarch64-apple-darwin", "macos-x86_64": "x86_64-apple-darwin"}


def verify(archive, plugin, platform, version):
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
        return {k: manifest[k] for k in ["name", "description"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path, help="Directory with release archives and SHA256SUMS")
    args = parser.parse_args()
    version = json.loads((ROOT / "apps.yaml").read_text())["version"]
    release = json.loads(subprocess.check_output([
        "gh", "release", "view", "v" + version, "-R", REPO, "--json", "assets,createdAt,tagName",
    ]))
    assets = {a["name"]: a for a in release["assets"]}
    checksums = {name: digest for digest, name in (line.split() for line in (args.assets / "SHA256SUMS").read_text().splitlines())}
    file = ROOT / "apps/web/lib/official-releases.json"
    releases = json.loads(file.read_text()) if file.exists() else {}
    data = {}
    for plugin in PLUGINS:
        targets = {}
        for platform in PLATFORMS:
            filename = f"omni-plugin-{plugin}-v{version}-{platform}.tar.gz"
            path = args.assets / filename
            with path.open("rb") as handle:
                digest = hashlib.file_digest(handle, "sha256").hexdigest()
            if (checksums[filename] != digest or assets[filename]["digest"] != "sha256:" + digest or
                    not 0 < path.stat().st_size == assets[filename]["size"] <= 256 * 1024 * 1024):
                raise ValueError(f"Checksum or size mismatch for {filename}")
            metadata = verify(path, plugin, platform, version)
            targets[platform] = dict(sha256=digest, size=path.stat().st_size)
        data[plugin] = dict(**metadata, targets=targets)
        print("Verified", plugin, version, "for", len(targets), "platforms")
    record = dict(date=release["createdAt"], plugins=data)
    if version in releases and releases[version] != record:
        raise ValueError("Refusing to overwrite a pinned release")
    releases[version] = record
    file.write_text(json.dumps(releases, indent=2) + "\n")


if __name__ == "__main__":
    main()
