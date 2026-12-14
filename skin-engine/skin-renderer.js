'use strict';

const skinChoices = ['detective', '1883', 'idol', 'bunny'];
const danceVideos = {
  'follow-chorus': '关注塔菲谢谢喵 · 副歌短舞',
  follow: '关注塔菲谢谢喵 · 完整舞蹈',
};
const idleWhisperLines = [
  '刚才那支舞，小菲偷偷多练了一遍喵。',
  '小菲走了三步，还是没走出你的桌面。',
  '等你忙完，要不要看小菲转一圈？',
  '嘘，小菲听见键盘响了。',
  '今天的点心，想选草莓味的。',
  '这里视野真好，适合小菲放哨。',
  '刚想好要说什么，一眨眼又忘了喵。',
  '给小菲留一点位置，够踮脚就好。',
  '工作台收拾好了，锤子也摆正了。',
  '猜猜小菲下一把出石头还是布？',
  '偷偷伸个懒腰……被你看见啦。',
  '刚刚那个舞步，小菲这次踩准了！',
];
const outfitWhispers = {
  detective: ['线索找到了！是小菲刚掉的纽扣。', '放大镜擦亮了，今天查点什么？'],
  '1883': ['裙摆转起来的时候，金边会画一个圈。', '发条上好了，今天也准时到场喵。'],
  idol: ['一、二、三、四……这次没抢拍。', '第一排的位置，给你留好了。'],
  bunny: ['耳朵竖好了，小菲在听。', '猜猜先动的是左耳还是右耳？'],
};
const svgNamespace = 'http://www.w3.org/2000/svg';

function skinSvg(tag, attrs = {}) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

const feiMotions = {
  idle: ['待机眨眼', 200], wave: ['挥手', 130], dance: ['舞步', 145], eat: ['吃点心', 145],
  bow: ['鞠躬', 160], think: ['托腮', 185], cheer: ['欢呼', 125], walk: ['走路', 100],
  lift: ['拎起晃腿', 105], swing: ['空中摇摆', 80], tumble: ['甩出翻滚', 55],
  land: ['落地蹲起', 72], pat: ['摸摸头', 95], hammer: ['工地敲锤', 95],
};
const workMotions = {
  thinking: 'think', working: 'hammer', result: 'bow', waiting: 'walk', success: 'cheer', error: 'bow',
};
const clipFaces = {
  cry: ['Cry', '涙'], 'scared-at-school': ['Cry', '困る'], 'locked-in': ['困る'],
  'keeping-the-money': ['G18_Money', 'にやり'], 'coin-production': ['G18_Money', 'にやり'],
  'made-it': ['G17_CiYa', '笑い'], cheer: ['G17_CiYa', '笑い'],
  stare: ['真面目'], mama: ['怒り'], mood: ['困る'], look: ['びっくり'],
};
const faceFrames = [0, 1, ...Array(15).fill(2), 1, 0];
const faceLabels = {
  'まばたき':'眨眼', '笑い':'笑眼', 'ウィンク':'左眼眨眼', 'ウィンク右':'右眼眨眼',
  'ウィンク２':'左眼眨眼 Ⅱ', 'ｳｨﾝｸ２右':'右眼眨眼 Ⅱ', 'びっくり':'吃惊', '星目':'星星眼',
  'はぁと':'爱心眼', 'にやり':'坏笑', 'にやり２':'坏笑 Ⅱ', 'ぺろっ':'吐舌',
  'てへぺろ':'俏皮吐舌', 'てへぺろ２':'俏皮吐舌 Ⅱ', '真面目':'认真', '困る':'为难',
  'にこり':'微笑', '怒り':'生气', '涙':'泪眼', '照れ':'害羞', 'がーん':'大受打击',
  Cry:'哭脸', G17_CiYa:'龇牙笑', G18_Money:'贪财脸', Money:'金币眼', CiYa:'龇牙',
};
function skinGesture(sprite, name) {
  const animations = sprite.animations;
  const slots = animations.events?.workStatus || [];
  const currentSlot = S.WORK_STATUS_INDEX[sprite.workState];
  if (currentSlot !== undefined && [slots[currentSlot]].flat().includes(name)) return workMotions[sprite.workState];
  if (animations.idle.includes(name)) return 'idle';
  for (const [state, index] of Object.entries(S.WORK_STATUS_INDEX)) {
    if ([slots[index]].flat().includes(name)) return workMotions[state];
  }
  if (animations.moves?.actions?.some(action => action.name === name)) return 'walk';
  if (animations.clicks?.includes(name)) return 'wave';
  if (animations.drag?.includes(name)) return 'cheer';
  if (/舞|歌|琴|笛|旋转|摇摆|演奏|陀螺|荡秋千/.test(name)) return 'dance';
  if (/吃|喝|零食|火锅|讨糖/.test(name)) return 'eat';
  if (/礼仪|鞠躬|下蹲|叹气/.test(name)) return 'bow';
  if (/跳|抓|雀跃|庆祝|礼物|红包|烟花|抛|球|毽|生花/.test(name)) return 'cheer';
  if (/思考|记录|写|代码|张望|看|呆|魔方|棋|数|镜|审批/.test(name)) return 'think';
  if (/碎碎念|聊天|说|招手|挥手/.test(name)) return 'wave';
  return 'idle';
}

