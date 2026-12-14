'use strict';

const sound = document.querySelector('#sound');
const caption = document.querySelector('output');
let playing;

try { sound.checked = localStorage.getItem('workbench-voice') !== 'off'; } catch {}
function stop() {
  if (!playing) return;
  playing.audio.pause();
  playing.button.setAttribute('aria-pressed', 'false');
  playing = null;
}
function playLine(button) {
  if (playing?.button === button) return stop();
  stop();
  if (sound.checked) cancelReply();
  caption.textContent = button.dataset.text;
  window.workbench.clipExpression(viewId, button.dataset.clip);
  if (!sound.checked) return;
  const audio = new Audio('./voice/' + button.dataset.clip + '.ogg');
  audio.volume = gain;
  playing = { audio, button };
  button.setAttribute('aria-pressed', 'true');
  audio.onended = () => { if (playing?.audio === audio) stop(); };
  audio.play().catch(() => {
    if (playing?.audio !== audio) return;
    stop();
    caption.textContent = '原声播放失败 · ' + button.dataset.text;
  });
}
let scenes;
function renderClips() {
  if (!scenes) return;
  const filter = document.querySelector('#clip-search').value.trim().toLowerCase();
  const list = document.querySelector('#clip-list'), rows = [];
  let count = 0;
  for (const group of scenes) {
    const matches = group.lines.filter(line =>
      [group.label, group.title, group.bvid, line.scene, line.text].join(' ').toLowerCase().includes(filter));
    if (!matches.length) continue;
    const heading = document.createElement('h3');
    heading.textContent = group.label;
    heading.title = [group.title || group.source || group.label, group.bvid].filter(Boolean).join(' · ');
    rows.push(heading);
    for (const line of matches) {
      const button = document.createElement('button');
      button.dataset.clip = line.id;
      button.dataset.text = line.text;
      button.textContent = line.scene ? line.scene + ' · ' + line.text : line.text;
      if (line.seconds) {
        const stamp = document.createElement('time'), start = Math.floor(line.seconds[0]);
        stamp.textContent = Math.floor(start / 60) + ':' + String(start % 60).padStart(2, '0');
        button.append(stamp);
      }
      const active = playing?.button.dataset.clip === line.id;
      if (active) playing.button = button;
      button.setAttribute('aria-pressed', String(active));
      button.onclick = () => playLine(button);
      rows.push(button);
    }
    count += matches.length;
  }
  list.replaceChildren(...rows);
  if (playing && !list.contains(playing.button)) stop();
  if (!count) list.textContent = '没有匹配的名场面';
  document.querySelector('#clip-count').textContent = count + ' 条';
}
function loadClips() {
  if (scenes) return;
  window.workbench.scenes().then(groups => {
    scenes = groups; renderClips();
  }).catch(() => { document.querySelector('#clip-list').textContent = '名场面目录读取失败'; });
}
document.querySelector('#clip-search').oninput = renderClips;
sound.onchange = () => {
  if (!sound.checked) stop();
  try { localStorage.setItem('workbench-voice', sound.checked ? 'on' : 'off'); } catch {}
};
const $ = selector => document.querySelector(selector);
const input = $('textarea'), form = $('form'), status = $('#chat-status'), messages = $('#messages');
let tree = [], levels = [], session = 0, answer = 0, pending = false;
let speech, speechUrl, finishSpeech, synthesisQueue = Promise.resolve();
let activeTurn, voiceEnabled = false, voiceRevision = 0, savingVoice = false;
const quickVoice = $('#read-aloud'), voiceFeedback = $('#voice-feedback');
const volume = $('#volume'), mute = $('#mute');
let gain;
function displayVolume(level) {
  gain = level / 100;
  if (playing) playing.audio.volume = gain;
  if (speech) speech.volume = gain;
  volume.value = level;
  volume.style.setProperty('--fill', level + '%');
  volume.setAttribute('aria-valuetext', level + '%');
  $('#volume-value').textContent = level + '%';
  mute.setAttribute('aria-pressed', String(!level));
  mute.title = level ? '静音' : '恢复音量';
  mute.setAttribute('aria-label', mute.title);
}
window.workbench.onVolume(displayVolume);
displayVolume(window.workbench.volume());
volume.oninput = () => {
  displayVolume(volume.valueAsNumber);
  window.workbench.setVolume(volume.valueAsNumber);
};
mute.onclick = () => window.workbench.setVolume('toggle');

