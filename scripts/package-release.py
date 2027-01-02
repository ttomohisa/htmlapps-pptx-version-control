#!/usr/bin/env python3
"""Package the verified standalone build for a GitHub Release.

This script is intentionally offline and uses only the Python standard library.
It does not build or alter the browser application.
"""
import argparse
import base64
import gzip
import os
import subprocess
from datetime import datetime, timezone
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SITE_FILES = ("index.html", "index.self-extract.html", "dependency-manifest.json", "self-extract-manifest.json", "build-size-report.json", ".nojekyll")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git_file(commit, path):
    return subprocess.check_output(["git", "show", f"{commit}:{path}"], cwd=ROOT)


def validate_site(config, commit, dist):
    files = {name: required(dist / name).read_bytes() for name in SITE_FILES}
    normal, compact = files["index.html"], files["index.self-extract.html"]
    manifest = json.loads(files["dependency-manifest.json"])
    wrap = json.loads(files["self-extract-manifest.json"])
    version = config["version"]
    require(manifest["app"]["version"] == version and manifest["app"]["slug"] == config["slug"],
            "Dependency manifest app identity differs from the source")
    manifest_match = re.findall(rb"const BUILD_MANIFEST\s*=\s*(\{[^\r\n]+\});", normal)
    require(len(manifest_match) == 1 and json.loads(manifest_match[0]) == manifest,
            "Embedded dependency manifest does not match the published manifest")
    stamp = manifest["generatedAtUtc"]
    require(isinstance(stamp, str) and stamp.endswith("Z"), "Build time must be UTC")
    utc = datetime.fromisoformat(stamp.removesuffix("Z") + "+00:00").astimezone(timezone.utc)
    info = re.findall(rb'<div data-bk-info[^>]*>', normal)
    require(len(info) == 1 and all(value.encode("utf-8") in info[0] for value in (
        'data-version="' + version + '"', 'data-revision="' + commit + '"',
        'data-built="' + utc.strftime("%Y-%m-%d %H:%M UTC") + '"')),
        "App information does not identify the exact build version, UTC time and commit")
    source = "https://github.com/" + config["repository"]["owner"] + "/" + config["repository"]["name"] + "/tree/" + commit
    require(('data-bk-source href="' + source + '"').encode() in normal, "Missing exact source revision link")
    payloads = re.findall(rb'<script id="self-extract-payload" type="application/octet-stream">([\s\S]*?)</script>', compact)
    require(len(payloads) == 1 and compact.isascii(), "Invalid self-extract wrapper")
    payload = base64.b64decode(payloads[0], validate=True)
    require(gzip.decompress(payload) == normal, "Self-extract HTML does not restore the readable HTML")
    for key, value in (("source", normal), ("output", compact), ("compressedPayload", payload)):
        require(wrap[key]["sha256"] == hashlib.sha256(value).hexdigest() and wrap[key]["bytes"] == len(value),
                "Self-extract manifest mismatch: " + key)
    sizes = json.loads(files["build-size-report.json"])
    require(sizes["readableHtmlBytes"] == len(normal) and sizes["selfExtractHtmlBytes"] == len(compact),
            "Build size report differs from the validated HTML")
    require(files[".nojekyll"] == b"", ".nojekyll must be empty")
    return files

SEMVER = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")


def required(path: Path) -> Path:
    if not path.is_file() or path.is_symlink():
        raise ValueError(f"Missing or unsafe release input: {path}")
    return path


def sha256(path: Path) -> str:
    return hashlib.sha256(required(path).read_bytes()).hexdigest()


def changelog_section(version: str, commit: str) -> str:
    text = git_file(commit, "CHANGELOG.md").decode("utf-8")
    start = re.search(rf"(?m)^## (?:\[{re.escape(version)}\]|{re.escape(version)})(?:[ \t]+-[^\r\n]*)?[ \t]*$", text)
    if not start:
        raise ValueError(f"CHANGELOG.md has no section for version {version}")
    following = re.search(r"(?m)^## ", text[start.end():])
    body = text[start.end():start.end() + following.start() if following else None].strip()
    if not body or not any(line.lstrip().startswith("- ") for line in body.splitlines()):
        raise ValueError(f"CHANGELOG.md has no release notes for version {version}")
    return body


def canonical_paths(paths):
    # Path ordering on Windows is case-insensitive, but POSIX ordering is not.
    # Compare slash-separated *strings* to choose a platform-independent order.
    return sorted(paths, key=lambda path: path.as_posix())


