'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

test('bundled, service and legacy presets through the local API', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-voice-presets-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // node --test runs each test file in an isolated process.
  process.env.DSH_HOME = home;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  const config = path.join(home, 'dsh-pet', 'dialogue-voice.json');
  fs.mkdirSync(path.dirname(config));
  const model = path.join(home, 'voice-model');
  const gpt = path.join(model, '小菲_GPT_weights_v2.ckpt');
  const sovits = path.join(model, '小菲_SoVITS_weights_v2.pth');
  const prompt = '大菲不在，呃这个直播间都是小菲的。';
  const reference = path.join(model, '小菲参考音频', prompt + '.wav');
  fs.mkdirSync(path.dirname(reference), { recursive: true });
  for (const file of [gpt, sovits, reference]) fs.writeFileSync(file, '');
  const moduleFile = path.join(home, 'voice.cjs');
  fs.copyFileSync(path.join(__dirname, '../dialogue/voice.cjs'), moduleFile);
  const voice = require(moduleFile);
  async function serve(handler) {
    const server = http.createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
  }
  const requests = [];
  let rejectWeights = false;
  let rejectSpeech = false;
  let waitForAudio;
  const url = await serve(async (req, res) => {
    const target = new URL(req.url, 'http://localhost');
    if (target.pathname !== '/tts') {
      requests.push([req.method, target.pathname, target.searchParams.get('weights_path')]);
      res.writeHead(rejectWeights ? 400 : 200).end('{}');
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push([req.method, target.pathname, body.ref_audio_path, body.prompt_text]);
    if (rejectSpeech) {
      res.writeHead(503).end();
      return;
    }
    if (waitForAudio) await waitForAudio();
    const wav = Buffer.alloc(46);
    wav.write('RIFF');
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.write('data', 36);
    wav.writeUInt32LE(2, 40);
    wav.writeInt16LE(1, 44);
    res.writeHead(200).end(wav);
  });
  const base = await serve((req, res) => voice.handle(req, res, req.url)) + '/standalone-ai/';
  const post = (route, body) => fetch(base + route, { method: 'POST', body: JSON.stringify(body) });
  const getVoice = async () => (await fetch(base + 'voice')).json();
  const fresh = await getVoice();
  assert.equal((await (await fetch(base + 'voice-install')).json()).supported, false);
  assert.equal((await (await post('voice-install', {root:''})).json()).phase, 'idle');
  assert.equal((await fetch(base + 'voice-install-preview')).status, 409);
  assert.equal(fresh.mode, 'external');
  assert.equal(fresh.preset, 'bundled');
  assert.equal(fresh.enabled, false);
  assert.equal((await post('voice-speak', { text: '你好' })).status, 204);
  assert.deepEqual(requests, []);
  const bundled = { ...fresh, url, reference: 'old-missing.wav', gpt: 'old-missing.ckpt' };
  assert.equal((await post('voice-preview', bundled)).status, 200);
  assert.deepEqual(requests.splice(0), [
    ['GET', '/set_gpt_weights', gpt], ['GET', '/set_sovits_weights', sovits],
    ['POST', '/tts', reference, prompt],
  ]);
  rejectWeights = true;
  assert.equal((await post('voice-preview', bundled)).status, 400);
  assert.deepEqual(requests.splice(0), [['GET', '/set_gpt_weights', gpt]]);
  const { preset, ...legacy } = { ...fresh, url, reference, prompt, enabled: true };
  fs.writeFileSync(config, JSON.stringify(legacy));
  assert.deepEqual(await getVoice(), { ...legacy, preset: 'custom' });
  assert.equal((await post('voice-speak', { text: '你好' })).status, 200);
  assert.deepEqual(requests.splice(0), [['POST', '/tts', reference, prompt]]);
  const service = { ...legacy, reference: '', prompt: '', enabled: false };
  assert.equal((await post('voice', service)).status, 200);
  assert.deepEqual(await getVoice(), { ...service, preset: 'service' });
  assert.equal((await post('voice-preview', { ...bundled, preset: 'service' })).status, 200);
  assert.deepEqual(requests.splice(0), [['POST', '/tts', path.join(home, 'reference.wav'), '太棒了，好有成就感呀！']]);

  await t.test('quick toggle persists only enabled and immediately cancels an outstanding reading', async () => {
    const before = await getVoice();
    assert.deepEqual(await (await fetch(base + 'voice-enabled')).json(), {enabled:false});
    assert.equal((await post('voice-enabled', {enabled:'false'})).status, 400);
    assert.deepEqual(await (await post('voice-enabled', {enabled:true})).json(), {enabled:true});
    assert.deepEqual(await getVoice(), {...before, enabled:true});
    let started, release;
    const speaking = new Promise(resolve => { started = resolve; });
    const blocked = new Promise(resolve => { release = resolve; });
    waitForAudio = () => { started(); return blocked; };
    try {
      const pending = post('voice-speak', {text:'这句正在合成'});
      await speaking;
      assert.deepEqual(await (await post('voice-enabled', {enabled:false})).json(), {enabled:false});
      assert.equal((await pending).status, 204);
      assert.equal((await post('voice-speak', {text:'纯文字'})).status, 204);
      assert.equal(requests.splice(0).length, 1);
      assert.deepEqual(await getVoice(), before);
    } finally { waitForAudio = undefined; release(); }
  });

  await t.test('reuse external weights only while reading a single reply', async t => {
    rejectWeights = false;
    const enabled = { ...bundled, enabled: true };
    const speak = () => post('voice-speak', { text: '朗读下一句' });
    const paths = () => requests.splice(0).map(request => request[1]);
    const loadAndSpeak = ['/set_gpt_weights', '/set_sovits_weights', '/tts'];
    async function holdDialogue() {
      const controller = new AbortController();
      await fetch(base + 'dialogue-active', { signal: controller.signal });
      return controller;
    }
    assert.equal((await post('voice', enabled)).status, 200);
    let hold = await holdDialogue();
    try {
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
      await speak();
      assert.deepEqual(paths(), ['/tts']);
      const now = Date.now;
      const clock = t.mock.method(Date, 'now', () => now() + 91000);
      try {
        await speak();
        assert.deepEqual(paths(), loadAndSpeak);
      } finally { clock.mock.restore(); }

      await post('voice-preview', bundled);
      assert.deepEqual(paths(), loadAndSpeak);
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
      rejectSpeech = true;
      assert.equal((await speak()).status, 400);
      assert.deepEqual(paths(), ['/tts']);
      rejectSpeech = false;
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);

      await post('voice', { ...enabled, preset: 'service' });
      await speak();
      assert.deepEqual(paths(), ['/tts']);
      await post('voice', enabled);
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);

      hold.abort();
      for (let i = 0; i < 100 && voice.dialogueActive(); i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(voice.dialogueActive(), false);
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
      hold = await holdDialogue();
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
      let started, release;
      const startedSpeaking = new Promise(resolve => { started = resolve; });
      const sendAudio = new Promise(resolve => { release = resolve; });
      waitForAudio = () => { started(); return sendAudio; };
      const pendingSpeech = speak();
      try {
        await startedSpeaking;
        assert.equal((await speak()).status, 400);
        await post('voice', { ...enabled, url: url + '/' });
      } finally {
        waitForAudio = undefined;
        release();
      }
      assert.equal((await pendingSpeech).status, 200);
      assert.deepEqual(paths(), ['/tts']);
      await speak();
      assert.deepEqual(paths(), loadAndSpeak);
    } finally { hold.abort(); }
  });
});

