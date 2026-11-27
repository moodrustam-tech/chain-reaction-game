// Случайный поиск решений для уровня: node tools/search.mjs <levelId> [итераций]
// Помогает подобрать эталонные решения; в игру не входит.
import { LEVELS } from '../src/core/levels.js';
import { runToEnd } from '../src/core/sim.js';
import { SNAP_POS, SNAP_ANGLE } from '../src/core/parts.js';
import { inZones, validateParts } from '../src/core/rules.js';

const id = Number(process.argv[2]);
const fixed = JSON.parse(process.argv[4] || '[]'); // уже подобранные детали
const iters = Number(process.argv[3] || 3000);
const level = LEVELS.find((l) => l.id === id);

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const snap = (v, s) => Math.round(v / s) * s;

function randomParts() {
  const parts = [];
  for (let [type, n] of Object.entries(level.inventory)) {
    if (type === 'domino') continue;
    n -= fixed.filter((f) => f.type === type).length;
    for (let i = 0; i < n; i++) {
      let x, y;
      do {
        x = snap(20 + rnd() * 760, SNAP_POS);
        y = snap(20 + rnd() * 750, SNAP_POS);
      } while (!inZones(level, x, y));
      parts.push({ type, x, y, a: snap(-90 + rnd() * 180, SNAP_ANGLE) });
    }
  }
  return [...fixed, ...parts];
}

// Устойчивость: доля побед при сдвиге всех деталей на ±dx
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
const found = [];
for (let i = 0; i < iters; i++) {
  const parts = randomParts();
  if (!validateParts(level, parts)) continue;
  const sim = runToEnd(level, parts);
  if (sim.won) {
    const r = robustness(parts);
    found.push({ parts, r, step: sim.winStep });
    if (r >= 0.7) console.log(r.toFixed(2), sim.winStep, JSON.stringify(parts));
  }
}
found.sort((a, b) => b.r - a.r);
console.log('найдено', found.length, 'лучшие:');
for (const f of found.slice(0, 5)) console.log(f.r.toFixed(2), f.step, JSON.stringify(f.parts));
