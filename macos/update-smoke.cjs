'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {Readable} = require('node:stream');
const {createHash} = require('node:crypto');
const {spawn,execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const app = path.resolve('小菲桌宠.app');
const resource = '/Contents/Resources/app';
const helper = app + resource + '/runtime/pet/runtime/electron-helper/';
const {stage,newer} = require(helper + 'desktop-updates.cjs');
async function test() {
  const {version} = require(helper + 'desktop-version.json');
  assert.equal('v'+version,process.env.TAG);
  assert(newer(version,'1.0.0'));
  const zip = 'Xiaofei-Desktop-macOS-'+process.arch+'.zip';
  const h=createHash('sha256');for await (const chunk of fs.createReadStream(zip)) h.update(chunk);
  const root=path.join(os.homedir(),'.bigfish-desktop/dsh-pet/updates','darwin-'+process.arch);
  await stage(root,{next:version,size:fs.statSync(zip).size,digest:h.digest('hex'),url:'local-test'},async()=>new Response(Readable.toWeb(fs.createReadStream(zip))));
  assert.equal(fs.readFileSync(path.join(root,'active'),'utf8'),version);
  // An older bootstrap should immediately hand off to the staged app.
  const bootstrap=path.resolve('Bootstrap.app');
  execFileSync('ditto',[app,bootstrap]);
  const manifest=bootstrap+resource+'/package.json';const data=JSON.parse(fs.readFileSync(manifest));data.version='1.0.0';fs.writeFileSync(manifest,JSON.stringify(data));
  execFileSync('codesign',['--force','--deep','--sign','-',bootstrap]);
  const proc=spawn(bootstrap+'/Contents/MacOS/Electron',[],{stdio:'ignore'});
  const exit=new Promise((r,j)=>{proc.once('error',j);proc.once('exit',r)});
  assert.equal(await exit,0);
  const stateFile=path.join(os.homedir(),'.bigfish-desktop/dsh-pet/standalone-runtime.json');
  let state;
  for(let i=0;i<100;i++){
    try {state=JSON.parse(fs.readFileSync(stateFile));if(state.pluginRoot.startsWith(root+path.sep))break;} catch {}
    await new Promise(r=>setTimeout(r,250));
  }
  assert(state?.pluginRoot.startsWith(root+path.sep),'staged host did not start');
  const response=await fetch('http://127.0.0.1:'+state.port+'/shutdown',{method:'POST',headers:{'x-dsh-pet-token':state.token}});
  assert((await response.json()).ok);
  for(let i=0;i<100&&fs.existsSync(stateFile);i++)await new Promise(r=>setTimeout(r,140));
  console.log('Verified checksum, native extraction, application signature and next-launch update handoff.');
}
test().catch(e=>{console.error(e.message);process.exitCode=1});

