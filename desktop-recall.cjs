'use strict';

const net = require('node:net');

// The launcher requests one fixed action. No command or path is accepted from clients.
function listen(windows, lastRequestedBounds, ipcMain, pipeName) {
  const server = net.createServer(async socket => {
    socket.on('error', () => {});
    try {
      const pets = [...windows.values()].filter(win => !win.isDestroyed());
      if (!pets.length) throw Error('没有可显示的桌宠窗口');
      await Promise.all(pets.map(async win => {
        if (win.isMinimized()) win.restore();
        win.showInactive();
        lastRequestedBounds.delete(win.id);
        await win.webContents.executeJavaScript(
          "if (!sprites.length) throw Error('角色尚未加载'); for (const sprite of sprites) sprite.goHome(); true"
        );
        win.moveTop();
      }));
      socket.end('OK\n');
    } catch (error) {
      socket.end('无法恢复桌宠窗口：' + error.message.replace(/[\r\n]+/g, ' ') + '\n');
    }
  });
  server.on('error', error => console.error('[xiaofei-start-error] 唤回通道：' + error.message));

  // A transparent BrowserWindow can exist while the outfit still fails to load.
  function firstPose(event, pose) {
    if (!pose || ![...windows.values()].some(win => !win.isDestroyed() && win.webContents === event.sender)) return;
    ipcMain.removeListener('skin:pose', firstPose);
    server.listen('\\\\.\\pipe\\' + pipeName, () => console.error('[xiaofei-pet-ready]'));
  }
  ipcMain.on('skin:pose', firstPose);
  for (const win of windows.values()) {
    win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (isMainFrame) console.error('[xiaofei-start-error] 桌面页面加载失败：' + description + ' (' + code + ')');
    });
    win.webContents.on('render-process-gone', (_event, details) =>
      console.error('[xiaofei-start-error] 桌宠渲染进程退出：' + details.reason + ' (' + details.exitCode + ')'));
    win.webContents.on('console-message', (_event, details) => {
      if (typeof details?.message === 'string' && /配置加载失败|图集加载失败/.test(details.message)) {
        console.error('[xiaofei-render-error] ' + details.message);
      }
    });
  }
}
module.exports = { listen };