const draftImages = [];
const fileInput = $('#image-files'), tray = $('#attachments'), chatPage = $('#chat');
let draftDatabase, loadingImages, savingImages = Promise.resolve();
function openDraftDatabase() {
  if (!draftDatabase) draftDatabase = new Promise((resolve, reject) => {
    const request = indexedDB.open('xiaofei-chat-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return draftDatabase;
}
function saveDraftImages() {
  const key = draftKey, files = draftImages.map(item => item.file);
  savingImages = savingImages.then(async () => {
    const db = await openDraftDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('images', 'readwrite'), store = tx.objectStore('images');
      if (files.length) store.put(files, key);
      else store.delete(key);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  }).catch(() => { status.textContent = '图片草稿保存失败。'; });
}
async function restoreDraftImages(key) {
  const db = await openDraftDatabase();
  const files = await new Promise((resolve, reject) => {
    const request = db.transaction('images').objectStore('images').get(key);
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
  if (draftKey !== key) return;
  for (const file of files) draftImages.push({file, url:URL.createObjectURL(file)});
  renderDraftImages();
}
function renderDraftImages() {
  tray.replaceChildren(...draftImages.map((item, index) => {
    const button = document.createElement('button'), img = document.createElement('img'), cross = document.createElement('span');
    button.type = 'button';
    button.className = 'attachment';
    button.title = '移除 ' + (item.file.name || '图片 ' + (index + 1));
    button.setAttribute('aria-label', button.title);
    button.disabled = pending;
    img.alt = '';
    img.src = item.url;
    cross.textContent = '×';
    button.append(img, cross);
    button.onclick = () => {
      draftImages.splice(index, 1);
      URL.revokeObjectURL(item.url);
      renderDraftImages();
      saveDraftImages();
      input.focus();
    };
    return button;
  }));
}
function clearDraftImages() {
  for (const item of draftImages.splice(0)) URL.revokeObjectURL(item.url);
  renderDraftImages();
}
function addImages(files) {
  if (loadingImages) {
    const key = draftKey;
    loadingImages.then(() => { if (key === draftKey) addImages(files); });
    return;
  }
  if (pending || !files.length) return;
  if (files.some(file => !file.size || !['image/png','image/jpeg','image/gif','image/webp'].includes(file.type))) {
    status.textContent = '请选择非空的 PNG、JPEG、GIF 或 WebP 图片。';
    return;
  }
  if (draftImages.length + files.length > 4) { status.textContent = '每条消息最多 4 张图片。'; return; }
  const bytes = draftImages.reduce((sum, item) => sum + item.file.size, 0);
  if (files.reduce((sum, file) => sum + file.size, bytes) > 8 * 1024 * 1024) {
    status.textContent = '图片合计最多 8 MiB。'; return;
  }
  for (const file of files) draftImages.push({file, url: URL.createObjectURL(file)});
  saveDraftImages();
  renderDraftImages();
  status.textContent = '';
  input.focus();
}
$('#attach').onclick = () => fileInput.click();
fileInput.onchange = () => { addImages(Array.from(fileInput.files)); fileInput.value = ''; };
document.addEventListener('paste', event => {
  if (!document.body.classList.contains('panel') || chatPage.hidden || !event.clipboardData.files.length) return;
  event.preventDefault();
  addImages(Array.from(event.clipboardData.files));
});
document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  const accepts = !pending && !chatPage.hidden && chatPage.contains(event.target);
  event.dataTransfer.dropEffect = accepts ? 'copy' : 'none';
  chatPage.classList.toggle('drag-files', accepts);
});
chatPage.addEventListener('dragleave', event => {
  if (!chatPage.contains(event.relatedTarget)) chatPage.classList.remove('drag-files');
});
document.addEventListener('drop', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  chatPage.classList.remove('drag-files');
  if (!chatPage.hidden && chatPage.contains(event.target)) addImages(Array.from(event.dataTransfer.files));
});
function readImage({file}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('读取图片失败，请重新选择。'));
    reader.readAsDataURL(file);
  });
}
function setChatBusy(busy) {
  pending = busy;
  input.readOnly = $('#send').disabled = $('#attach').disabled = busy;
  for (const button of tray.children) button.disabled = busy;
}
let viewId;
for (const edge of ['n','s','e','w','nw','ne','sw','se']) {
  const grip = document.createElement('div');
  grip.className = 'resize-edge' + (edge.length === 2 ? ' corner' : '');
  grip.dataset.edge = edge;
  grip.title = '拖动调整工作台大小';
  grip.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    window.workbench.resize('start', edge);
  };
  grip.onpointermove = event => {
    if (grip.hasPointerCapture(event.pointerId)) window.workbench.resize('move');
  };
  grip.onlostpointercapture = () => window.workbench.resize('end');
  document.body.append(grip);
}
let conversationPet;
let conversationId = '', draftKey, historyLoad;

