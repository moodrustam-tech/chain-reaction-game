// Headless-проверка уровней: npm test
// 1) эталонное решение корректно (инвентарь, зоны, без пересечений) и проходит уровень;
// 2) без деталей уровень не проходится;
// 3) симуляция детерминирована (два прогона дают одинаковый результат);
// 4) решение переживает кодирование в ссылку и обратно и проходит уровень после декодирования.
import { readFileSync } from 'node:fs';
import { LEVELS, CHAPTERS } from '../src/core/levels.js';
import { DEMO } from '../src/core/demo.js';
import { runToEnd, createSim } from '../src/core/sim.js';
import { validateParts } from '../src/core/rules.js';
import { encodeParts, decodeParts, buildHash, parseHash, shareUrl } from '../src/core/share.js';
import { PORTAL_PAGES } from '../src/config.js';
import { starsFor, parFor } from '../src/core/stars.js';
import { tutorialStep, tutorialGhost, NEAR } from '../src/core/tutorial.js';
import { createStorage } from '../src/core/storage.js';
import { createProgress, parseSave, SAVE_KEY, SAVE_VERSION } from '../src/core/progress.js';
import { createSession, WIN_SCREEN_DELAY } from '../src/core/session.js';

let failed = 0;
const check = (cond, msg) => {
  if (!cond) { failed++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg);
};

function fingerprint(sim) {
  return sim.dynamics.map((b) => `${b.position.x.toFixed(6)},${b.position.y.toFixed(6)},${b.angle.toFixed(6)}`).join('|');
}

