"""Build the Windows desktop edition from an installed dsh-pet 0.3.8 and Electron."""
import argparse
import json
import os
import runpy
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image
from package_project import MODEL_DIR, install_voice_model


HERE = Path(__file__).resolve().parent
OUT = HERE / "小菲桌宠"
RUNTIME = OUT / "runtime"

def install_link(package, pet):
    host_path = pet / "lib/standalone.js"
    host = host_path.read_text(encoding="utf-8")
    # Carry over the old default display name while respecting names chosen by the user.
    host = host.replace("const name = rawName || id;",
                        'const name = id === "main" && rawName === "大肥鱼" ? "永雏小菲" : rawName || id;')
    link = RUNTIME / "bigfish-desktop-link"
    shutil.copytree(HERE / "dsh-link", link, dirs_exist_ok=True)
    shutil.copy2(package / "LICENSE", link)
    core = host.split("//#region src/host/work-status.ts\n", 1)[1].split("//#endregion", 1)[0]
    (link / "work-status.js").write_text(core + "\nexport { WorkStatusStore, reduceWorkStatus, goalUpdateAction };\n", encoding="utf-8")
    shutil.copy2(HERE / "desktop-link.cjs", pet / "runtime/electron-helper")
    marker = "const effectivePetList = () => flattenPetList(readAllConfig(configPaths));"
    if host.count(marker) != 1:
        raise ValueError("Unexpected standalone work status hook")
    hook = """
    ctx.effect(() => require("../runtime/electron-helper/desktop-link.cjs").watch(dshHome, (current, previous) => {
        const slot = "bigfish-dsh";
        if (current.state) workStatus.setState(slot, current.state, ++externalWorkSeq);
        else workStatus.clear(slot);
        publishWorkStatus();
        if (current.connected !== previous.connected && !current.state && require("../runtime/electron-helper/desktop-link.cjs").linkEnabled(dshHome)) {
            for (const pet of effectivePetList()) {
                state.writePet(pet.id, "say", { text: current.connected ? "DSH 已连接，开工啦！" : "DSH 已断开，陪你休息一会儿。" });
            }
        }
    }));
    """
    host_path.write_text(host.replace(marker, marker + hook), encoding="utf-8")


def copy_module_dependencies(package, destination):
    """Preserve Node resolution, including nested versions. The standalone entry has no DSH peers."""
    installed = {}

    def visit(source, target):
        manifest = json.loads((source / "package.json").read_text(encoding="utf-8"))
        optional = manifest.get("optionalDependencies", {})
        for name in {**manifest.get("dependencies", {}), **optional}:
            source_candidates = (p / "node_modules" / name for p in (source, *source.parents))
            child = next((p.resolve() for p in source_candidates if (p / "package.json").is_file()), None)
            if child is None:
                if name in optional:
                    continue
                raise FileNotFoundError(f"{source}: missing {name}")
            # A nearer nested copy takes precedence over a hoisted dependency.
            locations = [p / "node_modules" / name for p in (target, *target.parents) if p == RUNTIME or RUNTIME in p.parents]
            existing = next((p for p in locations if p in installed), None)
            if existing and installed[existing] == child:
                continue
            output = locations[0] if existing else RUNTIME / "node_modules" / name
            installed[output] = child
            shutil.copytree(child, output, dirs_exist_ok=True, ignore=shutil.ignore_patterns("node_modules", ".git"))
            visit(child, output)

    visit(package, destination)


