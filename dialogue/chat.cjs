'use strict';

const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const maxImages = 4;
const maxBytes = 8 * 1024 * 1024;
const maxText = 16000;
const maxRequestBytes = Math.ceil(maxBytes / 3) * 4 + maxText * 6 + 1024;
const assistantPrompt = '你是小菲，可以像普通 AI 助理一样回答问题、解释、写作、翻译和编程。按用户需要决定详略，保留段落、列表和代码格式。用户发来图片时请根据实际图像内容回答；没有足够信息时说明缺少什么。历史对话只提供上下文，过去答错的事实或对能力的错误判断可以直接纠正。';

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
}

function validateInput(parsed, workbenchRoute) {
  const workbench = workbenchRoute && parsed.presentInWorkbench === true;
  const conversationId = validateConversation(parsed.conversationId, workbench);
  if (parsed.action !== undefined) {
    if (!workbench || parsed.action !== 'delete-conversation' ||
        Object.keys(parsed).some(key => !['action','presentInWorkbench','conversationId'].includes(key))) {
      throw Error('请从桌面聊天窗口单独发送删除会话请求。');
    }
    return {deleteConversation: true, conversationId};
  }
  const images = parsed.images === undefined ? [] : parsed.images;
  if (!Array.isArray(images) || images.length > maxImages) throw Error('一次最多发送 4 张图片。');
  if (images.length && !workbench) throw Error('请从桌面工作台发送图片。');
  let size = 0;
  for (const image of images) {
    const match = typeof image === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,/.exec(image);
    if (!match) throw Error('请选择 PNG、JPEG、GIF 或 WebP 图片。');
    const encoded = image.slice(match[0].length);
    const padding = encoded.endsWith('==') ? 2 : Number(encoded.endsWith('='));
    size += encoded.length / 4 * 3 - padding;
    if (size > maxBytes) throw Error('图片总大小限 8 MiB。');
    if (!encoded.length || encoded.length % 4 || /[^A-Za-z0-9+/]/.test(encoded.slice(0, encoded.length - padding)) ||
        imageType(Buffer.from(encoded.slice(0, 24), 'base64')) !== match[1]) throw Error('图片数据格式无效。');
  }
  const text = typeof parsed.text === 'string' ? parsed.text : '';
  if (!text.trim() && !images.length) throw Error('消息为空');
  const limit = workbench ? maxText : 2000;
  if (text.length > limit) throw Error('消息过长（限 ' + limit + ' 字）');
  return { text: text.trim() ? text : '', images, workbench, conversationId };
}

function validateConversation(id, desktop) {
  if (id === undefined) return undefined;
  if (!desktop || typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) {
    throw Error('请从桌面聊天窗口使用有效的会话编号。');
  }
  return id;
}

// A large POST can still be uploading when a later delete arrives. Mark such requests
// at ingress and reject their turn once we know which conversation the body belongs to.
const arriving = new Set();
function trackPost(res) {
  const cleared = new Set();
  arriving.add(cleared);
  res.once('close', () => arriving.delete(cleared));
  return cleared;
}

function memoryStore(root) {
  const pending = new Map();
  const turns = new Map();
  const scope = (pet, conversation) => JSON.stringify([pet, conversation]);
  function file(pet, conversation) {
    if (!conversation) return path.join(root, 'memory.json');
    const petHash = createHash('sha256').update(pet).digest('hex');
    return path.join(root, 'conversations', conversation + '-' + petHash + '.json');
  }
  async function enqueue(target, task) {
    const previous = pending.get(target) || Promise.resolve();
    const run = previous.catch(() => {}).then(() => task(target));
    pending.set(target, run);
    try { return await run; }
    finally { if (pending.get(target) === run) pending.delete(target); }
  }
  return {
    file,
    async run(pet, conversation, ticket, task) {
      const key = scope(pet, conversation);
      if (ticket?.has(key)) throw Error('聊天已删除。');
      const controllers = turns.get(key) || new Set();
      const controller = new AbortController();
      controllers.add(controller);
      turns.set(key, controllers);
      try {
        return await enqueue(file(pet, conversation), target => {
          controller.signal.throwIfAborted();
          return task(target, controller.signal);
        });
      } finally {
        controllers.delete(controller);
        if (!controllers.size) turns.delete(key);
      }
    },
    async remove(pet, conversation, images) {
      const key = scope(pet, conversation);
      for (const ticket of arriving) ticket.add(key);
      for (const controller of turns.get(key) || []) controller.abort(Error('聊天已删除。'));
      await enqueue(file(pet, conversation), async target => {
        if (conversation) { await fs.rm(target, {force: true}); return; }
        const memory = await this.read(target);
        let changed = false;
        for (const bucket of Object.values(memory)) {
          if (bucket && Object.hasOwn(bucket, pet)) { delete bucket[pet]; changed = true; }
        }
        if (changed) await this.write(target, memory);
        images.clear(pet);
      });
    },
    async read(target) {
      let raw;
      try { raw = await fs.readFile(target, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
      try {
        const memory = JSON.parse(raw);
        if (!memory || typeof memory !== 'object' || Array.isArray(memory)) throw Error('记忆格式无效');
        return memory;
      } catch {
        const backup = target + '.bak-' + Date.now();
        await fs.writeFile(backup, raw, {mode: 0o600});
        console.error('dsh-pet: 已备份损坏的聊天记忆：' + backup);
        return {};
      }
    },
    async write(target, memory) {
      await fs.mkdir(path.dirname(target), {recursive: true, mode: 0o700});
      const temp = target + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temp, JSON.stringify(memory, null, 2), {mode: 0o600, flag: 'wx'});
        await fs.rename(temp, target);
      } finally { await fs.rm(temp, {force: true}); }
    },
  };
}

