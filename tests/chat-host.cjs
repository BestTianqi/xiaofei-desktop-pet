'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');

async function startHost(t, handleModel) {
  const runtime = process.env.XIAOFEI_RUNTIME || path.resolve(__dirname, '../小菲桌宠/runtime');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-chat-'));
  const data = path.join(home, 'dsh-pet');
  fs.mkdirSync(data);
  const config = path.join(data, 'main-config.jsonc');
  const configure = display => fs.writeFileSync(config, JSON.stringify({ pets: [{ id: 'main', name: '小菲', display }] }));
  configure('web');
  const userImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nm9sAAAAASUVORK5CYII=';
  const answer = '第一段\n\n```python\n    print("hello")\n```\n' + '这是一条足够长的回复。'.repeat(500);
  const calls = [];
  const provider = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push(JSON.parse(Buffer.concat(chunks)));
    if (handleModel) return handleModel(calls.at(-1), res);
    const emit = (event, obj) => res.write('event: ' + event + '\ndata: ' + JSON.stringify(obj) + '\n\n');
    if (calls.at(-1).model === 'unavailable') { res.writeHead(400).end('{}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (req.url.endsWith('/messages')) {
      emit('message_start', { type: 'message_start', message: { role: 'assistant', content: [], usage: {} } });
      emit('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer } });
      emit('message_stop', { type: 'message_stop' });
    } else {
      emit('message', { choices: [{ index: 0, delta: { reasoning_content: 'private reasoning' } }] });
      emit('message', { choices: [{ index: 0, delta: { content: answer } }] });
      res.write('data: [DONE]\n\n');
    }
    res.end();
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  const mockOrigin = 'http://127.0.0.1:' + provider.address().port;
  const fixture = path.join(home, 'provider.cjs');
  fs.writeFileSync(fixture, `const original = globalThis.fetch;
    globalThis.fetch = (url, init) => original(String(url).replace('https://api.deepseek.com', ${JSON.stringify(mockOrigin)}), init);`);
  const host = spawn(process.execPath, ['--require', fixture, path.join(runtime, 'pet/lib/standalone.js'), '--port', '27980'], {
    windowsHide: true, stdio: 'ignore', env: { ...process.env, DSH_HOME: home },
  });
  t.after(async () => {
    if (host.exitCode === null) {
      const exited = new Promise(resolve => host.once('exit', resolve));
      host.kill();
      await exited;
    }
    provider.closeAllConnections();
    await new Promise(resolve => provider.close(resolve));
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const stateFile = path.join(data, 'standalone-runtime.json');
  for (let n = 0; n < 150 && !fs.existsSync(stateFile) && host.exitCode === null; n++) await delay(50);
  const state = JSON.parse(fs.readFileSync(stateFile));
  const base = 'http://127.0.0.1:' + state.port;
  const headers = { 'X-DSH-Pet-Token': state.token, 'Content-Type': 'application/json' };
  const post = (route, body, h = headers) => fetch(base + route, { method: 'POST', headers: h, body: JSON.stringify(body) });
  const settings = async (protocol, model, baseUrl = mockOrigin) => {
    const res = await post('/standalone-ai/settings', { protocol, model, enabled: true, baseUrl, apiKey: 'local-test' });
    assert.equal(res.status, 200, await res.text());
  };
  await settings('openai-compatible', 'deepseek-v4-flash', 'https://api.deepseek.com');
  configure('both');
  const route = '/dsh-pet-7340/chat?surface=desktop&pet=main';
  return { data, settings, route, post, headers, calls, answer, userImage, base };
}

test('authenticated workbench sends images, preserves formatted answers and follows up', async t => {
  const { data, settings, route, post, headers, calls, answer, userImage } = await startHost(t);
  const chat = async body => (await post(route, { presentInWorkbench: true, ...body })).json();
  assert.equal((await post(route, { images: [userImage] }, {})).status, 403);
  assert.equal((await post(route, {}, { ...headers, origin: 'https://example.com' })).status, 403);
  assert.equal((await (await post(route.replace('desktop', 'web'), { text: 'hi', presentInWorkbench: true, images: [userImage] })).json()).ok, false);
  assert.equal((await chat({ text: 'hi', images: ['https://example.com/image.png'] })).ok, false);
  assert.equal((await chat({ text: 'hi', images: Array(5).fill(userImage) })).ok, false);
  assert.equal((await chat({ text: 'hi', images: [userImage.replace('image/png', 'image/jpeg')] })).ok, false);
  assert.equal((await chat({ text: 'hi', presentInWorkbench: false, images: [userImage] })).ok, false);
  const huge = Buffer.alloc(8 * 1024 * 1024);
  Buffer.from(userImage.split(',')[1], 'base64').copy(huge);
  const largeImage = 'data:image/png;base64,' + huge.toString('base64');
  assert.equal((await chat({ images: [largeImage, userImage] })).ok, false);
  assert.equal((await post('/standalone-ai/test', { text: largeImage })).status, 413);
  assert.equal(calls.length, 0);
  const caption = await chat({ images: [userImage] });
  assert.equal(caption.text, answer, JSON.stringify(caption));
  assert.deepEqual(calls.at(-1).thinking, { type: 'enabled' });
  assert.deepEqual(calls.at(-1).messages.at(-1).content.find(block => block.type === 'image_url'), { type: 'image_url', image_url: { url: userImage } });
  const follow = await chat({ text: '再看看左上角\n\n' + '字'.repeat(2500) });
  assert.equal(follow.text, answer);
  const messages = calls.at(-1).messages;
  assert.equal(messages.find(msg => msg.role === 'user').content.find(b => b.type === 'image_url').image_url.url, userImage);
  assert.equal(messages.at(-2).content, answer);
  assert.match(messages.at(-1).content, /左上角\n\n/);
  await settings('anthropic', 'other-vision');
  assert.equal((await chat({ text: '颜色？', images: [userImage] })).text, answer);
  assert.equal(calls.at(-1).thinking, undefined);
  assert.deepEqual(calls.at(-1).messages.at(-1).content.find(block => block.type === 'image'), {
    type: 'image', source: { type: 'base64', media_type: 'image/png', data: userImage.split(',')[1] },
  });
  await settings('openai-compatible', 'deepseek-flash', 'https://api.deepseek.com');
  assert.equal((await chat({ images: [largeImage] })).text, answer);
  assert.equal(calls.at(-1).messages.at(-1).content[0].image_url.url.length, largeImage.length);
  assert.deepEqual(calls.at(-1).thinking, { type: 'enabled' });
  const legacy = await (await post(route.replace('desktop', 'web'), { text: '文字聊天' })).json();
  assert.equal(legacy.text, answer);
  assert.deepEqual(calls.at(-1).thinking, { type: 'disabled' });
  assert(!calls.at(-1).messages.some(message => Array.isArray(message.content)));
  const beforeFailure = fs.readFileSync(path.join(data, 'memory.json'), 'utf8');
  assert(!beforeFailure.includes(';base64,'));
  await settings('openai-compatible', 'unavailable');
  assert.equal((await chat({ text: '失败用例' })).ok, false);
  assert.equal(fs.readFileSync(path.join(data, 'memory.json'), 'utf8'), beforeFailure);
});

test('workbench delivers live model text, commits only complete replies and cancels on disconnect', {timeout: 20000}, async t => {
  let finish, disconnected;
  const cancelled = new Promise(resolve => { disconnected = resolve; });
  const { headers, route, data, base, calls, post } = await startHost(t, (body, res) => {
    const prompt = body.messages.at(-1).content;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const delta = fields => res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: fields }] }) + '\n\n');
    delta({ reasoning_content: 'private analysis' });
    delta({ content: '第一段\n' });
    if (prompt === '取消') { res.once('close', disconnected); return; }
    finish = () => {
      if (prompt === '失败') { res.end('data: {"error":{"message":"mock error"}}\n\n'); return; }
      delta({ content: '    缩进' });
      res.end('data: [DONE]\n\n');
    };
  });
  const streamHeaders = { ...headers, Accept: 'application/x-ndjson' };
  async function open(text, signal = AbortSignal.timeout(4000)) {
    const response = await fetch(base + route, {method: 'POST', headers: streamHeaders, signal,
      body: JSON.stringify({text, presentInWorkbench: true})});
    assert.match(response.headers.get('content-type'), /application\/x-ndjson/);
    const lines = createInterface({input: Readable.fromWeb(response.body), crlfDelay: Infinity});
    return lines[Symbol.asyncIterator]();
  }
  const next = async lines => JSON.parse((await lines.next()).value);
  const history = path.join(data, 'memory.json');
  const lines = await open('成功');
  assert.deepEqual(await next(lines), {type: 'delta', text: '第一段\n'});
  assert(!fs.existsSync(history));
  finish();
  assert.deepEqual(await next(lines), {type: 'delta', text: '    缩进'});
  assert.deepEqual(await next(lines), {type: 'done', text: '第一段\n    缩进'});
  assert.equal((await lines.next()).done, true);
  const saved = fs.readFileSync(history, 'utf8');
  const failure = await open('失败');
  assert.equal((await next(failure)).type, 'delta');
  finish();
  assert.equal((await next(failure)).type, 'error');
  assert.equal((await failure.next()).done, true);
  assert.equal(fs.readFileSync(history, 'utf8'), saved);
  const controller = new AbortController();
  const partial = await open('取消', controller.signal);
  assert.equal((await next(partial)).type, 'delta');
  controller.abort();
  await partial.next().catch(() => {});
  await cancelled;
  assert.equal(fs.readFileSync(history, 'utf8'), saved);
  assert.equal(calls.length, 3);
  assert.equal((await post(route, {text: 'unauthorized'}, {Accept: 'application/x-ndjson'})).status, 403);
});

