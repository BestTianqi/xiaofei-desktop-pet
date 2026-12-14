'use strict';
// Run with the packaged Electron binary. XIAOFEI_RUNTIME can point at a macOS app's runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {app, BrowserWindow, dialog, net} = require('electron');

const runtime = process.env.XIAOFEI_RUNTIME || path.resolve(__dirname, '../小菲桌宠/runtime');
const helper = path.join(runtime, 'pet/runtime/electron-helper');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-voice-settings-'));
const data = path.join(home, 'dsh-pet');
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, 'main-config.jsonc'), '{"pets":[]}');
process.env.DSH_HOME = home;
app.setPath('userData', path.join(home, 'chromium'));
app.commandLine.appendSwitch('mute-audio');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(label, check) {
  for (let i = 0; i < 200; i++) {
    const result = await check();
    if (result) return result;
    await delay(75);
  }
  throw Error(label);
}

async function test() {
  const host = spawn(process.execPath, [path.join(runtime, 'pet/lib/standalone.js'), '--port', '27540'], {
    env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}, stdio: 'ignore', windowsHide: true,
  });
  const reference = path.join(runtime, 'pet/lib/dialogue/reference.wav');
  const sample = fs.readFileSync(reference);
  let calls = 0;
  const api = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/tts') { res.writeHead(404).end(); return; }
    calls++;
    req.resume();
    res.writeHead(200, {'Content-Type': 'audio/wav'}).end(sample);
  });
  let state;
  try {
    await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
    state = await until('Host startup timed out', () => {
      try { return JSON.parse(fs.readFileSync(path.join(data, 'standalone-runtime.json'))); }
      catch { return null; }
    });
    process.env.DSH_PET_HOST_PID = String(state.pid);
    require(path.join(helper, 'skin-main.js')).listen();
    const owner = new BrowserWindow({show:false, webPreferences: {
      preload: path.join(helper, 'preload.js'), sandbox:false, contextIsolation:true, nodeIntegration:false,
    }});
    await owner.loadURL('about:blank');
    await owner.webContents.executeJavaScript("window.petSkin.openWorkbench('main', 'chat')");
    const findWindow = title => BrowserWindow.getAllWindows().find(w => w.getTitle() === title && w.isVisible());
    const bench = await until('Workbench did not open', () => findWindow('小菲工作台'));
    let aiSettingsRequests = 0;
    bench.webContents.session.webRequest.onBeforeRequest({
      urls: ['http://127.0.0.1:' + state.port + '/standalone-ai/settings'],
    }, (_details, callback) => { aiSettingsRequests++; callback({}); });
    const open = () => bench.webContents.executeJavaScript("document.getElementById('voice-settings').click()");
    await open();
    const win = await until('Voice settings did not open in Electron', () => findWindow('GPT-SoVITS 语音设置'));
    const evaluate = script => win.webContents.executeJavaScript(script);
    const select = async (field, value) => evaluate(
      "var input = document.getElementById('voice-' + " + JSON.stringify(field) + "); input.value = " +
      JSON.stringify(value) + "; input.dispatchEvent(new Event('change'));");
    await until('Voice settings did not authenticate', () => evaluate("!document.getElementById('voice-save').disabled"));
    assert(await evaluate("document.activeElement.id === 'voice-preset' && !location.hash && document.getElementById('settings').hidden"));
    assert(await evaluate("document.getElementById('voice-preset').value === 'bundled' && !document.getElementById('voice-enabled').checked"));
    assert(await evaluate("typeof window.voicePicker.choose === 'function'"));
    await select('preset', 'custom');
    await select('mode', 'external');
    assert(await evaluate("!document.getElementById('voice-custom').hidden && document.getElementById('voice-weights').hidden"));
    const originalPicker = dialog.showOpenDialog;
    dialog.showOpenDialog = async (parent, opts) => {
      assert.equal(parent, win);
      assert.deepEqual(opts.properties, ['openFile']);
      return {canceled:false, filePaths:[reference]};
    };
    try {
      await evaluate("document.querySelector('[data-pick=reference]').click()");
      await until('Native file selection did not reach the form', () => evaluate("document.getElementById('voice-reference').value === " + JSON.stringify(reference)));
    } finally { dialog.showOpenDialog = originalPicker; }
    await open();
    await delay(150);
    assert.equal(findWindow('GPT-SoVITS 语音设置'), win);
    assert(await evaluate("document.getElementById('voice-preset').value === 'custom'"));
    await select('preset', 'service');
    await select('url', 'http://127.0.0.1:' + api.address().port);
    await evaluate("document.getElementById('voice-save').click()");
    await until('Settings were not saved', () => evaluate("document.getElementById('voice-status').textContent.includes('已保存')"));
    const saved = JSON.parse(fs.readFileSync(path.join(data, 'dialogue-voice.json')));
    assert.equal(saved.preset, 'service');
    assert.equal(saved.mode, 'external');
    await bench.webContents.executeJavaScript("volume.value = 36; volume.dispatchEvent(new Event('input'))");
    await evaluate("document.getElementById('voice-preview').click()");
    await until('Preview did not produce playable audio', () => evaluate("document.getElementById('voice-player').duration > 0"));
    assert.equal(await evaluate("document.getElementById('voice-player').volume"), 0.36);
    await bench.webContents.executeJavaScript("mute.click()");
    await until('Preview ignored global mute', () => evaluate("document.getElementById('voice-player').volume === 0"));
    await bench.webContents.executeJavaScript("mute.click()");
    assert.equal(calls, 1);
    win.close();
    await open();
    const reopened = await until('Settings did not reopen', () => findWindow('GPT-SoVITS 语音设置'));
    await until('Saved choices did not reload', () => reopened.webContents.executeJavaScript("document.getElementById('voice-preset').value === 'service'"));
    if (process.platform === 'win32') {
      // The installer transport is simulated. Voice settings, workbench IPC, rendering and WAV playback stay real.
      let phase = 'idle', installCalls = 0, previewCalls = 0;
      const engine = path.join(home, 'test-engine');
      const session = bench.webContents.session;
      session.protocol.handle('http', async request => {
        const route = new URL(request.url).pathname;
        if (route === '/standalone-ai/voice-install') {
          if (request.method === 'POST') {
            const options = await request.json();
            assert.equal(options.root, engine);
            phase = ++installCalls === 1 ? 'error' : 'downloading';
          }
          return Response.json({supported:true, phase, message:'UI fixture ' + phase, received:31000, total:90000});
        }
        if (route === '/standalone-ai/voice-install-preview') {
          previewCalls++;
          return new Response(sample, {headers:{'content-type':'audio/wav'}});
        }
        return net.fetch(request, {bypassCustomProtocolHandlers:true});
      });
      let panel = reopened;
      const inspect = code => panel.webContents.executeJavaScript(code);
      async function reopen() {
        panel.close();
        await open();
        panel = await until('Installer window failed to reopen', () => findWindow('GPT-SoVITS 语音设置'));
      }
      try {
        await reopen();
        await until('Fixture installer did not load', () => inspect("document.getElementById('voice-install-status').textContent === 'UI fixture idle'"));
        assert(await inspect("document.getElementById('voice-mode').value === 'external' && !!document.getElementById('voice-install').offsetWidth"));
        await inspect("document.getElementById('voice-root').value = " + JSON.stringify(engine));
        await inspect("document.getElementById('voice-install').click()");
        await until('Installer retry unavailable', () => inspect("document.getElementById('voice-install').textContent.includes('重试')"));
        await inspect("document.getElementById('voice-install').click()");
        await until('Download progress did not render', () => inspect("document.getElementById('voice-progress').value === 31000"));
        await reopen();
        await until('Active installation was lost on reopen', () => inspect("document.getElementById('voice-install').disabled && !document.getElementById('voice-download').hidden"));
        await inspect("document.getElementById('voice-url').value = 'http://localhost:9123'");
        fs.writeFileSync(path.join(data, 'dialogue-voice.json'), JSON.stringify({...saved, mode:'managed', root:engine, enabled:true, preset:'bundled'}));
        phase = 'ready';
        await until('Cached install preview did not play', () => inspect("document.getElementById('voice-player').currentTime > 0"));
        assert(await inspect("document.getElementById('voice-preset').value === 'bundled' && document.getElementById('voice-enabled').checked && document.getElementById('voice-mode').value === 'managed' && document.getElementById('voice-url').value === 'http://localhost:9123'"));
        await reopen();
        await until('Completed state missing on reopen', () => inspect("document.getElementById('voice-install-status').textContent === 'UI fixture ready'"));
        assert(await inspect("document.getElementById('voice-player').hidden"));
        assert.equal(previewCalls, 1);
        assert.equal(installCalls, 2);
      } finally { session.protocol.unhandle('http'); }
      console.log('Installer retry, progress, background reopening, merged drafts and a single automatic WAV playback passed.');
    }
    assert.equal(aiSettingsRequests, 0);
    console.log('Electron workbench, authenticated voice window, draft retention, save/reopen and playable API preview passed.');
  } finally {
    if (state) await fetch('http://127.0.0.1:' + state.port + '/shutdown', {
      method:'POST', headers:{'x-dsh-pet-token':state.token},
    }).catch(() => {});
    if (host.exitCode === null) {
      await Promise.race([new Promise(resolve => host.once('exit', resolve)), delay(2000)]);
      if (host.exitCode === null) host.kill();
    }
    api.close();
  }
}

process.once('exit', () => {
  try { fs.rmSync(home, {recursive:true, force:true, maxRetries:2}); } catch {}
});

app.whenReady().then(test).then(() => app.exit(0), error => {
  console.error(error.message);
  app.exit(1);
});
