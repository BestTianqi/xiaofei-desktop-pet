'use strict';
// Run with the desktop edition's Electron executable.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const project = path.resolve(__dirname, '..');
const source = path.join(project, 'skin-engine');
const runtime = process.env.XIAOFEI_RUNTIME || path.join(project, '小菲桌宠/runtime');
const packaged = path.join(runtime, 'pet/runtime/electron-helper');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaofei-face-'));
process.env.DSH_HOME = home;
app.setPath('userData', path.join(home, 'profile'));
app.commandLine.appendSwitch('mute-audio');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(check, label) {
  for (let n = 0; n < 180; n++) {
    const result = await check();
    if (result) return result;
    await wait(50);
  }
  throw Error(label);
}

async function test() {
  for (const name of ['skin-main.js', 'skin-hit.js', 'skin-renderer.js', 'town-bench.js',
    'town-bench.html', 'town-bench-panel.js', 'town-bench-preload.cjs'])
    fs.copyFileSync(path.join(source, name), path.join(home, name));
  fs.copyFileSync(path.join(packaged, 'skin-catalog.json'), path.join(home, 'skin-catalog.json'));
  for (const folder of ['fei-motion', 'voice', 'fei-art'])
    fs.symlinkSync(path.join(packaged, folder), path.join(home, folder), 'junction');
  const installer = fs.readFileSync(path.join(source, 'install.py'), 'utf8');
  const start = installer.indexOf("contextBridge.exposeInMainWorld('petSkin', {");
  const end = installer.indexOf("contextBridge.exposeInMainWorld('petBridge'", start);
  assert.ok(start >= 0 && end > start);
  const preload = path.join(home, 'face-test-preload.cjs');
  fs.writeFileSync(preload, "const {contextBridge,ipcRenderer}=require('electron');\n" + installer.slice(start, end));
  fs.writeFileSync(path.join(home, 'sprite.html'), `<!doctype html><meta charset="utf-8"><div id="stage"><div id="hit"></div></div><span id="tip"></span>
    <script src="skin-hit.js"></script><script src="skin-renderer.js"></script>
    <script>
    const S={WORK_STATUS_INDEX:{}, pick:(names,previous)=>names.find(x=>x!==previous)||names[0],resolveRect:()=>null};
    const WORK_AREAS=[], VIEW={w:800,h:600};
    window.__dshPetDebug={};
    const toScreen = px => px;
    const sprite={height:128,size:128,anim:'idle',facing:'left',animations:{idle:['idle']},
      tip,hit,stage,sizeSetting:{choices:[100],value:100},dragState:{},throwRef:null,moveRef:null,
      pet:{id:'main'},pos:{x:0,y:0},halfW:64,halfH:64,bottomPad:0,sendBounds(x,y){this.pos={x,y}},
      stopThrow(){},stopMove(){},resumeWorkStatusAnim(){return false},playOnce(name){wardrobe.play(name)},
      clearWhisper(){},showWhisper(){},workbenchItems(){return wardrobe.actionMenus()}};
    const wardrobe=sprite.wardrobe=new DesktopWardrobe(sprite);
    </script>`);
  fs.mkdirSync(path.join(home, 'dsh-pet'), { recursive:true });
  process.env.DSH_PET_HOST_PID = String(process.pid);
  fs.writeFileSync(path.join(home, 'dsh-pet/standalone-runtime.json'), JSON.stringify({pid:process.pid,port:17342,token:'fixture'}));
  global.fetch = async () => Response.json({messages:[],enabled:false});
  require(path.join(home, 'skin-main.js')).listen();
  const owner = new BrowserWindow({show:false, webPreferences:{preload, sandbox:false, backgroundThrottling:false}});
  const run = js => owner.webContents.executeJavaScript(js);
  const shown = (key, expression, peak = true) => until(() => run(
    `wardrobe.canvas.dataset.skin === ${JSON.stringify(key)} && wardrobe.canvas.dataset.expression === ${JSON.stringify(expression)}` +
    (peak ? " && wardrobe.canvas.dataset.frame === '2'" : '')), key + ' ' + expression);
  await owner.loadFile(path.join(home, 'sprite.html'));
  await until(() => run('wardrobe.visible'), '初始图集');
  // Let an actual idle tick select, decode and render a packaged morph.
  await until(() => run('!!wardrobe.canvas.dataset.expression'), '自然待机表情');
  assert.ok(await run('performance.now() < 8500'));
  await run("window.petSkin.openWorkbench('main')");
  const panel = await until(() => BrowserWindow.getAllWindows().find(w => w !== owner), '工作台');
  const ui = js => panel.webContents.executeJavaScript(js);
  await until(() => ui("!!document.querySelector('.face-choice')"), '工作台配布表情');
  await ui("[...document.querySelectorAll('#items button')].find(b=>b.textContent==='原配布表情').click()");
  assert.equal(await ui("document.querySelector('#faces').hidden"), false);
  const pick = name => ui(`[...document.querySelectorAll('.face-choice')].find(b=>b.title.endsWith(' · '+${JSON.stringify(name)})).click()`);
  const toggle = () => ui("document.querySelector('#face-hold').click()");
  await pick('星目');
  await shown('detective', '星目');
  await toggle();
  await shown('detective', '星目');
  await wait(2600);
  await shown('detective', '星目');
  assert.equal(await run('wardrobe.manual'), null);
  await run('wardrobe.beginCarry({})');
  await until(() => run("wardrobe.canvas.dataset.motion === 'lift'"), '拖拽动作');
  await run("wardrobe.endCarry({type:'pointercancel'})");
  await shown('detective', '星目');
  await run("wardrobe.direct('pat')");
  await until(() => run("wardrobe.canvas.dataset.motion === 'pat'"), '摸头动作');
  await shown('detective', '星目');
  owner.webContents.send('workbench:command', {action:'clip-expression',clip:'cry'});
  await shown('detective', '涙');
  await shown('detective', '星目');
  for (const [key, expression] of [['1883','G18_Money'],['idol','G05_Star'],['bunny','怒り']]) {
    await run(`petSkin.select(${JSON.stringify(key)})`);
    await shown(key, '笑い');
    await until(() => ui(`document.querySelector('.face-thumb').style.backgroundImage.includes('/${key}/')`), key + ' 表情页');
    await pick(expression);
    await shown(key, expression);
  }
  await run("petSkin.select('detective')");
  await shown('detective', '星目');
  await until(() => ui("document.querySelector('.face-choice[aria-pressed=true]')?.title.endsWith('星目')"), '换装选中状态');
  const stored = JSON.parse(fs.readFileSync(path.join(home, 'dsh-pet/desktop-skin.json')));
  assert.equal(stored.holdFace, true);
  assert.deepEqual(stored.faces, {'1883':'G18_Money',bunny:'怒り',detective:'星目',idol:'G05_Star'});
  await owner.loadFile(path.join(home, 'sprite.html'));
  await shown('detective', '星目');
  await run("petSkin.openWorkbench('main')");
  await until(() => ui("document.querySelector('#face-hold').checked"), '重新打开持续模式');
  await ui("document.querySelector('[data-tab=faces]').click()");
  assert.equal(await ui("document.querySelector('.face-choice[aria-pressed=true]')?.title.endsWith('星目')"), true);
  await toggle();
  await until(() => run("wardrobe.canvas.dataset.motion === 'idle'"), '关闭持续表情');
  const adjust = level => ui("volume.value=" + level + "; volume.dispatchEvent(new Event('input'))");
  assert.equal(await ui("volume.valueAsNumber"), 100);
  await adjust(42);
  await until(() => run('wardrobe.gain === 0.42'), '桌宠音量');
  assert.equal(await run('wardrobe.showWhisperLine(wardrobe.sceneClips.keys().next().value); wardrobe.whisperAudio.volume'), 0.42);
  await ui("mute.click()");
  await until(() => run('wardrobe.whisperAudio.volume === 0'), '播放中静音');
  await ui("mute.click()");
  await until(() => run('wardrobe.whisperAudio.volume === 0.42'), '恢复原音量');
  await run("wardrobe.direct('follow-chorus')");
  await until(() => run('wardrobe.danceVideo?.volume === 0.42'), '舞蹈音量');
  await adjust(17);
  await until(() => run('wardrobe.danceVideo?.volume === 0.17'), '舞蹈中调音');
  await ui("document.querySelector('[data-tab=clips]').click()");
  await until(() => ui("!!document.querySelector('#clip-list button')"), '名场面列表');
  assert.equal(await ui("document.querySelector('#clip-list button').click(); playing.audio.volume"), 0.17);
  await adjust(0);
  assert.equal(await ui("playing.audio.volume"), 0);
  await ui("document.querySelector('#clip-list button').click()");
  assert.equal(await ui('playing'), null);
  const state = () => JSON.parse(fs.readFileSync(path.join(home, 'dsh-pet/desktop-skin.json')));
  await until(() => state().muted && state().volume === 17, '静音和非零音量持久化');
  await ui('mute.click()');
  await until(() => run('petSkin.volume() === 17'), '零音量恢复');
  console.log('PASS 碎碎念、舞蹈、名场面、静音与恢复、音量持久化');
  console.log('PASS 自然待机、工作台点选、原配布峰值保持、拖拽/摸头/台词后恢复、四套换装记忆、重载持续模式、关闭持续模式');
}

process.once('exit', () => {
  for (const folder of ['fei-motion', 'voice', 'fei-art']) {
    const link = path.join(home, folder);
    if (fs.lstatSync(link, {throwIfNoEntry:false})?.isSymbolicLink()) fs.unlinkSync(link);
  }
  try { fs.rmSync(home, {recursive:true,force:true}); } catch {}
});
app.whenReady().then(test).then(() => app.exit(0), error => { console.error(error.stack); app.exit(1); });
