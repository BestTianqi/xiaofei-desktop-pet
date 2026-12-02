'use strict';
const { app, dialog, net } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const verifySignature = require('node:util').promisify(execFile);
const runtime = path.join(__dirname, 'runtime');
const helper = path.join(runtime, 'pet/runtime/electron-helper/main.js');
const home = path.join(os.homedir(), '.bigfish-desktop');
const data = path.join(home, 'dsh-pet');

async function preparedExecutable(installed, newer) {
  const root = path.join(data, 'updates', 'darwin-' + process.arch);
  try {
    const tag = fs.readFileSync(path.join(root, 'active'), 'utf8').trim();
    if (!newer(tag, installed)) return null;
    const bundle = path.join(root, tag, '小菲桌宠.app/Contents');
    if (JSON.parse(fs.readFileSync(path.join(bundle, 'Resources/app/package.json'), 'utf8')).version !== tag) return null;
    const executable = path.join(bundle, 'MacOS/Electron');
    fs.accessSync(executable, fs.constants.X_OK);
    await verifySignature('/usr/bin/codesign', ['--verify', '--deep', '--strict', path.dirname(bundle)]);
    return executable;
  } catch { return null; }
}

if (process.env.DSH_PET_HOST_PID && process.argv.includes(helper)) {
  require(helper);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let child;
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { if (child && child.exitCode === null) child.kill('SIGTERM'); });
  app.whenReady().then(async () => {
    app.dock?.hide();
    const {newer, checkAtStartup} = require(path.join(path.dirname(helper), 'desktop-updates.cjs'));
    const installed = require('./package.json').version;
    let executable = await preparedExecutable(installed, newer);
    let checked = false;
    if (!executable && process.env.XIAOFEI_UPDATE_CHECKED_FOR !== process.execPath) {
      await checkAtStartup(data, (url, options) => net.fetch(url, options), {installed});
      checked = true;
      executable = await preparedExecutable(installed, newer);
    }
    if (executable) {
      const env = {...process.env};
      if (checked) env.XIAOFEI_UPDATE_CHECKED_FOR = executable;
      else delete env.XIAOFEI_UPDATE_CHECKED_FOR;
      app.releaseSingleInstanceLock();
      try {
        const next = spawn(executable, [], {detached:true, stdio:'ignore', env});
        await new Promise((resolve, reject) => { next.once('spawn', resolve); next.once('error', reject); });
        next.unref();
        app.exit(0);
        return;
      } catch {
        if (!app.requestSingleInstanceLock()) { app.quit(); return; }
      }
    }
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

