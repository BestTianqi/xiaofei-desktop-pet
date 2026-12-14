const voiceFields = ['preset', 'mode', 'root', 'url', 'gpt', 'sovits', 'reference', 'prompt'];
const voice = key => get('voice-' + key);
window.voicePicker?.onVolume(level => { voice('player').volume = level / 100; });
let savedVoice, installing = false, savingVoice = false, previewingVoice = false;
function refreshVoiceActions() {
  voice('preview').disabled = !savedVoice || installing || previewingVoice;
  voice('save').disabled = !savedVoice || installing || savingVoice;
}
function voiceOptions() {
  return { enabled: voice('enabled').checked,
    ...Object.fromEntries(voiceFields.map(key => [key, voice(key).value.trim()])) };
}
async function readVoiceSettings() {
  const settings = await (await voiceRequest('voice')).json();
  const current = voiceOptions();
  for (const key of [...voiceFields, 'enabled']) {
    if (savedVoice && current[key] !== savedVoice[key]) continue;
    if (key === 'enabled') voice(key).checked = settings.enabled;
    else voice(key).value = settings[key] ?? (key === 'preset' ? 'bundled' : '');
  }
  savedVoice = settings;
  showVoiceMode();
  refreshVoiceActions();
}
function showVoiceMode() {
  const managed = voice('mode').value === 'managed';
  const preset = voice('preset').value;
  voice('managed').hidden = !managed;
  voice('external').hidden = managed;
  voice('custom').hidden = preset !== 'custom';
  voice('weights').hidden = !managed;
  voice('preset-note').textContent = {
    bundled: managed ? '使用随桌宠附带的小菲权重和参考原声。' : '试听或朗读时，会将所连 API 切换到内置小菲权重，并使用小菲参考原声。',
    custom: managed ? '可以指定一对权重文件，或留空使用整合包的模型。' : '使用 API 当前加载的权重，可在下方指定参考录音与原文。',
    service: '沿用语音服务的模型，搭配桌宠的通用参考录音。'
  }[preset];
}
async function voiceRequest(route, body) {
  const res = await fetch('/standalone-ai/' + route, {
    method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
    headers: { 'X-DSH-Pet-Token': token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw Error((await res.json()).error || '语音请求失败。');
  return res;
}
voice('mode').onchange = showVoiceMode;
voice('preset').onchange = showVoiceMode;
if (navigator.platform.startsWith('Mac')) voice('mode').querySelector('[value="managed"]').disabled = true;
if (voiceOnly) {
  document.title = 'GPT-SoVITS 语音设置';
  document.querySelector('header h1').textContent = document.title;
  document.querySelector('header .intro').hidden = true;
  document.querySelector('header .fish').hidden = true;
  get('settings').hidden = true;
  voice('preset').focus();
}
for (const button of document.querySelectorAll('[data-pick]')) {
  if (!window.voicePicker) continue;
  button.hidden = false;
  button.onclick = async () => {
    const key = button.dataset.pick;
    try {
      const selected = await window.voicePicker.choose(key);
      if (selected) voice(key).value = selected;
    } catch { voice('status').textContent = '无法打开文件选择器，可以直接填写完整路径。'; }
  };
}
voice('form').onsubmit = async event => {
  event.preventDefault();
  if (installing || savingVoice) return;
  savingVoice = true;
  refreshVoiceActions();
  try {
    savedVoice = await (await voiceRequest('voice', voiceOptions())).json();
    voice('status').textContent = '语音设置已保存。';
  } catch (e) { voice('status').textContent = e.message; }
  finally { savingVoice = false; refreshVoiceActions(); }
};
async function playVoiceSample(response) {
  const data = await response.blob();
  const player = voice('player');
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(data);
  if (window.voicePicker) player.volume = window.voicePicker.volume() / 100;
  player.hidden = false;
  await player.play().catch(() => {});
}
voice('preview').onclick = async () => {
  previewingVoice = true;
  refreshVoiceActions();
  voice('status').textContent = '正在合成，首次载入模型可能需要一两分钟。';
  voice('player').pause();
  try {
    await playVoiceSample(await voiceRequest('voice-preview', voiceOptions()));
    voice('status').textContent = '试听已生成。';
  } catch (e) { voice('status').textContent = e.message; }
  finally { previewingVoice = false; refreshVoiceActions(); }
};
const activePhases = ['downloading', 'verifying', 'extracting', 'starting'];
const installLabels = {downloading:'正在下载整合包', verifying:'正在校验整合包', extracting:'正在解压整合包',
  starting:'正在启动并合成试听', ready:'小菲语音已就绪。', error:'安装失败，请重试。'};
function showInstallState(state) {
  voice('installer').hidden = !state.supported;
  installing = state.supported && activePhases.includes(state.phase);
  refreshVoiceActions();
  voice('install').disabled = installing;
  voice('install').textContent = installing ? '正在安装并启动…' : state.phase === 'error' ? '重试安装并启动' : '一键安装并启动';
  const status = state.message || installLabels[state.phase] || '';
  if (voice('install-status').textContent !== status) voice('install-status').textContent = status;
  voice('download').hidden = state.phase !== 'downloading';
  if (state.phase === 'downloading') {
    const received = Math.max(0, Number(state.received) || 0), total = Number(state.total);
    const size = bytes => (bytes / 1e9).toFixed(2) + ' GB';
    if (total > 0) {
      voice('progress').max = total;
      voice('progress').value = received;
    } else voice('progress').removeAttribute('value');
    voice('bytes').textContent = size(received) + (total > 0 ? ' / ' + size(total) : '');
  }
}
async function checkInstall(start = false) {
  const wasActive = installing;
  try {
    if (start) {
      installing = true;
      refreshVoiceActions();
      voice('install').disabled = true;
      voice('install-status').textContent = '正在检查已有整合包…';
    }
    const body = start ? {root: voice('root').value.trim()} : undefined;
    const state = await (await voiceRequest('voice-install', body)).json();
    showInstallState(state);
    if (!state.supported) return;
    if (installing) { setTimeout(checkInstall, 1000); return; }
    if (state.phase === 'ready' && (wasActive || start)) {
      await readVoiceSettings();
      await playVoiceSample(await voiceRequest('voice-install-preview'));
    }
  } catch (e) {
    voice('install-status').textContent = e.message;
    if (installing && !start) { setTimeout(checkInstall, 2000); return; }
    installing = false;
    refreshVoiceActions();
    voice('install').disabled = false;
  }
}
voice('install').onclick = () => checkInstall(true);
window.addEventListener('focus', () => {
  if (token && savedVoice && !savingVoice && !installing) {
    readVoiceSettings().catch(e => { voice('status').textContent = e.message; });
  }
});
if (token) readVoiceSettings().then(() => {
  voice('status').textContent = '';
}).catch(e => { voice('status').textContent = e.message; }).finally(() => {
  if (navigator.platform.startsWith('Win')) voice('installer').hidden = false;
  checkInstall();
});
else voice('status').textContent = '请从小菲工作台重新打开语音设置。';
if (voiceOnly) return;
get('deepseek-preset').onclick = () => {
  get('protocol').value = 'openai-compatible';
  get('baseUrl').value = 'https://api.deepseek.com';
  get('model').value = 'deepseek-v4-flash';
  get('enabled').checked = true;
  get('clearApiKey').checked = false;
  get('apiKey').disabled = false;
  get('apiKey').focus();
};
