"""Connect the standalone host's existing chat and authenticated settings surface."""
from pathlib import Path
import json
import shutil

HERE = Path(__file__).resolve().parent


def replace(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Unexpected standalone dialogue hook: {old[:80]}")
    return text.replace(old, new)


def install_chat_persona(text):
    preset = json.dumps((HERE / "taffy-persona.txt").read_text(encoding="utf-8").strip(), ensure_ascii=False)
    enum = 'z.enum(["taffy", "original"])'
    for anchor, addition in (
        ("const settingsSchema = z.object({", f"chatPersona: {enum}.optional(),"),
        ("const fields = {", f"chatPersona: {enum},"),
        ("const publicNames = [", '"chatPersona",'),
        ("const DEFAULT_AI_SETTINGS = Object.freeze({", 'chatPersona: "taffy",'),
    ):
        text = replace(text, anchor, anchor + "\n\t" + addition)
    # Older settings can contain a saved provider key but no persona selection.
    text = replace(text, "persistedSchema.parse(loaded), DEFAULT_AI_SETTINGS",
                   "persistedSchema.parse({ chatPersona: DEFAULT_AI_SETTINGS.chatPersona, ...loaded }), DEFAULT_AI_SETTINGS")
    text = replace(text, "whisperIntervalSec: () => ai.getSettings().whisperIntervalSec",
                   "chatPersona: () => ai.getSettings().chatPersona,\n\t\t\twhisperIntervalSec: () => ai.getSettings().whisperIntervalSec")
    text = replace(text, "const petSystemPrompt = (found) => composeSystemPrompt({\n\t\tprompt: petPersona(found.conf, found.pet),",
                   f"const taffyChatPersona = {preset};\n\tconst petSystemPrompt = (found, chatPreset) => composeSystemPrompt({{\n\t\tprompt: chatPreset || petPersona(found.conf, found.pet),")
    text = replace(text, "const rounds = memoryRounds(found.conf);\n\t\tconst system = petSystemPrompt(found);",
                   'const rounds = memoryRounds(found.conf);\n\t\tconst system = petSystemPrompt(found, ctx.standaloneAi?.chatPersona() === "taffy" ? taffyChatPersona : undefined);')
    text = replace(text, '<fieldset><legend>定时自动碎碎念</legend>', '''<fieldset><legend>聊天人设</legend>
<label for="chatPersona">小菲的说话方式</label><select id="chatPersona" name="chatPersona"><option value="taffy">永雏塔菲 · 小菲</option><option value="original">原有桌宠人设</option></select>
<p class="hint">保存后从下一条回复起生效，继续使用已有对话记忆。</p></fieldset>
<fieldset><legend>定时自动碎碎念</legend>''')
    text = replace(text, "['protocol','baseUrl','model','whisperIntervalSec','maxTokens']",
                   "['protocol','baseUrl','model','chatPersona','whisperIntervalSec','maxTokens']")
    return replace(text, "clearApiKey: get('clearApiKey').checked,", "clearApiKey: get('clearApiKey').checked, chatPersona: get('chatPersona').value,")


def install(pet):
    directory = pet / "lib/dialogue"
    directory.mkdir(exist_ok=True)
    for name in ("voice.cjs", "engine-install.cjs", "7zr.exe", "run_api.py", "reference.wav"):
        shutil.copy2(HERE / name, directory / name)
    host = pet / "lib/standalone.js"
    text = host.read_text(encoding="utf-8")
    text = replace(text, '<legend>模型连接</legend>', '<legend>模型连接</legend><button type="button" id="deepseek-preset">使用 DeepSeek 官方接口</button>')
    text = replace(text, '例如 deepseek-chat', '例如 deepseek-flash')
    text = replace(text, '</noscript></main>', '</noscript>' + (HERE / "settings.html").read_text(encoding="utf-8") + '</main>')
    text = replace(text, "  const token = new URLSearchParams(location.hash", "  const voiceOnly = new URLSearchParams(location.search).get('view') === 'voice';\n  const token = new URLSearchParams(location.hash")
    text = replace(text, "const settingsStyle = `", "const settingsStyle = `\n" + (HERE / "settings.css").read_text(encoding="utf-8"))
    text = replace(text, '  if (!token) { message(', (HERE / "settings.js").read_text(encoding="utf-8") + '\n  if (!token) { message(')
    text = replace(text, "style-src 'self'; connect-src", "style-src 'self'; media-src blob:; connect-src")
    text = replace(text, 'if (pathname === "/standalone-ai/test") {', '''if (["/standalone-ai/voice", "/standalone-ai/voice-preview", "/standalone-ai/voice-speak", "/standalone-ai/dialogue-active", "/standalone-ai/voice-install", "/standalone-ai/voice-install-preview"].includes(pathname)) {
            require("./dialogue/voice.cjs").handle(req, res, pathname).catch(error => fail(res, error, options.logger));
            return;
        }
        if (pathname === "/standalone-ai/test") {''')
    text = replace(text, 'ai?.dispose();', 'ai?.dispose();\n            require("./dialogue/voice.cjs").stop();')
    text = replace(text, 'baseUrl: "",\n\tmodel: "",\n\tenabled: false,', 'baseUrl: "https://api.deepseek.com",\n\tmodel: "deepseek-flash",\n\tenabled: false,')
    text = replace(text, 'model: settings.model,\n\t\t\tmessages,\n\t\t\tstream: true,',
                   'model: settings.model,\n            ...(new URL(settings.baseUrl).origin === "https://api.deepseek.com" ? {thinking: {type:"disabled"}} : {}),\n\t\t\tmessages,\n\t\t\tstream: true,')
    # A provider change must never forward credentials saved for the previous origin.
    text = replace(text, 'const apiKey = clearApiKey ? "" : values.apiKey || previous.apiKey;', '''
        const sameProvider = !values.baseUrl || (previous.baseUrl && new URL(values.baseUrl).origin === new URL(previous.baseUrl).origin);
        const apiKey = clearApiKey ? "" : values.apiKey || (sameProvider ? previous.apiKey : "");''')
    text = replace(text, '? input.apiKey : current.apiKey).trim();',
                   '? input.apiKey : (baseUrl && current.baseUrl && safeEndpoint(baseUrl) && new URL(baseUrl).origin === new URL(current.baseUrl).origin ? current.apiKey : "")).trim();')
    text = replace(text, 'const chatWithPet = async (petId, text)', 'const chatWithPet = async (petId, text, presentInWorkbench = false)')
    text = replace(text, 'await chatWithPet(petId$1, text)', 'await chatWithPet(petId$1, text, parsed.presentInWorkbench === true)')
    text = replace(text, 'state.writePet(petId, "say", generated.image', 'if (!presentInWorkbench) state.writePet(petId, "say", generated.image')
    text = replace(text, 'const publishWhisper = async (petId) =>', '''const dialogueActive = petId => petId === "main" && require("./dialogue/voice.cjs").dialogueActive();
    const publishWhisper = async (petId, automatic = false) =>''')
    text = replace(text, 'state.writePet(petId, "say", result.image ? {\n\t\t\ttext: result.text,\n\t\t\timage: result.image\n\t\t} : { text: result.text });',
                   '''if (!automatic || !dialogueActive(petId)) state.writePet(petId, "say", {
            text: result.text, ...(result.image ? {image: result.image} : {}), automatic
        });''')
    text = replace(text, 'if (lock.locked(petId)) continue;', 'if (lock.locked(petId) || dialogueActive(petId)) continue;')
    text = replace(text, 'publishWhisper(petId).catch(() => {});', 'publishWhisper(petId, true).catch(() => {});')
    host.write_text(install_chat_persona(text), encoding="utf-8")
    helper = pet / "runtime/electron-helper"
    shutil.copy2(HERE / "voice-picker.cjs", helper / "voice-picker.cjs")
    events = helper / "events.js"
    text = replace(events.read_text(encoding="utf-8"), "if (said.kind === 'clear')",
                   "if (leaf.data?.automatic && s.wardrobe?.dialogueBusy) continue;\n    if (said.kind === 'clear')")
    events.write_text(text, encoding="utf-8")
    sprite = helper / "sprite.js"
    text = replace(sprite.read_text(encoding="utf-8"), '  showChatFromMenu() {',
                   "  showChatFromMenu() {\n    if (this.wardrobe) return window.petSkin.openWorkbench(this.pet.id, 'chat');")
    sprite.write_text(text, encoding="utf-8")