class DesktopWardrobe {
  constructor(sprite) {
    this.sprite = sprite;
    this.originalSideAllow = sprite.sideAllow;
    this.catalog = window.petSkin.catalog;
    this.clip = sprite.anim;
    this.cache = new Map();
    this.generation = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fei-cutout';
    this.canvas.width = this.canvas.height = 256;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    this.input = skinSvg('svg', { class: 'fei-input', viewBox: '0 0 96 96', 'aria-hidden': 'true' });
    this.figure = skinSvg('g');
    this.outline = skinSvg('path', { fill: 'transparent', 'pointer-events': 'fill' });
    this.figure.append(this.outline);
    this.input.append(this.figure);
    sprite.hit.append(this.canvas, this.input);
    this.updateTileSize();
    this.nextIdleAt = performance.now() + this.idleDelay();
    this.nextFaceAt = performance.now() + this.faceDelay();
    this.autoWhisper = window.petSkin.idleWhispers();
    this.whisperVoice = window.petSkin.whisperVoice();
    this.gain = window.petSkin.volume() / 100;
    this.unsubscribeVolume = window.petSkin.onVolume(level => {
      this.gain = level / 100;
      if (this.whisperAudio) this.whisperAudio.volume = this.gain;
      if (this.danceVideo) this.danceVideo.volume = this.gain;
    });
    this.sceneClips = new Map(window.petSkin.scenes.flatMap(scene => scene.lines.map(line => [line.text, line.id])));
    this.scheduleWhisper();
    this.unsubscribe = window.petSkin.onChange(key => this.apply(key));
    this.unsubscribeDialogue = window.petSkin.onDialogue((phase, text, duration) => {
      const wasThinking = this.dialoguePhase === 'thinking';
      this.dialoguePhase = phase;
      if (phase === 'thinking') {
        this.stopWhisperVoice();
        this.sprite.showWhisper('小菲思考中…', '', '', 600000, false);
      } else if (phase === 'speaking' || phase === 'text') {
        this.sprite.showWhisper(text, '', '', Math.max(7000, Number.isFinite(duration) ? duration : 0), false);
      } else if (wasThinking) {
        this.sprite.clearWhisper();
      }
      if (phase === 'text' || phase === 'idle') this.scheduleWhisper();
      if ((phase === 'text' || phase === 'speaking') && !this.manual && performance.now() >= this.nextFaceAt)
        this.showFace(this.catalog[this.key].expressions);
    });
    this.unsubscribeWorkbench = window.petSkin.onWorkbenchMenu(leaf => {
      if (leaf?.action === 'clip-expression') { this.reactToClip(leaf.clip); return; }
      if (leaf?.action === 'native-face' || leaf?.action === 'hold-face') {
        if (leaf.skin === this.key) this.selectFace(leaf);
        return;
      }
      if (leaf) sprite.onMenuAction(leaf);
      this.publishWorkbenchMenu();
    });
    this.onResize = () => this.reportPose();
    window.addEventListener('resize', this.onResize);
    this.apply(window.petSkin.current());
  }

  get name() {
    return '永雏小菲 · ' + this.catalog[this.key].label;
  }

  get dialogueBusy() {
    return this.dialoguePhase === 'thinking' || this.dialoguePhase === 'speaking';
  }

  updateTileSize() {
    this.tileSize = this.sprite.height * .84 * 256 / 218;
    this.sprite.hit.style.setProperty('--fei-size', this.tileSize + 'px');
    this.sprite.hit.style.setProperty('--fei-floor', this.tileSize * 239 / 256 + 'px');
  }

  resize(percent) {
    const s = this.sprite;
    if (!s.sizeSetting.choices.includes(percent) || percent === s.sizeSetting.value) return;
    const saved = window.petSkin.size(percent);
    if (saved.value !== percent) return;
    s.sizeSetting = saved;
    this.cancelGesture();
    s.stopThrow();
    s.stopMove();
    s.measureSize(percent);
    this.originalSideAllow = s.sideAllow;
    this.updateTileSize();
    if (this.visible) s.sideAllow = s.halfW - this.tileSize * (this.asset.video ? .5 : this.catalog[this.key].radius);
    s.el.style.left = s.margin.l + 'px';
    s.el.style.top = s.margin.t + 'px';
    s.el.style.setProperty('--pet-size', s.size + 'px');
    const font = S.resolveFontPx(s.font, s.size);
    s.el.style.setProperty('--dsh-pet-font-bubble', font.bubble + 'px');
    s.el.style.setProperty('--dsh-pet-font-tip', font.tip + 'px');
    s.stage.style.transform = 'translateY(' + s.bottomPad + 'px)';
    s.space = null;
    s.position();
    if (this.visible && s.customPos) this.place(s.pos.x, s.pos.y);
    if (this.asset?.video && this.asset.video === this.danceVideo) this.layoutDance();
    this.reportPose();
  }

