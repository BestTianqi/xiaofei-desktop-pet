"""Copy the app source and indexed sound clips into the public Git checkout."""
import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_FILES = (
    "build.py", "package_project.py", "package_windows.py", "windows-installer.nsi", "Launcher.cs",
    "AGENTS.md", "TaskbarOverlay.cs", "desktop-default.json", "desktop-menu.js", "desktop-version.json",
    "desktop-link.cjs", "desktop-recall.cjs", "desktop-reminders.cjs", "desktop-taskbar.cjs",
    "desktop-updates.cjs", "使用说明.txt", "项目说明.md", "fei-art/CREDITS.txt", "fei-art/侦探小菲.ico", "dialogue/install.py",
    "dialogue/run_api.py", "dialogue/chat.cjs", "dialogue/voice.cjs", "dialogue/engine-install.cjs", "dialogue/7zr.exe", "dialogue/voice-picker.cjs", "dialogue/settings.html",
    "dialogue/settings.js", "dialogue/settings.css",
    "dialogue/taffy-persona.txt", "dsh-link/cordis.patch.yml", "dsh-link/index.js",
    "dsh-link/package.json", "skin-engine/voice/scenes.json", "macos/build_macos.py",
    "macos/mac_smoke.py", "macos/main.cjs", "macos/pet.icns",
)
SOURCE_PATTERNS = (
    "skin-engine/*.py", "skin-engine/*.js", "skin-engine/*.cjs", "skin-engine/*.html",
    "skin-engine/*.css", "skin-engine/*.json", "release/*.py", "tests/*.cjs", "tests/*.js",
    "tests/*.py", "macos/*.cjs",
)


def sync(checkout):
    if not (checkout / ".git").exists() or not (checkout / ".github/workflows/macos.yml").is_file():
        raise ValueError("Choose the public desktop-pet Git checkout")
    paths = {ROOT / name for name in SOURCE_FILES}
    for outfit in ("1883", "bunny", "detective", "idol"):
        paths.add(ROOT / "fei-motion" / outfit / "native-faces.json")
    scenes = json.loads((ROOT / "skin-engine/voice/scenes.json").read_text("utf8"))
    for scene in scenes:
        for line in scene["lines"]:
            clip = line["id"]
            if not re.fullmatch("[A-Za-z0-9_-]+", clip):
                raise ValueError(f"Invalid scene clip ID: {clip}")
            paths.add(ROOT / "skin-engine/voice" / (clip + ".ogg"))
    for pattern in SOURCE_PATTERNS:
        paths.update(ROOT.glob(pattern))
    for source in sorted(paths):
        rel = source.relative_to(ROOT)
        destination = checkout / rel
        destination.parent.mkdir(exist_ok=True, parents=True)
        shutil.copy2(source, destination)
    print(f"Copied {len(paths)} app source files. Review git status and diff before committing.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    sync(parser.parse_args().checkout.resolve())
