import json,os,subprocess,time,urllib.request
from pathlib import Path
app=Path('小菲桌宠.app').resolve()
state=Path.home()/'.bigfish-desktop/dsh-pet/standalone-runtime.json'
proc=subprocess.Popen([str(app/'Contents/MacOS/Electron')],stdout=open('host.log','w'),stderr=subprocess.STDOUT)
try:
 for _ in range(50):
  if proc.poll() is not None: raise RuntimeError('launcher exited')
  if state.exists():
   try:
    info=json.loads(state.read_text());assert info['port']==17340
    r=urllib.request.Request(info['settingsUrl'])
    assert urllib.request.urlopen(r,timeout=3).status==200
    ps=subprocess.check_output(['ps','-axww','-o','pid=,ppid=,command='],text=True,errors='replace')
    tree={proc.pid}; rows=[l.split(None,2) for l in ps.splitlines() if len(l.split(None,2))==3]
    for __ in range(5): tree.update(int(pid) for pid,parent,cmd in rows if int(parent) in tree)
    if any(int(pid) in tree and '--type=renderer' in cmd for pid,parent,cmd in rows):break
   except (OSError,ValueError,AssertionError):pass
  time.sleep(1)
 else:raise RuntimeError('Desktop renderer and settings did not become ready')
 # Verify the live renderer and host persist together before quitting through the tray's authenticated endpoint.
 time.sleep(4);assert proc.poll() is None
 req=urllib.request.Request('http://127.0.0.1:17340/shutdown',data=b'{}',headers={'x-dsh-pet-token':info['token']})
 assert 'ERR_FILE_NOT_FOUND' not in Path('host.log').read_text(errors='replace')
 assert json.load(urllib.request.urlopen(req))['ok'];assert proc.wait(timeout=15)==0
 print('Native launcher, desktop renderer, settings and clean shutdown passed.')
finally:
 if 'info' not in locals():print('No host state was created')
 else:print('Host state present, port:',info.get('port'))
 import re
 for line in Path('host.log').read_text(errors='replace').splitlines()[-25:]:
  print(re.sub(r'https?://\S+|[A-Za-z0-9_-]{40,}', '[redacted]',line))
 if proc.poll() is None:proc.terminate()

