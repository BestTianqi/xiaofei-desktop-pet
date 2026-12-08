"""Create a portable release and an editable project from the same clean Windows build."""
import argparse
import hashlib
import json
import runpy
import shutil
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
SKIN = runpy.run_path(str(ROOT / "skin-engine/install.py"))
QUARTET = ["quartet/" + name + ext for name in ("follow", "follow-chorus") for ext in (".webm", ".json")]
SHEETS = [f"{key}/{motion}.webp" for key in SKIN["OUTFITS"] for motion in SKIN["MOTIONS"]]
def face_sheets():
    return [f"{key}/{motion}.webp" for key in SKIN["OUTFITS"]
            for motion in SKIN["native_faces"](ROOT / "fei-motion" / key)[1]]
MODEL_DIR = Path("runtime/pet/lib/dialogue/voice-model")
MODEL = {
    "小菲_GPT_weights_v2.ckpt": "d953ebd28d7a97b9fb4eeafb22f5510f866d57928a60b5bf452f48ec41b365ab",
    "小菲_SoVITS_weights_v2.pth": "98d8bc440a00889655b84d0c617e148b43ef40cbc5184241b2bee97ed86a8d66",
    "小菲参考音频/大菲不在，呃这个直播间都是小菲的。.wav": "30469ed2ecaadf02073f54c6f9c503f6cd7547c76363997e5a4293f7556f5ba1",
}


def verify_voice_model(directory):
    for name, expected in MODEL.items():
        with (directory / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError(f"语音模型文件校验失败：{name}")


def install_voice_model(source, payload):
    target = payload / MODEL_DIR
    if source.resolve() == target.resolve():
        verify_voice_model(target)
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
        staged = Path(scratch)
        if source.is_file():
            with ZipFile(source, metadata_encoding="gbk") as archive:
                for name in MODEL:
                    archive.extract(name, staged)
        else:
            for name in MODEL:
                (staged / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source / name, staged / name)
        verify_voice_model(staged)
        for name in MODEL:
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            (staged / name).replace(target / name)


def files(directory):
    return sorted(p.relative_to(directory).as_posix() for p in directory.rglob("*") if p.is_file())


def check_payload(payload):
    verify_voice_model(payload / MODEL_DIR)
    if set(files(payload / MODEL_DIR)) != set(MODEL):
        raise ValueError("内置语音目录应仅包含小菲的两份权重和配套参考音频")
    helper = payload / "runtime/pet/runtime/electron-helper"
    if not (payload / "小菲桌宠.exe").is_file() or not (helper / "town-bench.js").is_file():
        raise ValueError("缺少启动程序或工作台")
    sheets = SHEETS + face_sheets()
    expected = {
        "fei-art": [f"{key}.png" for key in SKIN["OUTFITS"]],
        "fei-motion": sheets + [name.replace(".webp", ".json") for name in sheets] + QUARTET
                      + [key + "/face-thumbs.webp" for key in SKIN["OUTFITS"]],
        "voice": SKIN["voice_files"](),
    }
    for folder, wanted in expected.items():
        found = set(files(helper / folder))
        if found != set(wanted):
            raise ValueError(f"{folder} 缺失或多余的文件: {sorted(found ^ set(wanted))}")
    forbidden = {"playroom", "qa-entry.cjs", "qa-host.js", "__pycache__", "standalone-runtime.json",
                 "dialogue-voice.json", "main-config.jsonc", ".git", ".env"}
    for name in files(payload):
        if Path(name).suffix.lower() in {".mp4", ".srt", ".mov", ".mkv"}:
            raise ValueError(f"应用包不能包含介绍视频或字幕: {name}")
        if forbidden.intersection(Path(name).parts):
            raise ValueError(f"发行目录含有开发或个人文件: {name}")
    for name in ("main.js", "sprite.js", "preload.js", "skin-renderer.js"):
        if "playroom" in (helper / name).read_text("utf-8"):
            raise ValueError(f"{name} 含有废弃入口")


def sources():
    yield from ("build.py", "package_windows.py", "package_project.py", "windows-installer.nsi",
                "desktop-updates.cjs", "desktop-recall.cjs", "desktop-taskbar.cjs", "TaskbarOverlay.cs", "desktop-version.json", "Launcher.cs", "desktop-default.json", "desktop-link.cjs", "desktop-menu.js",
                "desktop-reminders.cjs", "使用说明.txt", "fei-art/CREDITS.txt", "fei-art/侦探小菲.ico")
    for name in ("main.cjs", "build_macos.py", "mac_smoke.py", "pet.icns"):
        yield "macos/" + name
    for name in ("install.py", "chat.cjs", "voice.cjs", "reference.wav", "settings.html", "settings.js", "settings.css",
                 "voice-picker.cjs", "engine-install.cjs", "7zr.exe", "run_api.py", "taffy-persona.txt"):
        yield "dialogue/" + name
    for name in ("install.py", "standalone_assets.py", "skin-main.js", "skin-renderer.js", "skin-hit.js", "skin.css",
                 "town-bench.js", "town-bench.html", "town-bench-preload.cjs", "town-bench-panel.js"):
        yield "skin-engine/" + name
    for name in ("cordis.patch.yml", "index.js", "package.json"):
        yield "dsh-link/" + name
    for name in SKIN["voice_files"]():
        yield "skin-engine/voice/" + name
    for key in SKIN["OUTFITS"]:
        yield "fei-art/" + key + ".png"
    for key in SKIN["OUTFITS"]:
        yield "fei-motion/" + key + "/native-faces.json"
    for name in SHEETS + face_sheets() + QUARTET:
        yield "fei-motion/" + name


def write_archive(output, entries):
    temporary = output.with_suffix(".zip.partial")
    with ZipFile(temporary, "w", ZIP_DEFLATED, compresslevel=5) as archive:
        for source, name in entries:
            archive.write(source, name)
    with ZipFile(temporary) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError(f"压缩包校验失败: {bad}")
    temporary.replace(output)


def package(payload, vendor, model, output):
    if model:
        install_voice_model(model, payload)
    check_payload(payload)
    if json.loads((vendor / "package.json").read_text("utf-8"))["version"] != "0.3.8":
        raise ValueError("上游构建输入必须是 dsh-pet 0.3.8")
    output.mkdir(parents=True, exist_ok=True)
    runtime = [(payload / name, "小菲桌宠/" + name) for name in files(payload)]
    project = [(ROOT / name, "源码/" + name) for name in sources()]
    upstream = ["LICENSE", "package.json", "lib/standalone.js",
                *("runtime/" + name for name in files(vendor / "runtime"))]
    project.extend((vendor / name, "源码/vendor/dsh-pet/" + name) for name in upstream)
    guide = ROOT / "项目说明.md"
    project.append((guide if guide.exists() else ROOT.parent / guide.name, guide.name))
    for source, name in project:
        if not source.is_file():
            raise FileNotFoundError(name)
    write_archive(output / "小菲桌宠-Windows-x64.zip", runtime)
    write_archive(output / "小菲桌宠-完整项目.zip", runtime + project)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--payload", type=Path, required=True)
    parser.add_argument("--vendor", type=Path, required=True)
    parser.add_argument("--voice-model", type=Path, help="可选：导入原始配布 ZIP 或解压目录")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    package(args.payload.resolve(), args.vendor.resolve(), args.voice_model, args.output_dir.resolve())
