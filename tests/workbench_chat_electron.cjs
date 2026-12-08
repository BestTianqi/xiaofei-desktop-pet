'use strict';
// Launch with the shipped Electron executable. WORKBENCH_HELPER selects a packaged workbench.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {app, BrowserWindow, ipcMain} = require('electron');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-workbench-'));
app.setPath('userData', path.join(home, 'profile'));
app.commandLine.appendSwitch('mute-audio');
const runtime = process.env.XIAOFEI_RUNTIME || path.resolve(__dirname, '../小菲桌宠/runtime');
const helper = process.env.WORKBENCH_HELPER || path.resolve(__dirname, '../skin-engine');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZsAAAAASUVORK5CYII=';
const pngUrl = 'data:image/png;base64,' + png;

async function until(label, check) {
  for (let attempt = 0; attempt < 240; attempt++) {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error(label);
}

async function test() {
  const requests = [], spoken = [];
  const replyText = '图片说明\n\n    第一行\n\t第二行\n' + '长回答'.repeat(480) + '。尾句。';
  let fail = true, voice = false, release, stream, enabled = false, rejectVoice = false, synthCalls = 0;
  require(path.join(helper, 'town-bench.js')).listen(async (route, body, timeout, signal, accept) => {
    if (route === '/standalone-ai/settings') return Response.json({enabled:true, hasKey:true});
    if (route === '/standalone-ai/voice-enabled') {
      if (body && rejectVoice) return Response.json({error:'请先配置语音服务'}, {status:400});
      if (body) enabled = body.enabled;
      return Response.json({enabled});
    }
    if (route === '/standalone-ai/dialogue-active') return new Response();
    assert.equal(route, '/dsh-pet-7340/chat?surface=desktop&pet=main');
    assert(timeout > 180000);
    requests.push(body);
    assert.equal(accept, 'application/x-ndjson');
    if (stream) {
      const start = stream;
      return new Response(new ReadableStream({start}), {headers:{'Content-Type':'application/x-ndjson'}});
    }
    return Response.json(fail ? {ok:false, message:'模型无法识图'} : {ok:true, text:replyText});
  }, () => null, () => true);
  const wav = Buffer.alloc(44 + 1600);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  ipcMain.handle('skin:speak-reply', async (_event, sentence) => {
    synthCalls++;
    if (!voice) return null;
    spoken.push(sentence);
    if (voice === 'pause' && spoken.length === 2) await new Promise(resolve => { release = resolve; });
    return new Uint8Array(wav);
  });
  const owner = new BrowserWindow({show:false, webPreferences:{
    preload:path.join(runtime, 'pet/runtime/electron-helper/preload.js'), sandbox:false, contextIsolation:true,
  }});
  await owner.loadURL('about:blank');
  const open = () => owner.webContents.executeJavaScript("window.petSkin.openWorkbench('main','chat')");
  await open();
  const bench = await until('Workbench did not open', () => BrowserWindow.getAllWindows().find(w => w.isVisible() && w.getTitle() === '小菲工作台'));
  const run = code => bench.webContents.executeJavaScript(code, true);
  const count = () => run("document.querySelectorAll('#attachments button').length");
  const send = () => run("document.querySelector('form').requestSubmit()");
  const status = () => run("document.querySelector('#chat-status').textContent");
  const quick = () => run("document.querySelector('#read-aloud').checked");
  const toggle = async () => {
    await until('Switch not ready', () => run("!document.querySelector('#read-aloud').disabled"));
    await run("document.querySelector('#read-aloud').click()");
    await until('Switch not saved', () => run("!document.querySelector('#read-aloud').disabled"));
  };
  await until('Chat view not ready', () => run("document.body.className === 'panel'"));
  const imagePath = path.join(home, 'screenshot.png');
  fs.writeFileSync(imagePath, Buffer.from(png, 'base64'));
  const debuggerClient = bench.webContents.debugger;
  debuggerClient.attach('1.3');
  try {
    const {root} = await debuggerClient.sendCommand('DOM.getDocument');
    const {nodeId} = await debuggerClient.sendCommand('DOM.querySelector', {nodeId:root.nodeId, selector:'#image-files'});
    await debuggerClient.sendCommand('DOM.setFileInputFiles', {nodeId, files:[imagePath]});
  } finally { debuggerClient.detach(); }
  await until('File picker preview did not decode', () => run("document.querySelector('#attachments img')?.naturalWidth === 1"));

  const transfer = async (kind, size = 0, type = 'image/png') => run(
    '(function(){const dt = new DataTransfer(), bytes = ' + (size ? 'new Uint8Array(' + size + ')' : "Uint8Array.from(atob('" + png + "'), c => c.charCodeAt(0))") +
    '; dt.items.add(new File([bytes],"example",{type:' + JSON.stringify(type) + '}));' +
    'document.querySelector("textarea").dispatchEvent(' + (kind === 'paste' ? 'new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:dt})' :
      'new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt})') + ');})()');
  await transfer('paste'); await transfer('drop');
  assert.equal(await count(), 3);
  await run("document.querySelector('#attachments button').click()");
  await transfer('drop', 8 * 1024 * 1024);
  assert.match(await status(), /8 MiB/);
  await transfer('paste', 3, 'image/svg+xml');
  assert.match(await status(), /PNG/);
  await transfer('drop'); await transfer('paste'); await transfer('drop');
  assert.equal(await count(), 4);
  assert.match(await status(), /4 张/);

  const prompt = '    检查图片和代码\n\n\t保留缩进\n';
  await run("document.querySelector('textarea').value = " + JSON.stringify(prompt));
  await send();
  await until('Failed send did not unlock the draft', async () => (await status()) === '模型无法识图');
  assert.equal(await run("document.querySelector('textarea').value"), prompt);
  assert.equal(await run("document.querySelector('#messages').children.length"), 0);
  assert.equal(await count(), 4);
  await run("document.querySelector('#close').click()");
  await until('Window not hidden', () => !bench.isVisible());
  await open();
  await until('Draft not restored', async () => bench.isVisible() && await count() === 4);
  fail = false;
  await send();
  await until('Formatted reply missing', () => run("document.querySelector('.pet-reply p')?.textContent === " + JSON.stringify(replyText)));
  assert.deepEqual(requests[0], {text:prompt, images:Array(4).fill(pngUrl), presentInWorkbench:true});
  assert.deepEqual(requests[1], requests[0]);
  assert.equal(await count(), 0);
  assert(await run("document.querySelectorAll('.message-images img').length === 4 && getComputedStyle(document.querySelector('.pet-reply p')).whiteSpace === 'pre-wrap'"));
  assert.equal(await run("var selection = getSelection(), range = document.createRange(); range.selectNodeContents(document.querySelector('.pet-reply p')); selection.removeAllRanges(); selection.addRange(range); selection.toString();"), replyText);

  voice = true;
  assert.equal(synthCalls, 0);
  await toggle();
  assert.equal(enabled, true);
  await transfer('paste'); await send();
  await until('Long reply playback did not complete', async () => spoken.length > 3 && (await status()) === '');
  assert.equal(requests[2].text, '');
  assert.deepEqual(requests[2].images, [pngUrl]);
  assert.equal(spoken.join('').replace(/\s/g,''), replyText.replace(/\s/g,''));
  assert(spoken.every(s => s.length <= 500));

  spoken.length = 0; voice = 'pause';
  const longPrompt = '继续'.repeat(2001);
  await run("document.querySelector('textarea').value = " + JSON.stringify(longPrompt));
  await send();
  await until('First spoken sentence not visible', async () => release && await run("document.querySelectorAll('.pet-reply').length === 3"));
  await run("document.querySelector('#close').click()");
  await until('Hidden view failed to finish the reply', () => run("document.querySelector('.pet-reply:last-child p').textContent === " + JSON.stringify(replyText)));
  release();
  await open();
  await until('History did not return', () => run("document.body.className === 'panel' && document.querySelectorAll('.pet-reply').length === 3"));
  assert.deepEqual(requests[3], {text:longPrompt, presentInWorkbench:true});

  let writer;
  const push = frame => {
    const bytes = Buffer.from(JSON.stringify(frame) + '\n');
    for (let n = 0; n < bytes.length; n += 7) writer.enqueue(bytes.subarray(n, n + 7));
  };
  stream = controller => { writer = controller; push({type:'delta',text:'首段\n'}); };
  const textRequest = async () => {
    writer = null;
    await run("document.querySelector('textarea').value='继续'");
    await send();
    await until('Stream did not open', () => writer);
  };
  const end = () => { push({type:'done',text:'首段\n\n    最终段落。'}); writer.close(); };
  const last = () => run("document.querySelector('.pet-reply:last-child p')?.textContent");
  await toggle();
  assert.equal(await quick(), false);
  let before = synthCalls;
  await textRequest();
  await until('First textual delta blocked on final response', async () => await last() === '首段\n');
  push({type:'delta',text:'临时内容'});
  end();
  await until('Final answer failed to reconcile', async () => await last() === '首段\n\n    最终段落。');
  assert.equal(synthCalls, before);
  await toggle();
  await textRequest();
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await run("document.querySelectorAll('.pet-reply').length"), 4);
  await toggle();
  await until('Mute did not immediately show received deltas', async () => await last() === '首段\n');
  await toggle();
  end();
  await until('Mid-stream toggle lost or duplicated final answer', async () => await last() === '首段\n\n    最终段落。');
  assert.equal(await run("document.querySelectorAll('.pet-reply').length"), 5);
  assert.equal(synthCalls, before);

  stream = null; spoken.length = 0; release = null;
  await run("document.querySelector('textarea').value='中断朗读'");
  await send();
  await until('TTS not waiting at the second sentence', async () => release && await run("document.querySelectorAll('.pet-reply').length === 6"));
  before = synthCalls;
  await toggle();
  await until('Mute did not immediately finish text', async () => await last() === replyText);
  release();
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(synthCalls, before);
  assert.equal(await status(), '');
  rejectVoice = true; await toggle();
  assert.equal(await quick(), false);
  assert.match(await run("document.querySelector('#voice-feedback').textContent"), /请先配置语音服务/);
  rejectVoice = false; enabled = true;
  await run("window.dispatchEvent(new Event('focus'))");
  await until('External voice setting did not refresh on focus', quick);
  console.log('Electron passed image input and history, complete long speech, first streamed text, final reconciliation, zero muted synthesis, mid-request and mid-speech mute, stale WAV suppression, failed setting and focus synchronization.');
}
process.once('exit', () => {
  try { fs.rmSync(home, {recursive:true, force:true}); } catch {}
});
app.whenReady().then(test).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
