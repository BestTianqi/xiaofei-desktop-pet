import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reduceWorkStatus, WorkStatusStore, goalUpdateAction } from './work-status.js';

export const name = 'bigfish-desktop-link';

// Publish the current state even when the desktop pet starts after DSH.
// Only the six work states leave the host. Messages, prompts and tool arguments stay in DSH.
export function apply(ctx) {
  ctx.effect(() => {
    const dir = path.join(os.homedir(), '.bigfish-desktop', 'link');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, process.pid + '.json');
    const store = new WorkStatusStore();
    const turns = new Map();
    const terminal = new Map();
    let sequence = 0;
    let previous = '';
    function publish(force = false) {
      const { state, ts } = store.snapshot();
      const signature = JSON.stringify([state, ts]);
      if (!force && signature === previous) return;
      try {
        fs.writeFileSync(file + '.tmp', JSON.stringify({ version: 1, state, changedAt: ts, heartbeat: Date.now() }));
        fs.renameSync(file + '.tmp', file);
        previous = signature;
      } catch (error) {
        ctx.logger?.warn?.('大肥鱼桌宠状态暂未同步：' + error.code);
      }
    }
    const off = ctx.on('session/event', (session, event) => {
      if (!event?.type) return;
      const id = session?.header?.id ?? session?.id;
      if (!id) return;
      if (event.type === 'turn/start') turns.set(id, {});
      const flags = turns.get(id);
      if (flags && event.type === 'user/message' && event.data?.source?.kind === 'goal') flags.goalRound = true;
      if (flags && event.type === 'tool/call' && event.data?.name === 'update_goal') {
        flags.closing = goalUpdateAction(String(event.data.arguments ?? ''));
      }
      const next = reduceWorkStatus(event, flags);
      if (!next && event.type !== 'turn/end') return;
      clearTimeout(terminal.get(id));
      terminal.delete(id);
      if (next) store.setState(id, next, ++sequence);
      else store.clear(id);
      if (event.type === 'turn/end') turns.delete(id);
      if (next === 'success' || next === 'error' || (next === 'result' && event.type === 'turn/end')) {
        terminal.set(id, setTimeout(() => {
          terminal.delete(id);
          store.clear(id);
          publish();
        }, 10000));
      }
      publish();
    });
    publish(true);
    const beat = setInterval(() => publish(true), 5000);
    beat.unref();
    return () => {
      off();
      clearInterval(beat);
      for (const timer of terminal.values()) clearTimeout(timer);
      for (const target of [file, file + '.tmp']) {
        try { fs.unlinkSync(target); } catch (error) { if (error.code !== 'ENOENT') ctx.logger?.warn?.(error.code); }
      }
    };
  });
}
