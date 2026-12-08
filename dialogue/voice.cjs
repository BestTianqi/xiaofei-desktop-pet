'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

const validInstall = root => root && ['runtime/python.exe', 'api_v2.py', 'GPT_SoVITS/configs/tts_infer.yaml']
  .every(file => fs.existsSync(path.join(root, file)));
function detectInstall() {
  const base = 'D:/GPT_SOVITS';
  const candidates = [process.env.GPT_SOVITS_HOME, base];
  if (fs.existsSync(base)) candidates.push(...fs.readdirSync(base).sort().reverse().map(name => path.join(base, name)));
  return candidates.find(validInstall) || '';
}

const modelDir = path.resolve(__dirname, 'voice-model');
const bundledVoice = {
  gpt: path.join(modelDir, '小菲_GPT_weights_v2.ckpt'),
  sovits: path.join(modelDir, '小菲_SoVITS_weights_v2.pth'),
  reference: path.join(modelDir, '小菲参考音频', '大菲不在，呃这个直播间都是小菲的。.wav'),
  prompt: '大菲不在，呃这个直播间都是小菲的。',
};
const defaults = () => ({ enabled: false, mode: process.platform === 'win32' ? 'managed' : 'external',
  preset: 'bundled', root: process.platform === 'win32' ? detectInstall() : '',
  url: 'http://127.0.0.1:9880', gpt: '', sovits: '', reference: '', prompt: '' });
const configFile = () => path.join(process.env.DSH_HOME, 'dsh-pet', 'dialogue-voice.json');
function save(settings) {
  const target = configFile();
  fs.writeFileSync(target + '.tmp', JSON.stringify(settings), 'utf8');
  fs.renameSync(target + '.tmp', target);
  resetDialogueVoice();
}
function presetOf(settings) {
  if (settings.preset !== undefined) return settings.preset;
  return settings.gpt || settings.sovits || settings.reference || settings.prompt ? 'custom' : 'service';
}
function read() {
  try {
    const saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    return { ...defaults(), ...saved, preset: presetOf(saved) };
  }
  catch (e) { if (e.code === 'ENOENT') return defaults(); throw e; }
}
function validate(input) {
  if (!input || typeof input.enabled !== 'boolean' || !['managed', 'external'].includes(input.mode))
    throw Error('请选择语音服务模式。');
  const result = { enabled: input.enabled, mode: input.mode, preset: presetOf(input) };
  if (!['bundled', 'custom', 'service'].includes(result.preset)) throw Error('请选择语音预设。');
  for (const key of ['root', 'url', 'gpt', 'sovits', 'reference', 'prompt']) {
    if (typeof input[key] !== 'string' || input[key].length > 2048) throw Error('请检查语音设置。');
    result[key] = input[key].trim();
  }
  if (result.mode === 'external') {
    let url;
    try { url = new URL(result.url); } catch { throw Error('请输入本机 API 地址。'); }
    if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/')
      throw Error('请输入本机 HTTP 服务地址，例如 http://127.0.0.1:9880。');
  } else {
    if (result.enabled && !validInstall(result.root)) throw Error('请选择包含 runtime/python.exe 和 api_v2.py 的整合包目录。');
  }
  if (result.mode === 'managed' && result.preset === 'custom') {
    if (Boolean(result.gpt) !== Boolean(result.sovits)) throw Error('请同时填写 GPT 和 SoVITS 权重，或同时留空。');
    for (const key of ['gpt','sovits']) {
      if (result[key] && (!path.isAbsolute(result[key]) || !fs.existsSync(result[key]))) throw Error('找不到权重文件。');
    }
  }
  if (result.preset === 'custom') {
    if (result.reference && (!path.isAbsolute(result.reference) || !fs.existsSync(result.reference))) throw Error('找不到参考音频。');
    if (Boolean(result.reference) !== Boolean(result.prompt)) throw Error('自选参考音频时，请同时填写它的中文原文。');
  }
  return result;
}