  idleDelay() { return 18000 + Math.random() * 22000; }

  faceDelay() { return 4200 + Math.random() * 2600; }

  scheduleWhisper() {
    this.nextWhisperAt = performance.now() + 45000 + Math.random() * 45000;
  }

  sayLocalWhisper() {
    if (this.whisperOutfit !== this.key || !this.remainingWhispers?.length) {
      this.whisperOutfit = this.key;
      this.remainingWhispers = [...idleWhisperLines, ...outfitWhispers[this.key], ...this.sceneClips.keys()];
    }
    const line = S.pick(this.remainingWhispers, this.lastWhisper);
    this.remainingWhispers.splice(this.remainingWhispers.indexOf(line), 1);
    this.showWhisperLine(line);
  }

  randomInteraction() {
    if (this.whisperVoice && Math.random() < 0.5) {
      this.showWhisperLine(S.pick([...this.sceneClips.keys()], this.lastWhisper));
      return;
    }
    this.stopWhisperVoice();
    if (Math.random() < .32 && this.showFace(this.catalog[this.key].expressions)) return;
    this.lastRightClickMotion = S.pick(['wave', 'dance', 'eat', 'bow', 'think', 'cheer', 'pat', 'follow-chorus'], this.lastRightClickMotion);
    this.direct(this.lastRightClickMotion);
  }

  showWhisperLine(line) {
    this.stopWhisperVoice();
    this.lastWhisper = line;
    this.sprite.showWhisper(line, '', '', 7000, false);
    const clip = this.sceneClips.get(line);
    this.reactToClip(clip);
    if (clip && this.whisperVoice) {
      if (Object.hasOwn(danceVideos, this.manual?.motion)) this.direct('auto');
      this.whisperAudio = new Audio('./voice/' + clip + '.ogg');
      this.whisperAudio.volume = this.gain;
      this.whisperAudio.play().catch(() => {});
    }
    this.scheduleWhisper();
  }

  showFace(choices, ended = this.endedWhileDirect) {
    if (!choices?.length || this.disposed || this.carrying || this.flying ||
        this.sprite.frozen || this.sprite.dragState.active || this.remote || this.manual?.bench ||
        this.asset?.video) return false;
    const names = this.catalog[this.key].expressions;
    const available = choices.filter(name => names?.includes(name));
    if (!available.length) return false;
    const name = S.pick(available, this.lastFace);
    this.lastFace = name;
    this.setMotion('face-' + names.indexOf(name), faceFrames.length);
    this.endedWhileDirect = ended;
    this.nextFaceAt = performance.now() + this.faceDelay();
    return true;
  }

  selectFace(leaf) {
    const names = this.catalog[this.key].expressions;
    const toggle = leaf.action === 'hold-face';
    const expression = toggle ? this.faceSetting.expression : leaf.expression || S.pick(names, this.faceSetting.expression);
    this.faceSetting = window.petSkin.facePreference(this.key, toggle
      ? { holding: !leaf.holding } : { expression });
    this.requestedFace = null;
    if (this.faceSetting.holding || toggle) {
      if (this.manual?.motion.startsWith('face-')) this.releaseDirect(true);
      else this.refresh();
    } else if (!this.showFace([expression])) {
      this.requestedFace = [expression];
    }
    this.publishWorkbenchMenu();
  }

  reactToClip(clip) {
    const names = this.catalog[this.key]?.expressions;
    const name = clipFaces[clip]?.find(key => names?.includes(key));
    if (name && (!this.manual || this.manual.ambient || this.manual.motion.startsWith('face-')))
      this.showFace([name]);
  }

  stopWhisperVoice() {
    this.whisperAudio?.pause();
    this.whisperAudio = null;
  }

  toggleWhisperVoice() {
    this.whisperVoice = window.petSkin.whisperVoice(!this.whisperVoice);
    if (this.manual?.motion === 'follow-chorus' && this.danceVideo) this.danceVideo.muted = !this.whisperVoice;
    if (!this.whisperVoice) this.stopWhisperVoice();
  }