test('one background install reports progress, preserves preferences on failure and can be retried', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-voice-install-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  process.env.DSH_HOME = home;
  delete process.env.GPT_SOVITS_HOME;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Object.defineProperty(process, 'arch', { value: 'x64' });
  const exists = fs.existsSync;
  t.mock.method(fs, 'existsSync', file => file !== 'D:/GPT_SOVITS' && exists(file));
  const data = path.join(home, 'dsh-pet');
  fs.mkdirSync(data);
  const config = path.join(data, 'dialogue-voice.json');
  const legacy = '{"enabled":false,"mode":"external","root":"","url":"http://localhost:9000","reference":"my.wav"}';
  fs.writeFileSync(config, legacy);
  const engine = path.join(home, 'engine-install.cjs');
  fs.writeFileSync(engine, '');
  let attempts = 0, report, fail;
  require(engine).ensureEngine = progress => {
    attempts++;
    report = progress;
    report({ phase: 'downloading', received: 100, total: 200, message: '下载中' });
    return new Promise((_resolve, reject) => { fail = reject; });
  };
  const moduleFile = path.join(home, 'voice.cjs');
  fs.copyFileSync(path.join(__dirname, '../dialogue/voice.cjs'), moduleFile);
  const voice = require(moduleFile);
  const server = http.createServer((req, res) => voice.handle(req, res, req.url));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/standalone-ai/voice-install';
  const post = () => fetch(url, { method: 'POST', body: '{"root":""}' });
  const get = async () => (await fetch(url)).json();
  assert.equal((await (await post()).json()).phase, 'downloading');
  assert.equal((await (await post()).json()).phase, 'downloading');
  assert.equal(attempts, 1);
  for (const phase of ['verifying', 'extracting']) {
    report({ phase, received: 200, total: 200, message: phase });
    assert.deepEqual(await get(), { supported: true, phase, received: 200, total: 200, message: phase });
  }
  fail(Error('模拟解压失败'));
  assert.equal((await get()).message, '模拟解压失败');
  assert.equal(fs.readFileSync(config, 'utf8'), legacy);
  assert.equal((await (await post()).json()).phase, 'downloading');
  assert.equal(attempts, 2);
  fail(Error('模拟重试终止'));
  assert.equal((await get()).phase, 'error');
});