function resolveVoice(settings) {
  if (settings.preset === 'custom') return settings;
  if (settings.preset === 'service') return { ...settings, gpt: '', sovits: '', reference: '', prompt: '' };
  if (settings.preset !== 'bundled') throw Error('请选择语音预设。');
  for (const file of [bundledVoice.gpt, bundledVoice.sovits, bundledVoice.reference]) {
    if (!fs.existsSync(file)) throw Error('内置小菲语音文件缺失，请重新安装桌宠。');
  }
  return { ...settings, ...bundledVoice };
}

let worker;
function stop() {
  if (worker) { worker.child.kill(); worker = undefined; }
}
process.once('exit', stop);
function start(settings, cpu = false) {
  const key = JSON.stringify([settings.root, settings.gpt, settings.sovits]);
  if (worker?.key === key && (!cpu || worker.cpu)) return worker.ready;
  stop();
  if (!validInstall(settings.root)) throw Error('未找到 GPT-SoVITS 整合包。');
  const child = spawn(path.join(settings.root, 'runtime/python.exe'), ['-u', path.join(__dirname, 'run_api.py')], {
    cwd: settings.root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PATH: settings.root + path.delimiter + process.env.PATH },
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error('语音模型启动超时。')); }, 150000);
    createInterface({ input: child.stdout }).on('line', line => {
      if (line === 'XIAOFEI_TTS_DEVICE=cpu' && worker?.child === child) worker.cpu = true;
      const port = /^XIAOFEI_TTS_PORT=(\d+)$/.exec(line);
      if (port) { clearTimeout(timer); resolve('http://127.0.0.1:' + port[1]); }
    });
    const log = fs.createWriteStream(path.join(path.dirname(configFile()), 'dialogue-voice.log'), {flags:'w'});
    log.on('error', () => {});
    child.stderr.pipe(log);
    child.once('error', () => { clearTimeout(timer); reject(Error('无法启动 GPT-SoVITS。')); });
    child.once('close', () => {
      clearTimeout(timer);
      if (worker?.child === child) worker = undefined;
      reject(Error('语音服务已退出，请检查模型路径或 dialogue-voice.log。'));
    });
  });
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify({ gpt: settings.gpt, sovits: settings.sovits, cpu }) + '\n');
  worker = { key, child, ready, cpu };
  return ready;
}

function rpcSignal(signal) {
  const timeout = AbortSignal.timeout(120000);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}
async function setExternalBundledVoice(base, settings, signal) {
  for (const weight of ['gpt', 'sovits']) {
    const url = new URL('/set_' + weight + '_weights', base);
    url.searchParams.set('weights_path', settings[weight]);
    const response = await fetch(url, { redirect: 'error', signal: rpcSignal(signal) });
    if (!response.ok) throw Error('本机 GPT-SoVITS API v2 无法载入内置 ' + weight.toUpperCase() + ' 权重（HTTP ' + response.status + '）。');
    await response.arrayBuffer();
  }
}

async function requestWav(base, settings, text, signal) {
  const wav = settings.reference || path.join(__dirname, 'reference.wav');
  const response = await fetch(new URL('/tts', base), { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, signal: rpcSignal(signal),
    body: JSON.stringify({ text, text_lang: 'zh', ref_audio_path: wav,
      prompt_text: settings.prompt || '太棒了，好有成就感呀！', prompt_lang: 'zh',
      media_type: 'wav', streaming_mode: false, text_split_method: 'cut5' }) });
  if (!response.ok) throw Error('GPT-SoVITS 合成失败（HTTP ' + response.status + '），请检查参考音频与模型。');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WAVE' || data.length <= 44)
    throw Error('语音服务未返回有效的 WAV 音频。');
  for (let i = 12; i + 8 <= data.length;) {
    const length = data.readUInt32LE(i + 4);
    if (data.toString('ascii', i, i + 4) === 'data') {
      // GPT-SoVITS returns a zero-filled PCM chunk when inference runs out of GPU memory.
      return data.subarray(i + 8, i + 8 + length).some(byte => byte !== 0) ? data : null;
    }
    i += 8 + length + (length % 2);
  }
  throw Error('语音服务返回的 WAV 缺少音频数据。');
}

