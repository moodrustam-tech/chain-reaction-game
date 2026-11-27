// Headless-проверка уровней: npm test
// 1) эталонное решение корректно (инвентарь, зоны, без пересечений) и проходит уровень;
// 2) без деталей уровень не проходится;
// 3) симуляция детерминирована (два прогона дают одинаковый результат);
// 4) решение переживает кодирование в ссылку и обратно и проходит уровень после декодирования.
import { LEVELS } from '../src/core/levels.js';
import { runToEnd, createSim } from '../src/core/sim.js';
import { validateParts } from '../src/core/rules.js';
import { encodeParts, decodeParts, buildHash, parseHash } from '../src/core/share.js';

let failed = 0;
const check = (cond, msg) => {
  if (!cond) { failed++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg);
};

function fingerprint(sim) {
  return sim.dynamics.map((b) => `${b.position.x.toFixed(6)},${b.position.y.toFixed(6)},${b.angle.toFixed(6)}`).join('|');
}

for (const level of LEVELS) {
  console.log(`Уровень ${level.id} «${level.name}»`);
  const sol = level.solution;
  check(sol.length > 0, 'есть эталонное решение');
  check(validateParts(level, sol), 'решение укладывается в инвентарь и зоны, детали не пересекаются');

  const sim = runToEnd(level, sol);
  check(sim.won, `эталонное решение проходит уровень (шаг ${sim.winStep}, ${(sim.winStep / 60).toFixed(1)} с)`);

  check(!runToEnd(level, []).won, 'без деталей уровень не проходится');

  // детерминизм: два одинаковых прогона по 600 шагов, в т.ч. с другим уровнем между ними
  const a = createSim(level, sol);
  for (let i = 0; i < 600; i++) a.step();
  runToEnd(LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length], []);
  const b = createSim(level, sol);
  for (let i = 0; i < 600; i++) b.step();
  check(fingerprint(a) === fingerprint(b), 'симуляция детерминирована');

  // ссылка
  const parsed = parseHash(buildHash(level.id, sol));
  check(parsed && parsed.levelId === level.id && encodeParts(parsed.parts) === encodeParts(sol), 'ссылка восстанавливает конструкцию');
  check(runToEnd(level, parsed.parts).won, 'решение из ссылки проходит уровень');
}

console.log('Кодирование:');
check(decodeParts('мусор_x1.2.3_p10.20').length === 0, 'битая строка не ломает разбор');
check(parseHash('#foo') === null, 'хэш без уровня игнорируется');

if (failed) {
  console.log(`\nПровалено проверок: ${failed}`);
  process.exit(1);
}
console.log('\nВсе проверки пройдены.');
