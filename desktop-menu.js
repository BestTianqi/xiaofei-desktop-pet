'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, powerMonitor, screen, shell } = require('electron');
const { createReminders } = require('./desktop-reminders.cjs');

const configDir = path.join(process.env.DSH_HOME, 'dsh-pet');
const launcher = process.env.XIAOFEI_LAUNCHER || path.resolve(path.dirname(process.execPath), '..', '..', '小菲桌宠.exe');
const loginItem = { name: 'XiaofeiDesktop', path: launcher, args: [] };
const stateLabels = { thinking: '思考中', working: '工作中', result: '已有结果', waiting: '等待中', success: '已完成', error: '出错' };
let reminders, updateMenu;
let voiceWindow;

function initializeDesktopMenu(tray) {
  if (reminders) return;
  updateMenu = require('./desktop-updates.cjs').startUpdates(configDir, require('electron'));
  reminders = createReminders(path.join(configDir, 'desktop-reminders.json'), content => {
    tray.displayBalloon({ title: '小菲提醒', content });
  });
  powerMonitor.on('resume', reminders.checkDue);
}

function loginEnabled() {
  return app.getLoginItemSettings({ path: launcher, args: [] }).launchItems.some(
    item => item.scope === 'user' && item.name === loginItem.name && item.enabled &&
      path.resolve(item.path).toLowerCase() === path.resolve(launcher).toLowerCase(),
  );
}

function change(callback) {
  return item => {
    try {
      callback(item);
    } catch (error) {
      dialog.showErrorBox('小菲', error.message);
    }
  };
}

async function action(callback) {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(configDir, 'standalone-runtime.json'), 'utf8'));
    if (state.pid !== Number(process.env.DSH_PET_HOST_PID)) throw Error('桌宠服务已经切换，请重新打开菜单。');
    await callback(state);
  } catch (error) {
    dialog.showErrorBox('小菲', error.message);
  }
}

function openSettings(section, parent) {
  return action(async state => {
    const url = new URL(state.settingsUrl);
    if (url.origin !== 'http://127.0.0.1:' + state.port || url.pathname !== '/standalone-ai/') throw Error('设置页地址无效。');
    if (section !== 'voice') return shell.openExternal(url.href);
    if (voiceWindow && !voiceWindow.isDestroyed()) {
      if (voiceWindow.isMinimized()) voiceWindow.restore();
      voiceWindow.show();
      voiceWindow.focus();
      return;
    }
    const area = (parent ? screen.getDisplayMatching(parent.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
    const width = Math.min(660, area.width), height = Math.min(800, area.height);
    const win = new BrowserWindow({
      title: 'GPT-SoVITS 语音设置', parent, show: false, autoHideMenuBar: true,
      width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'voice-picker.cjs') },
    });
    voiceWindow = win;
    win.setAlwaysOnTop(true, 'floating');
    if (process.platform !== 'darwin') win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.on('closed', () => { if (voiceWindow === win) voiceWindow = undefined; });
    url.searchParams.set('view', 'voice');
    try {
      await win.loadURL(url.href);
      if (!win.isDestroyed()) { win.show(); win.focus(); }
    } catch {
      if (!win.isDestroyed()) {
        win.destroy();
        throw Error('无法打开本机语音设置，请重新打开工作台再试。');
      }
    }
  });
}

ipcMain.handle('voice-settings:choose', async (event, field) => {
  if (!voiceWindow || event.sender !== voiceWindow.webContents) return;
  const filters = {
    gpt: [{name: 'GPT 权重', extensions: ['ckpt']}],
    sovits: [{name: 'SoVITS 权重', extensions: ['pth']}],
    reference: [{name: '参考录音', extensions: ['wav', 'flac', 'mp3', 'm4a', 'ogg', 'aac']}],
  };
  if (field !== 'root' && !Object.hasOwn(filters, field)) return;
  const result = await dialog.showOpenDialog(voiceWindow, field === 'root'
    ? {title: '选择 GPT-SoVITS 整合包目录', properties: ['openDirectory']}
    : {title: '选择' + filters[field][0].name, properties: ['openFile'], filters: filters[field]});
  return result.filePaths[0];
});

function desktopMenu(tray) {
  initializeDesktopMenu(tray);
  const link = require('./desktop-link.cjs');
  const enabled = link.linkEnabled();
  const { connected, state } = link.connectionStatus();
  const detail = stateLabels[state];
  return [
    { type: 'separator' },
    { label: '与 DSH 联动', type: 'checkbox', checked: enabled, click: change(item => link.setLinkEnabled(item.checked)) },
    ...(enabled ? [{ label: connected ? 'DSH 已连接' + (detail ? ' · ' + detail : '') : '等待 DSH 连接', enabled: false }] : []),
    { label: reminders.sessionLabel, submenu: [
      { label: '开始 25 分钟专注', click: change(() => reminders.startSession('focus', 25)) },
      { label: '开始 50 分钟专注', click: change(() => reminders.startSession('focus', 50)) },
      { label: '休息 5 分钟', click: change(() => reminders.startSession('break', 5)) },
      { label: '取消当前计时', enabled: reminders.sessionActive, click: change(() => reminders.cancelSession()) },
    ] },
    { label: reminders.waterLabel, type: 'checkbox', checked: reminders.waterActive,
      click: change(item => reminders.setWater(item.checked)) },
    { label: '登录 Windows 时启动', type: 'checkbox', checked: loginEnabled(),
      click: change(item => {
        app.setLoginItemSettings({ ...loginItem, openAtLogin: item.checked, enabled: item.checked });
        if (loginEnabled() !== item.checked) throw Error('Windows 登录项更新失败。');
      }) },
    { type: 'separator' },
    updateMenu(),
    { label: 'AI 对话设置', click: openSettings },
    { label: 'GPT-SoVITS 语音设置', click: () => openSettings('voice') },
    { label: '打开配置目录', click: () => shell.openPath(configDir) },
    { type: 'separator' },
    { label: '退出小菲', click: () => action(async state => {
      const response = await fetch('http://127.0.0.1:' + state.port + '/shutdown', {
        method: 'POST', redirect: 'error', headers: { 'x-dsh-pet-token': state.token },
      });
      if (!response.ok) throw Error('退出失败（' + response.status + '）。');
    }) },
  ];
}

module.exports = { desktopMenu, initializeDesktopMenu, openSettings };
