'use strict';
const { app, dialog } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const runtime = path.join(__dirname, 'runtime');
const helper = path.join(runtime, 'pet/runtime/electron-helper/main.js');
function startPreparedUpdate() {
  const root = path.join(os.homedir(), '.bigfish-desktop/dsh-pet/updates', 'darwin-' + process.arch);
  try {
    const tag = fs.readFileSync(path.join(root, 'active'), 'utf8').trim();
    const {newer} = require(path.join(path.dirname(helper), 'desktop-updates.cjs'));
    if (!newer(tag, require('./package.json').version)) return false;
    const bundle = path.join(root, tag, '小菲桌宠.app/Contents');
    if (JSON.parse(fs.readFileSync(path.join(bundle, 'Resources/app/package.json'), 'utf8')).version !== tag) return false;
    const executable = path.join(bundle, 'MacOS/Electron');
    fs.accessSync(executable, fs.constants.X_OK);
    const child = spawn(executable, [], {detached:true, stdio:'ignore'});
    child.once('spawn', () => { child.unref(); app.exit(0); });
    child.once('error', () => startLocal());
    return true;
  } catch { return false; }
}
if (process.env.DSH_PET_HOST_PID && process.argv.includes(helper)) {
  require(helper);
} else if (!startPreparedUpdate()) { startLocal(); }
function startLocal() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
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

