"""Compile a versioned Windows launcher and package the tested desktop payload."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import package_project
import package_windows


def payload_version(payload):
    helper = payload / "runtime/pet/runtime/electron-helper"
    version = json.loads((ROOT / "desktop-version.json").read_text("utf8"))["version"]
    if json.loads((helper / "desktop-version.json").read_text("utf8"))["version"] != version:
        raise ValueError("The staged app and source versions differ")
    return version


def compile_launcher(payload):
    version = payload_version(payload)
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    with tempfile.TemporaryDirectory() as tmp:
        info = Path(tmp) / "AssemblyInfo.cs"
        info.write_text(f'[assembly: System.Reflection.AssemblyVersion("{version}.0")]\n'
                        f'[assembly: System.Reflection.AssemblyFileVersion("{version}.0")]\n', "utf8")
        launcher = Path(tmp) / "小菲桌宠.exe"
        subprocess.run([str(csc), "/nologo", "/target:winexe", "/codepage:65001", "/optimize+",
                        "/reference:System.Windows.Forms.dll", f"/win32icon:{payload / 'runtime/pet.ico'}",
                        f"/out:{launcher}", str(ROOT / "Launcher.cs"), str(info)], check=True)
        shutil.copy2(launcher, payload / launcher.name)
    print(f"Compiled launcher {version}", flush=True)


def package(payload, output, compiler):
    if output == payload or payload in output.parents:
        raise ValueError("Select an output directory outside the app payload")
    version = payload_version(payload)
    launcher_path = str(payload / "小菲桌宠.exe")
    reported = subprocess.check_output(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                                        "[Diagnostics.FileVersionInfo]::GetVersionInfo($env:XIAOFEI_PACKAGE_EXE).FileVersion"],
                                       env={**os.environ, "XIAOFEI_PACKAGE_EXE": launcher_path}, text=True).strip()
    if reported != version + ".0":
        raise ValueError(f"Launcher reports {reported}, expected {version}.0")
    package_project.check_payload(payload)
    output.mkdir(parents=True, exist_ok=True)
    archive = output / "Xiaofei-Desktop-Portable-x64.zip"
    package_project.write_archive(archive, [(payload / name, "小菲桌宠/" + name)
                                             for name in package_project.files(payload)])
    installer = output / "Xiaofei-Desktop-Setup-x64.exe"
    partial = installer.with_suffix(".partial.exe")
    package_windows.package(compiler, payload, partial)
    partial.replace(installer)
    print(f"Windows packages: {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--payload", type=Path, default=ROOT / "小菲桌宠")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--makensis", type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--launcher-only", action="store_true")
    modes.add_argument("--package-tested-launcher", action="store_true")
    args = parser.parse_args()
    if not args.launcher_only and (not args.output or not args.makensis):
        parser.error("Packaging requires --output and --makensis")
    payload = args.payload.resolve()
    if not args.package_tested_launcher:
        compile_launcher(payload)
    if not args.launcher_only:
        package(payload, args.output.resolve(), args.makensis.resolve())
