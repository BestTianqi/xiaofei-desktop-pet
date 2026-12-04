"""Prepare, build and publish a GitHub release tied to an explicit source tag."""
import argparse
import hashlib
import os
import re
import subprocess
import time
from pathlib import Path

import requests

PROJECT = "BestTianqi/xiaofei-desktop-pet"
API = f"https://api.github.com/repos/{PROJECT}"
WINDOWS = ("Xiaofei-Desktop-Portable-x64.zip", "Xiaofei-Desktop-Setup-x64.exe")
PACKAGES = {*WINDOWS, "Xiaofei-Desktop-macOS-arm64.zip", "Xiaofei-Desktop-macOS-x64.zip"}
GUIDE = re.compile(r"Xiaofei-Desktop-Guide(?:-[A-Za-z0-9]+)*\.(?:mp4|srt)")


def token():
    if os.environ.get("GH_TOKEN"):
        return os.environ["GH_TOKEN"]
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="Never")
    found = subprocess.run(["git", "-c", "credential.interactive=false", "credential", "fill"],
                           input="protocol=https\nhost=github.com\n\n", capture_output=True, text=True,
                           env=env, timeout=12, check=True)
    return dict(line.split("=", 1) for line in found.stdout.splitlines() if "=" in line)["password"]


def request(session, method, url, **kwargs):
    response = session.request(method, url, timeout=kwargs.pop("timeout", 40), **kwargs)
    response.raise_for_status()
    return response.json() if response.content else None


