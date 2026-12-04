"""Keep the verified latest GitHub Release. Git refs are never modified."""
import argparse
import re
import time
from pathlib import Path

import requests

from github import API, GUIDE, PACKAGES, PROJECT, assets, request, sha256, token, verify


def version(tag):
    match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    if not match:
        raise ValueError(f"Inspect non-version release before cleanup: {tag}")
    return tuple(map(int, match.groups()))


def listings(session):
    records = []
    for page in range(1, 1000):
        batch = request(session, "GET", API + "/releases", params={"per_page": 100, "page": page, "v": time.time_ns()})
        records.extend(batch)
        if len(batch) < 100:
            return records
    raise RuntimeError("Release inventory did not finish")


def inspect(latest, entries, archive):
    current = assets(latest)
    old = []
    for row in entries:
        if row["id"] == latest["id"]:
            continue
        tag = row["tag_name"]
        if version(tag) >= version(latest["tag_name"]):
            raise ValueError(f"Release {tag} is not older than latest")
        old.append(row)
        print(f"{tag} ({'draft' if row['draft'] else 'public'}, ID {row['id']})", flush=True)
        for asset in row["assets"]:
            name = asset["name"]
            if name in PACKAGES:
                destination = "superseded application"
            elif (name in current and asset["digest"] == current[name]["digest"]
                  and asset["size"] == current[name]["size"] and asset["digest"]):
                destination = "identical asset on latest"
            elif (not GUIDE.fullmatch(name) and archive is not None and Path(name).name == name
                  and (archive / name).is_file() and (archive / name).stat().st_size == asset["size"]
                  and "sha256:" + sha256(archive / name) == asset["digest"]):
                destination = "verified local archive"
            else:
                raise ValueError(f"Preserve before deleting {tag}: {name}")
            print(f"  {name} — {destination}", flush=True)
    return old


def prune(tag, archive, apply):
    version(tag)
    session = requests.Session()
    session.headers["Authorization"] = "Bearer " + token()
    def latest_release():
        latest = request(session, "GET", API + "/releases/latest", params={"v": time.time_ns()})
        if latest["tag_name"] != tag or latest["draft"] or latest["prerelease"]:
            raise ValueError("Requested tag must be the public latest release")
        return latest

    verify(tag)
    latest = latest_release()
    rows = inspect(latest, listings(session), archive)
    if not apply:
        print(f"Dry run: {len(rows)} releases eligible for removal from {PROJECT}")
        return
    for row in rows:
        if latest_release()["id"] != latest["id"]:
            raise ValueError("Latest release changed during cleanup")
        url = f"{API}/releases/{row['id']}"
        found = request(session, "GET", url)
        if found["tag_name"] != row["tag_name"] or found["id"] == latest["id"]:
            raise ValueError("Release identity changed during cleanup")
        inspect(latest, [found], archive)
        request(session, "DELETE", url)
        print("Removed release", row["tag_name"], flush=True)
    remaining = listings(session)
    if [r["id"] for r in remaining] != [latest["id"]]:
        raise ValueError("Unexpected releases remain")
    verify(tag)
    print("Sole release:", tag, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag")
    parser.add_argument("--archive", type=Path, help="Locally preserved, version-specific non-guide attachments")
    parser.add_argument("--apply", action="store_true", help="Delete listed older releases (default is dry-run)")
    args = parser.parse_args()
    prune(args.tag, args.archive, args.apply)