def build(package, electron, bundled=None, voice_model=None):
    pet = RUNTIME / "pet"
    if json.loads((package / "package.json").read_text(encoding="utf-8"))["version"] != "0.3.8":
        raise ValueError("This desktop adaptation targets dsh-pet 0.3.8")
    clock_assets = bundled / "pet/assets" if bundled else package / "assets"
    runpy.run_path(str(HERE / "skin-engine/standalone_assets.py"))["install_assets"](clock_assets, pet / "assets", HERE / "fei-art/侦探小菲.ico")
    shutil.copytree(package / "runtime", pet / "runtime", dirs_exist_ok=True)
    (pet / "lib").mkdir(exist_ok=True)
    shutil.copy2(package / "lib/standalone.js", pet / "lib")
    for file in ("LICENSE", "package.json"):
        shutil.copy2(package / file, pet)
    if bundled:
        shutil.copytree(bundled / "node_modules", RUNTIME / "node_modules", dirs_exist_ok=True)
    else:
        copy_module_dependencies(package, pet)
    shutil.copytree(electron, RUNTIME / "electron", dirs_exist_ok=True)
    helper = pet / "runtime/electron-helper"
    main = helper / "main.js"
    original = main.read_text(encoding="utf-8")
    adapted = original.replace("app.setName('dsh-pet-electron-helper');",
                               "app.setName('XiaofeiDesktop');\napp.setPath('userData', path.join(process.env.DSH_HOME, 'chromium'));")
    anchor = "        })),\n      ),\n    );"
    if original.count(anchor) != 1 or adapted == original:
        raise ValueError("Unexpected Electron helper layout")
    tray_start = adapted.index("    tray.setContextMenu(")
    tray_end = adapted.index("\n", adapted.index("tray.on('click', () => tray.popUpContextMenu());", tray_start))
    adapted = adapted[:tray_start] + """
    const controls = require('./desktop-menu.js');
    controls.initializeDesktopMenu(tray);
    const popup = () => {
      const items = pets.map(pet => {
        const win = windows.get(pet.id);
        return {
          label: '显示桌宠', type: 'checkbox', checked: Boolean(win?.isVisible()), enabled: Boolean(win),
          click: () => { if (win.isVisible()) win.hide(); else win.showInactive(); },
        };
      });
      items.push(require('./skin-main.js').skinMenu(), ...controls.desktopMenu(tray));
      tray.popUpContextMenu(Menu.buildFromTemplate(items));
    };
    tray.on('click', popup);
    tray.on('right-click', popup);
    """ + adapted[tray_end:]
    start = adapted.index("  const openSite = (url) => {")
    end = adapted.index("\n  });", adapted.index("  ipcMain.on('pet:open-site'", start)) + len("\n  });")
    adapted = adapted[:start] + "  ipcMain.on('pet:open-site', require('./desktop-menu.js').openSettings);" + adapted[end:]
    adapted = adapted.replace("桌面宠物", "小菲桌宠").replace("dsh-pet 小菲桌宠", "小菲桌宠")
    adapted = adapted.replace("  createPetWindows();", "  createPetWindows();\n" + "  if (process.platform === 'win32' && process.env.XIAOFEI_RECALL_PIPE) {\n    require('./desktop-recall.cjs').listen(windows, lastRequestedBounds, ipcMain, process.env.XIAOFEI_RECALL_PIPE);\n  }\n")
    marker = "    win.setAlwaysOnTop(true, topmostLevel(process.platform));"
    first_show = marker + "\n    win.setVisibleOnAllWorkspaces"
    if adapted.count(first_show) != 1:
        raise ValueError("未找到小菲桌宠窗口的初始化位置")
    adapted = adapted.replace(first_show,
        "    if (process.platform === 'win32') require('./desktop-taskbar.cjs')(win);\n" + first_show)
    main.write_text(adapted, encoding="utf-8")
    sprite = helper / "sprite.js"
    sprite_text = sprite.read_text(encoding="utf-8")
    sprite_text = sprite_text.replace("OPEN_TARGET === 'desktop' ? '打开软件' : '打开网站'", "'AI 对话设置'")
    sprite_text = sprite_text.replace("    tools.push({ label: '查看余额', action: 'show-balance' });", "")
    sprite_text = sprite_text.replace("      S.displayMenuBranch(),", "")
    sprite.write_text(sprite_text, encoding="utf-8")
    for name in ("desktop-menu.js", "desktop-updates.cjs", "desktop-recall.cjs", "desktop-taskbar.cjs", "desktop-version.json"):
        shutil.copy2(HERE / name, helper)
    shutil.copy2(HERE / "desktop-reminders.cjs", helper)
    install_link(package, pet)
    runpy.run_path(str(HERE / "skin-engine/install.py"))["install"](helper, HERE / "fei-art")
    runpy.run_path(str(HERE / "dialogue/install.py"))["install"](pet)
    install_voice_model(voice_model or HERE / "小菲桌宠" / MODEL_DIR, OUT)
    shutil.copy2(HERE / "fei-art/CREDITS.txt", OUT / "小菲素材说明.txt")
    shutil.copy2(HERE / "desktop-default.json", RUNTIME)
    shutil.copy2(HERE / "使用说明.txt", OUT)
    shutil.copy2(HERE / "fei-art/侦探小菲.ico", RUNTIME / "pet.ico")
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
                    f"/out:{RUNTIME / 'TaskbarOverlay.exe'}", str(HERE / "TaskbarOverlay.cs")], check=True)
    version = json.loads((HERE / "desktop-version.json").read_text("utf-8"))["version"]
    with tempfile.TemporaryDirectory() as tmp:
        info = Path(tmp) / "AssemblyInfo.cs"
        info.write_text(f'[assembly: System.Reflection.AssemblyVersion("{version}.0")]', "utf8")
        subprocess.run([str(compiler), "/nologo", "/target:winexe", "/codepage:65001",
                    "/reference:System.Windows.Forms.dll", "/optimize+", f"/win32icon:{RUNTIME / 'pet.ico'}",
                    f"/out:{OUT / '小菲桌宠.exe'}", str(HERE / "Launcher.cs"), str(info)], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    dsh = Path.home() / ".dsh"
    bundled = HERE.parent / "小菲桌宠/runtime"
    vendor = HERE / "vendor/dsh-pet"
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--voice-model", type=Path, help="小菲语音配布 ZIP 或包含权重和参考音频的目录")
    parser.add_argument("--package", type=Path, default=vendor if vendor.is_dir() else dsh / "profiles/web/node_modules/dsh-pet")
    parser.add_argument("--electron", type=Path, default=bundled / "electron" if vendor.is_dir() else dsh / "electron")
    args = parser.parse_args()
    OUT = args.output.resolve()
    RUNTIME = OUT / "runtime"
    if OUT.exists() and any(OUT.iterdir()):
        parser.error("请用 --output 选择空目录，避免旧文件混入发行版。")
    model_source = args.voice_model or (bundled.parent / MODEL_DIR if vendor.is_dir() else HERE / "小菲桌宠" / MODEL_DIR)
    build(args.package.resolve(), args.electron.resolve(), bundled if args.package == vendor else None, model_source)