let busy = false;
let spokenRequest;
function stopReading() {
  if (spokenRequest || !busy) stop();
  spokenRequest?.abort();
  resetDialogueVoice();
}
// The workbench holds this request open until playback stops or the window closes.
const activeDialogues = new Set();
let dialogueVoice;
function resetDialogueVoice() {
  // A single held workbench request identifies the reply currently being read.
  dialogueVoice = activeDialogues.size === 1 ? { base: '', lastUsed: 0 } : undefined;
}
async function synthesize(options, text, preview) {
  if (busy) throw Error('上一条语音正在合成，请稍后再试。');
  busy = true;
  spokenRequest = preview ? undefined : new AbortController();
  const signal = spokenRequest?.signal;
  try {
    const settings = resolveVoice(options);
    const managed = settings.mode === 'managed';
    const externalBundled = !managed && settings.preset === 'bundled';
    if (preview || !externalBundled) resetDialogueVoice();
    const selection = !preview && externalBundled ? dialogueVoice : undefined;
    const base = managed ? await start(settings) : settings.url;
    const reuseWeights = selection && selection.base === base && Date.now() - selection.lastUsed < 90000;
    if (externalBundled && !reuseWeights) {
      await setExternalBundledVoice(base, settings, signal);
    }
    let data = await requestWav(base, settings, text, signal);
    if (!data && managed && worker && !worker.cpu) {
      data = await requestWav(await start(settings, true), settings, text, signal);
    }
    if (!data) throw Error('语音模型返回了静音，请检查参考音频和可用内存。');
    if (selection) {
      selection.base = base;
      selection.lastUsed = Date.now();
    }
    return data;
  } catch (e) {
    if (signal?.aborted) return null;
    resetDialogueVoice();
    if (e.message === 'fetch failed') throw Error('连接语音服务失败，请检查 GPT-SoVITS API 地址和运行状态。');
    throw e;
  } finally { spokenRequest = undefined; busy = false; }
}

const previewText = '你好呀，小菲来陪你聊天了喵。';
const installSupported = process.platform === 'win32' && process.arch === 'x64';
const idleInstall = () => ({ supported: installSupported, phase: 'idle', received: 0, total: 0,
  message: installSupported ? '可以安装并启用小菲语音。' : '一键安装适用于 Windows x64。' });
let installState = idleInstall();
let installing = false;
let enableAfterInstall;
let installPreview;
async function installVoice(requestedRoot, saved) {
  installing = true;
  enableAfterInstall = true;
  installPreview = undefined;
  installState = { ...idleInstall(), phase: 'starting', message: '正在检查本机语音引擎。' };
  try {
    let root = [requestedRoot, saved.root].find(validInstall) || detectInstall();
    if (!root) {
      root = await require('./engine-install.cjs').ensureEngine(progress => {
        installState = { ...installState, ...progress };
      });
    }
    if (!validInstall(root)) throw Error('语音引擎文件不完整，请重试安装。');
    root = path.resolve(root);
    installState = { ...installState, root, phase: 'starting', message: '正在启动内置小菲模型并合成试听。' };
    const next = { ...saved, root, enabled: true, mode: 'managed', preset: 'bundled' };
    const wav = await synthesize(next, previewText, true);
    save({ ...next, enabled: enableAfterInstall });
    installPreview = wav;
    installState = { ...installState, phase: 'ready', message: enableAfterInstall ? '小菲语音已启用，可以播放试听。' : '语音引擎已就绪，聊天朗读已关闭。' };
  } catch (error) {
    stop();
    installState = { ...installState, phase: 'error', message: error.message };
  } finally { installing = false; }
}

