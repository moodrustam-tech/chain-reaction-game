// Трассировка: node tools/trace.mjs <levelId> '<json parts>' [каждый N шаг]
import { LEVELS } from '../src/core/levels.js';
import { createSim, simFailed } from '../src/core/sim.js';
const level = LEVELS.find((l) => l.id === Number(process.argv[2]));
const parts = JSON.parse(process.argv[3] || '[]');
const every = Number(process.argv[4] || 20);
const sim = createSim(level, parts);
while (!sim.won && !simFailed(sim)) {
  sim.step();
  if (sim.steps % every === 0) console.log(sim.steps, sim.dynamics.map((b) => `${b.plugin.kind}(${b.position.x.toFixed(0)},${b.position.y.toFixed(0)},${(b.angle*57.3).toFixed(0)}°)`).join(' '));
}
console.log('итог: шаг', sim.steps, sim.won ? 'ПОБЕДА' : 'провал');
