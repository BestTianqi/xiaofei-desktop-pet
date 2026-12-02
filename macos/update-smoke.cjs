'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {spawn, execFileSync} = require('node:child_process');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function test(tmp) {
  const bundle = path.resolve('小菲桌宠.app');
  const appDir = 'Contents/Resources/app';
  const helper = 'runtime/pet/runtime/electron-helper';
  const {version} = require(path.join(bundle, appDir, helper, 'desktop-version.json'));
  assert.equal('v' + version, process.env.TAG);
  const name = 'Xiaofei-Desktop-macOS-' + process.arch + '.zip';
  const archive = path.resolve(name);
  const sha = createHash('sha256');
  for await (const chunk of fs.createReadStream(archive)) sha.update(chunk);
  const url = 'https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v' + version + '/' + name;
  const asset = {name, browser_download_url:url, size:fs.statSync(archive).size, digest:'sha256:' + sha.digest('hex')};
  const fixture = path.join(tmp, 'fetch.cjs');
  fs.writeFileSync(fixture, [
    "const fs = require('node:fs');",
    "const {Readable} = require('node:stream');",
    "module.exports = async url => {",
    " if (url === 'https://api.github.com/repos/BestTianqi/xiaofei-desktop-pet/releases/latest') return Response.json(" +
      JSON.stringify({tag_name:'v' + version, assets:[asset]}) + ");",
    " if (url !== " + JSON.stringify(url) + ") throw Error('Unexpected asset address');",
    " return new Response(Readable.toWeb(fs.createReadStream(" + JSON.stringify(archive) + ")));",
    "};"
  ].join('\n'));

  const bootstrap = path.join(tmp, 'Bootstrap.app');
  execFileSync('ditto', [bundle, bootstrap]);
  const manifest = path.join(bootstrap, appDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest));
  pkg.version = '1.0.0';
  fs.writeFileSync(manifest, JSON.stringify(pkg));
  // Only this temporary older copy has a local feed. The signed release bundle stays intact.
  fs.appendFileSync(path.join(bootstrap, appDir, helper, 'desktop-updates.cjs'),
    '\nmodule.exports.checkAtStartup = (dir, transport, options) => checkAtStartup(dir, require(' +
    JSON.stringify(fixture) + '), options);\n');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bootstrap]);
  const home = path.join(tmp, 'home');
  const data = path.join(home, '.bigfish-desktop/dsh-pet');
  fs.mkdirSync(data, {recursive:true});
  const channel = path.join(data, 'updates', 'darwin-' + process.arch);
  assert(!fs.existsSync(channel));
  const proc = spawn(path.join(bootstrap, 'Contents/MacOS/Electron'), [], {env:{...process.env, HOME:home}, stdio:'inherit'});
  const deadline = setTimeout(() => proc.kill('SIGTERM'), 180000);
  const code = await new Promise((resolve, reject) => { proc.once('error', reject); proc.once('exit', resolve); })
    .finally(() => clearTimeout(deadline));
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(path.join(channel, 'active'), 'utf8'), version);
  const stateFile = path.join(data, 'standalone-runtime.json');
  const expected = fs.realpathSync(path.join(channel, version, '小菲桌宠.app', appDir, 'runtime/pet'));
  let state;
  let pluginRoot;
  for (let i = 0; i < 140; i++) {
    try {
      state = JSON.parse(fs.readFileSync(stateFile));
      pluginRoot = fs.realpathSync(state.pluginRoot);
    } catch {}
    if (pluginRoot === expected) break;
    await delay(250);
  }
  assert(state, 'The updated host never created its runtime state file');
  assert.equal(pluginRoot, expected, 'The host started from an unexpected app bundle');
  const response = await fetch('http://127.0.0.1:' + state.port + '/shutdown', {
    method:'POST', headers:{'x-dsh-pet-token':state.token}
  });
  assert((await response.json()).ok);
  for (let i = 0; i < 100 && fs.existsSync(stateFile); i++) await delay(150);
  assert(!fs.existsSync(stateFile));
  console.log('Cold start fetched, checked, unpacked, verified the signature and ran the new macOS bundle.');
}

// Chromium uses filesystem sockets with a short maximum path on macOS.
const tmp = fs.realpathSync(fs.mkdtempSync('/tmp/xf-'));
test(tmp).finally(() => fs.rmSync(tmp, {recursive:true, force:true})).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
