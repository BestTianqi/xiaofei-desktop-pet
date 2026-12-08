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
    text = replace(text, "const loaded = readAiSettings(home);", """const loaded = readAiSettings(home);
        if (loaded?.protocol === "openai-compatible" && loaded.model === "deepseek-flash" &&
            safeEndpoint(loaded.baseUrl) && loaded.baseUrl && new URL(loaded.baseUrl).origin === "https://api.deepseek.com") {
            loaded.model = DEFAULT_AI_SETTINGS.model;
            if (loaded.maxTokens === 1024) loaded.maxTokens = DEFAULT_AI_SETTINGS.maxTokens;
            if (loaded.timeoutMs === 30000) loaded.timeoutMs = DEFAULT_AI_SETTINGS.timeoutMs;
        }""")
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


def install_workbench_chat(text):
    text = replace(text, 'const require = createRequire(import.meta.url);',
                   'const require = createRequire(import.meta.url);\nconst workbenchChat = require("./dialogue/chat.cjs");')
    start = text.index('const memoryPath = join(userRoot, "memory.json");')
    end = text.index('return run$1;\n\t};', start) + len('return run$1;\n\t};')
    text = text[:start] + 'const chatImages = workbenchChat.imageMemory();\n\tconst memory = workbenchChat.memoryStore(userRoot);' + text[end:]
    text = replace(text, 'const chatWithPet = async (petId, text, presentInWorkbench = false) => withMemoryLock(async () => {',
                   'const chatWithPet = async (petId, text, presentInWorkbench = false, images = [], workbench = false, live, conversationId, ticket) => memory.run(petId, conversationId, ticket, async (file, turnSignal) => {')
    old = 'const system = petSystemPrompt(found, ctx.standaloneAi?.chatPersona() === "taffy" ? taffyChatPersona : undefined);'
    text = replace(text, old, '''const preset = ctx.standaloneAi?.chatPersona() === "taffy" ? taffyChatPersona : petPersona(found.conf, found.pet);
        const oldDefault = "你是桌宠小菲。偶尔用简短、自然的一句话回应主人。";
        const system = petSystemPrompt(found, [preset === oldDefault ? "" : preset, workbenchChat.assistantPrompt].filter(Boolean).join("\\n\\n"));''')
    text = replace(text, 'const pool = found.conf.chatImageEnabled === true', 'const pool = !workbench && found.conf.chatImageEnabled === true')
    text = replace(text, 'const mem = await readMemory();\n\t\tconst bucket', 'const mem = await memory.read(file);\n\t\tconst bucket')
    text = replace(text, 'const list = sliceMemoryRounds(entry.messages, rounds);',
                   '''const list = workbenchChat.historyFor(sliceMemoryRounds(entry.messages, rounds), {
            id: petId, cache: conversationId ? undefined : chatImages, workbench, system, current: text, images, limit: MAX_INPUT_CHARS
        });''')
    text = replace(text, 'pool, configuredModel(found.conf, "chatModel"));', 'pool, configuredModel(found.conf, "chatModel"), images, workbench, live, turnSignal);')
    text = replace(text, 'userText, pool = [], preferred)', 'userText, pool = [], preferred, images = [], workbench = false, live, turnSignal)')
    text = replace(text, 'system, history, userText, pool);\n\t\tif (result.ok) return result;',
                   'system, history, userText, pool, images, workbench, live, turnSignal);\n\t\tif (result.ok || live || turnSignal.aborted) return result;')
    text = replace(text, 'system, history, userText, pool) {', 'system, history, userText, pool, images, workbench, live, turnSignal) {')
    text = replace(text, 'const historyMessages = history.map((m) => m.role === "user" ? createUserMessage({\n\t\tcontent: [{\n\t\t\ttype: "text",\n\t\t\ttext: m.content\n\t\t}],',
                   'const historyMessages = history.map((m) => m.role === "user" ? createUserMessage({\n\t\tcontent: workbenchChat.content(m.content, m.images),')
    text = replace(text, 'content: [{\n\t\t\t\ttype: "text",\n\t\t\t\ttext: wantImage ? userText + imageInstruction(pool) : userText\n\t\t\t}],',
                   'content: workbenchChat.content(wantImage ? userText + imageInstruction(pool) : userText, images),')
    text = replace(text, 'messages: [...historyMessages, createUserMessage({',
                   'workbenchChat: workbench,\n\t\tmessages: [...historyMessages, createUserMessage({')
    text = replace(text, 'chatPersona: () => ai.getSettings().chatPersona,',
                   'chatPersona: () => ai.getSettings().chatPersona,\n\t\t\tchatTimeout: () => ai.getSettings().timeoutMs,')
    text = replace(text, 'const deadline = AbortSignal.timeout(TIMEOUT_MS);\n\tconst supportsOff = await supportsReasoningOff(ctx, sel.provider, sel.model);\n\tconst wantImage',
                   'const timeout = AbortSignal.timeout(workbench ? ctx.standaloneAi.chatTimeout() : TIMEOUT_MS);\n\tconst deadline = AbortSignal.any(live ? [timeout, turnSignal, live.signal] : [timeout, turnSignal]);\n\tconst supportsOff = await supportsReasoningOff(ctx, sel.provider, sel.model);\n\tconst wantImage')
    before, chat = text.split('const historyMessages = history.map', 1)
    chat = replace(chat, '.join("").trim();\n\tif (!text) return {', '.join("");\n\tif (!text.trim()) return {')
    chat = replace(chat, 'for await (const chunk of llm.stream(options)) assembler.push(chunk);', '''for await (const chunk of llm.stream(options)) {
            assembler.push(chunk);
            if (live && chunk.type === "text" && chunk.text) await live.delta(chunk.text, deadline);
        }''')
    text = before + 'const historyMessages = history.map' + chat
    text = replace(text, 'if (!generated.ok) return generated;', 'turnSignal.throwIfAborted();\n\t\tif (!generated.ok) return generated;\n\t\tlive?.signal.throwIfAborted();')
    text = replace(text, 'const now = Date.now();\n\t\tentry.messages.push({',
                   'const now = Math.max(Date.now(), (Number(entry.messages.at(-1)?.ts) || 0) + 1);\n\t\tentry.messages.push({')
    text = replace(text, 'role: "user",\n\t\t\tcontent: text,\n\t\t\tts: now',
                   'role: "user",\n\t\t\tcontent: text || "（发送了 " + images.length + " 张图片）",\n\t\t\t...(images.length ? {imageCount: images.length} : {}),\n\t\t\tts: now')
    text = replace(text, 'await writeMemory(mem);', '''if (conversationId) workbenchChat.saveImages(entry.messages, images);
        await memory.write(file, mem);
        if (!conversationId) chatImages.remember(petId, now, images);''')

    # Only HTTP requests approved by the standalone token/origin check can carry attachments.
    # The Electron helper's legacy scheme/pipe route calls handlePetRoute without this flag.
    text = replace(text, 'const handlePetRoute = async (rawUrl, method, body, signal)', 'const handlePetRoute = async (rawUrl, method, body, signal, desktopChat = false, streamResponse, ticket)')
    text = replace(text, 'body, abort.signal);',
                   'body, abort.signal, req.workbenchChat === true, req.workbenchChat && req.headers.accept === "application/x-ndjson" ? res : undefined, req.chatTicket);')
    text = replace(text, 'options.logger.debug("收到本机 HTTP 请求");', '''options.logger.debug("收到本机 HTTP 请求");
        const desktopChat = Boolean(security) && ["POST", "GET"].includes(req.method) && pathname === ROUTE_PREFIX + "/chat" &&
            new URL(req.url, "http://127.0.0.1").searchParams.get("surface") === "desktop";
        req.workbenchChat = desktopChat;
        if (security && req.method === "POST" && pathname === ROUTE_PREFIX + "/chat") req.chatTicket = workbenchChat.trackPost(res);''')
    text = replace(text, 'const limit = pathname === "/standalone-ai/settings" ? MAX_SETTINGS_BYTES : MAX_REQUEST_BYTES;',
                   'const limit = desktopChat && req.method === "POST" ? workbenchChat.maxRequestBytes : pathname === "/standalone-ai/settings" ? MAX_SETTINGS_BYTES : MAX_REQUEST_BYTES;')
    text = replace(text, 'if (bounded) route(bounded, res, pathname);',
                   'if (bounded) { bounded.workbenchChat = desktopChat; bounded.chatTicket = req.chatTicket; route(bounded, res, pathname); }')
    post = text.index('const text = typeof parsed.text === "string" ? parsed.text.trim() : "";', text.index('if (rest === "chat")'))
    result = text.index('const result = await chatWithPet(petId$1, text, parsed.presentInWorkbench === true);', post)
    text = text[:post] + '''let input;
                    try { input = workbenchChat.validateInput(parsed, desktopChat); }
                    catch (error) { return {kind: "json", status: 200, obj: {ok: false, reason: "bad-request", message: error.message}}; }
                    ''' + text[result:]
    text = replace(text, 'const result = await chatWithPet(petId$1, text, parsed.presentInWorkbench === true);',
                   '''if (input.deleteConversation) {
                        await memory.remove(petId$1, input.conversationId, chatImages);
                        return {kind:"json", status:200, obj:{ok:true, deleted:true}};
                    }
                    const generate = live => chatWithPet(petId$1, input.text, parsed.presentInWorkbench === true, input.images, input.workbench, live, input.conversationId, ticket);
                    if (input.workbench && streamResponse) return workbenchChat.streamReply(streamResponse, signal, generate);
                    const result = await generate();''')
    text = replace(text, 'const mem = await readMemory();', '''let conversationId;
                    try { conversationId = workbenchChat.validateConversation(url.searchParams.get("conversationId") ?? undefined, desktopChat); }
                    catch (error) { return {kind: "json", status: 200, obj: {ok: false, reason: "bad-request", message: error.message}}; }
                    const mem = await memory.read(memory.file(petId$1, conversationId));''')
    text = replace(text, 'const messages = sliceMemoryRounds(list, rounds);', '''const messages = sliceMemoryRounds(list, rounds).map(message => {
                        if (!desktopChat || !message.imageCount) return message;
                        const images = conversationId ? workbenchChat.storedImages(message) : chatImages.restore(petId$1, message);
                        const {images: persisted, ...fields} = message;
                        return images.length ? {...fields, images} : fields;
                    });''')

    # Different windows may generate concurrently; saving model settings or exiting aborts every active call.
    text = replace(text, 'let requests = [];\n\tlet active;', 'let requests = [];\n\tconst active = new Set();')
    text = replace(text, 'if (active) throw new Error("Standalone AI is busy.', 'if (active.size && !request.workbenchChat) throw new Error("Standalone AI is busy.')
    text = replace(text, 'active = controller;', 'active.add(controller);')
    text = replace(text, 'if (active === controller) active = void 0;', 'active.delete(controller);')
    for prefix in ('saving = true;', 'disposed = true;'):
        text = replace(text, prefix + '\n\t\t\tactive?.abort();', prefix + '\n\t\t\tfor (const controller of active) controller.abort();')

    start = text.index('const messages = data.messages.map((message) => ({', text.index('function parseRequest(options, model)'))
    end = text.index('if (size > MAX_INPUT_CHARS', start)
    text = text[:start] + '''const messages = data.messages.map(message => workbenchChat.providerMessage(message, textBlock, options.workbenchChat === true))
        .filter(message => Array.isArray(message.content) || message.content.trim().length > 0);
    const system = data.system ?? "";
    const size = system.length + messages.reduce((sum, message) => sum + workbenchChat.textLength(message), 0);
    ''' + text[end:]
    text = replace(text, 'request: {\n\t\t\tsystem,\n\t\t\tmessages',
                   'request: {\n\t\t\tworkbenchChat: options.workbenchChat === true,\n\t\t\tsystem,\n\t\t\tmessages')
    text = replace(text, 'system: request.system,\n\t\tmessages: request.messages,',
                   'system: request.system,\n\t\tmessages: request.messages.map(workbenchChat.anthropicMessage),')
    text = replace(text, 'logger.warn("Standalone AI request failed.");',
                   '''if ([400, 415, 422].includes(error?.status) && request.messages.some(message => Array.isArray(message.content)))
                throw new Error("模型未接受这次图文请求，请检查模型的图片支持、图片格式和大小。", {cause: error});
            logger.warn("Standalone AI request failed.");''')
    text = replace(text, 'const MAX_INPUT_CHARS = 32768;', 'const MAX_INPUT_CHARS = 131072;')
    text = replace(text, 'const MAX_OUTPUT_CHARS = 16384;', 'const MAX_OUTPUT_CHARS = 131072;')
    return replace(text, 'const MAX_EVENTS = 4096;', 'const MAX_EVENTS = 65536;')


