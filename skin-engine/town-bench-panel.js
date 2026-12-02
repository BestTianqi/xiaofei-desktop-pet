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
  stop();
  if (sound.checked) cancelReply();
  caption.textContent = button.dataset.text;
  window.workbench.clipExpression(viewId, button.dataset.clip);
  if (!sound.checked) return;
  const audio = new Audio('./voice/' + button.dataset.clip + '.ogg');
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
let selectedFace;

function dialogue(phase, text, duration) {
  window.workbench.dialogue(viewId, phase, text, duration);
}

function stopSpeech() {
  if (speech) { speech.onplaying = speech.onended = speech.onerror = null; speech.pause(); speech = null; }
  if (speechUrl) { URL.revokeObjectURL(speechUrl); speechUrl = null; }
  finishSpeech?.(); finishSpeech = null;
}
function cancelReply() {
  answer++; stopSpeech(); dialogue('idle');
  pending = false; $('#send').disabled = false; status.textContent = '';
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
        window.workbench.select([...levels, index]);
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
  const filter = $('#face-search').value.trim().toLowerCase();
  const list = $('#face-list');
  const buttons = [];
  for (const [index, item] of faces.entries()) {
    if (index === 0 || !(item.label + ' ' + item.expression).toLowerCase().includes(filter)) continue;
    const button = document.createElement('button'), thumb = document.createElement('span');
    button.className = 'face-choice';
    button.title = item.label + ' · ' + item.expression;
    button.setAttribute('aria-pressed', String(selectedFace === item.skin + '/' + item.expression));
    thumb.className = 'face-thumb';
    thumb.style.backgroundImage = 'url("./fei-motion/' + item.skin + '/face-thumbs.webp")';
    const tile = index - 1;
    thumb.style.backgroundPosition = -40 * (tile % 8) + 'px ' + -40 * Math.floor(tile / 8) + 'px';
    button.append(thumb, item.label);
    button.onclick = () => {
      selectedFace = item.skin + '/' + item.expression;
      for (const sibling of list.children) sibling.setAttribute('aria-pressed', String(button === sibling));
      window.workbench.select([group, index], item);
    };
    buttons.push(button);
  }
  list.replaceChildren(...buttons);
  $('#face-count').textContent = filter ? buttons.length + ' 个匹配' : Math.max(0, faces.length - 1) + ' 种';
  $('#face-status').hidden = !!buttons.length;
  $('#face-status').textContent = filter ? '没有匹配的表情' : '正在读取服装表情…';
  $('#face-random').disabled = !faces.length;
  $('#face-random').onclick = () => {
    selectedFace = null;
    for (const button of list.children) button.setAttribute('aria-pressed','false');
    window.workbench.select([group, 0], faces[0]);
  };
}
$('#face-search').oninput = renderFaces;
window.workbench.onItems(items => { tree = items; renderMenu(); renderFaces(); });
function tab(name) {
  if (name !== 'clips') stop();
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === name;
    button.setAttribute('aria-pressed',String(selected));
    document.getElementById(button.dataset.tab).hidden = !selected;
  }
  if (name === 'chat') input.focus();
  else if (name === 'clips') loadClips();
  else if (name === 'menu') $('#items button')?.focus({preventScroll:true});
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
document.addEventListener('contextmenu', event => {
  if (event.target === input) return;
  event.preventDefault();
  if (document.body.classList.contains('panel')) tab('menu');
});
function message(author, text, mine) {
  const p = document.createElement('p');
  if (mine) {
    const label = document.createElement('strong');
    label.textContent = author;
    p.className = 'mine';
    p.append(label, text);
    messages.append(p);
  } else {
    const row = document.createElement('div'), avatar = document.createElement('img');
    const outfit = tree.find(item => item.children?.[0]?.action === 'native-face')?.children[0].skin || 'detective';
    avatar.src = './fei-art/' + outfit + '.png';
    avatar.alt = author;
    row.className = 'pet-reply';
    p.textContent = text;
    row.append(avatar, p);
    messages.append(row);
  }
  messages.scrollTop = messages.scrollHeight;
  return p;
}
const sentenceBreaks = new Intl.Segmenter('zh-CN', {granularity: 'sentence'});
function replySentences(text) {
  const parts = [];
  let prefix = '';
  for (const {segment} of sentenceBreaks.segment(text)) {
    if (/[\p{L}\p{N}]/u.test(segment)) {
      parts.push(prefix + segment);
      prefix = '';
    } else if (parts.length) {
      parts[parts.length - 1] += segment;
    } else {
      prefix += segment;
    }
  }
  return parts;
}
function synthesizeSentence(sentence, turn) {
  const request = synthesisQueue.then(() => {
    if (turn === answer) return window.workbench.speak(sentence.trim());
  });
  synthesisQueue = request.catch(() => {});
  return request;
}
function playSentence(bytes, onStart) {
  speechUrl = URL.createObjectURL(new Blob([bytes], {type:'audio/wav'}));
  const audio = speech = new Audio(speechUrl);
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
async function readReply(text, turn) {
  const sentences = replySentences(text);
  let row, shown = 0;
  function append(part) {
    if (!row) row = message('小菲', '', false);
    row.append(part);
    shown += part.length;
    messages.scrollTop = messages.scrollHeight;
  }
  function showText() {
    append(text.slice(shown));
    dialogue('text', text);
  }
  try {
    let next = sentences.length && synthesizeSentence(sentences[0], turn);
    for (let i = 0; i < sentences.length; i++) {
      const bytes = await next;
      if (turn !== answer) return;
      if (!bytes) break;
      const sentence = sentences[i];
      if (i + 1 < sentences.length) next = synthesizeSentence(sentences[i + 1], turn);
      await playSentence(bytes, duration => {
        if (turn !== answer) return;
        append(sentence);
        dialogue('speaking', sentence.trim(), duration);
        status.textContent = '小菲正在朗读…';
        pending = false; $('#send').disabled = false;
      });
      if (turn !== answer) return;
    }
    if (shown < text.length) showText();
    else dialogue('idle');
    status.textContent = '';
  } catch {
    if (turn !== answer) return;
    showText();
    status.textContent = '朗读失败，已显示文字回复。'; $('#settings').hidden = false;
  }
}
form.onsubmit = async event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || pending) return;
  const current = session, turn = ++answer;
  stop(); stopSpeech(); pending = true; $('#send').disabled = true;
  message('你', text, true); input.value = ''; input.focus();
  status.textContent = '小菲思考中…'; dialogue('thinking');
  try {
    const reply = await window.workbench.chat(text);
    if (current !== session || turn !== answer || !reply) return;
    if (reply.error) throw Error(reply.error);
    await readReply(reply.text, turn);
  } catch (error) {
    if (current !== session || turn !== answer) return;
    dialogue('idle');
    status.textContent = error.message; $('#settings').hidden = false;
    if (!input.value) input.value = text;
  } finally {
    if (current === session && turn === answer) { pending = false; $('#send').disabled = false; }
  }
};
input.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault(); form.requestSubmit();
  }
};
$('#settings').onclick = window.workbench.settings;
$('#close').onclick = window.workbench.close;
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
  if (!$('#menu').hidden && levels.length) back();
});
window.workbench.onView((view, initialTab, id, petId) => {
  document.body.className = view;
  if (view !== 'panel' && view !== 'hidden') return;
  if (view === 'panel' && id === viewId) { tab(initialTab); return; }
  viewId = id;
  const current = ++session; answer++; pending = false;
  stop(); stopSpeech(); caption.textContent = ''; levels = []; tree = [];
  status.textContent = ''; $('#choice').textContent = '';
  $('#send').disabled = false; renderMenu();
  if (view !== 'panel') return;
  if (conversationPet !== petId) { messages.replaceChildren(); input.value = ''; conversationPet = petId; }
  tab(initialTab || 'chat');
  window.workbench.aiReady().then(ready => {
    if (current === session && !ready && !pending && !messages.childElementCount) {
      status.textContent = '在 AI 对话设置中启用 DeepSeek 并填写密钥，即可聊天。'; $('#settings').hidden = false;
    }
  }).catch(() => { if (current === session) $('#settings').hidden = false; });
});
