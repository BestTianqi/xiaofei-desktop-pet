'use strict';

const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const execFile = require('node:util').promisify(require('node:child_process').execFile);
const repo = 'BestTianqi/xiaofei-desktop-pet';
const version = require('./desktop-version.json').version;
const pattern = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;

function newer(a, b) {
  if (!pattern.test(a) || !pattern.test(b)) return false;
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  const i = left.findIndex((n, ix) => n !== right[ix]);
  return i >= 0 && left[i] > right[i];
}

function selectRelease(release, platform, arch, installed) {
  const tag = release.tag_name || '';
  const next = tag.startsWith('v') ? tag.slice(1) : '';
  if (release.draft || release.prerelease || !newer(next, installed)) return null;
  let name;
  if (platform === 'win32' && arch === 'x64') name = 'Xiaofei-Desktop-Portable-x64.zip';
  else if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) name = 'Xiaofei-Desktop-macOS-' + arch + '.zip';
  else throw Error('当前系统尚无对应的自动更新包。');
  const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name;
  const asset = release.assets.find(a => a.name === name && a.browser_download_url === url);
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) || asset.size <= 0) throw Error('新版本的更新包或校验信息尚未就绪。');
  return { next, url, size: asset.size, digest: asset.digest.slice(7) };
}

async function stage(root, release, fetchFile, platform = process.platform) {
  await fs.mkdir(root, { recursive: true });
  const temp = await fs.mkdtemp(path.join(root, '.stage-'));
  const destination = path.join(root, release.next);
  const pointer = path.join(root, '.active-' + randomUUID());
  const mac = platform === 'darwin';
  const app = mac ? '小菲桌宠.app' : '小菲桌宠';
  const exe = mac ? 'Contents/MacOS/Electron' : '小菲桌宠.exe';
  const helper = mac ? 'Contents/Resources/app/runtime/pet/runtime/electron-helper' : 'runtime/pet/runtime/electron-helper';
  async function verify(dir) {
    const base = path.join(dir, app);
    const manifest = JSON.parse(await fs.readFile(path.join(base, helper, 'desktop-version.json'), 'utf8'));
    if (manifest.version !== release.next || !(await fs.stat(path.join(base, exe))).isFile()) throw Error('更新包中的应用版本不匹配。');
    if (mac) await execFile('/usr/bin/codesign', ['--verify', '--deep', '--strict', base]);
  }
  try {
    try {
      await fs.access(destination);
      await verify(destination);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      const response = await fetchFile(release.url, {signal: AbortSignal.timeout(30 * 60 * 1000)});
      if (!response.ok || !response.body) throw Error('下载失败（HTTP ' + response.status + '）。');
      const hash = createHash('sha256');
      let size = 0;
      const meter = new Transform({transform(data, enc, cb) {
        size += data.length; hash.update(data);
        cb(size > release.size ? Error('更新包大小异常。') : null, data);
      }});
      const zip = path.join(temp, 'download.zip'), unpacked = path.join(temp, 'payload');
      await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(zip, {flags:'wx'}));
      if (size !== release.size || hash.digest('hex') !== release.digest) throw Error('更新包校验失败，请重试。');
      await fs.mkdir(unpacked);
      if (mac) await execFile('/usr/bin/ditto', ['-x','-k',zip,unpacked]);
      else await execFile(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf',zip,'-C',unpacked], {windowsHide:true});
      await verify(unpacked);
      await fs.rename(unpacked, destination);
    }
    await fs.writeFile(pointer, release.next, {flag:'wx'});
    await fs.rename(pointer, path.join(root, 'active'));
  } finally {
    await fs.rm(pointer, {force:true}).catch(() => {});
    await fs.rm(temp, {recursive:true, force:true}).catch(() => {});
  }
}

async function checkForUpdate(configDir, fetchFile, options = {}) {
  const {platform = process.platform, arch = process.arch, installed = version,
    timeout = 20000, onRelease = () => {}} = options;
  const response = await fetchFile('https://api.github.com/repos/' + repo + '/releases/latest', {
    headers: {Accept:'application/vnd.github+json'}, signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw Error('检查更新失败（HTTP ' + response.status + '）。');
  const release = selectRelease(await response.json(), platform, arch, installed);
  if (!release) return null;
  onRelease(release.next);
  await stage(path.join(configDir, 'updates', platform + '-' + arch), release, fetchFile, platform);
  return release.next;
}

async function checkAtStartup(configDir, fetchFile, options = {}) {
  try {
    try { await fs.access(path.join(configDir, 'automatic-updates-off')); return null; }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
    return await checkForUpdate(configDir, fetchFile, {...options, timeout: 5000});
  } catch {
    // The launchers retain their usable local version if discovery or staging fails.
    return null;
  }
}

function startUpdates(configDir, electron) {
  const off = path.join(configDir, 'automatic-updates-off');
  const sync = require('node:fs');
  let automatic = !sync.existsSync(off), running, status = '当前版本 ' + version;
  const fetchFile = (url, options) => electron.net.fetch(url, options);
  async function check() {
    status = '正在检查更新…';
    const next = await checkForUpdate(configDir, fetchFile, {onRelease: next => { status = '正在准备 ' + next + '…'; }});
    status = next ? next + ' 已就绪，下次启动生效' : '当前已是最新版 ' + version;
  }
  function run(manual) {
    if (!running) running = check().catch(err => { status = '更新未完成：' + err.message; }).finally(() => { running = null; });
    if (manual) running.then(() => electron.dialog.showMessageBox({type:'info',title:'小菲桌宠更新',message:status}));
  }
  const auto = () => { if (automatic) run(false); };
  setInterval(auto, 6 * 60 * 60 * 1000).unref();
  return () => ({label:'软件更新',submenu:[
    {label:status, enabled:false},
    {label:'立即检查更新', enabled:!running, click:() => run(true)},
    {label:'自动下载更新', type:'checkbox', checked:automatic, click:item => {
      try {
        if (item.checked) sync.rmSync(off,{force:true}); else sync.writeFileSync(off,'');
        automatic = item.checked; if (automatic) auto();
      } catch (err) { electron.dialog.showErrorBox('更新设置',err.message); }
    }}
  ]});
}
if (require.main === module && process.argv[2] === '--startup' && process.argv[3]) {
  checkAtStartup(process.argv[3], fetch).then(() => process.exit(0));
}
module.exports = { newer, selectRelease, stage, checkAtStartup, startUpdates };

