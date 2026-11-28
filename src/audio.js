// Синтезированные звуки через WebAudio — никаких внешних файлов.
// Модуль не трогает хранилище: настройку звука хранит progress.js, а main.js передаёт её сюда.
let ctx = null;
let master = null;
let muted = false;
let lastTimes = [];

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = !!m;
  if (master) master.gain.value = m ? 0 : 0.5;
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
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start();
}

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
    tone({ type: 'triangle', f0: 520, f1: 380, dur: 0.07, vol: 0.18 });
  },
  rotate() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 640, f1: 700, dur: 0.05, vol: 0.12 });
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
