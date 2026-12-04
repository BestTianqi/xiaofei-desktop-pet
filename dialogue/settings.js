const voiceFields = ['preset', 'mode', 'root', 'url', 'gpt', 'sovits', 'reference', 'prompt'];
const voice = key => get('voice-' + key);
function voiceOptions() {
  return { enabled: voice('enabled').checked,
    ...Object.fromEntries(voiceFields.map(key => [key, voice(key).value.trim()])) };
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
  voice('save').disabled = true;
  try {
    await voiceRequest('voice', voiceOptions());
    voice('status').textContent = '语音设置已保存。';
  } catch (e) { voice('status').textContent = e.message; }
  finally { voice('save').disabled = false; }
};
voice('preview').onclick = async () => {
  voice('preview').disabled = true;
  voice('status').textContent = '正在合成，首次载入模型可能需要一两分钟。';
  const player = voice('player');
  player.pause();
  try {
    const data = await (await voiceRequest('voice-preview', voiceOptions())).blob();
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(data);
    player.hidden = false;
    voice('status').textContent = '试听已生成。';
    await player.play().catch(() => {});
  } catch (e) { voice('status').textContent = e.message; }
  finally { voice('preview').disabled = false; }
};
if (token) voiceRequest('voice').then(r => r.json()).then(settings => {
  voiceFields.forEach(key => { voice(key).value = settings[key] ?? (key === 'preset' ? 'bundled' : ''); });
  voice('enabled').checked = settings.enabled;
  showVoiceMode();
  voice('status').textContent = '';
  voice('preview').disabled = voice('save').disabled = false;
}).catch(e => { voice('status').textContent = e.message; });
else voice('status').textContent = '请从小菲工作台重新打开语音设置。';
if (voiceOnly) return;
get('deepseek-preset').onclick = () => {
  get('protocol').value = 'openai-compatible';
  get('baseUrl').value = 'https://api.deepseek.com';
  get('model').value = 'deepseek-flash';
  get('enabled').checked = true;
  get('clearApiKey').checked = false;
  get('apiKey').disabled = false;
  get('apiKey').focus();
};