def verify_distribution_zip(archive, entries):
    with ZipFile(required(archive)) as zipped:
        names = zipped.namelist()
        # ZIP member order does not affect the delivered contents. Accept
        # equivalent cross-platform archives; reject even an identical duplicate.
        require(len(names) == len(entries) and set(names) == set(entries) and
                zipped.testzip() is None and
                all(zipped.read(name) == content for name, content in entries.items()),
                "Distribution ZIP does not match the exact site and source files")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(ROOT / "release-assets"))
    parser.add_argument("--commit", required=True, help="Exact merged 40-character commit SHA")
    parser.add_argument("--run-id", default="", help="Build and validation workflow run ID")
    parser.add_argument("--validated", type=Path, default=ROOT / "dist", help="Verified site directory")
    parser.add_argument("--verify", action="store_true", help="Verify previously packaged assets without rewriting them")
    args = parser.parse_args()

    require(COMMIT.fullmatch(args.commit), "Release must name the exact 40-character commit SHA")
    require(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT).decode().strip() == args.commit,
            "Checkout does not match release SHA")
    config = json.loads(git_file(args.commit, "app.config.json"))
    require(config["repository"] == {"owner":"ttomohisa", "name":"htmlapps-pptx-version-control"}, "Wrong repository")
    version = config["version"]
    if not isinstance(version, str) or not SEMVER.fullmatch(version):
        raise ValueError(f"Expected a stable SemVer version in app.config.json: {version!r}")

    name = config["repository"]["name"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", name):
        raise ValueError("Unexpected repository name in app.config.json")

    dist = args.validated.resolve()
    if args.verify:
        require({path.name for path in dist.iterdir()} == set(SITE_FILES), "Expected exactly the verified flat site files")
    site = validate_site(config, args.commit, dist)

    # Preserve the existing normal/compact/ZIP asset names and ZIP HTML entry names.
    prefix = f"{name}-v{version}"
    output = Path(args.output).resolve()
    download_files = {
        f"{prefix}.html": site["index.html"],
        f"{prefix}.self-extract.html": site["index.self-extract.html"],
    }

    # Take documentation and all bundled licenses from the exact Git tree, not
    # the runner checkout (CRLF, directory ordering and untracked files differ).
    notices = subprocess.check_output(["git", "ls-tree", "-rz", "--name-only", args.commit, "--", "licenses"], cwd=ROOT)
    docs = ["README.md", "README.ja.md", "LICENSE", "THIRD_PARTY_NOTICES.md"]
    license_files = [item.decode("utf-8") for item in notices.split(b"\0") if item]
    require(license_files, "No bundled license files")
    # Keep the on-disk entry points that previous versions and portable distributions use.
    entries = {name: site[name] for name in ("index.html", "index.self-extract.html", "dependency-manifest.json", "self-extract-manifest.json", "build-size-report.json")}
    entries["favicon.svg"] = git_file(args.commit, "assets/favicon.svg")
    for name in docs + license_files:
        require(name not in entries and not name.startswith("/") and ".." not in name.split("/"), "Unexpected release path")
        entries[name] = git_file(args.commit, name)
    archive = output / f"{prefix}.zip"
    if not args.verify:
        output.mkdir(parents=True, exist_ok=True)
        for filename, content in download_files.items():
            (output / filename).write_bytes(content)
        with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=9) as zipped:
            for member in canonical_paths(map(Path, entries)):
                member_name = member.as_posix()
                content = entries[member_name]
                entry = ZipInfo(member_name, date_time=(1980, 1, 1, 0, 0, 0))
                entry.create_system = 3  # Stable ZIP metadata on Windows and Unix.
                entry.compress_type = ZIP_DEFLATED
                entry.external_attr = 0o644 << 16
                zipped.writestr(entry, content, compress_type=ZIP_DEFLATED, compresslevel=9)
    verify_distribution_zip(archive, entries)
    for filename, content in download_files.items():
        require(required(output / filename).read_bytes() == content, "Release HTML differs from Pages build")

    downloads = list(download_files) + [archive.name]
    checksums = "".join(f"{sha256(output / filename)}  {filename}\n" for filename in downloads)

    run_url = f"https://github.com/{config['repository']['owner']}/{name}/actions/runs/{args.run_id}" if args.run_id else ""
    notes = (
        "## 変更内容 / Changes\n\n"
        + changelog_section(version, args.commit)
        + f"\n\nVersion **{version}**; merged commit `{args.commit}`.\n\n"
        + "## Downloads\n\n"
        + "- `SHA256SUMS.txt`: SHA-256 checksums for the other downloads.\n"
        + f"- `{downloads[0]}`: Readable standalone HTML.\n"
        + f"- `{downloads[1]}`: Self-extracting standalone HTML.\n"
        + f"- `{downloads[2]}`: Full distribution with manifests, documentation and license notices.\n\n"
        + "## Verification\n\n"
        + (f"- [Merged-commit build and verification]({run_url}) succeeded before publication.\n" if run_url else "")
        + "- The release HTML files are taken from the verified build artifacts, not rebuilt after validation.\n"
        + "- The ZIP and SHA-256 checksums were validated before publication.\n"
    )
    outputs = {"SHA256SUMS.txt": checksums.encode("ascii"), "release-notes.md": notes.encode("utf-8")}
    if not args.verify:
        for filename, content in outputs.items():
            (output / filename).write_bytes(content)
    for filename, content in outputs.items():
        require(required(output / filename).read_bytes() == content, "Release metadata mismatch: " + filename)
    require({path.name for path in output.iterdir()} == set(downloads) | set(outputs),
            "Unexpected Release file")
    digest = sha256(output / "SHA256SUMS.txt")
    if os.getenv("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as handle:
            print("digest=" + digest, file=handle)
    print(f"[OK] Prepared v{version} release from commit {args.commit}")
    for filename in downloads + ["SHA256SUMS.txt", "release-notes.md"]:
        print("  " + str(output / filename))


if __name__ == "__main__":
    main()