async function handle(req, res, pathname) {
  function json(code, value) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(value)); }
  function audio(wav) {
    res.writeHead(200, {'Content-Type':'audio/wav','Content-Length':wav.length,'Cache-Control':'no-store'});
    res.end(wav);
  }
  try {
    if (pathname === '/standalone-ai/dialogue-active' && req.method === 'GET') {
      activeDialogues.add(res);
      resetDialogueVoice();
      res.once('close', () => {
        activeDialogues.delete(res);
        resetDialogueVoice();
      });
      res.writeHead(200, {'Content-Type':'application/octet-stream','Cache-Control':'no-store'});
      res.flushHeaders();
      return;
    }
    const installer = pathname === '/standalone-ai/voice-install';
    if (installer && req.method === 'GET') return json(200, installState);
    if (pathname === '/standalone-ai/voice-install-preview') {
      if (req.method !== 'GET') return json(405, {error:'请使用 GET 获取试听。'});
      if (!installPreview) return json(409, {error:'小菲语音试听尚未就绪。'});
      return audio(installPreview);
    }
    if (pathname === '/standalone-ai/voice' && req.method === 'GET') return json(200, read());
    const toggle = pathname === '/standalone-ai/voice-enabled';
    if (toggle && req.method === 'GET') return json(200, { enabled: read().enabled });
    if (req.method !== 'POST') return json(405, {error:'需要 POST 请求。'});
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (toggle) {
      if (typeof input?.enabled !== 'boolean') return json(400, {error:'请选择是否朗读。'});
      if (installing && input.enabled) return json(409, {error:'语音引擎正在安装，请在安装完成后开启朗读。'});
      const current = read();
      if (input.enabled !== current.enabled) {
        const next = { ...current, enabled: input.enabled };
        if (next.enabled) validate(next);
        save(next);
      }
      if (!input.enabled) {
        if (installing) enableAfterInstall = false;
        else {
          stopReading();
          installState = idleInstall();
          installPreview = undefined;
        }
      }
      return json(200, {enabled: input.enabled});
    }
    if (installer) {
      if (installing || !installSupported) return json(200, installState);
      if (typeof input?.root !== 'string' || input.root.length > 2048) throw Error('请检查整合包目录。');
      const root = input.root.trim();
      if (worker && installState.phase === 'ready' && (!root || root === installState.root) && read().enabled) return json(200, installState);
      if (busy) return json(409, { ...installState, error:'正在合成语音，请在播报后重试。' });
      void installVoice(root, read());
      return json(200, installState);
    }
    if (installing) {
      if (pathname === '/standalone-ai/voice-speak') { res.writeHead(204); res.end(); return; }
      return json(409, {error:'正在安装并验证语音引擎，请稍后再试。'});
    }
    const saved = read();
    if (pathname === '/standalone-ai/voice') {
      const next = validate(input);
      save(next);
      installState = idleInstall();
      installPreview = undefined;
      if (!next.enabled) stopReading();
      else if (next.mode !== saved.mode || next.preset !== saved.preset || next.root !== saved.root || next.gpt !== saved.gpt || next.sovits !== saved.sovits) stop();
      return json(200, next);
    }
    const preview = pathname === '/standalone-ai/voice-preview';
    if (!preview && !saved.enabled) { res.writeHead(204); res.end(); return; }
    const text = preview ? previewText : input.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 16000) throw Error('没有可朗读的回复。');
    const wav = await synthesize(preview ? validate(input) : saved, text, preview);
    if (!wav) { res.writeHead(204); res.end(); return; }
    audio(wav);
  } catch (e) { json(400, {error:e.message}); }
}
module.exports = { handle, stop, dialogueActive: () => activeDialogues.size > 0 };
