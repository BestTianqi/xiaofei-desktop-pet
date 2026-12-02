"""Package the built Windows desktop app using the Unicode NSIS compiler."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

from package_project import check_payload

ROOT = Path(__file__).resolve().parent


def package(compiler, payload, output):
    check_payload(payload)
    files = sorted(path.relative_to(payload) for path in payload.rglob("*") if path.is_file())
    directories = sorted({p for f in files for p in f.parents if p.parts},
                         key=lambda p: (-len(p.parts), str(p)))
    # Delete only the assets installed by this build, leaving private settings
    # and any files the user added alone.
    def nsis_path(rel):
        return '"$INSTDIR\\' + str(rel).replace("$", "$$") + '"'

    with tempfile.TemporaryDirectory() as tmp:
        manifest = Path(tmp) / "uninstall-files.nsh"
        lines = ["Delete " + nsis_path(f) for f in files]
        lines += ["RMDir " + nsis_path(p) for p in directories]
        manifest.write_text("\n".join(lines), encoding="utf-8-sig")
        subprocess.run([str(compiler), "/V2", "/INPUTCHARSET", "UTF8",
                        "/DAPPVERSION=" + json.loads((ROOT / "desktop-version.json").read_text("utf8"))["version"], f"/DPAYLOAD={payload}", f"/DSETUP={output}",
                        f"/DOWNED_FILES={manifest}", str(ROOT / "windows-installer.nsi")], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--makensis", required=True, type=Path)
    parser.add_argument("--payload", default=ROOT / "小菲桌宠", type=Path)
    parser.add_argument("--output", default=ROOT / "小菲桌宠-安装程序.exe", type=Path)
    args = parser.parse_args()
    package(args.makensis.resolve(), args.payload.resolve(), args.output.resolve())