  whisperMenu() {
    return { label: '文字碎碎念', children: [
      { label: '说一句', action: 'local-whisper' },
      { label: '名场面点播', children: window.petSkin.scenes.map(scene => ({
        label: scene.label, children: scene.lines.map(line => ({ label: line.text, action: 'scene-whisper' })),
      })) },
      { label: (this.whisperVoice ? '✓ ' : '') + '名场面原声', action: 'toggle-whisper-voice' },
      { label: (this.autoWhisper ? '✓ ' : '') + '空闲时碎碎念', action: 'toggle-local-whisper' },
      { label: 'AI 生成一句', action: 'whisper' },
    ] };
  }

  toggleWhispers() {
    this.autoWhisper = window.petSkin.idleWhispers(!this.autoWhisper);
    this.scheduleWhisper();
  }

  workChanged(state) {
    if (state && (this.manual?.ambient || this.manual?.motion.startsWith('face-'))) {
      this.endedWhileDirect = false;
      this.releaseDirect();
    } else if (!this.manual) {
      this.refresh();
    }
  }

  tryIdleVariation(ended = false) {
    const s = this.sprite;
    if (this.disposed || this.manual || this.dialogueBusy || s.frozen || this.remote ||
        s.playback || s.pending || s.dragState.active || s.throwRef !== null || s.moveRef !== null ||
        s.menuOpen || s.chatOpen || (s.workState && !['success','error'].includes(s.workState))) return false;
    if (this.autoWhisper && performance.now() >= this.nextWhisperAt && !document.hidden &&
        !s.whisperOn && !s.bubbleOn && !s.workOn) this.sayLocalWhisper();
    if (this.manual) { this.endedWhileDirect = ended; return true; }
    if (this.faceSetting.holding) return false;
    if (performance.now() < this.nextIdleAt) {
      if (performance.now() < this.nextFaceAt) return false;
      if (!this.remainingIdleFaces.length) {
        this.remainingIdleFaces = [...this.catalog[this.key].expressions];
      }
      if (!this.showFace(this.remainingIdleFaces, ended)) return false;
      this.remainingIdleFaces.splice(this.remainingIdleFaces.indexOf(this.lastFace), 1);
      return true;
    }
    const choice = S.pick(['wave', 'bow', 'think', 'dance', 'cheer'], this.lastIdleMotion);
    this.lastIdleMotion = choice;
    this.direct(choice);
    this.manual.ambient = true;
    this.endedWhileDirect = ended;
    this.nextIdleAt = performance.now() + this.idleDelay();
    return true;
  }

  menu() {
    return {
      label: '角色与服装',
      children: skinChoices.map(key => ({
        label: (key === this.key ? '✓ ' : '') + ('永雏小菲 · ' + this.catalog[key].label),
        action: 'select-skin', skin: key,
      })),
    };
  }

  publishWorkbenchMenu() {
    window.petSkin.publishWorkbenchMenu(this.sprite.workbenchItems());
  }

  actionMenus() {
    const setting = this.sprite.sizeSetting;
    const sizeMenu = { label: '桌宠大小', children: setting.choices.map(percent => ({
      label: (percent === setting.value ? '✓ ' : '') + percent + '%',
      action: 'desktop-size', percent,
    })) };
    const expressions = this.catalog[this.key].expressions;
    const faceItem = (label, expression) => ({label, expression, skin: this.key, action: 'native-face',
      selected: !!expression && expression === this.faceSetting.expression});
    return [sizeMenu, {
      label: '原配布表情', children: [
        faceItem('随机表情', null),
        ...expressions.map(name => faceItem(faceLabels[name] || name.replace(/^Group(\d+)$/, '组合 $1'), name)),
        { label: '持续使用所选表情', action: 'hold-face', skin: this.key, holding: this.faceSetting.holding },
      ],
    }, {
      label: '小菲动作',
      children: [
        ...Object.entries(feiMotions).map(([motion, [label]]) => ({ label, action: 'fei-motion', motion })),
        ...Object.entries(danceVideos).map(([motion, label]) => ({ label, action: 'fei-motion', motion })),
        { label: '恢复自动状态', action: 'fei-motion', motion: 'auto' },
      ],

    }];
  }

  apply(key) {
    if (!skinChoices.includes(key) || this.key === key) return;
    this.cancelGesture();
    if (this.key) window.petSkin.benchCancel();
    this.pressedHead = false;
    const resume = this.manual && this.endedWhileDirect;
    this.manual = null;
    this.endedWhileDirect = false;
    this.key = key;
    this.faceSetting = window.petSkin.facePreference(key);
    this.requestedFace = null;
    this.remainingIdleFaces = [];
    if (this.sprite.wardrobe) this.publishWorkbenchMenu();
    this.face(this.sprite.facing);
    this.cache.clear();
    this.sprite.hit.setAttribute('aria-label', this.name);
    this.sprite.tip.textContent = this.name;
    this.refresh(true);
    if (resume) this.resumeStatus();
  }