for (const [n, level] of LEVELS.entries()) {
  console.log(`Уровень ${n + 1} «${level.name}» (id ${level.id}, глава ${level.chapter})`);
  const sol = level.solution;
  check(sol.length > 0, 'есть эталонное решение');
  check(validateParts(level, sol), 'решение укладывается в инвентарь и зоны, детали не пересекаются');

  const sim = runToEnd(level, sol);
  check(sim.won, `эталонное решение проходит уровень (шаг ${sim.winStep}, ${(sim.winStep / 60).toFixed(1)} с)`);

  check(!runToEnd(level, []).won, 'без деталей уровень не проходится');
  check(starsFor(level, sol.length) === 3, `эталонное решение даёт 3 звезды (деталей ${sol.length}, для 3★ ≤ ${parFor(level).par})`);
  check(level.task && level.hint && level.name, 'есть название, задание и подсказка');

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

console.log('Набор уровней:');
check(LEVELS.length === 40, `уровней: ${LEVELS.length}`);
{
  const ids = LEVELS.map((l) => l.id);
  check(new Set(ids).size === ids.length && [...ids].sort((a, b) => a - b).every((id, i) => id === i + 1), 'id уровней уникальны и постоянны (1…40): на них ссылаются сохранения и ссылки');
  check(LEVELS[0].id === 1, 'обучение — первый уровень');
  check(CHAPTERS.length === 5 && CHAPTERS.every((c) => LEVELS.filter((l) => l.chapter === c.id).length === 8), '5 глав по 8 уровней');
  check(LEVELS.every((l, i) => i === 0 || l.chapter >= LEVELS[i - 1].chapter), 'уровни идут по главам подряд');
  check(LEVELS.every((l) => l.solution.every((p) => (l.inventory[p.type] || 0) > 0)), 'каждая деталь эталона есть в инвентаре уровня');
  check(runToEnd(DEMO, DEMO.solution).won, 'демо-машина титульного экрана срабатывает');
}
check(starsFor({ solution: [1, 2] }, 2) === 3 && starsFor({ solution: [1, 2] }, 3) === 2 && starsFor({ solution: [1, 2] }, 5) === 1, 'звёзды: 3 за минимум деталей, 2 за +1, иначе 1');

console.log('Обучение (уровень 1):');
{
  const L = LEVELS[0];
  const g = tutorialGhost(L);
  check(tutorialStep(L, []).target === 'inventory', 'шаг 1: перетащить доску с панели');
  check(tutorialStep(L, [{ type: 'plank', x: 600, y: 300, a: 0 }]).target === 'canvas', 'шаг 2: подвинуть к контуру');
  const st3 = tutorialStep(L, [{ type: 'plank', x: g.x, y: g.y, a: 0 }]);
  check(st3.target === 'rotate-r', 'шаг 3: повернуть кнопкой ⟳');
  check(tutorialStep(L, [{ type: 'plank', x: g.x, y: g.y, a: g.a }]).target === 'run', 'шаг 4: нажать «Пуск»');
  check(tutorialStep(L, [], 'run') === null, 'во время пуска подсказок нет');
  // Всё, что обучение считает готовым («Жми Пуск»), действительно проходит уровень
  let ok = 0, total = 0;
  for (let dx = -NEAR; dx <= NEAR; dx += 5) for (let dy = -NEAR; dy <= NEAR; dy += 5) {
    const parts = [{ type: 'plank', x: g.x + dx, y: g.y + dy, a: g.a }];
    if (tutorialStep(L, parts).target !== 'run') continue;
    total++;
    if (runToEnd(L, parts).won) ok++;
  }
  check(total > 0 && ok === total, `следуя подсказкам, уровень проходится всегда (${ok}/${total} позиций)`);
}

console.log('Быстрая неудача и «Почти!»:');
{
  // Эталонное решение никогда не заходит в зону провала, иначе игрок получил бы ложное «не вышло»
  for (const level of LEVELS.filter((l) => l.failZones)) {
    const sim = createSim(level, level.solution);
    let maxZone = 0;
    while (!sim.won && sim.steps < 1200) { sim.step(); maxZone = Math.max(maxZone, sim.zoneSteps); }
    check(sim.won && maxZone === 0, `уровень ${level.id}: эталон не задевает зону провала`);
  }
  // На всех уровнях пустой пуск признаётся неудачей быстро, без мёртвого ожидания
  for (const level of LEVELS) {
    const sim = runToEnd(level, []);
    check(!sim.won && sim.steps <= 60 * 5, `уровень ${level.id}: неудача без деталей за ${(sim.steps / 60).toFixed(1)} с (≤ 5 с)`);
  }
  // Ближайший подход к цели считается и уменьшается, когда решение ближе к правильному
  const l1 = LEVELS[0];
  const miss = runToEnd(l1, []).closest;
  check(Number.isFinite(miss) && miss > 0, `уровень 1: промах без деталей измерен (${Math.round(miss)})`);
  check(runToEnd(l1, l1.solution).closest < miss, 'уровень 1: эталон подходит к цели ближе, чем пустой пуск');
}

console.log('Кодирование:');
check(decodeParts('мусор_x1.2.3_p10.20').length === 0, 'битая строка не ломает разбор');
check(parseHash('#foo') === null, 'хэш без уровня игнорируется');

// ---------- Хранилище ----------
console.log('Хранилище:');
{
  const throwing = () => { throw new Error('SecurityError: storage disabled'); };
  const st = createStorage(throwing);
  check(!st.persistent, 'запрещённое хранилище распознано, игра не падает');
  st.set('k', 'v');
  check(st.get('k') === 'v', 'без хранилища значения живут в памяти');
  const quota = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem() {} };
  const st2 = createStorage(() => quota);
  check(st2.set('k', '1') === false && st2.get('k') === '1', 'переполненное хранилище не бросает исключение');
  const p = createProgress(st);
  p.complete(1, 3);
  check(p.stars(1) === 3, 'прогресс работает и без хранилища (в памяти)');

  // Браузер с запретом хранилища: любое обращение к localStorage бросает исключение.
  // Модули игры должны загружаться без ошибок (раньше audio.js падал при импорте).
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: throwing });
  let importError = null;
  try {
    await import('../src/audio.js');
    const shared = (await import('../src/core/storage.js')).storage();
    createProgress(shared).complete(1, 2);
  } catch (e) { importError = e; }
  delete globalThis.localStorage;
  check(!importError, 'модули звука и прогресса загружаются при заблокированном localStorage' + (importError ? ': ' + importError.message : ''));
  const src = ['src/main.js', 'src/audio.js', 'src/render.js'].map((f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('');
  check(!/localStorage/.test(src), 'игра обращается к localStorage только через обёртку core/storage.js');
}

// ---------- Сохранения ----------
console.log('Сохранения:');
{
  const mem = () => {
    const m = new Map();
    return createStorage(() => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }));
  };
  const st = mem();
  st.set('cr_progress', JSON.stringify({ done: [1, 2, 3] }));
  st.set('cr_muted', '1');
  const p = createProgress(st);
  check(p.status === 'migrated' && p.stars(2) === 1 && p.settings.sfx === 0 && p.settings.music === 0, 'старый формат прототипа (v1) мигрирует в v' + SAVE_VERSION + ' (выключенный звук → громкости 0)');
  check(st.getJSON(SAVE_KEY).version === SAVE_VERSION, 'после миграции сохранение записано с номером версии');
  check(p.complete(2, 3) && !p.complete(2, 2) && p.stars(2) === 3, 'хранится лучший результат по звёздам');
  const reread = createProgress(st);
  check(reread.stars(2) === 3 && reread.stars(3) === 1 && reread.totalStars() === 5, 'прогресс переживает перезагрузку');
  st.set(SAVE_KEY, '{"version": 2, "lev');
  check(createProgress(st).stars(2) >= 1, 'битое сохранение восстанавливается из резервной копии');
  const st2 = mem();
  st2.set(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION + 1, levels: { 1: { stars: 3 } } }));
  const p2 = createProgress(st2);
  p2.complete(1, 1);
  check(p2.status === 'newer' && JSON.parse(st2.get(SAVE_KEY)).version === SAVE_VERSION + 1, 'сохранение из новой версии игры не перезаписывается');
  check(parseSave('мусор').status === 'corrupt', 'мусор вместо сохранения не ломает загрузку');
}

