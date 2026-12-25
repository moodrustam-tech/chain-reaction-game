// Синтезированный звук через WebAudio — никаких внешних файлов.
// Шины (по скиллу audio-design): sfx → master, music → duck → master, master → лимитер → выход.
// Ползунки громкости меняют только шины; громкость слайдера возводится в квадрат,
// чтобы изменение было слышно по всей длине ползунка. 0 — полная тишина.
// Модуль не трогает хранилище: настройки хранит progress.js, а main.js передаёт их сюда.
let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let duckBus = null;
let noiseBuf = null; // один буфер шума на всю игру
let lastTimes = [];
const vol = { sfx: 0.8, music: 0.5 };
const MASTER = 0.5;
const MUSIC_LEVEL = 0.32; // музыка заметно тише звуков: она фон, а не главное

const gainOf = (v) => { const x = Math.min(1, Math.max(0, Number(v) || 0)); return x * x; };

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    music.ensure();
    return;
  }
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return;
  try { ctx = new AC(); } catch { ctx = null; return; }
  // Лимитер на мастере: много одновременных ударов домино не должны клиппировать
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = MASTER;
  master.connect(limiter);
  sfxBus = ctx.createGain();
  sfxBus.connect(master);
  duckBus = ctx.createGain();
  duckBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.connect(duckBus);
  applyVolumes();
  music.ensure();
}

function applyVolumes() {
  if (!ctx) return;
  sfxBus.gain.setTargetAtTime(gainOf(vol.sfx), ctx.currentTime, 0.02);
  musicBus.gain.setTargetAtTime(gainOf(vol.music) * MUSIC_LEVEL, ctx.currentTime, 0.05);
}

export function setVolumes({ sfx, music: m } = {}) {
  if (sfx !== undefined) vol.sfx = Math.min(1, Math.max(0, Number(sfx) || 0));
  if (m !== undefined) vol.music = Math.min(1, Math.max(0, Number(m) || 0));
  applyVolumes();
  music.ensure();
}
export function getVolumes() { return { ...vol }; }

// Свернули вкладку — освобождаем аудиоустройство; unlockAudio() вернёт его при следующем касании
export function suspendAudio() {
  music.stop();
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}
export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  music.ensure();
}

// Приглушить музыку под фанфары победы, затем плавно вернуть
function duck(seconds = 1.6) {
  if (!ctx) return;
  const t = ctx.currentTime;
  duckBus.gain.cancelScheduledValues(t);
  duckBus.gain.setTargetAtTime(0.25, t, 0.05);
  duckBus.gain.setTargetAtTime(1, t + seconds, 0.4);
}

// Ограничиваем количество одновременных звуков
function allow() {
  if (!ctx || vol.sfx <= 0 || ctx.state !== 'running') return false;
  const now = ctx.currentTime;
  lastTimes = lastTimes.filter((t) => now - t < 0.1);
  if (lastTimes.length > 6) return false;
  lastTimes.push(now);
  return true;
}

function tone({ type = 'sine', f0, f1 = f0, dur = 0.15, vol: v = 0.3, delay = 0, bus = sfxBus, attack = 0.01, at }) {
  const t = (at ?? ctx.currentTime) + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + 0.03);
  o.onended = () => { o.disconnect(); g.disconnect(); };
}

function noise({ dur = 0.2, vol: v = 0.2, freq = 800, q = 1 }) {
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
  f.Q.value = q;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t, Math.random() * 0.2, dur + 0.02);
  src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
}

// Небольшой разброс высоты и громкости, чтобы повторы не звучали «пулемётом»
const vary = (f, k = 0.05) => f * (1 - k + Math.random() * 2 * k);

// Мягкая палитра звуков: деревянные щелчки, «пуфы», колокольчики. Всё в одной тональности (до мажор).
export const sfx = {
  impact(speed, kinds = []) {
    if (!allow()) return;
    const list = Array.isArray(kinds) ? kinds : [];
    const v = Math.min(1, (Number(speed) || 0) / 12);
    if (list.includes('domino')) {
      tone({ type: 'triangle', f0: vary(900, 0.12), f1: 500, dur: 0.05, vol: 0.08 + 0.16 * v });
      noise({ dur: 0.03, vol: 0.05 + 0.08 * v, freq: 2500, q: 2 });
    } else if (list.includes('ball')) {
      tone({ type: 'sine', f0: vary(200 + 160 * v), f1: 80, dur: 0.12, vol: 0.12 + 0.25 * v });
    } else {
      tone({ type: 'sine', f0: vary(150), f1: 70, dur: 0.08, vol: 0.06 + 0.12 * v });
      noise({ dur: 0.05, vol: 0.03 + 0.06 * v, freq: 700 });
    }
  },
  bounce() {
    if (!allow()) return;
    tone({ type: 'sine', f0: 196, f1: 660, dur: 0.22, vol: 0.28 });
    tone({ type: 'triangle', f0: 392, f1: 1320, dur: 0.12, vol: 0.06 });
  },
  place() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(523), f1: 392, dur: 0.07, vol: 0.16 });
    noise({ dur: 0.03, vol: 0.05, freq: 1800, q: 2 });
  },
  pick() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(440), f1: 587, dur: 0.06, vol: 0.1 });
  },
  remove() {
    if (!allow()) return;
    tone({ type: 'sine', f0: 523, f1: 196, dur: 0.14, vol: 0.14 });
  },
  undo() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 659, f1: 440, dur: 0.09, vol: 0.12 });
  },
  tap() {
    if (!allow()) return;
    tone({ type: 'sine', f0: vary(880, 0.02), f1: 784, dur: 0.045, vol: 0.07 });
  },
  rotate() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: vary(659), f1: 698, dur: 0.045, vol: 0.1 });
  },
  denied() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 247, f1: 220, dur: 0.12, vol: 0.14 });
    tone({ type: 'triangle', f0: 233, f1: 208, dur: 0.14, vol: 0.12, delay: 0.1 });
  },
  start() {
    if (!allow()) return;
    tone({ type: 'triangle', f0: 262, f1: 523, dur: 0.2, vol: 0.14 });
    noise({ dur: 0.18, vol: 0.05, freq: 1400 });
  },
  star(i) {
    if (!ctx || vol.sfx <= 0) return;
    const f = [784, 988, 1175][i] || 1175;
    tone({ type: 'triangle', f0: f, dur: 0.35, vol: 0.18 });
    tone({ type: 'sine', f0: f * 2, dur: 0.25, vol: 0.05 });
  },
  // Неудача — мягкое «у-у», без укоризны
  fail() {
    if (!allow()) return;
    tone({ type: 'sine', f0: 392, f1: 349, dur: 0.22, vol: 0.14 });
    tone({ type: 'sine', f0: 330, f1: 294, dur: 0.35, vol: 0.14, delay: 0.2 });
  },
  win(goalType) {
    if (!ctx || vol.sfx <= 0) return;
    duck(2.2);
    if (goalType === 'cat') {
      tone({ type: 'triangle', f0: 600, f1: 950, dur: 0.16, vol: 0.12 });
      tone({ type: 'triangle', f0: 950, f1: 520, dur: 0.3, vol: 0.12, delay: 0.15 });
    } else if (goalType === 'button') {
      tone({ type: 'sine', f0: 1319, dur: 0.6, vol: 0.18 });
    } else {
      noise({ dur: 0.25, vol: 0.08, freq: 600 });
    }
    [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.3, vol: 0.18, delay: 0.25 + i * 0.1 }));
  },
};

