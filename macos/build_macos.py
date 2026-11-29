"""Build a native macOS bundle from the platform-independent assets in the published portable package."""
import hashlib, json, os, plistlib, shutil, subprocess, sys, zipfile
from pathlib import Path
src=Path(__file__).resolve().parent
out=Path.cwd()
arch=sys.argv[1]
if arch not in ('arm64','x64'): raise ValueError(arch)
app=out/'小菲桌宠.app'
subprocess.run(['ditto','-x','-k',str(out/'electron.zip'),str(out/'electron-dist')],check=True)
(out/'electron-dist/Electron.app').rename(app)
resources=app/'Contents/Resources'
folder=resources/'app';folder.mkdir()
(folder/'package.json').write_text(json.dumps({'name':'xiaofei-desktop','version':'1.0.0','main':'main.cjs'}))
shutil.copy2(src/'main.cjs',folder)
with zipfile.ZipFile('portable.zip') as z:
 for entry in z.infolist():
  parts=Path(entry.filename).parts
  if len(parts)<2 or parts[0]!='小菲桌宠' or '..' in parts:continue
  dest=folder.joinpath(*parts[1:])
  if parts[1]=='runtime' and len(parts)>2 and parts[2]!='electron' or entry.filename.endswith('小菲素材说明.txt'):
   if entry.is_dir():continue
   if dest.suffix.lower() in ('.dll','.exe') or dest.suffix=='.node' and ('darwin-'+arch not in dest.name):continue
   dest.parent.mkdir(parents=True,exist_ok=True)
   with z.open(entry) as a,dest.open('wb') as b:shutil.copyfileobj(a,b)
runtime=folder/'runtime';helper=runtime/'pet/runtime/electron-helper';menu=helper/'desktop-menu.js'
s=menu.read_text()
a=s.index('function loginEnabled()');b=s.index('function change(',a)
s=s[:a]+"function loginEnabled() { return app.getLoginItemSettings().openAtLogin; }\n\n"+s[b:]
s=s.replace('登录 Windows 时启动','登录 Mac 时启动').replace('Windows 登录项更新失败。','登录项未启用，可在系统设置的登录项中添加小菲桌宠。').replace('app.setLoginItemSettings({ ...loginItem, openAtLogin: item.checked, enabled: item.checked });','app.setLoginItemSettings({ openAtLogin: item.checked });').replace("tray.displayBalloon({ title: '小菲提醒', content });","new (require('electron').Notification)({ title: '小菲提醒', body: content }).show();")
menu.write_text(s)
info=app/'Contents/Info.plist'
with info.open('rb') as f:pl=plistlib.load(f)
pl.update(CFBundleIdentifier='io.github.besttianqi.xiaofei',CFBundleDisplayName='小菲桌宠',CFBundleName='小菲桌宠',CFBundleShortVersionString='1.0.0',CFBundleVersion='1.0.0',LSUIElement=True)
with info.open('wb') as f:plistlib.dump(pl,f)
icon=resources/(pl.get('CFBundleIconFile','electron.icns').removesuffix('.icns')+'.icns')
iconset=out/'pet.iconset';iconset.mkdir()
for side in (16,32,128,256,512):
 for scale in (1,2):
  name=f'icon_{side}x{side}'+('@2x' if scale==2 else '')+'.png';n=str(side*scale)
  subprocess.run(['sips','-s','format','png','--padToHeightWidth','512','512','-z',n,n,str(helper/'fei-art/detective.png'),'--out',str(iconset/name)],stdout=subprocess.DEVNULL,check=True)
subprocess.run(['iconutil','-c','icns',str(iconset),'-o',str(icon)],check=True)
subprocess.run(['codesign','--force','--sign','-',str(app)],check=True)
subprocess.run(['codesign','--verify','--strict',str(app)],check=True)
subprocess.run(['ditto','-c','-k','--keepParent',str(app),f'Xiaofei-Desktop-macOS-{arch}.zip'],check=True)

