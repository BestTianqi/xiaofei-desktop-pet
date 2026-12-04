'use strict';
// Integration test for a Windows payload and a locally installed GPT-SoVITS engine.
// GPT_SOVITS_HOME selects the existing engine. XIAOFEI_RUNTIME selects the payload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');

test('authenticated installation, rollback, retry and real managed synthesis', {
  skip: process.platform !== 'win32' || process.arch !== 'x64' || !process.env.GPT_SOVITS_HOME,
  timeout: 360000,
}, async t => {
  const engine = path.resolve(process.env.GPT_SOVITS_HOME);
  assert(fs.existsSync(path.join(engine, 'runtime/python.exe')));
  const runtime = process.env.XIAOFEI_RUNTIME || path.resolve(__dirname, '../小菲桌宠/runtime');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-install-host-'));
  const data = path.join(home, 'dsh-pet');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'main-config.jsonc'), '{"pets":[{"id":"test","name":"test","display":"web"}]}');
  const config = path.join(data, 'dialogue-voice.json');
  const previous = { enabled: false, mode: 'external', preset: 'custom', url: 'http://127.0.0.1:8899',
    root: '', gpt: 'custom.ckpt', sovits: 'custom.pth', reference: 'custom.wav', prompt: '原来的设置' };
  fs.writeFileSync(config, JSON.stringify(previous));
  const broken = path.join(home, 'broken');
  for (const name of ['runtime/python.exe', 'api_v2.py', 'GPT_SoVITS/configs/tts_infer.yaml']) {
    const file = path.join(broken, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
  }
  const host = spawn(process.execPath, [path.join(runtime, 'pet/lib/standalone.js'), '--port', '27640'], {
    windowsHide: true, stdio: 'ignore', env: { ...process.env, DSH_HOME: home },
  });
  let base, headers;
  t.after(async () => {
    if (base) await fetch(base + '/shutdown', { method:'POST', headers }).catch(() => {});
    for (let i = 0; i < 60 && host.exitCode === null; i++) await delay(50);
    if (host.exitCode === null) host.kill();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  });
  async function until(check, timeout) {
    const deadline = Date.now() + timeout;
    do {
      const value = await check();
      if (value) return value;
      await delay(150);
    } while (Date.now() < deadline);
    throw Error('Timed out waiting for the standalone host or voice engine.');
  }
  const stateFile = path.join(data, 'standalone-runtime.json');
  const state = await until(() => fs.existsSync(stateFile) && JSON.parse(fs.readFileSync(stateFile)), 15000);
  base = 'http://127.0.0.1:' + state.port;
  headers = { 'X-DSH-Pet-Token': state.token, 'Content-Type': 'application/json' };
  const endpoint = name => base + '/standalone-ai/' + name;
  const get = name => fetch(endpoint(name), { headers });
  const post = (name, body) => fetch(endpoint(name), { method: 'POST', headers, body: JSON.stringify(body) });
  async function waitResult() {
    return until(async () => {
      const status = await (await get('voice-install')).json();
      return ['ready', 'error'].includes(status.phase) && status;
    }, 300000);
  }
  for (const [route, method] of [['voice-install','GET'], ['voice-install','POST'], ['voice-install-preview','GET']]) {
    assert.equal((await fetch(endpoint(route), { method })).status, 403);
  }
  assert.equal((await fetch(endpoint('voice-install'), { headers: { ...headers, Origin: 'https://example.com' } })).status, 403);
  const idle = await (await get('voice-install')).json();
  assert.equal(idle.supported, true);
  assert.equal(idle.phase, 'idle');
  assert.equal((await get('voice-install-preview')).status, 409);
  await post('voice-install', { root: broken });
  assert.equal((await waitResult()).phase, 'error');
  assert.deepEqual(JSON.parse(fs.readFileSync(config)), previous);
  const started = await (await post('voice-install', { root: '' })).json();
  assert.equal(started.phase, 'starting');
  assert.equal(started.root, engine);
  assert.equal((await (await post('voice-install', { root: broken })).json()).root, engine);
  assert.equal((await post('voice', previous)).status, 409);
  assert.equal((await post('voice-preview', previous)).status, 409);
  assert.equal((await post('voice-speak', { text: '你好' })).status, 204);
  assert.deepEqual(JSON.parse(fs.readFileSync(config)), previous);
  const done = await waitResult();
  assert.equal(done.phase, 'ready', done.message);
  assert.deepEqual(JSON.parse(fs.readFileSync(config)), { ...previous, enabled: true,
    mode: 'managed', preset: 'bundled', root: engine });
  const sample = await get('voice-install-preview');
  assert.equal(sample.headers.get('Content-Type'), 'audio/wav');
  const wav = Buffer.from(await sample.arrayBuffer());
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert(wav.length > 44 && wav.subarray(44).some(byte => byte !== 0));
  assert.deepEqual(Buffer.from(await (await get('voice-install-preview')).arrayBuffer()), wav);
  assert.equal((await (await post('voice-install', { root: engine })).json()).phase, 'ready');
  t.diagnostic('Real cached preview: ' + wav.length + ' bytes.');
});
