'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {randomUUID} = require('node:crypto');
const { app, BrowserWindow, dialog, ipcMain, MessageChannelMain, screen } = require('electron');

const minPanel = {width: 320, height: 350};

function eraseWorkbenchDraft(contents, pet, id) {
  return new Promise((resolve, reject) => {
    const {port1, port2} = new MessageChannelMain();
    const finish = error => {
      clearTimeout(timer);
      contents.removeListener('destroyed', closed);
      port1.close();
      if (error) reject(error); else resolve();
    };
    const closed = () => finish(Error('聊天窗口已关闭。'));
    const timer = setTimeout(() => finish(Error('清理聊天草稿超时，请重试。')), 20000);
    contents.once('destroyed', closed);
    port1.once('message', ({data}) => finish(data === true ? null : Error('清理聊天草稿失败，请重试。')));
    port1.start();
    contents.postMessage('workbench:erase-draft', {pet, id}, [port2]);
  });
}

function benchBounds(point, area, panel, size) {
  const width = Math.min(panel ? Math.max(minPanel.width, Number.isSafeInteger(size?.width) ? size.width : 446) : 136, area.width);
  const height = Math.min(panel ? Math.max(minPanel.height, Number.isSafeInteger(size?.height) ? size.height : 548) : 104, area.height);
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const x = point.x + 90 + width <= right ? point.x + 90 : point.x - 90 - width;
  return {
    x: Math.max(area.x, Math.min(right - width, x)),
    y: Math.max(area.y, Math.min(bottom - height, point.y - Math.round(height / 2))),
    width, height,
  };
}