function content(text, images = []) {
  const blocks = text ? [{ type: 'text', text }] : [];
  return [...blocks, ...images.map(url => ({ type: 'image_url', image_url: { url } }))];
}

function imageBytes(url) {
  return (url.length - url.indexOf(',') - 1) / 4 * 3 - (url.endsWith('==') ? 2 : Number(url.endsWith('=')));
}

const totalBytes = images => images.reduce((sum, url) => sum + imageBytes(url), 0);

function storedImages(message) {
  if (!Array.isArray(message.images) || !message.images.length) return [];
  try { return validateInput({ images: message.images, presentInWorkbench: true }, true).images; }
  catch { return []; }
}

// Keep only the latest image turns for this conversation; its full text history stays on disk.
function saveImages(messages, images) {
  if (!images.length) return;
  messages.at(-2).images = images;
  let count = 0, bytes = 0;
  for (let i = messages.length - 2; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== 'user' || !message.images) continue;
    const retained = storedImages(message);
    count += retained.length;
    bytes += totalBytes(retained);
    if (!retained.length || count > maxImages || bytes > maxBytes) delete message.images;
  }
}

// Keep the latest image turns in RAM so a follow-up can inspect the original pixels.
// The shared budget bounds memory across pets; only text and attachment counts go to disk.
function imageMemory() {
  const entries = new Map();
  let bytes = 0, count = 0;
  const key = (id, ts) => JSON.stringify([id, ts]);
  function remove(key, turn) {
    entries.delete(key);
    bytes -= turn.size;
    count -= turn.images.length;
  }
  return {
    remember(id, ts, images) {
      if (!images.length) return;
      const size = totalBytes(images);
      entries.set(key(id, ts), { id, images, size });
      bytes += size;
      count += images.length;
      while (bytes > maxBytes || count > maxImages) {
        const [oldest, turn] = entries.entries().next().value;
        remove(oldest, turn);
      }
    },
    restore(id, message) { return entries.get(key(id, message.ts))?.images || []; },
    clear(id) { for (const [key, turn] of entries) if (turn.id === id) remove(key, turn); },
  };
}

// Older text-only messages use the same representation as new messages on disk.
function historyFor(list, { id, cache, workbench, system, current, images, limit }) {
  const selected = [];
  let length = current.length + system.length;
  let slots = maxImages - images.length;
  let imageSize = totalBytes(images);
  for (let i = list.length - 2; i >= 0 && selected.length < 62; i -= 2) {
    const [user, reply] = [list[i], list[i + 1]];
    if (user?.role !== 'user' || reply?.role !== 'assistant' || typeof user.content !== 'string' || typeof reply.content !== 'string') continue;
    let previous = workbench && user.imageCount ? (cache ? cache.restore(id, user) : storedImages(user)) : [];
    const cost = totalBytes(previous);
    if (previous.length > slots || cost + imageSize > maxBytes) previous = [];
    const text = user.imageCount && previous.length === 0 ? user.content + '\n（这条历史消息的原图当前不可用。）' : user.content;
    const available = limit - length - text.length;
    if (available < 32) break;
    const shortened = reply.content.length > available;
    const eachEnd = Math.floor((available - 16) / 2);
    const replyText = shortened ? reply.content.slice(0, eachEnd) + '\n[历史回复中段省略]\n' + reply.content.slice(-eachEnd) : reply.content;
    length += text.length + replyText.length;
    slots -= previous.length;
    if (previous.length) imageSize += cost;
    selected.unshift({ role: 'user', content: text, images: previous }, {role: 'assistant', content: replyText});
    if (shortened) break;
  }
  return selected;
}

function providerMessage(message, textSchema, workbench) {
  if (typeof message.content === 'string') return message;
  const blocks = [];
  for (const block of message.content) {
    if (block?.type === 'text') blocks.push(textSchema.parse(block));
    else if (workbench && message.role === 'user' && block?.type === 'image_url') blocks.push(block);
  }
  const hasImage = blocks.some(block => block.type === 'image_url');
  return { role: message.role, content: hasImage ? blocks : blocks.map(block => block.text).join('') };
}

function anthropicMessage(message) {
  if (!Array.isArray(message.content)) return message;
  return { ...message, content: message.content.map(block => {
    if (block.type === 'text') return block;
    const url = block.image_url.url;
    const split = url.indexOf(',');
    return { type: 'image', source: { type: 'base64', media_type: url.slice(5, url.indexOf(';')), data: url.slice(split + 1) } };
  }) };
}

function textLength(message) {
  if (typeof message.content === 'string') return message.content.length;
  return message.content.reduce((sum, block) => sum + (block.type === 'text' ? block.text.length : 0), 0);
}

async function streamReply(res, signal, generate) {
  const line = obj => JSON.stringify(obj) + '\n';
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
  res.flushHeaders();
  try {
    const result = await generate({
      signal,
      async delta(text, deadline) {
        deadline.throwIfAborted();
        if (!res.write(line({type: 'delta', text}))) await once(res, 'drain', {signal: deadline});
      },
    });
    if (!signal.aborted) res.end(line(result.ok ? {type: 'done', text: result.text} :
      {type: 'error', reason: result.reason, message: result.message || '对话失败。'}));
  } catch (error) {
    if (!signal.aborted && !res.destroyed) res.end(line({type: 'error', reason: 'generate-error', message: error.message || '对话失败。'}));
  }
  return {kind: 'none'};
}

module.exports = { assistantPrompt, maxRequestBytes, validateInput, validateConversation, trackPost, memoryStore, imageMemory, storedImages, saveImages, historyFor, content, providerMessage, anthropicMessage, textLength, streamReply };