def install(pet):
    directory = pet / "lib/dialogue"
    directory.mkdir(exist_ok=True)
    for name in ("chat.cjs", "voice.cjs", "engine-install.cjs", "7zr.exe", "run_api.py", "reference.wav"):
        shutil.copy2(HERE / name, directory / name)
    host = pet / "lib/standalone.js"
    text = host.read_text(encoding="utf-8")
    text = replace(text, '<legend>模型连接</legend>', '<legend>模型连接</legend><button type="button" id="deepseek-preset">使用 DeepSeek V4 Flash（支持识图）</button>')
    text = replace(text, '例如 deepseek-chat', '例如 deepseek-v4-flash')
    text = replace(text, '</noscript></main>', '</noscript>' + (HERE / "settings.html").read_text(encoding="utf-8") + '</main>')
    text = replace(text, "  const token = new URLSearchParams(location.hash", "  const voiceOnly = new URLSearchParams(location.search).get('view') === 'voice';\n  const token = new URLSearchParams(location.hash")
    text = replace(text, "const settingsStyle = `", "const settingsStyle = `\n" + (HERE / "settings.css").read_text(encoding="utf-8"))
    text = replace(text, '  if (!token) { message(', (HERE / "settings.js").read_text(encoding="utf-8") + '\n  if (!token) { message(')
    text = replace(text, "style-src 'self'; connect-src", "style-src 'self'; media-src blob:; connect-src")
    text = replace(text, 'if (pathname === "/standalone-ai/test") {', '''if (["/standalone-ai/voice", "/standalone-ai/voice-enabled", "/standalone-ai/voice-preview", "/standalone-ai/voice-speak", "/standalone-ai/dialogue-active", "/standalone-ai/voice-install", "/standalone-ai/voice-install-preview"].includes(pathname)) {
            require("./dialogue/voice.cjs").handle(req, res, pathname).catch(error => fail(res, error, options.logger));
            return;
        }
        if (pathname === "/standalone-ai/test") {''')
    text = replace(text, 'ai?.dispose();', 'ai?.dispose();\n            require("./dialogue/voice.cjs").stop();')
    text = replace(text, 'baseUrl: "",\n\tmodel: "",\n\tenabled: false,', 'baseUrl: "https://api.deepseek.com",\n\tmodel: "deepseek-v4-flash",\n\tenabled: false,')
    text = replace(text, 'maxTokens: 1024,\n\ttimeoutMs: 3e4,', 'maxTokens: 8192,\n\ttimeoutMs: 120000,')
    for ending in ('.optional()', ','):
        text = replace(text, 'maxTokens: z.number().int().min(128).max(4096)' + ending,
                       'maxTokens: z.number().int().min(128).max(16384)' + ending)
        text = replace(text, 'timeoutMs: z.number().int().min(1e3).max(6e4)' + ending,
                       'timeoutMs: z.number().int().min(1e3).max(180000)' + ending)
    text = replace(text, 'max="4096" step="1" value="1024"', 'max="16384" step="1" value="8192"')
    text = replace(text, 'model: settings.model,\n\t\t\tmessages,\n\t\t\tstream: true,',
                   'model: settings.model,\n            ...(new URL(settings.baseUrl).origin === "https://api.deepseek.com" ? {thinking: {type:request.workbenchChat && ["deepseek-v4-flash","deepseek-flash"].includes(settings.model) ? "enabled" : "disabled"}} : {}),\n\t\t\tmessages,\n\t\t\tstream: true,')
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
    host.write_text(install_workbench_chat(install_chat_persona(text)), encoding="utf-8")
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