test('parallel windows preserve isolated conversation histories and attachments across host restarts', {timeout: 20000}, async t => {
  let unblockA, observeA;
  const aStarted = new Promise(resolve => { observeA = resolve; });
  const aBlocked = new Promise(resolve => { unblockA = resolve; });
  function textOf(content) { return Array.isArray(content) ? content.find(block => block.type === 'text').text : content; }
  const model = async (body, res) => {
    const prompt = textOf(body.messages.at(-1).content);
    if (prompt === 'A1') { observeA(); await aBlocked; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({choices:[{index:0,delta:{content: '回复 ' + prompt}}]}) + '\n\ndata: [DONE]\n\n');
  };
  const app = await startHost(t, model);
  const a = randomUUID(), b = randomUUID();
  const name = (id, text, images) => ({presentInWorkbench: true, conversationId: id, text, images});
  const send = (host, body) => host.post(host.route, body).then(res => res.json());
  const history = (host, id) => fetch(host.base + host.route + (id ? '&conversationId=' + id : ''), {headers: host.headers}).then(res => res.json());
  const configuredPets = {pets:[{id:'main', name:'main', display:'both'}, {id:'other', name:'other', display:'both'}]};
  fs.writeFileSync(path.join(app.data, 'main-config.jsonc'), JSON.stringify(configuredPets));
  const legacy = {main:{main:{messages:[{role:'user',content:'旧问题',ts:1},{role:'assistant',content:'旧回答',ts:2}]}}};
  const defaultFile = path.join(app.data, 'memory.json');
  fs.writeFileSync(defaultFile, JSON.stringify(legacy));
  assert.deepEqual((await history(app, a)).messages, []);
  for (const id of ['../default', a.toUpperCase(), null]) assert.equal((await send(app, name(id, '非法'))).ok, false);
  assert.equal((await (await app.post(app.route.replace('desktop', 'web'), name(a, '其他入口'))).json()).ok, false);
  const a1 = send(app, name(a, 'A1', Array(4).fill(app.userImage)));
  await aStarted;
  const a2 = send(app, name(a, 'A2'));
  const bImage = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
  const b1 = await send(app, name(b, 'B1', Array(4).fill(bImage)));
  assert.equal(b1.text, '回复 B1', JSON.stringify(b1));
  assert(!app.calls.some(request => textOf(request.messages.at(-1).content) === 'A2'));
  unblockA();
  assert.equal((await a1).text, '回复 A1');
  assert.equal((await a2).text, '回复 A2');
  const followA = app.calls.find(request => textOf(request.messages.at(-1).content) === 'A2');
  assert.deepEqual(followA.messages.slice(1).map(m => textOf(m.content)), ['A1','回复 A1','A2']);
  assert.equal(followA.messages[1].content.filter(x => x.type === 'image_url').length, 4);
  assert.deepEqual((await history(app, b)).messages.map(m => m.content), ['B1','回复 B1']);
  assert.deepEqual((await history(app, b)).messages[0].images, Array(4).fill(bImage));
  const other = {...app, route:app.route.replace('pet=main','pet=other')};
  assert.deepEqual((await history(other, a)).messages, []);
  assert.equal((await send(other, name(a, 'other'))).text, '回复 other');
  assert.deepEqual((await history(app, a)).messages.map(m => m.content), ['A1','回复 A1','A2','回复 A2']);
  assert.equal(fs.readFileSync(defaultFile, 'utf8'), JSON.stringify(legacy));
  assert.deepEqual((await history(app)).messages, legacy.main.main.messages);
  const restarted = await startHost(t, model);
  fs.cpSync(path.join(app.data,'conversations'), path.join(restarted.data,'conversations'), {recursive:true});
  assert.deepEqual((await history(restarted, a)).messages[0].images, Array(4).fill(app.userImage));
  assert.equal((await send(restarted, name(b, 'B2'))).text, '回复 B2');
  assert.deepEqual(restarted.calls[0].messages.slice(1).map(m => textOf(m.content)), ['B1','回复 B1','B2']);
  assert.deepEqual(restarted.calls[0].messages[1].content.filter(x => x.type === 'image_url').map(x => x.image_url.url), Array(4).fill(bImage));
});