// ---------- Ход игры ----------
console.log('Сброс и смена уровня:');
{
  const dt = 1 / 60;
  const runUntil = (s, ev, maxSec) => {
    for (let t = 0; t < maxSec; t += dt) if (s.tick(dt).includes(ev)) return true;
    return false;
  };
  const s = createSession(LEVELS);
  s.loadLevel(0, LEVELS[0].solution);
  s.startRun();
  check(runUntil(s, 'win', 20) && s.winTimer > 0, 'победа запускает таймер экрана победы');
  s.toBuild(); // сброс сразу после победы
  check(s.winTimer === 0, 'сброс очищает таймер победы');
  s.startRun();
  check(!runUntil(s, 'showWin', WIN_SCREEN_DELAY + 0.5), 'после сброса старый экран победы не всплывает в новой попытке');

  const s2 = createSession(LEVELS);
  s2.loadLevel(0, LEVELS[0].solution);
  s2.startRun();
  runUntil(s2, 'win', 20);
  s2.loadLevel(1, []); // смена уровня сразу после победы
  check(s2.winTimer === 0, 'смена уровня очищает таймер победы');
  s2.startRun();
  check(!runUntil(s2, 'showWin', WIN_SCREEN_DELAY + 0.5), 'на новом уровне экран победы прошлого не появляется');

  const s3 = createSession(LEVELS);
  s3.loadLevel(0, LEVELS[0].solution);
  s3.startRun();
  check(runUntil(s3, 'showWin', 25) && s3.result.stars >= 1, 'без сброса экран победы показывается');
}