const windowsMenu = $('#chat-windows');
const chatManager = $('#chat-manager'), manageList = $('#manage-list'), chatName = $('#chat-name'), manageStatus = $('#manage-status');
function loadChatName() {
  chatName.value = manageList.selectedOptions[0]?.textContent || '';
  manageStatus.textContent = '';
}
window.workbench.onWindows((id, entries) => {
  const selected = chatManager.open ? manageList.value : id;
  const previousName = manageList.selectedOptions[0]?.textContent;
  windowsMenu.replaceChildren(...entries.map(entry => new Option(entry.label, entry.id)));
  windowsMenu.value = id;
  manageList.replaceChildren(...entries.map(entry => new Option(entry.label, entry.id)));
  manageList.value = entries.some(entry => entry.id === selected) ? selected : id;
  if (!chatManager.open || selected !== manageList.value || chatName.value === previousName) loadChatName();
  const label = windowsMenu.selectedOptions[0]?.textContent || '主聊天';
  const isDefault = !id && label === '主聊天';
  $('h1').textContent = isDefault ? '小菲工作台' : label;
  document.title = isDefault ? '小菲工作台' : '小菲 · ' + label;
});
$('#manage-chats').onclick = () => {
  manageList.value = conversationId;
  loadChatName(); chatManager.showModal();
};
$('#manage-close').onclick = () => chatManager.close();
manageList.onchange = loadChatName;
async function manageChat(action) {
  const controls = chatManager.querySelectorAll('button, select, input');
  if (manageList.disabled) return;
  const label = chatName.value.trim();
  if (action === 'rename' && !label) { manageStatus.textContent = '请输入聊天名称。'; chatName.focus(); return; }
  for (const control of controls) control.disabled = true;
  try {
    const result = await window.workbench.manageChat(action, manageList.value, label);
    if (result.error) manageStatus.textContent = result.error;
    else if (result.ok) chatManager.close();
  } catch { manageStatus.textContent = '操作失败，请重试。'; }
  finally { for (const control of controls) control.disabled = false; }
}
$('#rename-chat').onclick = () => manageChat('rename');
$('#delete-chat').onclick = () => manageChat('delete');
chatName.onkeydown = event => {
  if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); manageChat('rename'); }
};
chatManager.addEventListener('cancel', event => { if (manageList.disabled) event.preventDefault(); });
function openChat(id) {
  window.workbench.openChat(id).catch(() => { status.textContent = '打开聊天窗口失败，请重试。'; });
}
$('#new-chat').onclick = () => openChat(null);
windowsMenu.onchange = () => {
  const selected = windowsMenu.value;
  windowsMenu.value = conversationId;
  openChat(selected);
};
function saveDraft() {
  if (!draftKey) return;
  try {
    if (input.value) localStorage.setItem(draftKey, input.value);
    else localStorage.removeItem(draftKey);
  } catch {}
}
input.addEventListener('input', saveDraft);
window.addEventListener('pagehide', saveDraft);
window.workbench.onEraseDraft(async (pet, id) => {
  const key = 'workbench-draft:' + pet + ':' + id;
  if (draftKey === key) {
    answer++;
    activeTurn = null;
    stopSpeech(); dialogue('idle');
    await Promise.all([historyLoad, savingImages]);
    clearDraftImages();
    input.value = ''; messages.replaceChildren(); status.textContent = '';
    setChatBusy(false);
  }
  localStorage.removeItem(key);
  const db = await openDraftDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite');
    tx.objectStore('images').delete(key);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
});