  face(direction) {
    const facing = Object.hasOwn(danceVideos, this.manual?.motion) || this.catalog[this.key]?.frontFacing ? 'front' : direction;
    this.canvas.dataset.facing = facing;
    this.figure.setAttribute('transform', facing === 'right' ? 'translate(96 0) scale(-1 1)' : '');
    this.reportPose();
  }

  matrix() {
    const m = this.figure.getScreenCTM();
    return m && [m.a, m.b, m.c, m.d, m.e, m.f];
  }

  reportPose() {
    if (!this.visible) return;
    const matrix = this.matrix();
    if (matrix) window.petSkin.pose({ key: this.asset.key, motion: this.asset.motion, frame: this.frame, matrix: matrix.map(toScreen) });
  }

  hit(x, y) {
    if (this.visible) return skinHit.contains(this.asset.masks[this.frame], this.matrix(), x, y);
  }

  notePress(event) {
    this.pressedHead = this.visible && skinHit.contains(this.asset.masks[this.frame], this.matrix(), event.clientX, event.clientY, true);
    this.releaseDirect();
  }

  patHead(event) {
    if (!this.pressedHead || event.button !== 0) return false;
    this.pressedHead = false;
    this.direct('pat');
    return true;
  }

  beginCarry(drag) {
    if (!this.visible || drag.sling || drag.shortcut) return false;
    this.pressedHead = false;
    this.carrying = true;
    this.sprite.stage.style.transform = 'translateY(' + this.sprite.bottomPad + 'px)';
    this.setMotion('lift', Infinity);
    window.petSkin.benchStart(this.sprite.pet.id);
    return true;
  }

  updateCarry(trail, now) {
    if (!this.carrying) return;
    const first = trail.find(point => now - point.t <= 100);
    const last = trail[trail.length - 1];
    if (!first || last.t <= first.t) return;
    const speed = Math.hypot(last.x - first.x, last.y - first.y) * 1000 / (last.t - first.t);
    if (speed < 460) return;
    if (this.manual?.motion !== 'swing') this.setMotion('swing', Infinity);
    clearTimeout(this.swingTimer);
    this.swingTimer = setTimeout(() => {
      if (this.carrying) this.setMotion('lift', Infinity);
    }, 165);
  }

  endCarry(event) {
    if (!this.carrying) return false;
    this.carrying = false;
    clearTimeout(this.swingTimer);
    const released = event?.type === 'pointerup';
    const building = released && window.petSkin.benchDrop();
    if (!released) window.petSkin.benchCancel();
    const sprite = this.sprite;
    const velocity = released && !building && S.estimateReleaseVelocity(sprite.dragTrail, performance.now(), sprite.physics);
    sprite.dragTrail = [];
    if (building) {
      const d = sprite.dragState;
      this.place(d.petX + toLocal(event.screenX) - d.sx, d.petY + toLocal(event.screenY) - d.sy);
    } else {
      this.place(sprite.pos.x, sprite.pos.y);
    }
    if (building) this.setMotion('hammer', 36, true);
    else if (velocity) this.throwCarry(velocity);
    else if (released) this.setMotion('land', 12);
    else this.releaseDirect(true);
    return true;
  }

  // sprite.pos is relative to the desktop viewport, like WORK_AREAS; the transparent
  // Electron window can overhang an edge while the entire painted figure stays inside.
  place(x, y, lockedArea) {
    const s = this.sprite;
    const area = lockedArea && WORK_AREAS.includes(lockedArea)
      ? lockedArea
      : S.resolveRect(WORK_AREAS, x + s.halfW, y + s.halfH);
    if (area) {
      const radius = this.tileSize * (this.asset.video ? .5 : this.catalog[this.key].radius);
      const tileTop = s.bottomPad + s.height * 11 / 12 - this.tileSize * 239 / 256;
      x = Math.max(area.x - s.halfW + radius, Math.min(x, area.x + area.width - s.halfW - radius));
      y = Math.max(area.y - tileTop, Math.min(y, area.y + area.height - tileTop - this.tileSize));
    }
    s.sendBounds(x, y);
    s.customPos = { rx: (s.pos.x + s.halfW) / VIEW.w, ry: (s.pos.y + s.halfH) / VIEW.h };
    window.__dshPetDebug.lastDragRelease = { ...s.pos };
  }