console.log('Ссылка «Поделиться»');
{
  const itch = { hostname: 'html-classic.itch.zone', origin: 'https://html-classic.itch.zone', pathname: '/html/21464609/index.html' };
  check(shareUrl(itch, '#l=1&s=p64.74.2', PORTAL_PAGES) === 'https://moodrustam-tech.github.io/chain-reaction-game/#l=1&s=p64.74.2',
    'внутри itch.io ссылка ведёт на постоянный адрес игры, а не на адрес сборки itch.zone');
  check(shareUrl({ hostname: 'v6p9d9t4.ssl.hwcdn.net', origin: 'https://v6p9d9t4.ssl.hwcdn.net', pathname: '/html/1/index.html' }, '#l=2', PORTAL_PAGES).startsWith('https://moodrustam-tech.github.io/chain-reaction-game/'),
    'старый CDN itch.io тоже распознаётся');
  check(shareUrl({ hostname: 'example.com', origin: 'https://example.com', pathname: '/game/' }, '#l=3', PORTAL_PAGES) === 'https://example.com/game/#l=3',
    'на своём хостинге ссылка ведёт на текущий адрес');
  check(shareUrl({ hostname: 'notitch.zone', origin: 'https://notitch.zone', pathname: '/' }, '#l=1', PORTAL_PAGES) === 'https://notitch.zone/#l=1',
    'похожий чужой домен не принимается за itch.io');
}

await (await import('./zip.mjs')).run(check);

console.log('Новые детали: конвейер и магнит:');
{
  const base = { inventory: {}, zones: [], walls: [], objects: [{ type: 'ball', x: 300, y: 300, target: true }], goal: { type: 'basket', x: 650, y: 780, w: 120, h: 60 } };
  const xAfter = (parts, steps = 90) => { const s = createSim(base, parts); for (let i = 0; i < steps; i++) s.step(); return s.target.position.x; };
  check(xAfter([{ type: 'conveyor', x: 300, y: 400, a: 0 }]) > 380, 'конвейер под 0° везёт шар вправо');
  check(xAfter([{ type: 'conveyor', x: 300, y: 400, a: 180 }]) < 220, 'конвейер под 180° везёт шар влево');
  check(Math.abs(xAfter([], 40) - 300) < 2, 'без конвейера шар падает отвесно');
  const pulled = createSim({ ...base, objects: [{ type: 'ball', x: 300, y: 300, target: true }, { type: 'box', x: 380, y: 300, w: 10, h: 60 }] }, [{ type: 'magnet', x: 450, y: 300, a: 0 }]);
  const box0 = pulled.dynamics.find((b) => b.plugin.kind === 'box').position.x;
  for (let i = 0; i < 20; i++) pulled.step();
  check(pulled.target.position.x > 305, 'магнит притягивает шар');
  check(Math.abs(pulled.dynamics.find((b) => b.plugin.kind === 'box').position.x - box0) < 3, 'магнит не тянет остальные тела (только шары)');
  const fanLevel = { ...base, objects: [{ type: 'ball', x: 300, y: 600, target: true }, { type: 'fan', x: 300, y: 755, a: 0 }] };
  const fs = createSim(fanLevel, []);
  for (let i = 0; i < 30; i++) fs.step();
  check(fs.target.position.y < 600, 'вентилятор, закреплённый в уровне, тоже дует');
  const FEATURE = { 3: 'fan', 4: 'conveyor', 5: 'magnet' };
  for (const L of LEVELS.filter((l) => l.id > 15)) {
    const f = FEATURE[L.chapter];
    if (f && L.inventory[f]) check(L.solution.some((p) => p.type === f), `уровень ${L.id} «${L.name}»: эталон использует главную деталь главы (${f})`);
    if (L.solution.length > 1) {
      const redundant = L.solution.findIndex((_, i) => runToEnd(L, L.solution.filter((__, j) => j !== i)).won);
      check(redundant < 0, `уровень ${L.id} «${L.name}»: каждая деталь эталона нужна`);
    }
  }
}

// Ошибки из ревью, краевые случаи и фаззинг — tests/robust.mjs
await (await import('./robust.mjs')).run(check);

if (failed) {
  console.log(`\nПровалено проверок: ${failed}`);
  process.exit(1);
}
console.log('\nВсе проверки пройдены.');