test('deleting a desktop conversation cancels its active and queued turns and preserves its neighbours', {timeout: 15000}, async t => {
  const app = await startHost(t, (body, res) => {
    const prompt = body.messages.at(-1).content;
    res.writeHead(200, {'content-type':'text/event-stream'});
    res.write('data: ' + JSON.stringify({choices:[{index:0,delta:{content:'正文'}}]}) + '\n\n');
    if (prompt !== 'hold') res.end('data: [DONE]\n\n');
  });
  fs.writeFileSync(path.join(app.data, 'main-config.jsonc'), JSON.stringify({pets:[
    {id:'main', name:'main', display:'both'}, {id:'other', name:'other', display:'both'},
  ]}));
  const a = randomUUID(), b = randomUUID();
  const other = app.route.replace('pet=main','pet=other');
  const send = async (route, body) => (await app.post(route, {presentInWorkbench:true, ...body})).json();
  const erase = (route, id, extra) => send(route, {action:'delete-conversation', conversationId:id, ...extra});
  const history = async (route, id) => (await (await fetch(app.base + route + (id ? '&conversationId=' + id : ''), {headers:app.headers})).json()).messages;
  const deletion = {ok:true, deleted:true};
  assert.deepEqual(await erase(app.route, a), deletion);
  assert.equal((await erase(app.route.replace('desktop','web'), a)).reason, 'bad-request');
  assert.equal((await erase(app.route, a, {presentInWorkbench:false})).reason, 'bad-request');
  assert.equal((await erase(app.route, '../unexpected')).reason, 'bad-request');
  assert.equal((await erase(app.route, a, {text:'mixed'})).reason, 'bad-request');
  assert.equal((await erase(app.route, a, {images:[]})).reason, 'bad-request');
  assert.equal((await app.post(app.route, {action:'delete-conversation',presentInWorkbench:true}, {})).status, 403);
  assert.equal((await send(app.route, {text:'default',images:[app.userImage]})).ok, true);
  assert.equal((await send(other, {text:'other-default',images:[app.userImage]})).ok, true);
  assert.equal((await send(app.route, {text:'named A',conversationId:a,images:[app.userImage]})).ok, true);
  assert.equal((await send(app.route, {text:'named B',conversationId:b,images:[app.userImage]})).ok, true);
  const original = await history(app.route);
  const otherOriginal = await history(other);
  const bOriginal = await history(app.route,b);
  async function streaming(text) {
    const res = await app.post(app.route,{text,conversationId:a,presentInWorkbench:true},{...app.headers,Accept:'application/x-ndjson'});
    return createInterface({input:Readable.fromWeb(res.body)})[Symbol.asyncIterator]();
  }
  const active = await streaming('hold');
  assert.equal(JSON.parse((await active.next()).value).type,'delta');
  const queued = await streaming('queued');
  // This POST was accepted before deletion but its conversation ID is still in transit.
  const slow = http.request(app.base + app.route, {method:'POST', headers:{...app.headers,Expect:'100-continue'}});
  const resumed = new Promise((resolve,reject) => {
    slow.once('response', async res => {
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      resolve(JSON.parse(Buffer.concat(chunks)));
    });
    slow.once('error',reject);
  });
  await new Promise(resolve => { slow.once('continue', resolve); slow.flushHeaders(); });
  assert.deepEqual(await erase(app.route,a), deletion);
  slow.end(JSON.stringify({text:'old upload', presentInWorkbench:true, conversationId:a}));
  assert.equal((await resumed).ok,false);
  for (const lines of [active, queued]) assert.equal(JSON.parse((await lines.next()).value).type,'error');
  assert.deepEqual(await history(app.route,a), []);
  assert.deepEqual(await history(app.route,b), bOriginal);
  assert.deepEqual(await history(app.route), original);
  assert.equal(app.calls.length, 5);
  assert.deepEqual(await erase(app.route), deletion);
  assert.deepEqual(await history(app.route), []);
  assert.deepEqual(await history(other), otherOriginal);
  assert.deepEqual(await history(app.route,b), bOriginal);
  // A stale reference to the old timestamp cannot bring a cleared in-memory default image back.
  const target = path.join(app.data, 'memory.json');
  const legacy = JSON.parse(fs.readFileSync(target));
  const probe = {...original[0]};
  delete probe.images;
  legacy.main.main = {messages:[probe]};
  fs.writeFileSync(target,JSON.stringify(legacy));
  assert.equal((await history(app.route))[0].images,undefined);
  assert.deepEqual(await erase(app.route), deletion);
  assert.equal((await send(app.route,{text:'fresh',conversationId:a})).ok,true);
  assert.deepEqual((await history(app.route,a)).map(m => m.content),['fresh','正文']);
});
