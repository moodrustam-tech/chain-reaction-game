// Подбор решений для уровня (в т.ч. черновиков): node tools/design.mjs <id> [итераций] ['<json фиксированных деталей>'] [файл]
// Случайно расставляет детали из инвентаря (кроме домино — их ряды задаются фиксированно),
// ищет победы и оценивает устойчивость: долю побед при сдвиге деталей на ±5.
// Пишет в конце «плотность решений» — доля случайных расстановок, которые проходят уровень
// (чем меньше, тем труднее найти решение наугад; используется для упорядочивания уровней).
import { runToEnd } from '../src/core/sim.js';
import { SNAP_POS, SNAP_ANGLE } from '../src/core/parts.js';
import { inZones, validateParts } from '../src/core/rules.js';

const id = Number(process.argv[2]);
const iters = Number(process.argv[3] || 3000);
const fixed = JSON.parse(process.argv[4] || '[]');
const file = process.argv[5] || '../src/core/levels.js';
const { LEVELS } = await import(new URL(file, import.meta.url));
const level = LEVELS.find((l) => l.id === id);

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const snap = (v, s) => Math.round(v / s) * s;
const subset = process.env.SUBSET === '1'; // пробовать и неполные наборы деталей

function randomParts() {
  const parts = [];
  for (let [type, n] of Object.entries(level.inventory)) {
    if (type === 'domino') continue;
    n -= fixed.filter((f) => f.type === type).length;
    if (subset) n = Math.floor(rnd() * (n + 1));
    for (let i = 0; i < n; i++) {
      let x, y, k = 0;
      do {
        const z = level.zones[Math.floor(rnd() * level.zones.length)];
        x = snap(z.x0 + rnd() * (z.x1 - z.x0), SNAP_POS);
        y = snap(z.y0 + rnd() * (z.y1 - z.y0), SNAP_POS);
      } while (!inZones(level, x, y) && ++k < 100);
      // Конвейер едет по своей длине: 0° и 180° — разные направления, поэтому весь круг
      const span = type === 'conveyor' ? 360 : 180;
      parts.push({ type, x, y, a: type === 'magnet' || type === 'ball' ? 0 : snap(-span / 2 + rnd() * span, SNAP_ANGLE) });
    }
  }
  return [...fixed, ...parts];
}

function robustness(parts) {
  let ok = 0, total = 0;
  for (const dx of [-5, 0, 5]) for (const dy of [-5, 0, 5]) {
    total++;
    const moved = parts.map((p) => (fixed.includes(p) ? p : { ...p, x: p.x + dx, y: p.y + dy }));
    if (validateParts(level, moved) && runToEnd(level, moved).won) ok++;
  }
  return ok / total;
}

console.log('Без деталей:', runToEnd(level, []).won ? 'ПОБЕДА (плохо!)' : 'провал (хорошо)');
if (fixed.length) console.log('Только фиксированные:', runToEnd(level, fixed).won ? 'победа' : 'провал');
const found = [];
let valid = 0;
for (let i = 0; i < iters; i++) {
  const parts = randomParts();
  if (!validateParts(level, parts)) continue;
  valid++;
  const sim = runToEnd(level, parts);
  if (sim.won) found.push({ parts, step: sim.winStep });
}
for (const f of found) f.r = robustness(f.parts);
found.sort((a, b) => b.r - a.r || a.parts.length - b.parts.length);
console.log(`найдено ${found.length} из ${valid} допустимых (плотность ${(found.length / Math.max(1, valid)).toFixed(4)}), лучшие:`);
for (const f of found.slice(0, 8)) console.log(f.r.toFixed(2), f.step, JSON.stringify(f.parts));
// Минимальное число деталей среди найденных решений — для настройки звёзд (par)
const counts = [...new Set(found.map((f) => f.parts.length))].sort((a, b) => a - b);
for (const c of counts) {
  const best = found.filter((f) => f.parts.length === c)[0];
  console.log(`деталей ${c}: ${found.filter((f) => f.parts.length === c).length} шт., лучшее ${best.r.toFixed(2)} ${JSON.stringify(best.parts)}`);
}