def sha256(path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()


def assets(release):
    return {item["name"]: item for item in release["assets"] if item["state"] == "uploaded"}


def upload_file(session, current, path):
    digest = "sha256:" + sha256(path)
    asset = assets(current).get(path.name)
    if not asset:
        with path.open("rb") as data:
            asset = request(session, "POST", current["upload_url"].split("{")[0], params={"name": path.name},
                            headers={"Content-Type": "application/octet-stream"}, data=data, timeout=(30, 900))
    if asset["digest"] != digest or asset["size"] != path.stat().st_size:
        raise ValueError(f"Uploaded asset differs from the local file: {path.name}")
    print(path.name, digest, flush=True)


def carry_guides(session, current, source, folder):
    folder.mkdir(parents=True, exist_ok=True)
    for name, asset in assets(source).items():
        if not GUIDE.fullmatch(name):
            continue
        path = folder / name
        expected = asset["digest"]
        if not path.exists() or "sha256:" + sha256(path) != expected:
            partial = path.with_suffix(path.suffix + ".partial")
            with requests.get(asset["browser_download_url"], stream=True, timeout=(20, 120)) as response:
                response.raise_for_status()
                with partial.open("wb") as dest:
                    for chunk in response.iter_content(1024 * 1024):
                        dest.write(chunk)
            if partial.stat().st_size != asset["size"] or "sha256:" + sha256(partial) != expected:
                raise ValueError(f"Guide checksum differs from the source release: {name}")
            partial.replace(path)
        upload_file(session, current, path)


def check_set(release):
    items = assets(release)
    if not PACKAGES.issubset(items):
        raise ValueError("Expected all four application packages")
    items = {name: items[name] for name in PACKAGES}
    if any(not re.fullmatch("sha256:[0-9a-f]{64}", item.get("digest") or "")
           or not item["size"] for item in items.values()):
        raise ValueError("Expected four complete packages with GitHub SHA-256 digests")
    return items


def find_run(session, tag, commit):
    results = request(session, "GET", API + "/actions/workflows/macos.yml/runs",
                      params={"head_sha": commit, "event": "workflow_dispatch", "per_page": 100})
    return next((r for r in results["workflow_runs"]
                 if r["display_title"] == f"Build macOS {tag}" and r["head_sha"] == commit), None)


def verify(tag):
    with requests.Session() as session:
        params = {"verify": str(time.time_ns())}
        latest = request(session, "GET", API + "/releases/latest", params=params)
        if latest["tag_name"] != tag or latest["draft"] or latest["prerelease"]:
            raise ValueError("The latest public release does not match the requested tag")
        for name, item in sorted(check_set(latest).items()):
            with session.get(item["browser_download_url"], headers={"Range": "bytes=0-3"},
                             params=params, stream=True, timeout=(20, 80)) as response:
                response.raise_for_status()
                start = next(response.iter_content(4))
                expected = b"MZ" if name.endswith(".exe") else b"PK\x03\x04"
                if not start.startswith(expected):
                    raise ValueError(f"Unexpected file signature for {name}")
            print(name, item["size"], item["digest"], flush=True)
        print(latest["html_url"], flush=True)


def release(args):
    tag = args.tag
    if not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ValueError("Expected a vMAJOR.MINOR.PATCH tag")
    if args.action == "verify":
        return verify(tag)
    session = requests.Session()
    session.headers.update({"Authorization": "Bearer " + token(), "Accept": "application/vnd.github+json"})
    ref = request(session, "GET", API + "/git/ref/tags/" + tag)["object"]
    while ref["type"] == "tag":
        ref = request(session, "GET", ref["url"])["object"]
    if ref["type"] != "commit":
        raise ValueError("The release tag must identify a source commit")
    commit = ref["sha"]
    releases = request(session, "GET", API + "/releases", params={"per_page": 100})
    current = next((r for r in releases if r["tag_name"] == tag), None)
    if args.action == "draft":
        if current is None:
            if not args.notes:
                raise ValueError("Pass --notes with the release notes file")
            current = request(session, "POST", API + "/releases", json={
                "tag_name": tag, "target_commitish": commit, "name": "小菲桌宠 " + tag[1:],
                "body": args.notes.read_text("utf-8-sig"), "draft": True, "make_latest": "false"})
        print("draft" if current["draft"] else "public", current["html_url"])
        return
    if not current:
        raise ValueError("Create the draft first")
    if args.action == "status":
        run = find_run(session, tag, commit)
        print("packages", sorted(assets(current)))
        print("CI", (run["status"], run["conclusion"], run["html_url"]) if run else "none")
        return
    if not current["draft"]:
        raise ValueError("This release is already public")
    if args.action == "upload":
        for name in WINDOWS:
            upload_file(session, current, args.output / name)
    elif args.action == "guides":
        if args.from_tag and not re.fullmatch(r"v\d+\.\d+\.\d+", args.from_tag):
            raise ValueError("Invalid guide source tag")
        source_url = "/releases/tags/" + args.from_tag if args.from_tag else "/releases/latest"
        source = request(session, "GET", API + source_url)
        if not any(GUIDE.fullmatch(name) for name in assets(source)):
            raise ValueError("No guide attachments in the source release")
        carry_guides(session, current, source, args.output / "guides")
    elif args.action == "dispatch":
        item = assets(current)[WINDOWS[0]]
        if item["digest"] != "sha256:" + sha256(args.output / WINDOWS[0]):
            raise ValueError("The remote portable ZIP must match the local ZIP")
        if find_run(session, tag, commit):
            raise ValueError("A workflow for this tag exists. Check its status or rerun failed jobs.")
        request(session, "POST", API + "/actions/workflows/macos.yml/dispatches",
                json={"ref": tag, "inputs": {"tag": tag, "sha256": item["digest"][7:]}})
        print("Dispatched", tag, commit)
    elif args.action == "publish":
        items = check_set(current)
        for name in WINDOWS:
            if items[name]["digest"] != "sha256:" + sha256(args.output / name):
                raise ValueError(f"Local Windows package differs: {name}")
        run = find_run(session, tag, commit)
        if not run or run["conclusion"] != "success":
            raise ValueError("Native macOS tests have not passed for this source tag")
        request(session, "PATCH", current["url"], json={"draft": False, "make_latest": "true"})
        verify(tag)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["draft", "upload", "guides", "dispatch", "status", "publish", "verify"])
    parser.add_argument("tag")
    parser.add_argument("--notes", type=Path)
    parser.add_argument("--from-tag", help="Guide source, defaults to the previous latest release")
    parser.add_argument("--output", type=Path, default=Path.cwd())
    release(parser.parse_args())