  throwCarry(velocity) {
    const s = this.sprite;
    const start = { ...s.pos };
    const area = s.confineToScreen && S.resolveRect(WORK_AREAS, start.x + s.halfW, start.y + s.halfH);
    const speed = Math.hypot(velocity.vx, velocity.vy);
    const distance = Math.min(speed * .17, s.size * .72, 260);
    const dx = velocity.vx / speed * distance;
    const dy = velocity.vy / speed * distance;
    const height = Math.min(s.height * .17, distance * .24);
    const began = performance.now();
    this.flying = true;
    this.setMotion('tumble', Infinity);
    this.manual.spinDirection = Math.sign(velocity.vx);
    const step = now => {
      const t = Math.max(0, Math.min(1, (now - began) / 660));
      const travel = 1 - (1 - t) ** 2;
      s.throwState = t === 1 ? null : {
        vx: dx * 2 * (1 - t) / .66, vy: (dy * 2 * (1 - t) - 4 * height * (1 - 2 * t)) / .66,
      };
      this.place(start.x + dx * travel, start.y + dy * travel - 4 * height * t * (1 - t), area);
      if (t < 1) {
        s.throwRef = requestAnimationFrame(step);
        return;
      }
      s.throwRef = s.throwState = null;
      this.flying = false;
      this.setMotion('land', 12);
    };
    s.throwRef = requestAnimationFrame(step);
  }

  interruptFlight() {
    if (!this.flying) return;
    this.flying = false;
    cancelAnimationFrame(this.sprite.throwRef);
    this.sprite.throwRef = this.sprite.throwState = null;
    this.releaseDirect(true);
  }

  cancelGesture() {
    if (this.carrying) this.sprite.onPointerUp();
    if (this.flying) this.sprite.stopThrow();
  }

