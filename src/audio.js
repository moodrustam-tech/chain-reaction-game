// Синтезированные звуки через WebAudio — никаких внешних файлов.
// Модуль не трогает хранилище: настройку звука хранит progress.js, а main.js передаёт её сюда.
let ctx = null;
let master = null;
let muted = false;
const MASTER = 0.45;
let noiseBuf = null; // один буфер шума на всю игру, а не новый на каждый звук
let lastTimes = [];

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { ctx = new AC(); } catch { ctx = null; return; }
  // Мастер-шина с запасом по громкости и компрессором-ограничителем:
  // много одновременных ударов домино не должны клиппировать
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER;
  master.connect(limiter);
}

// Свернули вкладку — освобождаем аудиоустройство; unlockAudio() вернёт его при следующем касании
export function suspendAudio() {
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = !!m;
  if (master) master.gain.value = m ? 0 : MASTER;
}

// Ограничиваем количество одновременных звуков
function allow() {
  if (!ctx || muted) return false;
  const now = ctx.currentTime;
  lastTimes = lastTimes.filter((t) => now - t < 0.1);
  if (lastTimes.length > 6) return false;
  lastTimes.push(now);
  return true;
}

function tone({ type = 'sine', f0, f1 = f0, dur = 0.15, vol = 0.3, delay = 0 }) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.2, freq = 800 }) {
  if (!noiseBuf) {
    const len = Math.floor(ctx.sampleRate * 0.5);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.2, dur + 0.02);
}

// Небольшой разброс высоты, чтобы повторяющиеся звуки не звучали «пулемётом»
const vary = (f, k = 0.06) => f * (1 - k + Math.random() * 2 * k);

export const sfx = {
  impact(speed, kinds) {
    if (!allow()) return;
    const v = Math.min(1, speed / 12);
    if (kinds.includes('domino')) {
      tone({ type: 'triangle', f0: 700 + Math.random() * 300, f1: 400, dur: 0.06, vol: 0.12 + 0.2 * v });
    } else if (kinds.includes('ball')) {
      tone({ type: 'sine', f0: 220 + 200 * v, f1: 90, dur: 0.12, vol: 0.15 + 0.3 * v });
    } else {
      tone({ type: 'square', f0: 160, f1: 60, dur: 0.08, vol: 0.06 + 0.12 * v });
    }
  },
  bounce() {
    if (!allow()) return;
    tone({ type: 'sine', f0: 180, f1: 620, dur: 0.25, vol: 0.35 });
  },
  place() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(520), f1: 380, dur: 0.07, vol: 0.18 });
  },
  pick() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(420), f1: 560, dur: 0.06, vol: 0.12 });
  },
  remove() {
    if (!allow()) return;
    tone({ type: 'sine', f0: 500, f1: 180, dur: 0.12, vol: 0.16 });
  },
  undo() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 600, f1: 420, dur: 0.09, vol: 0.14 });
  },
  tap() {
    if (!allow()) return;
    tone({ type: 'sine', f0: vary(880, 0.03), f1: 660, dur: 0.04, vol: 0.08 });
  },
  star(i) {
    if (!ctx || muted) return;
    tone({ type: 'triangle', f0: [784, 988, 1175][i] || 1175, dur: 0.25, vol: 0.2 });
  },
  rotate() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(640), f1: 700, dur: 0.05, vol: 0.12 });
  },
  start() {
    if (!allow()) return;
    tone({ type: 'sawtooth', f0: 200, f1: 400, dur: 0.18, vol: 0.12 });
    noise({ dur: 0.15, vol: 0.08, freq: 1200 });
  },
  fail() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 392, f1: 370, dur: 0.18, vol: 0.2 });
    tone({ type: 'triangle', f0: 330, f1: 300, dur: 0.18, vol: 0.2, delay: 0.18 });
    tone({ type: 'triangle', f0: 262, f1: 200, dur: 0.4, vol: 0.2, delay: 0.36 });
  },
  win(goalType) {
    if (!ctx || muted) return;
    if (goalType === 'cat') {
      tone({ type: 'sawtooth', f0: 500, f1: 900, dur: 0.18, vol: 0.12 });
      tone({ type: 'sawtooth', f0: 900, f1: 450, dur: 0.35, vol: 0.12, delay: 0.17 });
    } else if (goalType === 'button') {
      tone({ type: 'sine', f0: 1320, dur: 0.6, vol: 0.25 });
    }
    [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.22, vol: 0.22, delay: 0.25 + i * 0.1 }));
  },
};