function listen(hostRequest, getSize, saveSize) {
  const root = process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'dsh-pet') : app.getPath('userData');
  const indexPath = path.join(root, 'chat-windows.json');
  let entries = [];
  try { entries = JSON.parse(fs.readFileSync(indexPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') console.warn('读取聊天窗口列表失败', error.message); }
  if (!Array.isArray(entries)) entries = [];
  const children = new Map(), phases = new Map();
  const confirming = new Set(), deleting = new Set();
  const key = (pet, id) => JSON.stringify([pet, id]);
  let playing, waiters = [];
  function releasePlayer(sender, turn) {
    const matches = item => item?.sender === sender && (turn === undefined || item.turn === turn);
    waiters = waiters.filter(waiter => {
      if (!matches(waiter)) return true;
      waiter.resolve(false);
      return false;
    });
    if (!matches(playing)) return;
    const next = waiters.shift();
    playing = next;
    next?.resolve(true);
  }
  function persist(next) {
    fs.mkdirSync(root, {recursive:true});
    const temp = indexPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(next), 'utf8');
    fs.renameSync(temp, indexPath);
    entries = next;
  }
  const manager = {
    list(pet) {
      const matching = entries.filter(item => item.pet === pet);
      return [matching.find(item => item.id === '') || {id:'', label:'主聊天'}, ...matching.filter(item => item.id)];
    },
    isDeleting(pet, id) { return deleting.has(key(pet, id)); },
    rename(pet, id, name) {
      const entry = this.list(pet).find(item => item.id === id);
      if (!entry || this.isDeleting(pet, id)) throw Error('聊天已关闭或正在删除。');
      const label = typeof name === 'string' ? name.trim() : '';
      if (!label || label.length > 60 || /[\r\n]/u.test(label)) throw Error('请输入 1 至 60 个字符的聊天名称。');
      const next = {...entry, pet, label, named:true};
      persist(entries.includes(entry) ? entries.map(item => item === entry ? next : item) : [...entries, next]);
      this.changed();
    },
    async remove(pet, id, caller) {
      const entry = this.list(pet).find(item => item.id === id);
      const token = key(pet, id);
      if (!entry || deleting.has(token)) throw Error('聊天已关闭或正在删除。');
      if (confirming.has(token)) throw Error('另一个窗口正在确认删除这段聊天。');
      confirming.add(token);
      let confirmation;
      try {
        confirmation = await dialog.showMessageBox(caller, {
          type:'warning', title:'删除聊天', message:'删除「' + entry.label + '」？',
          detail:'这会清除这段聊天的记录、记忆和草稿，无法撤销。' + (id ? '' : '主聊天将恢复为空白。'),
          buttons:['取消', '删除聊天'], defaultId:0, cancelId:0, noLink:true,
        });
      } finally { confirming.delete(token); }
      if (confirmation.response !== 1) return false;
      if (this.isDeleting(pet, id) || !this.list(pet).some(item => item.id === id && item.label === entry.label))
        throw Error('聊天列表已变更，请重新选择。');
      deleting.add(token);
      try {
        const target = id ? children.get(id) : main;
        const contents = target?.contentsFor(pet);
        if (contents) target.abortChat();
        const body = {action:'delete-conversation', presentInWorkbench:true};
        if (id) body.conversationId = id;
        const response = await hostRequest('/dsh-pet-7340/chat?surface=desktop&pet=' + encodeURIComponent(pet), body, 30000);
        const result = await response.json();
        if (!response.ok || !result.deleted) throw Error(result.message || '删除聊天记忆失败，请重试。');
        const cleaner = contents && !contents.isDestroyed() ? contents : caller.webContents;
        try { await eraseWorkbenchDraft(cleaner, pet, id); }
        catch (error) {
          if (!cleaner.isDestroyed() || caller.isDestroyed()) throw error;
          await eraseWorkbenchDraft(caller.webContents, pet, id);
        }
        persist(entries.filter(item => item.pet !== pet || item.id !== id));
        if (id && children.get(id) === target) target?.close();
        this.changed();
        return true;
      } finally { deleting.delete(token); }
    },
    changed() { for (const view of [main, ...children.values()]) view.refreshList(); },
    open(owner, pet, id, source) {
      if (id === null) {
        id = randomUUID();
        const number = entries.reduce((n, item) => item.pet === pet ? Math.max(n, item.number || 0) : n, 0) + 1;
        persist([...entries, {pet, id, label:'聊天 ' + number, number}]);
        this.changed();
      }
      if (this.isDeleting(pet, id)) return;
      if (id === '') return main.open(owner, true, pet, 'chat');
      if (!entries.some(entry => entry.pet === pet && entry.id === id)) return;
      if (!children.has(id)) children.set(id, createBench(hostRequest, getSize, saveSize, this, id));
      children.get(id).open(owner, true, pet, 'chat', source);
    },
    name(id, text) {
      const entry = entries.find(item => item.id === id);
      if (!entry || entry.named) return;
      const title = Array.from(text.trim().replace(/\s+/g, ' ')).slice(0, 20).join('') || '图片对话';
      try { persist(entries.map(item => item === entry ? {...item, label:item.number + ' · ' + title, named:true} : item)); }
      catch (error) { console.warn('保存聊天标题失败', error.message); return; }
      this.changed();
    },
    closed(id) { children.delete(id); },
    dialogue(key, owner, phase, text, duration) {
      if (phase === 'idle' || phase === 'text') phases.delete(key);
      else phases.set(key, {owner, phase});
      const others = [...phases.entries()].filter(([k, v]) => k !== key && v.owner === owner);
      if (others.some(([, v]) => v.phase === 'speaking') && phase !== 'speaking') return;
      if (phase === 'idle' && others.length) return;
      if (!owner.isDestroyed()) owner.send('workbench:dialogue', phase, text, duration);
    },
    acquirePlayer(sender, turn) {
      if (!playing) { playing = {sender, turn}; return true; }
      return new Promise(resolve => waiters.push({sender, turn, resolve}));
    },
    releasePlayer,
    voiceChanged(value) { for (const view of [main, ...children.values()]) view.voiceChanged(value); },
  };
  const main = createBench(hostRequest, getSize, saveSize, manager, '');
  ipcMain.on('town-bench:start', (e, id) => main.open(e.sender, false, id));
  ipcMain.on('town-bench:open', (e, id, tab) => main.open(e.sender, true, id, tab === 'chat' ? 'chat' : 'menu'));
  ipcMain.on('town-bench:drop', e => main.drop(e));
  ipcMain.on('town-bench:cancel', e => main.cancel(e));
  ipcMain.on('workbench:tree', (e, items) => {
    for (const view of [main, ...children.values()]) view.updateTree(e, items);
  });
}

function createBench(hostRequest, getSize, saveSize, manager, conversationId) {
  let window, ready, owner, bounds, hover, timer, retireTimer, panel;
  let petId, initialTab, tree, session = 0;
  let dialogueHold, hasConversation = false;
  let resizing;
  let activeChat;

  function rememberSize() {
    if (!panel || !window || window.isDestroyed()) return;
    const [width, height] = window.getSize();
    if (width === bounds.width && height === bounds.height) return;
    if (saveSize({width, height})) bounds = window.getBounds();
  }

  function releaseDialogue() {
    dialogueHold?.abort();
    dialogueHold = null;
  }

  function contains(point) {
    const rect = panel ? window.getBounds() : bounds;
    return point.x >= rect.x && point.x < rect.x + rect.width &&
      point.y >= rect.y && point.y < rect.y + rect.height;
  }

  function update() {
    if (!owner || !ready || panel) return;
    const inside = contains(screen.getCursorScreenPoint());
    if (inside === hover) return;
    hover = inside;
    window.webContents.send('workbench:view', inside ? 'over' : 'drag');
  }

  function hide() {
    resizing = null;
    activeChat?.abort();
    rememberSize();
    releaseDialogue();
    if (window && !window.isDestroyed()) manager.releasePlayer(window.webContents);
    if (owner) {
      manager.dialogue(conversationId, owner, 'idle');
      owner.removeListener('destroyed', close);
      owner.removeListener('render-process-gone', close);
    }
    owner = null;
    panel = false;
    tree = [];
    session++;
    clearInterval(timer);
    clearTimeout(retireTimer);
    if (window && !window.isDestroyed()) {
      if (ready) window.webContents.send('workbench:view', 'hidden');
      window.hide();
      if (!hasConversation) retireTimer = setTimeout(close, 15000);
    }
  }

  function close() {
    hide();
    clearTimeout(retireTimer);
    if (window && !window.isDestroyed()) window.destroy();
    hasConversation = false;
    if (conversationId) manager.closed(conversationId);
  }

  function show() {
    if (!owner || !ready) return;
    if (panel) {
      window.show();
      window.focus();
      window.webContents.send('workbench:view', 'panel', initialTab, session, petId, conversationId);
      refreshList();
      owner.send('workbench:command', null);
    } else {
      update();
      window.showInactive();
    }
  }

  function open(sender, interactive, id, tab = 'chat', source) {
    if (panel && window && !window.isDestroyed()) {
      if (!interactive) return;
      if (owner === sender && petId === id) {
        initialTab = tab;
        show();
        return;
      }
    }
    hide();
    clearTimeout(retireTimer);
    const point = screen.getCursorScreenPoint();
    panel = interactive;
    if (panel) hasConversation = true;
    petId = id;
    initialTab = tab;
    const area = screen.getDisplayNearestPoint(point).workArea;
    bounds = benchBounds(point, area, panel, getSize());
    if (source) {
      const rect = source.getBounds(), display = screen.getDisplayMatching(rect).workArea;
      bounds.x = Math.max(display.x, Math.min(rect.x + 32, display.x + display.width - bounds.width));
      bounds.y = Math.max(display.y, Math.min(rect.y + 32, display.y + display.height - bounds.height));
    }
    const minWidth = panel ? Math.min(minPanel.width, area.width) : 0;
    const minHeight = panel ? Math.min(minPanel.height, area.height) : 0;
    owner = sender;
    owner.once('destroyed', close);
    owner.once('render-process-gone', close);
    hover = undefined;
    const parent = process.platform === 'win32' ? BrowserWindow.fromWebContents(sender) : null;
    if (!window || window.isDestroyed()) {
      ready = false;
      window = new BrowserWindow({
        ...bounds, parent: parent || undefined, show: false, frame: false, transparent: true, focusable: panel,
        skipTaskbar: true, resizable: panel, minWidth, minHeight, maximizable: false, hasShadow: false, fullscreenable: false,
        webPreferences: { preload: path.join(__dirname, 'town-bench-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      window.setIgnoreMouseEvents(!panel);
      window.setAlwaysOnTop(true, 'floating');
      const created = window;
      installPanelHandlers(created.webContents.ipc);
      const contents = created.webContents;
      created.once('closed', () => {
        if (window !== created) return;
        manager.releasePlayer(contents);
        window = null;
        if (owner) close();
      });
      created.on('resized', () => { if (!resizing) rememberSize(); });
      created.webContents.once('render-process-gone', () => { if (window === created) close(); });
      created.webContents.once('did-finish-load', () => {
        if (created !== window || created.isDestroyed()) return;
        ready = true;
        show();
      });
      created.loadFile(path.join(__dirname, 'town-bench.html')).catch(() => {
        if (created === window && !created.isDestroyed()) close();
      });
    } else {
      if (parent && window.getParentWindow() !== parent) window.setParentWindow(parent);
      window.setResizable(true);
      window.setMinimumSize(minWidth, minHeight);
      if (!panel) window.setResizable(false);
      window.setFocusable(panel);
      window.setIgnoreMouseEvents(!panel);
      window.setBounds(bounds);
      show();
    }
    if (!panel) timer = setInterval(update, 60);
  }
  function drop(event) {
    if (panel && owner === event.sender) {
      const inside = ready && contains(screen.getCursorScreenPoint());
      event.returnValue = !!inside;
      if (inside) { initialTab = 'chat'; show(); }
      return;
    }
    const active = owner === event.sender && !panel;
    const dropped = Boolean(active && ready && contains(screen.getCursorScreenPoint()));
    event.returnValue = dropped;
    if (dropped) {
      open(event.sender, true, petId);
    } else if (active) hide();
  }
  function cancel(event) { if (owner === event.sender && !panel) hide(); }
  function updateTree(event, items) {
    if (!panel || event.sender !== owner || !Array.isArray(items) || !ready) return;
    tree = items.filter(item => !['open-workbench','chat'].includes(item.action));
    window.webContents.send('workbench:items', tree);
  }
  function refreshList() {
    if (panel && ready && window && !window.isDestroyed())
      window.webContents.send('workbench:windows', conversationId, manager.list(petId));
  }
  function voiceChanged(value) {
    if (panel && ready && window && !window.isDestroyed()) window.webContents.send('workbench:voice-changed', value);
  }
  function installPanelHandlers(ipc) {
    ipc.on('workbench:close', event => { if (inPanel(event)) conversationId ? close() : hide(); });
    const inPanel = event => panel && event.sender === window?.webContents && owner && !owner.isDestroyed();
    ipc.handle('workbench:open-chat', (event, id) => {
      if (inPanel(event)) manager.open(owner, petId, id, window);
    });
    ipc.handle('workbench:manage-chat', async (event, action, id, label) => {
      if (!inPanel(event)) return {error:'请重新打开工作台。'};
      try {
        if (action === 'rename') { manager.rename(petId, id, label); return {ok:true}; }
        if (action === 'delete') return {ok:await manager.remove(petId, id, window)};
        return {error:'未知的聊天操作。'};
      } catch (error) { return {error:error.message}; }
    });
    const chatRoute = () => '/dsh-pet-7340/chat?surface=desktop&pet=' + encodeURIComponent(petId);
    ipc.handle('workbench:history', async event => {
      if (!inPanel(event)) return [];
      const route = chatRoute() + '&rounds=200' + (conversationId ? '&conversationId=' + encodeURIComponent(conversationId) : '');
      const response = await hostRequest(route, null, 10000);
      if (!response.ok) throw Error('读取聊天记录失败。');
      return (await response.json()).messages || [];
    });
    ipc.handle('workbench:acquire-player', (event, turn) => inPanel(event) && Number.isSafeInteger(turn) && manager.acquirePlayer(event.sender, turn));
    ipc.on('workbench:release-player', (event, turn) => manager.releasePlayer(event.sender, turn));
    ipc.on('workbench:resize', (event, phase, edge) => {
      if (!inPanel(event)) return;
      const point = screen.getCursorScreenPoint();
      if (phase === 'start') {
        if (!['n','s','e','w','nw','ne','sw','se'].includes(edge)) return;
        const rect = window.getBounds();
        resizing = {edge, point, rect, area: screen.getDisplayMatching(rect).workArea};
        return;
      }
      if (!resizing || !['move','end'].includes(phase)) return;
      const {rect, area} = resizing, dx = point.x - resizing.point.x, dy = point.y - resizing.point.y;
      const side = resizing.edge;
      const width = Math.min(area.width, Math.max(Math.min(minPanel.width, area.width),
        rect.width + (side.includes('w') ? -dx : side.includes('e') ? dx : 0)));
      const height = Math.min(area.height, Math.max(Math.min(minPanel.height, area.height),
        rect.height + (side.includes('n') ? -dy : side.includes('s') ? dy : 0)));
      window.setBounds({x: rect.x + (side.includes('w') ? rect.width - width : 0),
        y: rect.y + (side.includes('n') ? rect.height - height : 0), width, height});
      if (phase === 'end') { resizing = null; rememberSize(); }
    });
    ipc.on('workbench:clip-expression', (event, id, clip) => {
      if (inPanel(event) && id === session && typeof clip === 'string' && clip.length < 64)
        owner.send('workbench:command', {action: 'clip-expression', clip});
    });
    ipc.on('workbench:dialogue', (event, id, phase, text, duration) => {
      if (!inPanel(event) || id !== session || !['thinking','speaking','text','idle'].includes(phase)) return;
      if (phase === 'thinking' && petId === 'main' && !dialogueHold) {
        dialogueHold = new AbortController();
        hostRequest('/standalone-ai/dialogue-active', null, 0, dialogueHold.signal)
          .then(response => response.arrayBuffer()).catch(() => {});
      }
      if (phase === 'text' || phase === 'idle') releaseDialogue();
      manager.dialogue(conversationId, owner, phase, text, duration);
    });
    ipc.on('workbench:select', (event, indices, expected) => {
      if (!inPanel(event) || !Array.isArray(indices)) return;
      let items = tree, leaf;
      for (const index of indices) {
        if (!Number.isInteger(index) || !items?.[index]) return;
        leaf = items[index];
        items = leaf.children;
      }
      if (leaf?.action === 'native-face' && (leaf.skin !== expected?.skin || leaf.expression !== expected?.expression)) return;
      if (leaf?.action === 'hold-face' && (leaf.skin !== expected?.skin || leaf.holding !== expected?.holding)) return;
      if (leaf && !leaf.children) owner.send('workbench:command', leaf);
    });
    ipc.on('workbench:settings', (event, section) => {
      if (inPanel(event)) require('./desktop-menu.js').openSettings(section === 'voice' ? 'voice' : 'ai', window);
    });
    ipc.handle('workbench:ai-ready', async event => {
      if (!inPanel(event)) return false;
      const response = await hostRequest('/standalone-ai/settings', null, 5000);
      const settings = await response.json();
      return !!(settings.enabled && settings.hasKey);
    });
    ipc.handle('workbench:voice-enabled', async (event, enabled) => {
      if (!inPanel(event)) return {error:'请重新打开工作台。'};
      if (enabled !== undefined && typeof enabled !== 'boolean') throw Error('语音开关无效。');
      const response = await hostRequest('/standalone-ai/voice-enabled', enabled === undefined ? null : {enabled}, 10000);
      const result = await response.json();
      if (!response.ok || typeof result.enabled !== 'boolean') return {error:result.error || result.message || '读取或保存语音开关失败。'};
      if (enabled !== undefined) manager.voiceChanged(result.enabled);
      return {enabled:result.enabled};
    });
    ipc.handle('workbench:chat', async (event, text, images = [], requestId) => {
      if (!inPanel(event)) throw Error('请重新打开工作台。');
      if (manager.isDeleting(petId, conversationId)) return {error:'正在删除这段聊天。'};
      if (typeof text !== 'string' || text.length > 16000) throw Error('每条消息最多 16000 字。');
      if (!Array.isArray(images) || images.length > 4) throw Error('每条消息最多 4 张图片。');
      let total = 0;
      for (const image of images) {
        const header = typeof image === 'string' && /^data:image\/(?:png|jpeg|gif|webp);base64,/.exec(image);
        if (!header || image.length === header[0].length) throw Error('请选择 PNG、JPEG、GIF 或 WebP 图片。');
        total += (image.length - header[0].length) * 3 / 4 - (image.endsWith('==') ? 2 : image.endsWith('=') ? 1 : 0);
      }
      if (total > 8 * 1024 * 1024) throw Error('图片合计最多 8 MiB。');
      if (!text.trim() && !images.length) throw Error('请输入文字或添加图片。');
      const turn = session;
      const route = chatRoute();
      const payload = {text, presentInWorkbench:true};
      if (conversationId) {
        payload.conversationId = conversationId;
        manager.name(conversationId, text);
      }
      if (images.length) payload.images = images;
      if (!Number.isSafeInteger(requestId)) throw Error('无效的对话序号。');
      activeChat?.abort();
      const request = activeChat = new AbortController();
      try {
        const timeout = 190000;
        const response = await hostRequest(route, payload, timeout, AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]), 'application/x-ndjson');
        if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
          let buffer = '';
          for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
            if (session !== turn || activeChat !== request) return null;
            buffer += chunk;
            let end;
            while ((end = buffer.indexOf('\n')) !== -1) {
              const line = buffer.slice(0, end).trim();
              buffer = buffer.slice(end + 1);
              if (!line) continue;
              const frame = JSON.parse(line);
              if (frame.type === 'delta' && typeof frame.text === 'string') event.sender.send('workbench:delta', requestId, frame.text);
              if (frame.type === 'done' && typeof frame.text === 'string' && frame.text) return {text:frame.text};
              if (frame.type === 'error') return {error:frame.message || '对话中断，请重试。'};
            }
          }
          return {error:'回复传输中断，请重试。'};
        }
        const result = await response.json();
        if (turn !== session) return null;
        if (!response.ok || !result.ok || !result.text) return {error:result.message || '对话失败，请检查 AI 对话设置。'};
        return {text:result.text};
      } finally {
        if (activeChat === request) activeChat = null;
      }
    });
  }
  return {open, drop, cancel, close, refreshList, updateTree, voiceChanged,
    contentsFor: pet => pet === petId && ready && window && !window.isDestroyed() ? window.webContents : null,
    abortChat: () => activeChat?.abort()};
}

module.exports = { listen };
