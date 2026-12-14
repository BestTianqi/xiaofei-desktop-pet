"""Install the wardrobe renderer into a staged dsh-pet 0.3.8 desktop helper."""
import base64
from itertools import groupby
import json
import shutil
from pathlib import Path

from PIL import Image


HERE = Path(__file__).resolve().parent
OUTFITS = {
    "detective": "侦探服",
    "1883": "1883菲",
    "idol": "偶像服菲",
    "bunny": "兔女郎小菲",
}


MOTIONS = ("idle", "wave", "dance", "eat", "bow", "think", "cheer", "walk",
           "lift", "swing", "tumble", "land", "pat", "hammer")
MASK_SIZE = 96


def native_faces(source):
    names = json.loads((source / "native-faces.json").read_text("utf8"))
    return names, [f"face-{i}" for i in range(len(names))]


def prepare_face_thumbnails(source, target, faces):
    atlas = Image.new("RGBA", (8 * 80, ((len(faces) + 7) // 8) * 80))
    for index, motion in enumerate(faces):
        with Image.open(source / (motion + ".webp")) as image:
            side = image.height
            box = tuple(round(v * side) for v in (2.30, .16, 2.70, .56))
            face = image.crop(box).resize((80, 80), Image.Resampling.LANCZOS)
            atlas.paste(face, (index % 8 * 80, index // 8 * 80))
    atlas.save(target, lossless=True)


def voice_files():
    scenes = json.loads((HERE / "voice/scenes.json").read_text("utf-8"))
    return ["scenes.json", *sorted({line["id"] + ".ogg" for scene in scenes for line in scene["lines"]})]


def prepare_portrait(source, target):
    with Image.open(source) as original:
        image = original.convert("RGBA")
    alpha = image.getchannel("A")
    bounds = alpha.point(lambda v: 255 if v >= 12 else 0).getbbox()
    if not bounds or alpha.getextrema()[0] == 255:
        raise ValueError(f"{source}: expected a transparent character portrait")
    image.crop(bounds).save(target)


def frame_mask(alpha):
    mask = alpha.resize((MASK_SIZE, MASK_SIZE), Image.Resampling.BOX)
    pixels = mask.point(lambda v: 1 if v >= 32 else 0).tobytes()
    rows = []
    for start in range(0, len(pixels), MASK_SIZE):
        row = bytes([0]) + pixels[start:start + MASK_SIZE] + bytes([0])
        rows.append(bytes(i for i in range(MASK_SIZE + 1) if row[i] != row[i + 1]))
    packed = bytearray()
    for runs, identical in groupby(rows):
        packed.extend((sum(1 for _ in identical), len(runs)))
        packed.extend(runs)
    return base64.b64encode(packed).decode("ascii")


def prepare_motion(source, target):
    frames = []
    radius = 0
    with Image.open(source) as image:
        columns = 3 if source.stem.startswith("face-") else 4
        tile_size = image.width // columns
        rows = image.height // tile_size
        valid_rows = (1,) if columns == 3 else (4,) if source.stem == "scene" else (3, 6, 12)
        if (rows not in valid_rows or tile_size < 256 or image.size != (columns * tile_size, rows * tile_size)
                or image.n_frames != 1 or "A" not in image.getbands()):
            raise ValueError(f"{source}: expected a static RGBA sheet of square frames of at least 256px")
        alpha = image.getchannel("A")
        for frame in range(columns * rows):
            x, y = frame % columns * tile_size, frame // columns * tile_size
            tile = alpha.crop((x, y, x + tile_size, y + tile_size))
            bounds = tile.point(lambda v: 255 if v >= 32 else 0).getbbox()
            if not bounds:
                raise ValueError(f"{source}: frame {frame} is empty")
            radius = max(radius, tile_size / 2 - bounds[0], bounds[2] - tile_size / 2)
            frames.append(frame_mask(tile))
    shutil.copy2(source, target)
    target.with_suffix(".json").write_text(json.dumps(frames, separators=(",", ":")), encoding="ascii")
    return radius / tile_size


def patch(helper, filename, replacements):
    path = helper / filename
    text = path.read_text(encoding="utf-8")
    for before, after in replacements:
        if text.count(before) != 1:
            raise ValueError(f"{filename}: expected a single occurrence of {before!r}")
        text = text.replace(before, after)
    path.write_text(text, encoding="utf-8")


def install(helper, artdir):
    helper, artdir = Path(helper), Path(artdir)
    destination = helper / "fei-art"
    destination.mkdir(exist_ok=True)
    catalog = {}
    dance_files = ("follow.json", "follow.webm", "follow-chorus.json", "follow-chorus.webm")
    quartet = helper / "fei-motion/quartet"
    quartet.mkdir(parents=True, exist_ok=True)
    for file in dance_files:
        shutil.copy2(artdir.parent / "fei-motion/quartet" / file, quartet / file)
    for key, label in OUTFITS.items():
        filename = key + ".png"
        prepare_portrait(artdir / filename, destination / filename)
        sheets = helper / "fei-motion" / key
        sheets.mkdir(parents=True, exist_ok=True)
        source = artdir.parent / "fei-motion" / key
        expressions, faces = native_faces(source)
        prepare_face_thumbnails(source, sheets / "face-thumbs.webp", faces)
        motions = [*MOTIONS, *faces]
        radius = max(prepare_motion(source / f"{motion}.webp", sheets / f"{motion}.webp") for motion in motions)
        # Incremental release builds may still contain the previous solo encodes.
        for file in dance_files:
            (sheets / file).unlink(missing_ok=True)
        catalog[key] = {"label": label, "radius": radius, "expressions": expressions, "motions": [*motions, "follow", "follow-chorus"],
                        "frontFacing": False}
    (helper / "skin-catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    voice = helper / "voice"
    voice.mkdir(exist_ok=True)
    for file in voice_files():
        shutil.copy2(HERE / "voice" / file, voice / file)
    for name in ("skin-main.js", "skin-hit.js", "skin-renderer.js", "skin.css", "town-bench.js", "town-bench.html", "town-bench-preload.cjs", "town-bench-panel.js"):
        shutil.copy2(HERE / name, helper / name)
    patch(helper, "index.html", [
        ("<title>dsh-pet 桌宠（桌面模式）</title>", "<title>小菲桌宠</title>"),
        ("    </style>", '    </style>\n    <link rel="stylesheet" href="./skin.css" />'),
        ('    <script src="./sprite.js">', '    <script src="./skin-hit.js"></script>\n    <script src="./skin-renderer.js"></script>\n    <script src="./sprite.js">'),
    ])
    patch(helper, "preload.js", [
        ("contextBridge.exposeInMainWorld('petBridge', {", """contextBridge.exposeInMainWorld('petSkin', {
  catalog: require('./skin-catalog.json'),
  scenes: require('./voice/scenes.json'),
  volume: () => ipcRenderer.sendSync('skin:get-volume'),
  onVolume(callback) {
    const listener = (_event, level) => callback(level);
    ipcRenderer.on('skin:volume-changed', listener);
    return () => ipcRenderer.removeListener('skin:volume-changed', listener);
  },
  whisperVoice: value => ipcRenderer.sendSync('skin:whisper-voice', value),
  masks: (key, motion) => require('./skin-hit.js').encoded(key, motion),
  current: () => ipcRenderer.sendSync('skin:get'),
  idleWhispers: value => ipcRenderer.sendSync('skin:idle-whispers', value),
  facePreference: (key, change) => ipcRenderer.sendSync('skin:face-preference', key, change),
  size: value => ipcRenderer.sendSync('skin:size', value),
  select: key => ipcRenderer.send('skin:select', key),
  benchStart: petId => ipcRenderer.send('town-bench:start', petId),
  openWorkbench: (petId, tab) => ipcRenderer.send('town-bench:open', petId, tab),
  onDialogue(callback) {
    const listener = (_event, phase, text, duration) => callback(phase, text, duration);
    ipcRenderer.on('workbench:dialogue', listener);
    return () => ipcRenderer.removeListener('workbench:dialogue', listener);
  },
  publishWorkbenchMenu: tree => ipcRenderer.send('workbench:tree', tree),
  onWorkbenchMenu(callback) {
    const listener = (_event, leaf) => callback(leaf);
    ipcRenderer.on('workbench:command', listener);
    return () => ipcRenderer.removeListener('workbench:command', listener);
  },
  benchDrop: () => ipcRenderer.sendSync('town-bench:drop'),
  benchCancel: () => ipcRenderer.send('town-bench:cancel'),
  pose: value => ipcRenderer.send('skin:pose', value),
  onChange(callback) {
    const listener = (_event, key) => callback(key);
    ipcRenderer.on('skin:change', listener);
    return () => ipcRenderer.removeListener('skin:change', listener);
  },
});

contextBridge.exposeInMainWorld('petBridge', {"""),
    ])
    patch(helper, "main.js", [
        ("""                hit.dispatchEvent(
                  new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 400, clientY: 260, screenX: 400, screenY: 260 }),
                );""", """                sprites[0].openWorkbenchMenu({ x: 400, y: 260 });"""),
        ("function createPetWindows() {", "const wardrobe = require('./skin-main.js');\nwardrobe.listen();\n\nfunction createPetWindows() {"),
        ("const mg = winMargins.get(win.id);", "const mg = wardrobe.withPose(win, winMargins.get(win.id));"),
        ("            winMargins.get(win.id),", "            wardrobe.withPose(win, winMargins.get(win.id)),"),
    ])
    patch(helper, "pointer-target.js", [
        ("  const r = spriteHitRect(bounds, margins);", """  if (margins?.skinPose) {
    const { mask, matrix } = margins.skinPose;
    return require('./skin-hit.js').contains(mask, matrix, point.x - bounds.x, point.y - bounds.y) ? 'body' : 'margin';
  }
  const r = spriteHitRect(bounds, margins);"""),
        ("if (offBodyMs >= OFF_BODY_RELEASE_MS)", "if (margins?.skinPose || offBodyMs >= OFF_BODY_RELEASE_MS)"),
    ])
    body_test = "px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h"
    patch(helper, "events.js", [
        ("const stateChanged = this.prevWorkState !== state;",
         "const stateChanged = this.prevWorkState !== state;\n  if (stateChanged) this.wardrobe?.workChanged(state);"),
    ])
    # Run the upstream hit-box, margin and collision geometry at boot and on resize.
    sprite_source = (helper / "sprite.js").read_text(encoding="utf-8")
    menu_start = sprite_source.index("    if (!tree.length) return;", sprite_source.index("  onContextMenu(e) {"))
    menu_end = sprite_source.index("\n  }", menu_start)
    start = sprite_source.index("    this.size = pet.size;")
    stop = sprite_source.index("    window.__dshPetDebug.winMargin = this.margin;", start) + len("    window.__dshPetDebug.winMargin = this.margin;")
    measure = sprite_source[start:stop]
    patch(helper, "sprite.js", [
        ("""  onContextMenu(e) {
    const d = this.dragState;
    if (d.active || d.dragging || this.justDragged || this.menuOpen) return;
    e.preventDefault();""", """  onContextMenu(e) {
    e.preventDefault();
    if (this.dragState.active || this.dragState.dragging || this.justDragged || this.menuOpen) return;
    this.wardrobe?.randomInteraction();
  }

  openWorkbenchMenu() { window.petSkin.openWorkbench(this.pet.id); }

  workbenchItems() {"""),
        (sprite_source[menu_start:menu_end], "    return tree;"),
        ("    this.stopThrow(); // 菜单弹出前停住飞行中的宠物\n    this.stopMove(); // 菜单悬停期间宠物不漫游", ""),
        ("    const pending = this.pending;", """    this.anim = next;
    this.once = nextOnce;
    const pending = this.pending;"""),
        (measure, """    this.font = pet.font || config.font || S.DEFAULT_FONT;
    this.sizeSetting = pet.id === 'main' ? window.petSkin.size() : { value: 100 };
    this.measureSize(this.sizeSetting.value);"""),
        ("    this.font = fontConf;", ""),
        ("  relayout() {", "  measureSize(percent) {\n" + measure.replace("pet.size;", "Math.round(this.pet.size * percent / 100);").replace("pet.font || config.font || S.DEFAULT_FONT", "this.font") + "\n  }\n\n  relayout() {"),
        ("  playIdle() {", "  playIdle() {\n    if (this.wardrobe?.tryIdleVariation(true)) return;"),
        ("    rootEl.appendChild(this.el);", """    rootEl.appendChild(this.el);
    this.wardrobe = this.pet.id === 'main' ? new DesktopWardrobe(this) : null;"""),
        ("    this.ac.abort();", "    this.wardrobe?.dispose();\n    this.ac.abort();"),
        ("    this._facing = value;", "    this._facing = value;\n    this.wardrobe?.face(value);"),
        ("      this.playback = playbackId || null;", """      this.playback = playbackId || null;
      if (!nextOnce && !this.workState && S.poolIncludes(this.animations.events?.workStatus ?? [], next)) {
        el.loop = false;
        el.onended = () => this.handleEnded();
      }
      this.wardrobe?.play(next, url);"""),
        ("    // 抓取速度日志：stopThrow 之前读", "    this.wardrobe?.notePress(e);\n    // 抓取速度日志：stopThrow 之前读"),
        ("    this.dragState.sling = sling;", "    this.dragState.sling = sling;\n    this.dragState.shortcut = isOpenShortcut(e);"),
        ("      if (this.animations.drag.length) {", "      if (!this.wardrobe?.beginCarry(d) && this.animations.drag.length) {"),
        ("    this.dragTrail = S.trimTrail(this.dragTrail, now);", "    this.dragTrail = S.trimTrail(this.dragTrail, now);\n    this.wardrobe?.updateCarry(this.dragTrail, now);"),
        ("      // 拖拽松手：workStatus", "      if (this.wardrobe?.endCarry(e)) return;\n      // 拖拽松手：workStatus"),
        ("    if (!this.animations.clicks.length) return;", "    if (this.wardrobe?.patHead(e)) return;\n    if (!this.animations.clicks.length) return;"),
        ("  stopThrow() {", "  stopThrow() {\n    this.wardrobe?.interruptFlight();"),
        ("  startThrow(px, py, vx, vy) {", "  startThrow(px, py, vx, vy) {\n    this.wardrobe?.interruptFlight();"),
        ("    this.frozen = next;", """    this.frozen = next;
    if (next) {
      this.wardrobe?.cancelGesture();
      this.wardrobe?.releaseDirect();
    }
    this.wardrobe?.freeze(next);"""),
        ("  handleEnded() {", "  handleEnded() {\n    if (this.frozen && !this.wardrobe?.manual) this.wardrobe?.freeze(true);"),
        ("const isEvent = S.isEventAnim(animations.events, this.anim);",
         "if (this.wardrobe?.holdManualMotion()) return;\n    const isEvent = S.isEventAnim(animations.events, this.anim);"),
        ("    if (this.tip.textContent !== this.pet.name) this.tip.textContent = this.pet.name;", """    const name = this.wardrobe?.name || this.pet.name;
    if (this.tip.textContent !== name) this.tip.textContent = name;"""),
        ("    const inBody = " + body_test + ";", "    const inBody = this.wardrobe?.hit(wx, wy) ?? (" + body_test + ");"),
        ("      this.setTip(" + body_test + ");", "      this.setTip(this.wardrobe?.hit(e.clientX, e.clientY) ?? (" + body_test + "));"),
        ("    const more = S.buildMoreBranch(this.menuItems);", "    if (this.wardrobe) tools.unshift({ label: '工作台', action: 'open-workbench' }, this.wardrobe.menu(), ...this.wardrobe.actionMenus());\n    const more = S.buildMoreBranch(this.menuItems);"),
        ("{ label: '碎碎念', action: 'whisper' },", "this.wardrobe?.whisperMenu() || { label: '碎碎念', action: 'whisper' },"),
        ("    if (leaf.action === 'third-party') {", """    if (leaf.action === 'local-whisper') {
      this.wardrobe?.sayLocalWhisper();
      return;
    }
    if (leaf.action === 'scene-whisper') {
      this.wardrobe?.showWhisperLine(leaf.label);
      return;
    }
    if (leaf.action === 'toggle-whisper-voice') {
      this.wardrobe?.toggleWhisperVoice();
      return;
    }
    if (leaf.action === 'toggle-local-whisper') {
      this.wardrobe?.toggleWhispers();
      return;
    }
    if (leaf.action === 'open-workbench') {
    window.petSkin.openWorkbench(this.pet.id);
      return;
    }
    if (leaf.action === 'desktop-size') {
      this.wardrobe?.resize(leaf.percent);
      return;
    }
    if (leaf.action === 'fei-motion') {
      this.wardrobe?.direct(leaf.motion);
      return;
    }
    if (leaf.action === 'select-skin') {
      window.petSkin.select(leaf.skin);
      return;
    }
    if (leaf.action === 'third-party') {"""),
    ])
