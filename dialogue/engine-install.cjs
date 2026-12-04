'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');

const release = 'GPT-SoVITS-v3lora-20250228';
const resource = '/lj1995/GPT-SoVITS-windows-package/resolve/c8b61d4f627d1f02e74c1ba158a4844051d2289f/' + release + '.7z';
const official = {
  directory: release, bytes: 6754961256, unpacked: 12551951793,
  digest: '4d0ca857a36a81badb65ab865958be635acbba7f388ab7b216b519b0958023b7',
  sources: ['https://huggingface.co' + resource, 'https://hf-mirror.com' + resource],
};
const unpackerDigest = 'e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc';
const children = new Set();
process.once('exit', () => { for (const child of children) child.kill(); });

function run(executable, args, progress) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', progress ? 'pipe' : 'ignore', 'pipe'] });
    children.add(child);
    let tail = '';
    child.stderr.on('data', chunk => { tail = (tail + chunk).slice(-500); });
    if (progress) child.stdout.on('data', chunk => progress(String(chunk)));
    child.once('error', err => {
      children.delete(child);
      reject(Error('无法运行 ' + path.basename(executable) + '（' + err.code + '）。'));
    });
    child.once('close', code => {
      children.delete(child);
      if (code === 0) resolve();
      else {
        const error = Error(path.basename(executable) + ' 退出码 ' + code + '。' + tail.trim());
        error.exitCode = code;
        reject(error);
      }
    });
  });
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk);
  return hash.digest('hex');
}
const fileSize = file => fs.statSync(file, {throwIfNoEntry:false})?.size || 0;
function complete(root) {
  return ['runtime/python.exe', 'api_v2.py', 'GPT_SoVITS/configs/tts_infer.yaml']
    .every(file => fs.statSync(path.join(root, file), {throwIfNoEntry:false})?.isFile());
}

async function download(file, spec, report) {
  const curl = path.join(process.env.SystemRoot, 'System32', 'curl.exe');
  let failure;
  for (const [index, source] of spec.sources.entries()) {
    const message = index === 0 ? '正在从 Hugging Face 下载 GPT-SoVITS…' : '正在从备用镜像继续下载…';
    const progress = () => report({phase:'downloading', message, received:fileSize(file), total:spec.bytes});
    progress();
    const timer = setInterval(progress, 600);
    try {
      await run(curl, ['--disable', '--fail', '--location', '--silent', '--show-error', '--proto', '=https',
        '--proto-redir', '=https', '--connect-timeout', '15', '--speed-limit', '1024', '--speed-time', '60',
        '--continue-at', '-', '--output', file, source + '?download=true&t=' + Date.now()]);
      if (fileSize(file) === spec.bytes) return;
      throw Error('下载文件长度与官方记录不符。');
    } catch (e) {
      // Reset a partial only if the server cannot resume it. Network failures retain every byte.
      if (e.exitCode === 33 || fileSize(file) > spec.bytes) await fs.promises.rm(file, {force:true});
      failure = e;
    } finally { clearInterval(timer); }
  }
  throw Error('下载未完成，可点击重试。' + failure.message);
}

async function installEngine(folder, spec, report) {
  const installed = path.join(folder, spec.directory);
  if (complete(installed)) return installed;
  const archive = path.join(folder, 'engine.7z.part');
  const staging = path.join(folder, '.unpacking');
  const unpacker = path.join(__dirname, '7zr.exe');
  if (await sha256(unpacker) !== unpackerDigest) throw Error('桌宠的解压组件校验失败，请重新安装桌宠。');
  await fs.promises.mkdir(folder, {recursive:true});
  // Only the scratch directory of this single host job can contain an interrupted extraction.
  await fs.promises.rm(staging, {recursive:true, force:true});
  if (fileSize(archive) > spec.bytes) await fs.promises.unlink(archive);
  const space = await fs.promises.statfs(folder);
  const needed = spec.bytes - fileSize(archive) + spec.unpacked + 1024 ** 3;
  if (space.bavail * space.bsize < needed) {
    throw Error('安装空间不足，请在 ' + path.parse(folder).root + ' 至少腾出 ' +
      Math.ceil((needed - space.bavail * space.bsize) / 1e9) + ' GB 后重试。');
  }
  if (fileSize(archive) !== spec.bytes) await download(archive, spec, report);
  report({phase:'verifying', message:'正在核对官方整合包的 SHA-256…'});
  if (await sha256(archive) !== spec.digest) {
    await fs.promises.unlink(archive);
    throw Error('整合包校验失败，损坏的下载已清除，请重试。');
  }
  report({phase:'extracting', message:'正在解压 GPT-SoVITS…'});
  await fs.promises.mkdir(staging);
  try {
    await run(unpacker, ['x', '-y', '-bso0', '-bsp1', '-o' + staging, archive], chunk => {
      const matches = [...chunk.matchAll(/(\d+)%/g)];
      if (matches.length) report({phase:'extracting', message:'正在解压 GPT-SoVITS，' + matches.at(-1)[1] + '%'});
    });
    const extracted = path.join(staging, spec.directory);
    if (!complete(extracted)) throw Error('解压后的整合包缺少 Python 或 API 文件。');
    // Keep a user-modified or damaged installation recoverable.
    if (fs.existsSync(installed)) await fs.promises.rename(installed, installed + '.old-' + Date.now());
    await fs.promises.rename(extracted, installed);
  } finally {
    await fs.promises.rm(staging, {recursive:true, force:true, maxRetries:3});
  }
  await fs.promises.unlink(archive);
  return installed;
}

function ensureEngine(report) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('一键安装支持 Windows x64。');
  return installEngine(path.join(process.env.DSH_HOME, 'engine'), official, report);
}
module.exports = { ensureEngine, installEngine };
