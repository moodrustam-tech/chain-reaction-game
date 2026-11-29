// Оценка сложности уровней: насколько «прощает» уровень неточность игрока.
// Каждую деталь эталонного решения сдвигаем на ±10/±20 по осям и поворачиваем на ±15°,
// и считаем долю вариантов, которые всё ещё проходят уровень. Чем меньше доля и больше деталей —
// тем сложнее. Запуск: node tools/difficulty.mjs
import { LEVELS } from '../src/core/levels.js';
import { runToEnd } from '../src/core/sim.js';
import { validateParts } from '../src/core/rules.js';

const OFFS = [];
for (const dx of [-20, -10, 0, 10, 20]) for (const dy of [-20, -10, 0, 10, 20]) for (const da of [-15, 0, 15]) OFFS.push([dx, dy, da]);

const rows = [];
for (const [n, level] of LEVELS.entries()) {
  let ok = 0, total = 0;
  level.solution.forEach((_, k) => {
    for (const [dx, dy, da] of OFFS) {
      if (!dx && !dy && !da) continue;
      const parts = level.solution.map((p, i) => (i === k ? { ...p, x: p.x + dx, y: p.y + dy, a: p.a + da } : p));
      if (!validateParts(level, parts)) continue;
      total++;
      if (runToEnd(level, parts).won) ok++;
    }
  });
  const tol = total ? ok / total : 0;
  const types = Object.keys(level.inventory).length;
  // Грубая шкала 0..10: неточность прощается хуже, деталей и типов больше — сложнее
  const score = (1 - tol) * 6 + Math.min(level.solution.length, 7) * 0.35 + types * 0.5;
  rows.push({ n: n + 1, id: level.id, name: level.name, chapter: level.chapter, parts: level.solution.length, types, tol, score });
}
for (const r of rows) {
  console.log(`${String(r.n).padStart(2)}. [гл.${r.chapter ?? '-'}] ${r.name.padEnd(18)} деталей ${r.parts}, типов ${r.types}, прощает ${(r.tol * 100).toFixed(0).padStart(3)}% → сложность ${r.score.toFixed(1)}`);
}
