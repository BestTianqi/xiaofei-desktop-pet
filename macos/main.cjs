'use strict';
const { app, dialog } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const runtime = path.join(__dirname, 'runtime');
const helper = path.join(runtime, 'pet/runtime/electron-helper/main.js');
if (process.env.DSH_PET_HOST_PID && process.argv.includes(helper)) {
  require(helper);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const home = path.join(os.homedir(), '.bigfish-desktop');
  const data = path.join(home, 'dsh-pet');
  let child;
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { if (child && child.exitCode === null) child.kill('SIGTERM'); });
  app.whenReady().then(() => {
    app.dock?.hide();
    fs.mkdirSync(data, { recursive: true, mode: 0o700 });
    const config = path.join(data, 'main-config.jsonc');
    if (!fs.existsSync(config)) fs.copyFileSync(path.join(runtime, 'desktop-default.json'), config, fs.constants.COPYFILE_EXCL);
    const env = { ...process.env, DSH_HOME: home, DSH_PET_ELECTRON_PATH: process.execPath, ELECTRON_RUN_AS_NODE: '1' };
    for (const key of ['DSH_PET_BRIDGE','DSH_PET_HOST_PID','DSH_PET_CONFIG_URL','DSH_PET_OPEN_TARGET','DSH_PET_PETS']) delete env[key];
    child = spawn(process.execPath, [path.join(runtime, 'pet/lib/standalone.js'), '--port', '17340'], { cwd: runtime, env, stdio: ['ignore','inherit','inherit'] });
    child.once('error', err => { dialog.showErrorBox('小菲桌宠', err.message); app.quit(); });
    child.once('exit', code => { child = null; if (code) console.error('Desk pet host exited:', code); app.quit(); });
  }).catch(err => { dialog.showErrorBox('小菲桌宠', err.message); app.quit(); });
}