function dialogue(phase, text, duration) {
  window.workbench.dialogue(viewId, phase, text, duration);
}

function stopSpeech() {
  if (speech) { speech.onplaying = speech.onended = speech.onerror = null; speech.pause(); speech = null; }
  if (speechUrl) { URL.revokeObjectURL(speechUrl); speechUrl = null; }
  finishSpeech?.(); finishSpeech = null;
}
function discardPendingRows() {
  if (!pending || !activeTurn) return;
  activeTurn.mine?.remove();
  activeTurn.row?.parentElement.remove();
}
function cancelReply() {
  discardPendingRows();
  answer++;
  if (activeTurn?.final) showFullReply(activeTurn);
  stopSpeech(); dialogue('idle');
  setChatBusy(false); status.textContent = '';
}
function renderMenu() {
  const list = $('#items'), scroll = list.scrollTop;
  const focus = list.contains(document.activeElement) ? document.activeElement.dataset.index : null;
  let items = tree, title = '桌宠菜单';
  levels = levels.filter(index => {
    if (!items[index]?.children) return false;
    title = items[index].label;
    items = items[index].children;
    return true;
  });
  $('#back').hidden = !levels.length;
  $('#menu-title').textContent = title;
  list.replaceChildren(...items.map((item, index) => {
    const button = document.createElement('button');
    button.textContent = item.label;
    button.dataset.index = index;
    if (item.children) button.className = 'branch';
    if (item.label?.startsWith('✓')) button.setAttribute('aria-pressed','true');
    button.onclick = () => {
      if (item.children?.[0]?.action === 'native-face') {
        tab('faces');
      } else if (item.children) {
        levels.push(index); $('#choice').textContent = ''; renderMenu(); list.scrollTop = 0;
        list.firstElementChild?.focus({preventScroll:true});
      } else {
        if (['fei-motion','scene-whisper','local-whisper'].includes(item.action)) {
          cancelReply(); stop();
        }
        $('#choice').textContent = item.label.replace(/^✓\s*/, '');
        window.workbench.select([...levels, index], item);
      }
    };
    return button;
  }));
  if (focus != null) list.children[Number(focus)]?.focus({preventScroll:true});
  list.scrollTop = scroll;
}
function back() {
  const prior = levels.pop(); $('#choice').textContent = ''; renderMenu();
  $('#items').children[prior]?.focus();
}
$('#back').onclick = back;
function renderFaces() {
  const group = tree.findIndex(item => item.children?.[0]?.action === 'native-face');
  const faces = tree[group]?.children || [];
  const holdIndex = faces.findIndex(item => item.action === 'hold-face');
  const hold = faces[holdIndex];
  const checkbox = $('#face-hold');
  checkbox.disabled = !hold;
  checkbox.checked = !!hold?.holding;
  checkbox.onchange = () => {
    window.workbench.select([group, holdIndex], hold);
  };
  const filter = $('#face-search').value.trim().toLowerCase();
  const list = $('#face-list');
  const buttons = [];
  for (const [index, item] of faces.entries()) {
    if (item.action !== 'native-face' || !item.expression || !(item.label + ' ' + item.expression).toLowerCase().includes(filter)) continue;
    const button = document.createElement('button'), thumb = document.createElement('span');
    button.className = 'face-choice';
    button.title = item.label + ' · ' + item.expression;
    button.setAttribute('aria-pressed', String(!!item.selected));
    thumb.className = 'face-thumb';
    thumb.style.backgroundImage = 'url("./fei-motion/' + item.skin + '/face-thumbs.webp")';
    const tile = index - 1;
    thumb.style.backgroundPosition = -40 * (tile % 8) + 'px ' + -40 * Math.floor(tile / 8) + 'px';
    button.append(thumb, item.label);
    button.onclick = () => {
      for (const sibling of list.children) sibling.setAttribute('aria-pressed', String(button === sibling));
      window.workbench.select([group, index], item);
    };
    buttons.push(button);
  }
  list.replaceChildren(...buttons);
  $('#face-count').textContent = filter ? buttons.length + ' 个匹配' : buttons.length + ' 种';
  $('#face-status').hidden = !!buttons.length;
  $('#face-status').textContent = filter ? '没有匹配的表情' : '正在读取服装表情…';
  $('#face-random').disabled = !faces.length;
  $('#face-random').onclick = () => {
    for (const button of list.children) button.setAttribute('aria-pressed','false');
    window.workbench.select([group, 0], faces[0]);
  };
}
$('#face-search').oninput = renderFaces;
let outfit = 'detective';
window.workbench.onItems(items => {
  tree = items;
  const skin = tree.find(item => item.children?.[0]?.action === 'native-face')?.children[0].skin;
  if (['detective', '1883', 'idol', 'bunny'].includes(skin)) {
    outfit = skin;
    document.body.style.setProperty('--outfit', 'url("./fei-art/' + outfit + '.png")');
  }
  renderMenu();
  renderFaces();
});
function tab(name) {
  if (name !== 'clips') stop();
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === name;
    button.setAttribute('aria-pressed',String(selected));
    document.getElementById(button.dataset.tab).hidden = !selected;
  }
  if (name === 'chat') { input.focus(); refreshVoice(); }
  else if (name === 'clips') loadClips();
  else if (name === 'menu') $('#items button')?.focus({preventScroll:true});
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
document.addEventListener('contextmenu', event => {
  if (event.target === input || messages.contains(event.target)) return;
  event.preventDefault();
  if (document.body.classList.contains('panel')) tab('menu');
});
function message(text, mine, images = []) {
  const p = document.createElement('p');
  p.textContent = text;
  if (mine) {
    p.className = 'mine';
    if (images.length) {
      const group = document.createElement('span');
      group.className = 'message-images';
      for (const [index, src] of images.entries()) {
        const img = document.createElement('img');
        img.alt = '图片 ' + (index + 1);
        img.src = src;
        group.append(img);
      }
      p.append(group);
    }
    messages.append(p);
  } else {
    const row = document.createElement('div'), avatar = document.createElement('img');
    avatar.src = './fei-art/' + outfit + '.png';
    avatar.alt = '小菲';
    row.className = 'pet-reply';
    row.append(avatar, p);
    messages.append(row);
  }
  messages.scrollTop = messages.scrollHeight;
  return p;
}
function showPrompt(turn) {
  if (!turn.mine) turn.mine = message(turn.prompt, true, turn.images);
}
function showDelta(turn, text) {
  if (!text) return;
  showPrompt(turn);
  if (!turn.row) turn.row = message('', false);
  const following = messages.scrollHeight - messages.clientHeight - messages.scrollTop < 6;
  turn.row.append(text);
  if (following) messages.scrollTop = messages.scrollHeight;
  status.textContent = '';
}
function showFullReply(turn) {
  const text = turn.final ?? turn.buffer;
  if (!text) return;
  showPrompt(turn);
  if (!turn.row) turn.row = message(text, false);
  else if (turn.row.textContent !== text) turn.row.textContent = text;
}
window.workbench.onDelta((id, text) => {
  const turn = activeTurn;
  if (id !== answer || turn?.id !== id || !pending) return;
  turn.buffer += text;
  if (turn.speaks) scheduleSpeech(turn);
  else showDelta(turn, text);
});
function applyVoice(enabled) {
  quickVoice.checked = voiceEnabled = enabled;
  const turn = activeTurn;
  if (enabled || !turn?.speaks || turn.id !== answer) return;
  turn.speaks = false;
  stopSpeech();
  showFullReply(turn);
  if (turn.final) dialogue('text', turn.final);
  status.textContent = '';
}
window.workbench.onVoiceChanged(applyVoice);
async function refreshVoice() {
  if (savingVoice || !document.body.classList.contains('panel') || chatPage.hidden) return;
  const revision = ++voiceRevision;
  try {
    const result = await window.workbench.voiceEnabled();
    if (revision !== voiceRevision) return;
    if (result.error) throw Error(result.error);
    applyVoice(result.enabled);
    voiceFeedback.textContent = '';
  } catch (error) {
    if (revision === voiceRevision) voiceFeedback.textContent = error.message;
  } finally {
    if (revision === voiceRevision) quickVoice.disabled = false;
  }
}
quickVoice.onchange = async () => {
  const enabled = quickVoice.checked, previous = voiceEnabled;
  voiceRevision++; savingVoice = true; quickVoice.disabled = true;
  voiceFeedback.textContent = '';
  if (!enabled) applyVoice(false);
  try {
    const result = await window.workbench.voiceEnabled(enabled);
    if (result.error) throw Error(result.error);
    applyVoice(result.enabled);
  } catch (error) {
    applyVoice(previous);
    voiceFeedback.textContent = error.message;
  } finally {
    savingVoice = false; quickVoice.disabled = false;
  }
};
window.addEventListener('focus', refreshVoice);
const sentenceBreaks = new Intl.Segmenter('zh-CN', {granularity: 'sentence'});
// An Intl segment at the end of a delta may still be an unfinished sentence.
function nextSentence(text, final) {
  let part = '';
  for (const {segment} of sentenceBreaks.segment(text.slice(0, 1002))) {
    part += segment;
    const chars = Array.from(part);
    if (chars.length > 500) return chars.slice(0, 500).join('');
    if (!/[\p{L}\p{N}\p{S}]/u.test(part)) continue;
    if (part.length < text.length || final) return part;
    if (/[。！？!?…][”’」』）)"']*\s*$/u.test(part) || /[\r\n]\s*$/u.test(part)) return part;
    // A trailing dot in a number or abbreviation needs one more token of context.
    if (/\.\s+$/.test(part) || (/\p{L}\.[”’"']*$/u.test(part) &&
        !/(?:\b[A-Z]|\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs|etc))\.$/i.test(part))) return part;
  }
  return final ? part : '';
}
function canSpeak(turn) {
  return turn === activeTurn && turn.id === answer && turn.speaks && voiceEnabled;
}
function synthesizeSentence(sentence, turn) {
  const request = synthesisQueue.then(() => {
    if (canSpeak(turn) && /[\p{L}\p{N}\p{S}]/u.test(sentence)) return window.workbench.speak(sentence.trim());
  });
  synthesisQueue = request.catch(() => {});
  return request;
}
function playSentence(bytes, onStart) {
  speechUrl = URL.createObjectURL(new Blob([bytes], {type:'audio/wav'}));
  const audio = speech = new Audio(speechUrl);
  audio.volume = gain;
  return new Promise((resolve, reject) => {
    finishSpeech = resolve;
    audio.onplaying = () => {
      audio.onplaying = null;
      onStart(audio.duration * 1000);
    };
    audio.onended = resolve;
    audio.onerror = () => reject(Error('音频播放失败'));
    audio.play().catch(reject);
  }).finally(() => { if (speech === audio) stopSpeech(); });
}
// Hold at most the playing clip and one upcoming synthesis; the rest stays as text.
function scheduleSpeech(turn) {
  if (!canSpeak(turn) || turn.next) return;
  const text = turn.final ?? turn.buffer;
  const sentence = nextSentence(text.slice(turn.queued), turn.final !== undefined);
  if (sentence) {
    turn.queued += sentence.length;
    turn.next = {sentence, audio:synthesizeSentence(sentence, turn)};
    if (!turn.reading) void playQueued(turn);
  } else if (!turn.reading && turn.final !== undefined) {
    showFullReply(turn);
    dialogue('idle');
    status.textContent = '';
  }
}
async function playQueued(turn) {
  turn.reading = true;
  try {
    while (turn.next && canSpeak(turn)) {
      const {sentence, audio} = turn.next;
      const bytes = await audio;
      if (!canSpeak(turn)) return;
      turn.next = null;
      if (!bytes && /[\p{L}\p{N}\p{S}]/u.test(sentence)) throw Error('未生成语音');
      scheduleSpeech(turn);
      if (!bytes) { showDelta(turn, sentence); continue; }
      if (!await window.workbench.acquirePlayer(turn.id)) return;
      try {
        if (!canSpeak(turn)) return;
        await playSentence(bytes, duration => {
          if (!canSpeak(turn)) return;
          showDelta(turn, sentence);
          dialogue('speaking', sentence.trim(), duration);
          status.textContent = '小菲正在朗读…';
        });
      } finally { window.workbench.releasePlayer(turn.id); }
    }
  } catch {
    if (!canSpeak(turn)) return;
    turn.speaks = false;
    turn.speechFailed = true;
    showFullReply(turn);
    if (turn.final) dialogue('text', turn.final);
    status.textContent = '朗读失败，已切换为文字回复。';
  } finally { turn.reading = false; }
  scheduleSpeech(turn);
}
form.onsubmit = async event => {
  event.preventDefault();
  const text = input.value;
  if ((!text.trim() && !draftImages.length) || pending) return;
  const current = session, turn = ++answer;
  if (activeTurn?.final) showFullReply(activeTurn);
  stop(); stopSpeech(); setChatBusy(true);
  const state = activeTurn = {id:turn, speaks:voiceEnabled, prompt:text, buffer:'', queued:0};
  status.textContent = '小菲思考中…'; dialogue('thinking');
  try {
    await historyLoad;
    if (current !== session || turn !== answer) return;
    state.images = await Promise.all(draftImages.map(readImage));
    if (current !== session || turn !== answer) return;
    const reply = await window.workbench.chat(text, state.images, turn);
    if (current !== session || turn !== answer || !reply) return;
    if (reply.error) throw Error(reply.error);
    showPrompt(state);
    input.value = ''; saveDraft();
    if (draftImages.length) { clearDraftImages(); saveDraftImages(); }
    setChatBusy(false); input.focus();
    state.final = reply.text;
    // A provider can correct its streamed prefix in the definitive response.
    if (state.speaks && !reply.text.startsWith(state.buffer.slice(0, state.queued))) {
      state.speaks = false;
      stopSpeech();
    }
    if (state.speaks) scheduleSpeech(state);
    else {
      showFullReply(state);
      dialogue('text', reply.text);
      status.textContent = state.speechFailed ? '朗读失败，已切换为文字回复。' : '';
    }
  } catch (error) {
    if (current !== session || turn !== answer) return;
    state.speaks = false;
    stopSpeech();
    discardPendingRows();
    dialogue('idle');
    status.textContent = error.message; $('#settings').hidden = false;
  } finally {
    if (current === session && turn === answer) setChatBusy(false);
  }
};
input.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault(); form.requestSubmit();
  }
};
$('#settings').onclick = () => window.workbench.settings('ai');
$('#voice-settings').onclick = () => window.workbench.settings('voice');
$('#close').onclick = async () => { saveDraft(); await savingImages; window.workbench.close(); };
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
  if (!$('#menu').hidden && levels.length) back();
});
window.workbench.onView((view, initialTab, id, petId, chatId = '') => {
  document.body.className = view;
  if (view !== 'panel' && view !== 'hidden') return;
  if (view === 'panel' && id === viewId) { tab(initialTab); return; }
  viewId = id;
  if (chatManager.open) chatManager.close();
  discardPendingRows();
  const current = ++session;
  answer++;
  if (activeTurn?.final) showFullReply(activeTurn);
  setChatBusy(false);
  stop(); stopSpeech(); caption.textContent = ''; levels = []; tree = [];
  status.textContent = ''; $('#choice').textContent = '';
  renderMenu();
  if (view !== 'panel') return;
  if (conversationPet !== petId || conversationId !== chatId) {
    saveDraft();
    conversationPet = petId;
    conversationId = chatId;
    draftKey = 'workbench-draft:' + petId + ':' + chatId;
    messages.replaceChildren(); input.value = ''; clearDraftImages();
    try { input.value = localStorage.getItem(draftKey) || ''; } catch {}
    const key = draftKey;
    loadingImages = restoreDraftImages(key).catch(() => { status.textContent = '读取图片草稿失败。'; })
      .finally(() => { if (draftKey === key) loadingImages = null; });
    historyLoad = Promise.all([loadingImages, window.workbench.history()]).then(([, rows]) => {
      if (conversationPet !== petId || conversationId !== chatId) return;
      for (const row of rows) {
        if (row.role !== 'user' && row.role !== 'assistant') continue;
        const text = row.imageCount && !row.images?.length ? [row.content, '［图片 × ' + row.imageCount + '］'].filter(Boolean).join('\n') : row.content;
        message(text, row.role === 'user', row.images);
      }
    }).catch(() => { if (current === session) status.textContent = '读取聊天记录失败。'; });
  }
  tab(initialTab || 'chat');
  window.workbench.aiReady().then(ready => {
    if (current === session && !ready && !pending && !messages.childElementCount) {
      status.textContent = '在 AI 对话设置中启用服务并填写密钥，即可聊天。'; $('#settings').hidden = false;
    }
  }).catch(() => { if (current === session) $('#settings').hidden = false; });
});
