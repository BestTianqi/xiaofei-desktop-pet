'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const catalog = require('./skin-catalog.json');
const skinHit = require('./skin-hit.js');
const maskCache = new Map();
const poses = new WeakMap();
const choices = ['detective', '1883', 'idol', 'bunny'];
const sizeChoices = [50, 75, 100, 125, 150, 200, 250, 300, 400];
let settings;

function settingsPath() {
  return path.join(process.env.DSH_HOME, 'dsh-pet', 'desktop-skin.json');
}

function preferences() {
  if (settings) return settings;
  let stored;
  try {
    stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[desktop-skin] 读取角色选择失败', error.message);
  }
  return settings = { skin: choices.includes(stored?.skin) ? stored.skin : 'detective',
    workbenchSize: stored?.workbenchSize,
    volume: Number.isInteger(stored?.volume) && stored.volume > 0 && stored.volume <= 100 ? stored.volume : 100,
    muted: stored?.muted === true,
    holdFace: stored?.holdFace === true,
    faces: Object.fromEntries(choices.filter(key => catalog[key].expressions.includes(stored?.faces?.[key]))
      .map(key => [key, stored.faces[key]])),
    size: sizeChoices.includes(stored?.size) ? stored.size : 100,
    idleWhispers: stored?.idleWhispers !== false,
    whisperVoice: stored?.whisperVoice !== false };
}

function current() { return preferences().skin; }

function facePreference(key, change) {
  if (!choices.includes(key)) return null;
  const prefs = preferences();
  if (key === current() && change) {
    const update = {};
    if (typeof change.holding === 'boolean' && change.holding !== prefs.holdFace) update.holdFace = change.holding;
    if (catalog[key].expressions.includes(change.expression) && change.expression !== prefs.faces[key])
      update.faces = { ...prefs.faces, [key]: change.expression };
    if (Object.keys(update).length) save(update);
  }
  const { holdFace: holding, faces } = preferences();
  return { holding, expression: faces[key] || (holding ? '笑い' : null) };
}

function save(change) {
  const next = { ...preferences(), ...change };
  try {
    const target = settingsPath();
    const temp = target + '.' + process.pid + '.tmp';
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(next) + '\n');
    fs.renameSync(temp, target);
    settings = next;
    return true;
  } catch (error) {
    dialog.showErrorBox('桌宠设置', '保存选择失败。\n' + error.message);
    return false;
  }
}

function select(key) {
  if (!choices.includes(key) || key === current() || !save({ skin: key })) return;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('skin:change', key);
  }
}

function skinMenu() {
  return {
    label: '角色与服装',
    submenu: choices.map(key => ({
      label: '永雏小菲 · ' + catalog[key].label,
      type: 'radio',
      checked: key === current(),
      click: () => select(key),
    })),
  };
}

function hostRequest(route, body, timeout, signal, accept) {
  const runtime = JSON.parse(fs.readFileSync(path.join(path.dirname(settingsPath()), 'standalone-runtime.json'), 'utf8'));
  if (runtime.pid !== Number(process.env.DSH_PET_HOST_PID) || !Number.isInteger(runtime.port)) throw Error('桌宠服务已切换，请重新打开工作台。');
  return fetch('http://127.0.0.1:' + runtime.port + route, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: signal || AbortSignal.timeout(timeout),
    headers: {'Content-Type':'application/json', 'X-DSH-Pet-Token':runtime.token, ...(accept && {Accept:accept})},
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Keep the last nonzero level so both the mute button and sliding to zero are reversible.
function outputLevel() {
  const { muted, volume } = preferences();
  return muted ? 0 : volume;
}

function listen() {
  let pendingVolume;
  function flushVolume() {
    if (!pendingVolume) return;
    clearTimeout(pendingVolume);
    pendingVolume = null;
    save({});
  }
  app.on('before-quit', flushVolume);
  ipcMain.on('skin:get-volume', event => { event.returnValue = outputLevel(); });
  ipcMain.on('skin:set-volume', (event, value) => {
    const prefs = preferences();
    const toggle = value === 'toggle';
    if (toggle) value = prefs.muted ? prefs.volume : 0;
    if (!Number.isInteger(value) || value < 0 || value > 100 || value === outputLevel()) return;
    prefs.muted = value === 0;
    if (value) prefs.volume = value;
    for (const win of BrowserWindow.getAllWindows()) {
      // The slider already applied numeric input. Echoing it can rewind a fast drag.
      if (win.isDestroyed() || (!toggle && win.webContents === event.sender)) continue;
      win.webContents.send('skin:volume-changed', value);
    }
    // Live audio feedback, one settings write at the end of a drag.
    clearTimeout(pendingVolume);
    pendingVolume = setTimeout(flushVolume, 180);
  });
  require('./town-bench.js').listen(hostRequest, () => preferences().workbenchSize,
    size => save({workbenchSize: size}));
  ipcMain.handle('skin:speak-reply', async (_event, text) => {
    if (typeof text !== 'string' || !text || text.length > 16000) return null;
    const response = await hostRequest('/standalone-ai/voice-speak', {text}, 550000);
    if (response.status === 204) return null;
    if (!response.ok) throw Error((await response.json()).error || '回复语音合成失败。');
    return new Uint8Array(await response.arrayBuffer());
  });
  ipcMain.on('skin:get', event => { event.returnValue = current(); });
  ipcMain.on('skin:face-preference', (event, key, change) => { event.returnValue = facePreference(key, change); });
  ipcMain.handle('workbench:scenes', () => require('./voice/scenes.json'));
  ipcMain.on('skin:idle-whispers', (event, value) => {
    if (typeof value === 'boolean' && value !== preferences().idleWhispers) save({ idleWhispers: value });
    event.returnValue = preferences().idleWhispers;
  });
  ipcMain.on('skin:whisper-voice', (event, value) => {
    if (typeof value === 'boolean' && value !== preferences().whisperVoice) save({ whisperVoice: value });
    event.returnValue = preferences().whisperVoice;
  });
  ipcMain.on('skin:size', (event, value) => {
    if (sizeChoices.includes(value) && preferences().size !== value) save({ size: value });
    event.returnValue = { value: preferences().size, choices: sizeChoices };
  });
  ipcMain.on('skin:select', (_event, key) => select(key));
  ipcMain.on('skin:pose', (event, pose) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (!pose) {
      poses.delete(win);
      return;
    }
    if (pose.key !== current() || !catalog[pose.key]?.motions?.includes(pose.motion) ||
        !Number.isInteger(pose.frame) || pose.frame < 0 ||
        !Array.isArray(pose.matrix) || pose.matrix.length !== 6 || !pose.matrix.every(Number.isFinite)) return;
    if (skinHit.isQuartet(pose.motion)) {
      const frames = skinHit.encoded(pose.key, pose.motion);
      if (pose.frame < frames.length) poses.set(win, { mask: skinHit.danceMask(frames[pose.frame]), matrix: pose.matrix });
      return;
    }
    const id = pose.key + '/' + pose.motion;
    let masks = maskCache.get(id);
    if (!masks) {
      masks = skinHit.encoded(pose.key, pose.motion).map(skinHit.decode);
      maskCache.set(id, masks);
    }
    if (pose.frame >= masks.length) return;
    poses.set(win, { mask: masks[pose.frame], matrix: pose.matrix });
  });
}

function withPose(win, margins) {
  const skinPose = poses.get(win);
  return skinPose ? { ...margins, skinPose } : margins;
}

module.exports = { listen, skinMenu, withPose };
