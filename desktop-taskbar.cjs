'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');

// Set the shell property once on the pet HWND, before Electron first shows it.
module.exports = function markPetOverlay(win) {
  const bytes = win.getNativeWindowHandle();
  const hwnd = bytes.length === 8 ? bytes.readBigUInt64LE() : bytes.readUInt32LE();
  const helper = path.resolve(__dirname, '../../..', 'TaskbarOverlay.exe');
  try {
    execFileSync(helper, [hwnd.toString(16), String(process.pid)], {
      windowsHide: true, stdio: 'ignore', timeout: 3000,
    });
  } catch (error) {
    console.warn('[desktop-pet] 设置任务栏浮窗标记失败:', error.code || error.status || error.message);
  }
};
