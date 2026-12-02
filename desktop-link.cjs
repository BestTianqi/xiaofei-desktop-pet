'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const priorities = { waiting: 6, error: 5, working: 4, thinking: 3, result: 2, success: 1 };

function appHome() { return process.env.DSH_HOME || path.join(os.homedir(), '.bigfish-desktop'); }

function linkEnabled(home = appHome()) {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, 'desktop-link.json'), 'utf8')).enabled === true;
  } catch (error) {
    // Older installations put the optional DSH adapter here.
    return error.code === 'ENOENT' && fs.existsSync(path.join(home, 'integrations', 'bigfish-desktop-link', 'package.json'));
  }
}

function setLinkEnabled(enabled, home = appHome()) {
  fs.mkdirSync(home, { recursive: true });
  const target = path.join(home, 'desktop-link.json');
  const temp = target + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ enabled: enabled === true }) + '\n');
  fs.renameSync(temp, target);
}

function connectionStatus(home = appHome()) {
  if (!linkEnabled(home)) return { connected: false, state: null };
  const directory = path.join(home, 'link');
  let best = null;
  let files;
  try { files = fs.readdirSync(directory); } catch { return { connected: false, state: null }; }
  for (const filename of files) {
    if (!/^[1-9]\d*\.json$/.test(filename)) continue;
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(directory, filename), 'utf8'));
      if (entry.version !== 1 || !Number.isFinite(entry.heartbeat) || Date.now() - entry.heartbeat > 16000) continue;
      if (entry.state !== null && !Object.hasOwn(priorities, entry.state)) continue;
      process.kill(Number.parseInt(filename, 10), 0);
      const rank = priorities[entry.state] || 0;
      if (!best || best.rank < rank || (best.rank === rank && best.changedAt < entry.changedAt)) {
        best = { rank, state: entry.state, changedAt: entry.changedAt };
      }
    } catch { /* A host may exit or replace its status while this directory is being read. */ }
  }
  return { connected: Boolean(best), state: best?.state ?? null };
}

function watch(home, change) {
  let previous = { connected: false, state: null };
  function tick() {
    const current = connectionStatus(home);
    if (previous.connected === current.connected && previous.state === current.state) return;
    change(current, previous);
    previous = current;
  }
  tick();
  const timer = setInterval(tick, 650);
  timer.unref();
  return () => clearInterval(timer);
}
module.exports = { connectionStatus, watch, linkEnabled, setLinkEnabled };
