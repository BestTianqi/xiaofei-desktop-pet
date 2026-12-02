"""Exercise the real Windows startup flow with isolated mutexes, home and release feed."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CSC = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
HELPER = Path("runtime/pet/runtime/electron-helper")
ASSET = "Xiaofei-Desktop-Portable-x64.zip"
NEXT = "99.0.0"


def compile_app(folder, source, target):
    code = folder / (target.stem + ".cs")
    code.write_text(source, "utf-8-sig")
    subprocess.run([str(CSC), "/nologo", "/target:winexe", "/reference:System.Windows.Forms.dll",
                    "/out:" + str(target), str(code)], check=True)


def test(tmp):
    env = {**os.environ, "XIAOFEI_TEST_DIR": str(tmp)}
    install, home = tmp / "小菲桌宠", tmp / "home"
    data = home / "dsh-pet"
    data.mkdir(parents=True)
    (install / HELPER).mkdir(parents=True)
    suffix = uuid.uuid4().hex
    source = (ROOT / "Launcher.cs").read_text("utf-8").replace(
        'Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".bigfish-desktop")',
        '@"' + str(home) + '"').replace("BigFishDesktop.", "XiaofeiTest." + suffix + ".").replace(
        "XiaofeiDesktop.Recall.", "XiaofeiTest.Recall." + suffix + ".")
    binary = install / "小菲桌宠.exe"
    compile_app(tmp, source.replace("internal static class Launcher",
                '[assembly: AssemblyVersion("1.2.0.0")]\ninternal static class Launcher'), binary)
    # Junction to the original Electron distribution. The test only reads its binary/resources.
    subprocess.run(["cmd", "/c", "mklink", "/J", str(install / "runtime/electron"),
                    str(ROOT / "小菲桌宠/runtime/electron")], check=True, stdout=subprocess.DEVNULL)
    for name in ("desktop-recall.cjs", "index.html", "main.js"):
        (install / HELPER / name).touch()
    (install / HELPER / "desktop-version.json").write_text('{"version":"1.2.0"}')
    (install / "runtime/desktop-default.json").write_text("{}")
    host = install / "runtime/pet/lib/standalone.js"
    host.parent.mkdir()
    host.write_text(r"""
const fs=require('fs'),path=require('path'),net=require('net');
const tmp=process.env.XIAOFEI_TEST_DIR;
fs.appendFileSync(path.join(tmp,'hosts.log'),'local\n');
if (fs.existsSync(path.join(tmp,'hold'))) {
  const s=net.createServer(socket=>{socket.end('OK\n');s.close();});
  s.listen('\\\\.\\pipe\\'+process.env.XIAOFEI_RECALL_PIPE,()=>console.error('[xiaofei-pet-ready]'));
} else console.error('[xiaofei-pet-ready]');
""")
    updater = (ROOT / "desktop-updates.cjs").read_text("utf-8")
    # Substitute only the network transport in the temporary copy.
    (install / HELPER / "desktop-updates.cjs").write_text(updater.replace(
        "checkAtStartup(process.argv[3], fetch)", "checkAtStartup(process.argv[3], require(process.env.XIAOFEI_TEST_DIR + '/fetch.cjs'))"), "utf-8")
    (tmp / "fetch.cjs").write_text("""
const fs=require('fs'),path=require('path');
module.exports=async url=>{
  const dir=process.env.XIAOFEI_TEST_DIR, fixture=JSON.parse(fs.readFileSync(path.join(dir,'feed.json')));
  fs.appendFileSync(path.join(dir,'requests.log'),url+'\\n');
  if(fixture==='offline') throw Error('offline');
  if(url==='https://api.github.com/repos/BestTianqi/xiaofei-desktop-pet/releases/latest') return Response.json(fixture);
  if(url!==fixture.assets[0].browser_download_url) throw Error('unexpected download');
  return new Response(fs.readFileSync(path.join(dir,fixture.assets[0].name)));
};
""")
    target = tmp / "new.exe"
    compile_app(tmp, '''
using System; using System.IO;
[assembly:System.Reflection.AssemblyVersion("99.0.0.0")]
class Pet { static void Main() {
    File.WriteAllLines(Path.Combine(Environment.GetEnvironmentVariable("XIAOFEI_TEST_DIR"),"latest.log"),
        new[] {Environment.GetEnvironmentVariable("XIAOFEI_ORIGINAL_LAUNCHER"), Environment.GetEnvironmentVariable("XIAOFEI_UPDATE_CHECKED_FOR")});
} }''', target)
    payload = tmp / ASSET
    with zipfile.ZipFile(payload, "w") as archive:
        archive.write(target, "小菲桌宠/小菲桌宠.exe")
        archive.writestr("小菲桌宠/" + HELPER.as_posix() + "/desktop-version.json", json.dumps({"version": NEXT}))
    asset = {"name": ASSET, "browser_download_url":
             f"https://github.com/BestTianqi/xiaofei-desktop-pet/releases/download/v{NEXT}/{ASSET}",
             "size": payload.stat().st_size, "digest": "sha256:" + hashlib.sha256(payload.read_bytes()).hexdigest()}
    release = {"tag_name": "v" + NEXT, "assets": [asset]}
    channel = data / "updates/win32-x64"
    config = data / "main-config.jsonc"
    config.write_text('{"private":"fixture"}')
    requests, hosts = tmp / "requests.log", tmp / "hosts.log"

    def run(feed):
        (tmp / "feed.json").write_text(json.dumps(feed))
        subprocess.run([str(binary)], env=env, timeout=25, check=True)

    run("offline")
    run({"tag_name": "v1.2.0", "assets": []})
    run({**release, "assets": [{**asset, "digest": "sha256:" + "0" * 64}]})
    assert not (channel / "active").exists()
    assert not list(channel.glob(".stage-*"))
    (data / "automatic-updates-off").touch()
    previous = requests.read_bytes()
    run(release)
    assert requests.read_bytes() == previous
    assert hosts.read_text().splitlines() == ["local"] * 4
    # The duplicate reaches the original launcher's recall pipe, without another host or check.
    (tmp / "hold").touch()
    first = subprocess.Popen([str(binary)], env=env)
    try:
        for _ in range(100):
            if len(hosts.read_text().splitlines()) == 5:
                break
            time.sleep(.05)
        run(release)
        assert first.wait(timeout=10) == 0
        assert len(hosts.read_text().splitlines()) == 5 and requests.read_bytes() == previous
    finally:
        if first.poll() is None:
            first.kill()
    (tmp / "hold").unlink()
    (data / "automatic-updates-off").unlink()
    run(release)
    started = tmp / "latest.log"
    for _ in range(100):
        if started.exists() and len(started.read_text(encoding="utf-8-sig").splitlines()) == 2:
            break
        time.sleep(.05)
    original, forwarded = started.read_text(encoding="utf-8-sig").splitlines()
    assert Path(original).samefile(binary), (original, binary)
    assert Path(forwarded) == channel / NEXT / "小菲桌宠/小菲桌宠.exe"
    assert (channel / "active").read_text() == NEXT and len(hosts.read_text().splitlines()) == 5
    assert config.read_text() == '{"private":"fixture"}'
    print("Cold launch selected freshly verified update; offline, current, corrupt, opt-out, recall and private settings passed.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="xiaofei-startup-") as work:
        test(Path(work))
