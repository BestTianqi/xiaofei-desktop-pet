'use strict';
// Launch with the shipped Electron executable. WORKBENCH_HELPER selects a packaged workbench.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {app, BrowserWindow, dialog, ipcMain} = require('electron');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-workbench-'));
process.env.DSH_HOME = home;
fs.mkdirSync(path.join(home, 'dsh-pet'));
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
  const conversations = new Map();
  const replyText = '图片说明\n\n    第一行\n\t第二行\n' + '长回答'.repeat(480) + '。尾句。';
  let fail = true, voice = false, release, stream, enabled = false, rejectVoice = false, synthCalls = 0, synthesize;
  ipcMain.on('skin:get-volume', event => { event.returnValue = 63; });
  require(path.join(helper, 'town-bench.js')).listen(async (route, body, timeout, signal, accept) => {
    if (route === '/standalone-ai/settings') return Response.json({enabled:true, hasKey:true});
    if (route === '/standalone-ai/voice-enabled') {
      if (body && rejectVoice) return Response.json({error:'请先配置语音服务'}, {status:400});
      if (body) enabled = body.enabled;
      return Response.json({enabled});
    }
    if (route === '/standalone-ai/dialogue-active') return new Response();
    if (!body && route.startsWith('/dsh-pet-7340/chat?')) {
      const params = new URL(route, 'http://localhost').searchParams;
      assert.equal(params.get('surface'), 'desktop');
      assert.equal(params.get('pet'), 'main');
      return Response.json({ok:true, messages:conversations.get(params.get('conversationId') ?? undefined) || [], rounds:8});
    }
    assert.equal(route, '/dsh-pet-7340/chat?surface=desktop&pet=main');
    if (body.action === 'delete-conversation') {
      assert(body.presentInWorkbench);
      conversations.delete(body.conversationId);
      return Response.json({ok:true, deleted:true});
    }
    assert(timeout > 180000);
    requests.push(body);
    assert.equal(accept, 'application/x-ndjson');
    if (stream) {
      const start = stream;
      return new Response(new ReadableStream({start(controller) { start(controller,body,signal); }}), {headers:{'Content-Type':'application/x-ndjson'}});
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
    if (synthesize) return synthesize(sentence);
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

  let writer, opening = '首段';
  const push = frame => {
    const bytes = Buffer.from(JSON.stringify(frame) + '\n');
    for (let n = 0; n < bytes.length; n += 7) writer.enqueue(bytes.subarray(n, n + 7));
  };
  const openStream = controller => { writer = controller; if (opening) push({type:'delta',text:opening}); };
  stream = openStream;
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
  await until('First textual delta blocked on final response', async () => await last() === '首段');
  push({type:'delta',text:'临时内容'});
  end();
  await until('Final answer failed to reconcile', async () => await last() === '首段\n\n    最终段落。');
  assert.equal(synthCalls, before);
  await toggle();
  await textRequest();
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await run("document.querySelectorAll('.pet-reply').length"), 4);
  await toggle();
  await until('Mute did not immediately show received deltas', async () => await last() === '首段');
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

  // Observe real Chromium media events after the player's listeners. No fake Audio or clock.
  await run(
    "window.playEvents = []; window.interruptedAudio = []; const nativePlay = HTMLMediaElement.prototype.play;" +
    "HTMLMediaElement.prototype.play = function(...args) {" +
    "  if (this.src.startsWith('blob:')) {" +
    "    this.addEventListener('pause', event => { if (!this.ended && event.isTrusted) window.interruptedAudio.push(this.currentTime); });" +
    "    for (const phase of ['playing','ended','error']) this.addEventListener(phase, event => {" +
    "      window.playEvents.push({phase, volume:this.volume, trusted:event.isTrusted, duration:this.duration," +
    "        text:document.querySelector('.pet-reply:last-child p')?.textContent || ''});" +
    "    },{once:true});" +
    "  } return nativePlay.apply(this,args);" +
    "}; void 0;");
  const events = () => run("window.playEvents");
  const playing = async () => (await events()).filter(event => event.phase === 'playing');
  const clearEvents = () => run("window.playEvents.length = 0");
  const delta = text => push({type:'delta',text});
  const finish = text => { push({type:'done',text}); writer.close(); };
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  stream = openStream; opening = ''; voice = true; spoken.length = 0;
  let allowFirst, first = '正在检查第一句。', second = '这是第二句！', tail = '结尾没有标点';
  let full = first + second + tail;
  synthesize = sentence => sentence === first
    ? new Promise(resolve => { allowFirst = () => resolve(new Uint8Array(wav)); })
    : new Uint8Array(wav);
  await textRequest();
  delta('正在检查第'); delta('一句');
  await pause(130);
  assert.equal(spoken.length, 0, 'An unfinished short sentence reached TTS');
  delta('。这');
  await until('Complete streamed sentence did not reach TTS before done', () => allowFirst);
  assert(!(await last() || '').includes(first), 'Sentence appeared before playback');
  assert.deepEqual(await playing(), []);
  allowFirst();
  await until('First real WAV did not start before model completion', async () => (await playing()).length === 1);
  assert.equal((await playing())[0].text, first);
  delta('是第二'); delta('句！'); delta('结尾没'); delta('有标点');
  await until('Second sentence did not play while the model stream was open', async () => (await playing()).length === 2);
  assert.deepEqual(spoken, [first,second], 'Unpunctuated tail reached TTS too soon');
  assert.equal((await playing())[1].text, first + second);
  finish(full);
  await until('Final unpunctuated tail did not play', async () => (await events()).filter(e => e.phase === 'ended').length === 3);
  const playback = await events();
  assert.deepEqual(playback.map(e => e.phase), ['playing','ended','playing','ended','playing','ended']);
  assert(playback.every(e => e.trusted && e.duration > 0 && e.volume === 0.63));
  assert.deepEqual(playback.filter(e => e.phase === 'playing').map(e => e.text), [first, first+second, full]);
  assert.deepEqual(spoken, [first,second,tail]);
  assert.equal(await last(), full);

  // Mute while the next WAV is synthesizing and the provider is still writing.
  await clearEvents(); spoken.length = 0;
  first = '先读这一句。'; second = '不要播放这句。'; tail = '静音后收到的结尾'; full = first + second + tail;
  let late;
  const longWav = Buffer.alloc(44 + 48000);
  wav.copy(longWav, 0, 0, 44);
  longWav.writeUInt32LE(longWav.length - 8, 4); longWav.writeUInt32LE(longWav.length - 44, 40);
  synthesize = sentence => sentence === second
    ? new Promise(resolve => { late = () => resolve(new Uint8Array(wav)); })
    : new Uint8Array(longWav);
  await textRequest();
  delta(first + second + '静');
  await until('Second WAV did not queue during streaming', async () => late && (await playing()).length === 1);
  bench.webContents.send('skin:volume-changed', 24);
  await until('Active sentence did not follow volume changes', () => run("speech?.volume === 0.24 && !speech.paused"));
  await toggle();
  await until('Streaming mute did not reveal buffered words exactly once', async () => await last() === first + second + '静');
  await until('Mute did not pause the playing WAV before its natural end', () => run('window.interruptedAudio.some(time => time < 3)'));
  before = synthCalls;
  late(); delta(tail.slice(1)); finish(full);
  await until('Muted stream did not finish', async () => await last() === full);
  await pause(220);
  assert.equal((await playing()).length, 1, 'A stale streaming WAV played after mute');
  assert.equal(synthCalls, before);

  // An undecodable second WAV still leaves a complete, ordered written answer.
  await toggle(); await clearEvents(); spoken.length = 0;
  first = '第一段可以播放。'; second = '第二段解码失败。'; tail = '剩余内容'; full = first + second + tail;
  synthesize = sentence => sentence === second ? Uint8Array.of(0,1,2,3) : new Uint8Array(wav);
  await textRequest(); delta(first + second + tail);
  await until('Chromium did not report the invalid second WAV', async () => (await events()).some(e => e.phase === 'error'));
  finish(full);
  await until('TTS failure lost text or left the draft locked', async () => await last() === full && await run("!document.querySelector('#send').disabled"));
  assert.deepEqual((await playing()).map(e => e.text), [first]);

  // A failed model turn must not resurrect an in-flight WAV or an assistant row on retry.
  await clearEvents(); spoken.length = 0; late = null;
  const rows = await run("document.querySelectorAll('.pet-reply').length");
  synthesize = () => new Promise(resolve => { late = () => resolve(new Uint8Array(wav)); });
  await textRequest(); delta('这个结果已过期。后');
  await until('Failed-stream WAV did not enter synthesis', () => late);
  push({type:'error',message:'模型流已断开'}); writer.close();
  await until('Model failure did not restore retryable draft', async () => (await status()).includes('模型流已断开') && await run("document.querySelector('textarea').value === '继续' && !document.querySelector('#send').disabled"));
  late(); await pause(220);
  assert.equal((await playing()).length, 0);
  assert.equal(await run("document.querySelectorAll('.pet-reply').length"), rows);
  await toggle();
  const openRequests = new Map();
  stream = (controller, body, signal) => openRequests.set(body.text, {controller, body, signal});
  await testMultipleWindows(bench, openRequests, conversations);
  console.log('Electron passed images, drafts, real ordered streaming speech, mute/failure recovery, and three concurrent chat windows with independent requests, restored history and drafts.');
}

async function testMultipleWindows(parent, requests, histories) {
  const evaluate = (win, code) => win.webContents.executeJavaScript(code, true);
  const visible = () => BrowserWindow.getAllWindows().filter(win => win.isVisible() && win.webContents.getURL().includes('town-bench.html'));
  const draft = win => evaluate(win, "document.querySelector('textarea').value");
  const replies = win => evaluate(win, "Array.from(document.querySelectorAll('.pet-reply p'), p => p.textContent)");
  const attachments = win => evaluate(win, "document.querySelectorAll('#attachments img').length");
  const setDraft = (win, value) => evaluate(win,
    "document.querySelector('textarea').value = " + JSON.stringify(value) +
    "; document.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));");
  async function newWindow() {
    const prior = new Set(visible().map(w => w.id));
    assert(await evaluate(parent, "Boolean(document.querySelector('#new-chat'))"), 'New chat entry missing from the workbench');
    await evaluate(parent, "document.querySelector('#new-chat').click()");
    const win = await until('New chat did not open its own BrowserWindow', () => visible().find(w => !prior.has(w.id)));
    await until('New window did not open the chat tab', () => evaluate(win, "document.body.classList.contains('panel') && !document.querySelector('#chat').hidden"));
    return win;
  }
  async function submit(win, text) {
    await setDraft(win, text);
    await evaluate(win, "document.querySelector('form').requestSubmit()");
    return until('Missing host request for ' + text, () => requests.get(text));
  }
  function write(request, type, text) {
    assert.equal(request.signal.aborted, false, 'Another window cancelled ' + request.body.text);
    request.controller.enqueue(Buffer.from(JSON.stringify({type,text}) + '\n'));
    if (type !== 'done') return;
    request.controller.close();
    const id = request.body.conversationId;
    const history = histories.get(id) || [];
    history.push({role:'user',content:request.body.text,ts:Date.now()}, {role:'assistant',content:text,ts:Date.now()});
    histories.set(id, history);
  }
  const parentHistory = await replies(parent);
  await setDraft(parent, '默认对话的独立草稿');
  const a = await newWindow();
  await setDraft(a, '新聊天 A 草稿');
  const b = await newWindow();
  assert.equal(visible().length, 3);
  assert.deepEqual(await Promise.all([draft(parent),draft(a),draft(b)]), ['默认对话的独立草稿','新聊天 A 草稿','']);
  assert.deepEqual(await replies(parent), parentHistory);
  assert.deepEqual(await replies(a), []);
  assert.deepEqual(await replies(b), []);
  const [main, first, second] = await Promise.all([
    submit(parent,'默认窗口的模型请求'), submit(a,'窗口 A 的模型请求'), submit(b,'窗口 B 的模型请求'),
  ]);
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const idA = first.body.conversationId, idB = second.body.conversationId;
  assert(!Object.hasOwn(main.body,'conversationId'));
  assert.match(idA, uuidV4);
  assert.match(idB, uuidV4);
  assert.notEqual(idA, idB);
  write(second, 'delta', '乙流正在生成'); write(main, 'delta','默认流'); write(first,'delta','甲流');
  await until('Streaming replies crossed window boundaries', async () => {
    const rows = await Promise.all([replies(parent),replies(a),replies(b)]);
    return rows[0].at(-1) === '默认流' && rows[1].at(-1) === '甲流' && rows[2].at(-1) === '乙流正在生成';
  });
  write(main,'done','默认流的完整回答'); write(first,'done','甲流的完整回答');
  await until('Default and A did not finish independently of B', async () =>
    (await replies(parent)).at(-1) === '默认流的完整回答' && (await replies(a)).at(-1) === '甲流的完整回答');
  assert.deepEqual(await replies(parent), [...parentHistory,'默认流的完整回答']);
  assert.deepEqual(await replies(a), ['甲流的完整回答']);
  assert.deepEqual(await replies(b), ['乙流正在生成']);
  await setDraft(a, '保留 A 的草稿\n    代码缩进');
  await evaluate(a,
    "const transfer = new DataTransfer();" +
    "transfer.items.add(new File([Uint8Array.from(atob(" + JSON.stringify(png) + "), c => c.charCodeAt(0))], 'A截图.png', {type:'image/png'}));" +
    "document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}));");
  await until('Pasted image draft missing from A', () => evaluate(a,"document.querySelector('#attachments img')?.naturalWidth === 1"));
  assert.deepEqual(await Promise.all([attachments(parent),attachments(b)]), [0,0]);
  await setDraft(parent, '默认窗口仍可编辑');
  await evaluate(a, "document.querySelector('#close').click()");
  await until('Closing A also hid a sibling or left A visible', () => visible().length === 2 && parent.isVisible() && b.isVisible());
  await until('Closed A kept its old renderer alive', () => a.isDestroyed());
  assert.equal(second.signal.aborted, false);
  write(second,'done','乙流的完整回答');
  await until('B stopped receiving its response after A closed', async () => (await replies(b)).at(-1) === '乙流的完整回答');
  await setDraft(b,'B 保留自己的草稿');
  await until('Closed chat UUID missing from the parent selector', () => evaluate(parent,
    "Array.from(document.querySelector('#chat-windows').options, o => o.value).includes(" + JSON.stringify(idA) + ")"));
  await evaluate(parent, "const picker = document.querySelector('#chat-windows'); picker.value = " + JSON.stringify(idA) +
    "; picker.dispatchEvent(new Event('change',{bubbles:true}));");
  const restored = await until('A did not reopen beside its siblings', () => visible().find(win => win !== parent && win !== b));
  await until('A did not recover its own draft and history', async () =>
    (await replies(restored)).at(-1) === '甲流的完整回答' && await draft(restored) === '保留 A 的草稿\n    代码缩进');
  await until('A did not recover its pasted image draft', () => evaluate(restored, "document.querySelector('#attachments img')?.naturalWidth === 1"));
  assert.deepEqual(await Promise.all([attachments(parent),attachments(b)]), [0,0]);
  assert.deepEqual(await replies(restored), ['甲流的完整回答']);
  assert.deepEqual(await Promise.all([draft(parent),draft(b)]), ['默认窗口仍可编辑','B 保留自己的草稿']);
  const followup = await submit(restored, '继续 A 会话');
  assert.equal(followup.body.conversationId, idA);
  assert.deepEqual(followup.body.images, [pngUrl]);
  write(followup,'done','甲流的第二次回答');
  await until('Restored A did not continue its original history', async () => (await replies(restored)).at(-1) === '甲流的第二次回答');
  assert.deepEqual(await replies(restored), ['甲流的完整回答','甲流的第二次回答']);
  assert.deepEqual(await replies(b), ['乙流的完整回答']);
  assert.deepEqual(await replies(parent), [...parentHistory,'默认流的完整回答']);
  const manage = async (win, id) => {
    await evaluate(win, "document.querySelector('#manage-chats').click(); document.querySelector('#manage-list').value=" +
      JSON.stringify(id) + "; document.querySelector('#manage-list').dispatchEvent(new Event('change'));");
  };
  await manage(parent, idA);
  await evaluate(parent, "document.querySelector('#chat-name').value='草莓计划'; document.querySelector('#rename-chat').click()");
  await until('Other window did not receive its new name', () => evaluate(restored, "document.querySelector('h1').textContent==='草莓计划'"));
  assert.equal((await replies(restored)).length, 2);
  const labelsOnDisk = () => JSON.parse(fs.readFileSync(path.join(home,'dsh-pet/chat-windows.json'),'utf8'));
  assert.equal(labelsOnDisk().find(row=>row.id === idA).label,'草莓计划');
  await setDraft(restored, '只删除 A 的草稿');
  const asked = [];
  let dialogChoice = 0;
  const realConfirm = dialog.showMessageBox;
  dialog.showMessageBox = async (_win, options) => { asked.push(options); return {response:dialogChoice}; };
  try {
    await manage(b,idA);
    await evaluate(b, "document.querySelector('#delete-chat').click()");
    await until('Cancel left controls disabled', async () => asked.length === 1 && await evaluate(b,"!document.querySelector('#delete-chat').disabled"));
    assert.equal(asked[0].defaultId,0); assert.match(asked[0].message,/草莓计划/);
    assert(histories.has(idA)); assert.equal(await draft(restored),'只删除 A 的草稿');
    dialogChoice = 1;
    await evaluate(b, "document.querySelector('#delete-chat').click()");
    await until('Confirmed deletion did not remove the selected chat', () => !histories.has(idA) && restored.isDestroyed());
    assert.equal(labelsOnDisk().some(row=>row.id === idA),false);
    assert.equal(await evaluate(b,"localStorage.getItem(" + JSON.stringify('workbench-draft:main:'+idA) + ")"),null);
    assert.deepEqual(await replies(b),['乙流的完整回答']);
    assert.equal(await draft(b),'B 保留自己的草稿');
    assert.deepEqual(await replies(parent),[...parentHistory,'默认流的完整回答']);
    await until('Manager did not close after deleting A',()=>evaluate(b,"!document.querySelector('#chat-manager').open"));
    await manage(b,'');
    await evaluate(b,"document.querySelector('#delete-chat').click()");
    await until('Main chat still contains previous turns',async()=>!histories.has(undefined) && !(await replies(parent)).length);
    assert.equal(await draft(parent),''); assert.equal(asked.length,3);
    assert(histories.has(idB)); assert.equal(labelsOnDisk().find(row=>row.id===idB).id,idB);
    const closedChat = await newWindow();
    const closedId = await evaluate(closedChat,"document.querySelector('#chat-windows').value");
    await setDraft(closedChat,'已关闭窗口的草稿');
    await evaluate(closedChat,"{ const dt=new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(" +
      JSON.stringify(png) + "), c=>c.charCodeAt(0))],'draft.png',{type:'image/png'})); document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:dt})); }");
    await until('Image missing in closed-chat setup', () => attachments(closedChat));
    await evaluate(closedChat,"document.querySelector('#close').click()");
    await until('Temporary chat failed to close',()=>closedChat.isDestroyed());
    const imageDraftCount = () => evaluate(parent,"openDraftDatabase().then(db => new Promise(resolve => { const r = db.transaction('images').objectStore('images').get(" +
      JSON.stringify('workbench-draft:main:'+closedId) + "); r.onsuccess=()=>resolve(r.result?.length || 0); }))");
    assert.equal(await imageDraftCount(),1);
    await manage(parent,closedId);
    await evaluate(parent,"document.querySelector('#delete-chat').click()");
    await until('Deletion kept a closed conversation', () => !labelsOnDisk().some(item=>item.id===closedId));
    assert.equal(await imageDraftCount(),0);
    assert.equal(await evaluate(b,"localStorage.getItem(" + JSON.stringify('workbench-draft:main:'+closedId) + ")"),null);
    assert.equal(await draft(b),'B 保留自己的草稿');
  } finally { dialog.showMessageBox = realConfirm; }
}
process.once('exit', () => {
  try { fs.rmSync(home, {recursive:true, force:true}); } catch {}
});
app.whenReady().then(test).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
