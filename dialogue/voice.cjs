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

const defaults = () => ({ enabled: false, mode: 'managed', root: detectInstall(),
  url: 'http://127.0.0.1:9880', gpt: '', sovits: '', reference: '', prompt: '' });
const configFile = () => path.join(process.env.DSH_HOME, 'dsh-pet', 'dialogue-voice.json');
function read() {
  try { return { ...defaults(), ...JSON.parse(fs.readFileSync(configFile(), 'utf8')) }; }
  catch (e) { if (e.code === 'ENOENT') return defaults(); throw e; }
}
function validate(input) {
  if (!input || typeof input.enabled !== 'boolean' || !['managed', 'external'].includes(input.mode))
    throw Error('请选择语音服务模式。');
  const result = { enabled: input.enabled, mode: input.mode };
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
    if (Boolean(result.gpt) !== Boolean(result.sovits)) throw Error('请同时填写 GPT 和 SoVITS 权重，或同时留空。');
    for (const key of ['gpt','sovits']) {
      if (result[key] && (!path.isAbsolute(result[key]) || !fs.existsSync(result[key]))) throw Error('找不到权重文件。');
    }
  }
  if (result.reference && (!path.isAbsolute(result.reference) || !fs.existsSync(result.reference))) throw Error('找不到参考音频。');
  if (Boolean(result.reference) !== Boolean(result.prompt)) throw Error('自选参考音频时，请同时填写它的中文原文。');
  return result;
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
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PATH: settings.root + path.delimiter + process.env.PATH },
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

async function requestWav(base, settings, text) {
  const wav = settings.reference || path.join(__dirname, 'reference.wav');
  const response = await fetch(new URL('/tts', base), { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000),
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
// The workbench holds this request open until playback stops or the window closes.
const activeDialogues = new Set();
async function synthesize(settings, text) {
  if (busy) throw Error('上一条语音正在合成，请稍后再试。');
  busy = true;
  try {
    const managed = settings.mode === 'managed';
    const base = managed ? await start(settings) : settings.url;
    let data = await requestWav(base, settings, text);
    if (!data && managed && worker && !worker.cpu) {
      data = await requestWav(await start(settings, true), settings, text);
    }
    if (!data) throw Error('语音模型返回了静音，请检查参考音频和可用内存。');
    return data;
  } catch (e) {
    if (e.message === 'fetch failed') throw Error('连接语音服务失败，请检查 GPT-SoVITS API 地址和运行状态。');
    throw e;
  } finally { busy = false; }
}

async function handle(req, res, pathname) {
  function json(code, value) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(value)); }
  try {
    if (pathname === '/standalone-ai/dialogue-active' && req.method === 'GET') {
      activeDialogues.add(res);
      res.once('close', () => activeDialogues.delete(res));
      res.writeHead(200, {'Content-Type':'application/octet-stream','Cache-Control':'no-store'});
      res.flushHeaders();
      return;
    }
    const saved = read();
    if (pathname === '/standalone-ai/voice' && req.method === 'GET') return json(200, saved);
    if (req.method !== 'POST') return json(405, {error:'需要 POST 请求。'});
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (pathname === '/standalone-ai/voice') {
      const next = validate(input);
      const target = configFile();
      fs.writeFileSync(target + '.tmp', JSON.stringify(next), 'utf8');
      fs.renameSync(target + '.tmp', target);
      if (!next.enabled || next.mode !== saved.mode || next.root !== saved.root || next.gpt !== saved.gpt || next.sovits !== saved.sovits) stop();
      return json(200, next);
    }
    const preview = pathname === '/standalone-ai/voice-preview';
    if (!preview && !saved.enabled) { res.writeHead(204); res.end(); return; }
    const text = preview ? '你好呀，小菲来陪你聊天了喵。' : input.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 16000) throw Error('没有可朗读的回复。');
    const wav = await synthesize(preview ? validate(input) : saved, text);
    res.writeHead(200, {'Content-Type':'audio/wav','Content-Length':wav.length}); res.end(wav);
  } catch (e) { json(400, {error:e.message}); }
}
module.exports = { handle, stop, dialogueActive: () => activeDialogues.size > 0 };
