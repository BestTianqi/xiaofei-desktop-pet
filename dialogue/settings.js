const voiceFields = ['mode', 'root', 'url', 'gpt', 'sovits', 'reference', 'prompt'];
const voice = key => get('voice-' + key);
function voiceOptions() {
  return { enabled: voice('enabled').checked,
    ...Object.fromEntries(voiceFields.map(key => [key, voice(key).value.trim()])) };
}
function showVoiceMode() {
  voice('managed').hidden = voice('mode').value !== 'managed';
  voice('external').hidden = !voice('managed').hidden;
}
async function voiceRequest(route, body) {
  const res = await fetch('/standalone-ai/' + route, {
    method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store',
    headers: { 'X-DSH-Pet-Token': token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw Error((await res.json()).error || '语音请求失败。');
  return res;
}
voice('mode').onchange = showVoiceMode;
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
  voiceFields.forEach(key => { voice(key).value = settings[key]; });
  voice('enabled').checked = settings.enabled;
  showVoiceMode();
  voice('preview').disabled = voice('save').disabled = false;
}).catch(e => { voice('status').textContent = e.message; });
get('deepseek-preset').onclick = () => {
  get('protocol').value = 'openai-compatible';
  get('baseUrl').value = 'https://api.deepseek.com';
  get('model').value = 'deepseek-flash';
  get('enabled').checked = true;
  get('clearApiKey').checked = false;
  get('apiKey').disabled = false;
  get('apiKey').focus();
};
