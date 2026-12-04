'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { installEngine } = require('../dialogue/engine-install.cjs');

test('reject damaged downloads, recover interrupted extraction, reuse completed engine', {
  skip: process.platform !== 'win32',
}, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), '小菲 语音安装-'));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const directory = 'GPT-SoVITS-test';
  for (const name of ['runtime/python.exe', 'api_v2.py', 'GPT_SoVITS/configs/tts_infer.yaml']) {
    const file = path.join(home, directory, name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, 'fixture');
  }
  const archive = path.join(home, 'fixture.7z');
  execFileSync(path.join(__dirname, '../dialogue/7zr.exe'), ['a', archive, directory], {cwd:home, windowsHide:true});
  const data = fs.readFileSync(archive);
  const spec = {directory, sources:[], bytes:data.length, unpacked:4096,
    digest:createHash('sha256').update(data).digest('hex')};
  const folder = path.join(home, 'engine');
  const partial = path.join(folder, 'engine.7z.part');
  fs.mkdirSync(path.join(folder, '.unpacking', 'interrupted'), {recursive:true});
  fs.writeFileSync(partial, Buffer.alloc(data.length));
  const phases = new Set();
  const report = state => phases.add(state.phase);
  await assert.rejects(installEngine(folder, spec, report), /校验失败/);
  assert(!fs.existsSync(partial));
  assert(!fs.existsSync(path.join(folder, directory)));
  fs.copyFileSync(archive, partial);
  const installed = await installEngine(folder, spec, report);
  assert.equal(installed, path.join(folder, directory));
  assert.deepEqual([...phases], ['verifying','extracting']);
  assert(!fs.existsSync(partial));
  assert(!fs.existsSync(path.join(folder, '.unpacking')));
  assert.equal(await installEngine(folder, spec, assert.fail), installed);
});
