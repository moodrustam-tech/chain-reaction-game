// «Прощение» уровня глазами новичка: все детали эталонного решения сразу сдвигаем
// на случайные ±30 по осям и поворачиваем на ±20° (поворачиваемые детали), и считаем,
// какая доля таких «неаккуратных» решений всё ещё проходит уровень.
// Запуск: node tools/forgiveness.mjs [число попыток на уровень, по умолчанию 120]
import { LEVELS } from '../src/core/levels.js';
import { runToEnd } from '../src/core/sim.js';
import { validateParts } from '../src/core/rules.js';

export function forgiveness(level, samples = 120, seed = 1) {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  const snap = (v, k) => Math.round(v / k) * k;
  let ok = 0, total = 0;
  for (let n = 0; n < samples; n++) {
    const parts = level.solution.map((p) => ({
      ...p,
      x: p.x + snap(rnd() * 30, 5),
      y: p.y + snap(rnd() * 30, 5),
      a: p.type === 'ball' ? p.a : p.a + snap(rnd() * 20, 5),
    }));
    if (!validateParts(level, parts)) continue;
    total++;
    if (runToEnd(level, parts).won) ok++;
  }
  return total ? ok / total : 0;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('forgiveness.mjs')) {
  const N = Number(process.argv[2]) || 120;
  for (const [i, level] of LEVELS.entries()) {
    const f = forgiveness(level, N);
    console.log(`${String(i + 1).padStart(2)}. [гл.${level.chapter}] ${level.name.padEnd(18)} прощает ${(f * 100).toFixed(0).padStart(3)}%`);
  }
}
