// Перебор рядов домино для уровня: node tools/search-domino.mjs <levelId> <yСтояния>
import { LEVELS } from '../src/core/levels.js';
import { runToEnd } from '../src/core/sim.js';
const level = LEVELS.find((l) => l.id === Number(process.argv[2]));
const y = Number(process.argv[3]);
const max = level.inventory.domino;
const res = [];
for (let n = 2; n <= max; n++) for (let x0 = 230; x0 <= 420; x0 += 5) for (let gap = 30; gap <= 60; gap += 5) {
  const parts = [];
  for (let i = 0; i < n; i++) parts.push({ type: 'domino', x: x0 + i * gap, y, a: 0 });
  if (parts[n - 1].x > 490) continue;
  const sim = runToEnd(level, parts);
  if (sim.won) res.push({ n, x0, gap, step: sim.winStep });
}
console.log('без деталей:', runToEnd(level, []).won);
console.log(res.length, JSON.stringify(res.slice(0, 60)));
// устойчивость: каждый вариант со сдвигом отдельных костяшек на ±5
for (const r of res.filter((r) => r.step > 0)) {
  let ok = 0, tot = 0;
  for (let k = 0; k < r.n; k++) for (const d of [-5, 5]) {
    const parts = [];
    for (let i = 0; i < r.n; i++) parts.push({ type: 'domino', x: r.x0 + i * r.gap + (i === k ? d : 0), y, a: 0 });
    tot++; if (runToEnd(level, parts).won) ok++;
  }
  console.log(r.n, r.x0, r.gap, r.step, (ok / tot).toFixed(2));
}
