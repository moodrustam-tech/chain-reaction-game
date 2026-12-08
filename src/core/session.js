// Ход игры без DOM: стройка ↔ пуск, таймер экрана победы, история для «Отменить».
// main.js только рисует и передаёт ввод; вся логика состояний здесь, поэтому её можно
// проверить в Node (см. tests/verify.mjs).
import { createSim, simFailed, STEP_MS } from './sim.js';
import { inZones, findOverlaps } from './rules.js';
import { starsFor } from './stars.js';

export const WIN_SCREEN_DELAY = 1.4; // секунд между победой и экраном победы
const MAX_STEPS_PER_FRAME = 5; // защита от «спирали смерти» после долгого кадра
const UNDO_LIMIT = 50;

const cloneParts = (parts) => parts.map((p) => ({ type: p.type, x: p.x, y: p.y, a: p.a || 0 }));

export function createSession(levels) {
  const s = {
    levels,
    levelIdx: 0,
    parts: [],
    mode: 'build', // 'build' | 'run'
    sim: null,
    invalid: new Set(),
    acc: 0,
    finished: false,
    winTimer: 0, // > 0 — ждём, чтобы показать экран победы
    result: null, // { stars, secs } последней победы
    undoStack: [],
    attempt: 0, // номер попытки; растёт при каждом пуске и сбросе

    get level() { return levels[s.levelIdx]; },

    loadLevel(idx, parts = []) {
      s.levelIdx = idx;
      s.parts = cloneParts(parts);
      s.undoStack = [];
      s.toBuild();
    },

    // Возврат к стройке (сброс попытки или смена уровня)
    toBuild() {
      s.mode = 'build';
      s.finished = false;
      s.winTimer = 0; // старый экран победы не должен всплыть в новой попытке
      s.result = null;
      s.acc = 0;
      s.attempt++;
      s.rebuild();
    },

    // Пересобрать стройку и проверить детали; вызывать после каждого изменения parts
    rebuild() {
      destroySim(s.sim);
      s.sim = createSim(s.level, s.parts);
      const bad = findOverlaps(s.level, s.parts, s.sim);
      s.parts.forEach((p, i) => { if (!inZones(s.level, p.x, p.y)) bad.add(i); });
      s.invalid = bad;
    },

    // Возвращает true, если пуск начался
    startRun() {
      if (s.mode !== 'build' || s.invalid.size) return false;
      destroySim(s.sim);
      s.mode = 'run';
      s.sim = createSim(s.level, s.parts);
      s.acc = 0;
      s.finished = false;
      s.winTimer = 0;
      s.result = null;
      s.attempt++;
      return true;
    },

    // --- Отмена ---
    snapshot() { return cloneParts(s.parts); },
    // Запомнить состояние ДО изменения (если оно действительно меняется — см. commit)
    pushUndo(before = s.snapshot()) {
      s.undoStack.push(before);
      if (s.undoStack.length > UNDO_LIMIT) s.undoStack.shift();
    },
    canUndo() { return s.mode === 'build' && s.undoStack.length > 0; },
    undo() {
      if (!s.canUndo()) return false;
      s.parts = s.undoStack.pop();
      s.rebuild();
      return true;
    },

    /**
     * Продвинуть игру на dt секунд реального времени.
     * onSimEvents(events) вызывается после каждого шага физики (звук, частицы).
     * Возвращает список событий интерфейса: 'win', 'fail', 'showWin'.
     */
    tick(dt, onSimEvents) {
      const out = [];
      if (s.mode === 'run' && !s.finished) {
        s.acc += dt * 1000;
        let n = 0;
        while (s.acc >= STEP_MS && n < MAX_STEPS_PER_FRAME) {
          s.sim.step();
          if (onSimEvents && s.sim.events.length) onSimEvents(s.sim.events);
          s.acc -= STEP_MS;
          n++;
          if (s.sim.won && s.sim.winStep === s.sim.steps - 1) {
            s.result = { stars: starsFor(s.level, s.parts.length), secs: s.sim.winStep * STEP_MS / 1000 };
            s.winTimer = WIN_SCREEN_DELAY;
            out.push('win');
          }
          if (simFailed(s.sim)) {
            s.finished = true;
            out.push('fail');
            break;
          }
          if (s.sim.won && s.sim.steps > s.sim.winStep + 180) { s.finished = true; break; }
        }
        if (n === MAX_STEPS_PER_FRAME) s.acc = 0;
      }
      if (s.winTimer > 0) {
        s.winTimer -= dt;
        if (s.winTimer <= 0) {
          s.winTimer = 0;
          if (s.mode === 'run' && s.result) out.push('showWin');
        }
      }
      return out;
    },
  };
  return s;
}

// Освободить мир Matter: снять обработчики и тела, чтобы старые попытки не копились в памяти
export function destroySim(sim) {
  if (!sim || sim.destroyed) return;
  sim.destroy();
}