  stopDance() {
    const video = this.danceVideo;
    if (!video) return;
    this.danceVideo = null;
    this.sprite.hit.style.removeProperty('--fei-width');
    this.input.setAttribute('viewBox', '0 0 96 96');
    this.updateTileSize();
    const anchor = this.danceAnchor;
    this.danceAnchor = null;
    if (anchor && this.sprite.pos.x === anchor.rowX && this.sprite.pos.y === anchor.y) {
      this.sprite.sendBounds(anchor.x, anchor.y);
    }
    video.onended = video.onerror = null;
    if (this.videoCallback != null) video.cancelVideoFrameCallback(this.videoCallback);
    this.videoCallback = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  loadDance(key, motion) {
    const video = document.createElement('video');
    this.danceVideo = video;
    video.volume = this.gain;
    video.preload = 'auto';
    video.muted = motion === 'follow-chorus' && !this.whisperVoice;
    const ready = new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = video.onabort = () => reject(new Error('舞蹈读取中断'));
    });
    video.src = './fei-motion/quartet/' + motion + '.webm';
    return ready.then(() => ({
      key, motion, size: video.videoWidth, video,
      encoded: window.petSkin.masks(key, motion), masks: [], paths: [],
    }));
  }

  layoutDance() {
    const s = this.sprite;
    const area = S.resolveRect(WORK_AREAS, s.pos.x + s.halfW, s.pos.y + s.halfH);
    const ratio = skinHit.danceWidth / skinHit.danceCell;
    const tile = area ? Math.min(this.tileSize, area.width / ratio, area.height) : this.tileSize;
    const width = tile * ratio;
    s.hit.style.setProperty('--fei-width', width + 'px');
    s.hit.style.setProperty('--fei-size', tile + 'px');
    s.hit.style.setProperty('--fei-floor', tile * 239 / 256 + 'px');
    this.input.setAttribute('viewBox', '0 0 ' + skinHit.danceWidth + ' ' + skinHit.danceCell);
    if (area) {
      const x = s.pos.x, y = s.pos.y;
      const center = Math.max(area.x + width / 2, Math.min(area.x + area.width - width / 2, x + s.halfW));
      s.sendBounds(center - s.halfW, y);
      this.danceAnchor = {x, y, rowX: s.pos.x};
    }
  }

  load(key, motion) {
    if (Object.hasOwn(danceVideos, motion)) return this.loadDance(key, motion);
    if (this.cache.has(motion)) return this.cache.get(motion);
    const image = new Image();
    image.src = './fei-motion/' + key + '/' + motion + '.webp';
    const isFace = motion.startsWith('face-');
    if (isFace && this.lastFaceAsset !== motion) {
      this.cache.delete(this.lastFaceAsset);
      this.lastFaceAsset = motion;
    }
    const asset = image.decode().then(() => {
      const masks = window.petSkin.masks(key, motion).map(skinHit.decode);
      return { key, motion, image, size: image.naturalWidth / (isFace ? 3 : 4), masks, paths: masks.map(skinHit.path), isFace };
    });
    // Large decoded sheets stay bounded even after visiting every action.
    if (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(motion, asset);
    return asset;
  }

  currentMotion() {
    if (this.manual) return this.manual.motion;
    const motion = skinGesture(this.sprite, this.clip);
    if (motion === 'idle' && !this.remote && !this.sprite.playback && this.faceSetting.holding) {
      const index = this.catalog[this.key].expressions.indexOf(this.faceSetting.expression);
      if (index >= 0) return 'face-' + index;
    }
    return motion;
  }

  async refresh(restart = false) {
    const motion = this.currentMotion();
    const wanted = this.key + '/' + motion;
    if (!restart && this.wanted === wanted) return;
    this.stopDance();
    this.wanted = wanted;
    const generation = ++this.generation;
    clearTimeout(this.frameTimer);
    this.nextFrameDue = 0;
    if (!wanted) {
      this.hideFigure();
      return;
    }
    try {
      const asset = await this.load(this.key, motion);
      if (this.disposed || generation !== this.generation) return;
      this.asset = asset;
      if (asset.video) {
        asset.video.onended = () => {
          if (this.danceVideo === asset.video) this.releaseDirect(true);
        };
        asset.video.onerror = () => {
          if (this.danceVideo === asset.video) this.releaseDirect(true);
        };
      }
      const height = asset.video ? asset.size / 2 : asset.size;
      const width = asset.video ? height * skinHit.danceWidth / skinHit.danceCell : height;
      if (this.canvas.width !== width) this.canvas.width = width;
      if (this.canvas.height !== height) this.canvas.height = height;
      if (asset.video) this.layoutDance();
      this.visible = true;
      this.frame = asset.isFace && !this.manual ? 2 : 0;
      this.sprite.sideAllow = this.sprite.size / 2 - this.tileSize * (asset.video ? .5 : this.catalog[asset.key].radius);
      this.sprite.space = null;
      this.sprite.stage.classList.add('fei-active');
      this.canvas.dataset.skin = asset.key;
      this.canvas.dataset.motion = motion;
      if (asset.isFace) this.canvas.dataset.expression = this.catalog[this.key].expressions[Number(motion.slice(5))];
      else delete this.canvas.dataset.expression;
      this.face(this.sprite.facing);
      this.draw();
      this.scheduleFrame();
    } catch (error) {
      if (generation !== this.generation || this.disposed) return;
      console.warn('[desktop-skin] 图集加载失败', wanted, error);
      this.cache.delete(motion);
      this.wanted = null;
      this.manual = null;
      this.stopDance();
      this.hideFigure();
      if (Object.hasOwn(danceVideos, motion)) { this.resumeStatus(); this.refresh(true); }
      if (this.endedWhileDirect) this.resumeStatus();
      this.endedWhileDirect = false;
    }
  }

  hideFigure() {
    this.visible = false;
    this.asset = null;
    this.sprite.sideAllow = this.originalSideAllow;
    this.sprite.space = null;
    this.sprite.stage.classList.remove('fei-active');
    delete this.canvas.dataset.skin;
    delete this.canvas.dataset.expression;
    delete this.canvas.dataset.motion;
    delete this.canvas.dataset.frame;
    window.petSkin.pose(null);
  }

  draw() {
    const { image, size, paths } = this.asset;
    const frame = this.frame;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.asset.video) {
      const asset = this.asset;
      const tile = size / 2;
      for (let slot = 0; slot < 4; slot++) {
        this.ctx.drawImage(asset.video, (slot % 2) * tile, Math.floor(slot / 2) * tile, tile, tile,
          slot * tile * skinHit.danceStep / skinHit.danceCell, 0, tile, tile);
      }
      if (asset.maskFrame !== frame) {
        delete asset.masks[asset.maskFrame];
        delete asset.paths[asset.maskFrame];
        const mask = skinHit.danceMask(asset.encoded[frame]);
        asset.masks[frame] = mask;
        asset.paths[frame] = skinHit.path(mask);
        asset.maskFrame = frame;
      }
    } else {
      this.ctx.drawImage(image, (frame % 4) * size, Math.floor(frame / 4) * size, size, size, 0, 0, size, size);
    }
    this.canvas.dataset.frame = String(frame);
    this.outline.setAttribute('d', paths[frame]);
    this.reportPose();
  }

  scheduleFrame() {
    clearTimeout(this.frameTimer);
    const asset = this.asset;
    if (asset?.video && asset.video === this.danceVideo) {
      const video = asset.video;
      if (this.videoCallback != null) video.cancelVideoFrameCallback(this.videoCallback);
      if (this.paused) { video.pause(); return; }
      if (video.paused && !video.ended) video.play().catch(() => {
        if (this.danceVideo === video && !this.paused) this.releaseDirect(true);
      });
      const nextFrame = (_now, info) => {
        if (this.danceVideo !== video || this.paused || this.asset !== asset) return;
        this.frame = Math.min(asset.encoded.length - 1, Math.round(info.mediaTime * 15));
        this.draw();
        this.videoCallback = video.requestVideoFrameCallback(nextFrame);
      };
      this.videoCallback = video.requestVideoFrameCallback(nextFrame);
      return;
    }
    if (!this.visible || this.paused || this.wanted !== this.asset.key + '/' + this.asset.motion) return;
    const count = asset.masks.length;
    const heldFace = asset.isFace && !this.manual;
    const interval = heldFace ? 500 : asset.isFace ? 125 : feiMotions[asset.motion][1] * 12 / count;
    const now = performance.now();
    // Anchor to the cycle clock so the cost of drawing a large tile doesn't slow down the motion.
    this.nextFrameDue = this.nextFrameDue && this.nextFrameDue + interval > now
      ? this.nextFrameDue + interval : now + interval;
    this.frameTimer = setTimeout(() => {
      if (this.requestedFace && this.showFace(this.requestedFace)) { this.requestedFace = null; return; }
      if (!this.manual && (asset.motion === 'idle' || heldFace) && this.tryIdleVariation()) return;
      if (heldFace) { this.scheduleFrame(); return; }
      if (this.manual && (this.manual.framesLeft -= asset.isFace ? 1 : 12 / count) <= 0) {
        const follow = {pat: ['G17_CiYa', '笑い', '照れ', 'ウィンク'], land: ['びっくり', '困る'], eat: ['にこり', 'ぺろっ']}[asset.motion];
        if (follow && this.showFace(follow)) return;
        if (!asset.isFace && !this.manual.bench && performance.now() >= this.nextFaceAt &&
            Math.random() < .40 && this.showFace(this.catalog[this.key].expressions)) return;
        this.releaseDirect(true);
        return;
      }
      // The unmirrored tumble atlas runs clockwise. Mirroring reverses its on-screen spin.
      const forwardSpin = this.canvas.dataset.facing === 'right' ? -1 : 1;
      const reverse = this.manual?.spinDirection && this.manual.spinDirection !== forwardSpin;
      this.frame = asset.isFace ? faceFrames[faceFrames.length - this.manual.framesLeft] : (this.frame + (reverse ? count - 1 : 1)) % count;
      this.draw();
      this.scheduleFrame();
    }, this.nextFrameDue - now);
  }

  direct(motion) {
    if (this.disposed) return;
    this.cancelGesture();
    if (motion === 'auto') {
      if (this.manual) this.releaseDirect(true);
      else if (!this.remote) this.resumeStatus();
      return;
    }
    if (Object.hasOwn(danceVideos, motion)) this.stopWhisperVoice();
    else if (!Object.hasOwn(feiMotions, motion)) return;
    this.sprite.stopThrow();
    this.sprite.stopMove();
    const frames = motion === 'dance' || motion === 'hammer' ? 36 : motion === 'land' || motion === 'pat' ? 12 : 24;
    this.setMotion(motion, frames);
  }

  setMotion(motion, framesLeft, bench = false) {
    if (this.manual?.bench) window.petSkin.benchCancel();
    this.manual = { motion, framesLeft, bench };
    this.freeze(false);
    this.refresh(true);
  }

  releaseDirect(restore = false) {
    if (!this.manual) return;
    if (this.manual.bench) window.petSkin.benchCancel();
    this.manual = null;
    const ended = this.endedWhileDirect;
    this.endedWhileDirect = false;
    this.freeze(this.sprite.frozen);
    this.refresh(true);
    if (ended || (restore && !this.remote && !this.sprite.playback)) this.resumeStatus();
  }

  resumeStatus() {
    if (this.sprite.frozen || this.sprite.resumeWorkStatusAnim()) return;
    const idle = this.sprite.animations.idle;
    if (idle.length) this.sprite.playOnce(S.pick(idle, this.sprite.anim));
  }

  play(name, url) {
    if (this.disposed) return;
    if (this.manual?.ambient) {
      this.manual = null;
      this.endedWhileDirect = false;
    }
    this.clip = name;
    this.remote = Boolean(url);
    this.endedWhileDirect = false;
    this.freeze(false);
    this.refresh(!this.manual && !this.remote);
  }

  holdManualMotion() {
    if (this.manual) {
      this.endedWhileDirect = true;
      return true;
    }
    return false;
  }

  freeze(frozen) {
    if (this.paused === frozen) return;
    this.paused = frozen;
    this.nextFrameDue = 0;
    this.sprite.stage.classList.toggle('fei-frozen', frozen);
    this.scheduleFrame();
  }

  dispose() {
    this.stopWhisperVoice();
    this.disposed = true;
    this.stopDance();
    window.petSkin.benchCancel();
    this.carrying = this.flying = false;
    clearTimeout(this.swingTimer);
    this.generation++;
    clearTimeout(this.frameTimer);
    this.cache.clear();
    this.manual = null;
    this.unsubscribe();
    this.unsubscribeVolume();
    this.unsubscribeDialogue();
    this.unsubscribeWorkbench();
    window.removeEventListener('resize', this.onResize);
    this.hideFigure();
  }
}