// ---------- Фоновая музыка ----------
// Генеративная колыбельная-«механизм»: 4 аккорда по такту, мягкий бас, арпеджио пентатоники
// и тиканье «часового механизма». Планировщик заглядывает на 0,4 с вперёд (стандартный приём WebAudio),
// так что ритм ровный даже при подтормаживании вкладки. У каждой главы своя тональность и темп.
const THEMES = {
  menu: { root: 0, bpm: 84, chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]] },
  workshop: { root: 0, bpm: 88, chords: [[0, 4, 7], [5, 9, 12], [-3, 0, 4], [7, 11, 14]] },
  factory: { root: 5, bpm: 104, chords: [[0, 4, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]] },
  observatory: { root: -5, bpm: 72, chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [5, 9, 12, 16], [7, 11, 14, 17]] },
  garden: { root: 2, bpm: 96, chords: [[0, 4, 7], [7, 11, 14], [-3, 0, 4], [5, 9, 12]] },
  tower: { root: -3, bpm: 80, chords: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]] },
};
const midiHz = (n) => 440 * 2 ** ((n - 69) / 12);

const music = (() => {
  let theme = 'menu';
  let timer = 0;
  let nextTime = 0;
  let step = 0;
  let wanted = false;
  let quiet = false; // во время стройки — только пэд, во время пуска — полный ритм

  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const th = THEMES[theme] || THEMES.menu;
    const sixteenth = 60 / th.bpm / 4;
    while (nextTime < ctx.currentTime + 0.4) {
      const bar = Math.floor(step / 16) % th.chords.length;
      const s16 = step % 16;
      const chord = th.chords[bar];
      const base = 60 + th.root;
      const at = nextTime;
      if (s16 === 0) {
        // пэд: аккорд мягким треугольником
        for (const n of chord) tone({ type: 'triangle', f0: midiHz(base + n - 12), dur: sixteenth * 15, vol: 0.05, attack: 0.4, bus: musicBus, at });
        tone({ type: 'sine', f0: midiHz(base + chord[0] - 24), dur: sixteenth * 7, vol: 0.16, attack: 0.03, bus: musicBus, at });
      }
      if (s16 === 8) tone({ type: 'sine', f0: midiHz(base + chord[0] - 24 + 7), dur: sixteenth * 6, vol: 0.12, attack: 0.03, bus: musicBus, at });
      if (!quiet) {
        // арпеджио: ноты аккорда вверх-вниз, каждая вторая шестнадцатая
        if (s16 % 2 === 0) {
          const pat = [0, 1, 2, 1, 0, 2, 1, 2];
          const n = chord[pat[(s16 / 2) % pat.length]] + (s16 >= 8 ? 12 : 0);
          tone({ type: 'sine', f0: midiHz(base + n), dur: sixteenth * 1.8, vol: 0.06, attack: 0.005, bus: musicBus, at });
        }
        // «тик-так» механизма
        if (s16 % 4 === 0) tone({ type: 'triangle', f0: s16 % 8 === 0 ? 2093 : 1568, dur: 0.025, vol: 0.025, attack: 0.002, bus: musicBus, at });
      } else if (s16 === 4 || s16 === 12) {
        tone({ type: 'sine', f0: midiHz(base + chord[2]), dur: sixteenth * 4, vol: 0.035, attack: 0.05, bus: musicBus, at });
      }
      nextTime += sixteenth;
      step++;
    }
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = 0;
  }

  return {
    ensure() {
      const on = wanted && ctx && vol.music > 0 && ctx.state !== 'closed';
      if (!on) { stop(); return; }
      if (timer) return;
      nextTime = ctx.currentTime + 0.1;
      timer = setInterval(schedule, 100);
      schedule();
    },
    stop,
    play(name) {
      wanted = true;
      if (THEMES[name] && name !== theme) { theme = name; step = 0; }
      this.ensure();
    },
    setQuiet(q) { quiet = !!q; },
    get playing() { return !!timer; },
    get theme() { return theme; },
  };
})();

export { music };
