'use strict';

const fs = require('node:fs');

const MINUTE = 60_000;
const WATER_INTERVAL = 45 * MINUTE;

function remaining(until) {
  const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function readReminders(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[BigFishDesktop] 读取提醒失败', error.message);
  }
  const session = data?.session;
  const validSession = session && ['focus', 'break'].includes(session.kind) &&
    Number.isSafeInteger(session.until) && session.until > 0;
  return {
    session: validSession ? session : null,
    waterAt: Number.isSafeInteger(data?.waterAt) && data.waterAt > 0 ? data.waterAt : null,
  };
}

function createReminders(file, notify) {
  let state = readReminders(file);
  let timer;

  function schedule() {
    clearTimeout(timer);
    const deadlines = [state.session?.until, state.waterAt].filter(Boolean);
    if (deadlines.length) {
      const delay = Math.min(...deadlines) - Date.now();
      timer = setTimeout(checkDue, Math.max(0, Math.min(2_147_483_647, delay)));
    }
  }

  function save(next) {
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next), 'utf8');
    fs.renameSync(tmp, file);
    state = next;
    schedule();
  }

  function checkDue() {
    const now = Date.now();
    const messages = [];
    const next = { ...state };
    if (state.session && state.session.until <= now) {
      messages.push(state.session.kind === 'focus' ? '专注时间到了，起来活动一下吧。' : '休息结束，可以开始下一段专注了。');
      next.session = null;
    }
    if (state.waterAt && state.waterAt <= now) {
      messages.push('喝口水吧。');
      next.waterAt = now + WATER_INTERVAL;
    }
    if (!messages.length) return schedule();
    try {
      save(next);
    } catch (error) {
      console.error('[BigFishDesktop] 保存提醒失败', error.message);
      clearTimeout(timer);
      timer = setTimeout(checkDue, MINUTE);
      return;
    }
    notify(messages.join('\n'));
  }

  schedule();
  return {
    checkDue,
    get sessionLabel() {
      if (!state.session) return '专注与休息';
      const name = state.session.kind === 'focus' ? '专注' : '休息';
      return name + '剩余 ' + remaining(state.session.until);
    },
    get waterLabel() {
      return state.waterAt ? '下次喝水 ' + remaining(state.waterAt) : '每 45 分钟提醒喝水';
    },
    get sessionActive() { return Boolean(state.session); },
    get waterActive() { return Boolean(state.waterAt); },
    startSession(kind, minutes) {
      save({ ...state, session: { kind, until: Date.now() + minutes * MINUTE } });
    },
    cancelSession() { save({ ...state, session: null }); },
    setWater(enabled) { save({ ...state, waterAt: enabled ? Date.now() + WATER_INTERVAL : null }); },
  };
}

module.exports = { createReminders };
