// Устойчивость: находки ревью (graphify-labs), краевые случаи и фаззинг.
// Генератор случайных чисел с зерном — падение можно повторить: FUZZ_SEED=123 npm test
import { readFileSync } from 'node:fs';
import { LEVELS } from '../src/core/levels.js';
import { createSim, runToEnd, MAX_SPEED, WORLD_W, WORLD_H } from '../src/core/sim.js';
import { findOverlaps, checkInventory, validateParts, inZones } from '../src/core/rules.js';
import { PARTS, PART_ORDER, partRadius } from '../src/core/parts.js';
import { encodeParts, decodeParts, parseHash, resolveLink, normAngle, buildHash } from '../src/core/share.js';
import { createStorage } from '../src/core/storage.js';
import { createProgress, parseSave, SAVE_KEY, BAK_KEY, SAVE_VERSION, defaultSave } from '../src/core/progress.js';
import { createSession } from '../src/core/session.js';
import { PALETTE, PART_COLORS } from '../src/ui/palette.js';
import { report as paletteReport } from '../tools/palette-check.mjs';

const SEED = Number(process.env.FUZZ_SEED) || 20261129;
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const memStore = () => {
  const m = new Map();
  return { m, st: createStorage(() => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) })) };
};
const noThrow = (fn) => { try { fn(); return true; } catch (e) { console.log('    исключение:', e && e.message); return false; } };

export async function run(check) {
  // ---------- Сохранения: P1 из ревью (version 0) и любые неизвестные версии ----------
  console.log('Сохранения: битые и неизвестные версии (ревью: progress.js:56):');
  {
    const bad = [0, -1, -100, 1.5, '2', '', null, true, [], {}, NaN, 1e309, SAVE_VERSION + 0.5];
    let ok = 0;
    for (const v of bad) {
      const raw = JSON.stringify({ version: v, levels: { 1: { stars: 3 } } });
      if (noThrow(() => parseSave(raw)) && parseSave(raw).status === 'corrupt') ok++;
    }
    check(ok === bad.length, `parseSave не бросает и признаёт битыми версии 0, −1, 1.5, "2", null и т. п. (${ok}/${bad.length})`);
    check(parseSave('{"version":0}').status === 'corrupt', 'сохранение {"version":0} — битое, а не исключение');
    for (const raw of ['[]', '"строка"', '42', 'null', '{"version":1,"done":"не массив"}', '{"version":2,"levels":null,"settings":7}', '{"__proto__":{"version":2}}']) {
      check(noThrow(() => parseSave(raw)), `parseSave(${raw}) не бросает`);
    }

    // Старт игры с version 0: основной ключ битый, есть хорошая копия → берём копию
    {
      const { st } = memStore();
      st.set(SAVE_KEY, '{"version":0}');
      st.set(BAK_KEY, JSON.stringify({ version: SAVE_VERSION, levels: { 1: { stars: 2 } }, settings: {}, tutorialDone: true }));
      let p;
      check(noThrow(() => { p = createProgress(st); }), 'старт с {"version":0} не падает');
      check(p.status === 'restored' && p.stars(1) === 2, 'при битом основном ключе прогресс берётся из .bak');
      check(parseSave(st.get(SAVE_KEY)).status === 'ok', 'после восстановления основной ключ снова читается');
      check(parseSave(st.get(BAK_KEY)).data !== null, 'битый основной ключ не затёр хорошую резервную копию');
    }
    // Оба ключа битые → чистый прогресс, игра стартует
    {
      const { st } = memStore();
      st.set(SAVE_KEY, '{"version":0}');
      st.set(BAK_KEY, '{"version":-3}');
      let p;
      check(noThrow(() => { p = createProgress(st); }) && p.status === 'corrupt' && p.totalStars() === 0, 'оба ключа битые — чистый прогресс без исключения');
      check(parseSave(st.get(SAVE_KEY)).status === 'ok', 'вместо битого записано рабочее сохранение');
    }
    // Миграция v2 → v3
    {
      const { st } = memStore();
      st.set(SAVE_KEY, JSON.stringify({ version: 2, levels: { 3: { stars: 2 } }, settings: { muted: true }, tutorialDone: true }));
      const p = createProgress(st);
      check(p.status === 'migrated' && p.stars(3) === 2 && p.settings.sfx === 0 && p.settings.music === 0 && p.tutorialDone, 'v2 мигрирует в v3: звёзды и обучение на месте, «звук выкл» → громкости 0');
    }
    // Настройки и сброс
    {
      const { st } = memStore();
      const p = createProgress(st);
      p.setSetting('music', 7);
      p.setSetting('sfx', -1);
      p.setSetting('vibration', false);
      p.setSetting('reducedMotion', true);
      p.setSetting('__proto__', 1);
      check(p.settings.music === 1 && p.settings.sfx === 0 && p.settings.vibration === false && p.settings.reducedMotion === true, 'настройки ограничены допустимым диапазоном');
      p.complete(1, 3);
      p.complete(2, 99);
      check(p.stars(2) === 3, 'звёзд не больше трёх');
      p.reset();
      const again = createProgress(st);
      check(again.totalStars() === 0 && again.settings.music === 1 && !again.tutorialDone, 'сброс прогресса обнуляет звёзды и обучение, но сохраняет настройки');
    }
    // Сохранение из будущей версии
    {
      const { st } = memStore();
      st.set(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION + 1 }));
      const p = createProgress(st);
      p.complete(1, 3);
      check(p.readOnly && JSON.parse(st.get(SAVE_KEY)).version === SAVE_VERSION + 1, 'сохранение из новой версии игры не перезаписывается');
    }
  }

  // ---------- Хранилище (ревью: storage.js:28) ----------
  console.log('Хранилище: неудачная запись (ревью: storage.js:28):');
  {
    const m = new Map([['k', 'старое']]);
    let full = false;
    const st = createStorage(() => ({
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { if (full && k !== '__cr_probe__') throw new Error('QuotaExceededError'); m.set(k, v); },
      removeItem: (k) => m.delete(k),
    }));
    full = true;
    check(st.set('k', 'новое') === false && st.get('k') === 'новое', 'после неудачной записи get возвращает новое значение, а не старое');
    st.remove('k');
    check(st.get('k') === null, 'удалённый ключ не «воскресает» из хранилища');
    const flaky = createStorage(() => ({ getItem: () => { throw new Error('gone'); }, setItem() {}, removeItem() { throw new Error('gone'); } }));
    check(noThrow(() => { flaky.get('x'); flaky.remove('x'); flaky.getJSON('x'); }), 'хранилище, которое отваливается на ходу, не роняет игру');
  }

  // ---------- Остальные находки ревью ----------
  console.log('Прочие находки ревью:');
  {
    const L = { inventory: { plank: 1 }, zones: [{ x0: 0, y0: 0, x1: 800, y1: 800 }] };
    const sneaky = Array.from({ length: 5 }, () => ({ type: '__proto__', x: 100, y: 100 }));
    check(!checkInventory(L, sneaky) && !checkInventory(L, [{ type: 'toString', x: 1, y: 1 }]), 'тип «__proto__» или «toString» не обходит лимит инвентаря (rules.js:34)');
    check(!checkInventory(L, [null]), 'пустая деталь отклоняется');
    check(noThrow(() => partRadius('нет-такой')) && partRadius('нет-такой') === 0 && partRadius('ball') === PARTS.ball.r, 'partRadius с неизвестным типом не бросает (parts.js:25)');
    // Неизвестная деталь в симуляции пропускается, индексы остальных сохраняются
    const lvl = LEVELS[0];
    let sim;
    check(noThrow(() => { sim = createSim(lvl, [{ type: 'rocket', x: 100, y: 100 }, { type: 'plank', x: 300, y: 400, a: 0 }, { type: 'ball', x: NaN, y: 10 }]); }), 'createSim пропускает неизвестную деталь и NaN-координаты вместо исключения');
    check(sim.bodies.filter((b) => b.plugin.source === 'player').map((b) => b.plugin.index).join() === '1', 'индекс уцелевшей детали не сдвинулся');
    check(noThrow(() => findOverlaps(lvl, [{ type: 'rocket', x: 1, y: 1 }])), 'findOverlaps с неизвестной деталью не бросает');

    // Победа и «неудача» не могут случиться в одной попытке (session.js:107 — ложная тревога)
    const s = createSession(LEVELS);
    s.loadLevel(0, LEVELS[0].solution);
    s.startRun();
    const events = [];
    for (let t = 0; t < 30; t += 1 / 60) events.push(...s.tick(1 / 60));
    check(events.includes('win') && events.includes('showWin') && !events.includes('fail'), 'после победы попытка не сообщает о неудаче (simFailed требует !won)');
  }

  // ---------- Звук (ревью: audio.js:95, audio.js:23) ----------
  console.log('Звук:');
  {
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} });
    const node = () => ({ connect(n) { return n || node(); }, disconnect() {}, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), start() {}, stop() {}, type: '', buffer: null, onended: null });
    class FakeAC {
      constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 8000; this.destination = node(); }
      createGain() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); }
      createDynamicsCompressor() { return node(); } createBufferSource() { return node(); }
      createBuffer(c, len) { return { getChannelData: () => new Float32Array(len) }; }
      resume() { this.state = 'running'; return Promise.resolve(); } suspend() { this.state = 'suspended'; return Promise.resolve(); }
    }
    globalThis.window = { AudioContext: FakeAC };
    const audio = await import('../src/audio.js');
    let ok = noThrow(() => {
      audio.sfx.impact(10); // без списка типов — раньше бросало
      audio.sfx.impact(10, undefined);
      audio.sfx.impact(10, 'domino');
    });
    check(ok, 'sfx.impact без списка типов ничего не роняет (до первого касания — тишина)');
    audio.unlockAudio();
    ok = noThrow(() => {
      audio.sfx.impact(10);
      audio.sfx.impact(NaN, ['domino']);
      for (const k of Object.keys(audio.sfx)) audio.sfx[k](1, ['ball']);
      audio.setVolumes({ sfx: 2, music: -1 });
      audio.setVolumes({ sfx: 0.5, music: 0.5 });
      audio.music.play('garden');
      audio.music.play('нет-такой-темы');
    });
    check(ok, 'после разблокировки все звуки, громкости и музыка работают без исключений');
    check(JSON.stringify(audio.getVolumes()) === JSON.stringify({ sfx: 0.5, music: 0.5 }), 'громкости ограничены диапазоном 0…1');
    check(audio.music.playing, 'музыка запускается');
    audio.setVolumes({ music: 0 });
    check(!audio.music.playing, 'музыка на нуле громкости не тратит таймер');
    audio.setVolumes({ music: 0.5 });
    audio.suspendAudio();
    check(!audio.music.playing, 'свёрнутая вкладка останавливает планировщик музыки');
    delete globalThis.window;
  }

  // ---------- Рендер: кадр не падает на странных данных (ревью: render.js:258) ----------
  console.log('Отрисовка:');
  {
    const anyFn = () => new Proxy(function () {}, {
      get: (t, k) => (k === 'width' ? 10 : k === Symbol.toPrimitive ? () => 0 : anyFn()),
      apply: (t, self, args) => (args.length === 0 ? anyFn() : anyFn()),
      set: () => true,
    });
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : (k === 'measureText' ? () => ({ width: 40 }) : () => anyFn())),
      set: (t, k, v) => { t[k] = v; return true; },
    });
    const fakeCanvas = () => ({ width: 0, height: 0, style: {}, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
    globalThis.document = { createElement: fakeCanvas };
    globalThis.window = { devicePixelRatio: 2 };
    const { Renderer } = await import('../src/render.js');
    const r = new Renderer(fakeCanvas());
    r.resize(390, 600);
    const lvl = LEVELS.find((l) => l.goal.type === 'cat');
    const sim = createSim(lvl, lvl.solution);
    sim.bodies.find((b) => b.plugin.source === 'player').plugin.kind = 'нет-такой'; // деталь с неизвестным видом
    const view = { sim, mode: 'build', selected: 0, invalid: new Set([0, 1, 5]), zones: lvl.zones, parts: lvl.solution };
    check(noThrow(() => r.draw(view, 0.016)), 'деталь неизвестного вида, отмеченная как неверная, не роняет кадр');
    let ok = true;
    for (const theme of ['workshop', 'garden', 'tower', 'factory', 'observatory']) {
      r.setTheme(theme);
      r.setReducedMotion(theme === 'tower');
      for (const L of LEVELS) {
        const s = createSim(L, L.solution);
        for (let i = 0; i < 40; i++) s.step();
        r.ghosts = L.solution;
        r.burst(100, 100, 300);
        ok = ok && noThrow(() => r.draw({ sim: s, mode: 'run', selected: -1, invalid: new Set(), zones: L.zones, parts: L.solution }, 0.016))
          && noThrow(() => r.draw({ sim: s, mode: 'build', selected: 0, invalid: new Set([0]), zones: L.zones, parts: L.solution }, 0.016));
        s.destroy();
      }
    }
    check(ok, 'все уровни рисуются во всех пяти темах, в том числе в режиме «меньше движения»');
    check(r.particles.length <= 260, 'потолок частиц соблюдается');
    delete globalThis.document;
    delete globalThis.window;
  }

  // ---------- Ссылки ----------
  console.log('Ссылки:');
  {
    check(normAngle(-0) === 0 && Object.is(normAngle(-360), 0) && normAngle(Infinity) === 0 && normAngle(540) === 180, 'normAngle без -0, бесконечности и с переносом');
    check(encodeParts([{ type: 'rocket', x: 1, y: 1 }, { type: 'plank', x: NaN, y: 1 }, null]) === '', 'кодирование пропускает мусор');
    check(parseHash('#l=1e3') === null && parseHash('#l=-1') === null && parseHash('#l=0x2') === null && parseHash(42) === null && parseHash('#' + 'l=1&s=' + 'p1.1.1_'.repeat(400)) === null, 'parseHash отвергает странные номера, не строки и слишком длинные ссылки');
    check(resolveLink(LEVELS, '#l=999&s=p1.1.0') === null, 'ссылка на несуществующий уровень игнорируется');
    const L = LEVELS.find((l) => l.id === 3);
    const many = Array.from({ length: 10 }, (_, i) => ({ type: 'domino', x: 240 + i * 25, y: 380, a: 0 }));
    const res = resolveLink(LEVELS, buildHash(3, [...many, { type: 'domino', x: 700, y: 100, a: 0 }, { type: 'fan', x: 300, y: 380, a: 0 }]));
    check(res && res.parts.length === L.inventory.domino && checkInventory(L, res.parts) && res.parts.every((p) => inZones(L, p.x, p.y)), 'чужая ссылка урезается по инвентарю и зонам, а не роняет игру');
    check(decodeParts('p1.2.3_' + 'x'.repeat(5000)).length === 1, 'огромный хвост в ссылке не ломает разбор');
  }

  // ---------- Физика: туннелирование и вылет за мир ----------
  console.log('Физика: туннелирование и устойчивость:');
  {
    const base = { inventory: {}, zones: [], walls: [], objects: [], goal: { type: 'button', x: 700, y: 780, w: 60 }, solution: [] };
    // Шар и плашмя лежащая костяшка на предельной скорости падают на доску
    let ok = true;
    for (const body of [{ type: 'ball', x: 400, y: 200 }, { type: 'box', x: 400, y: 200, w: 60, h: 10 }]) {
      const sim = createSim({ ...base, objects: [body] }, [{ type: 'plank', x: 400, y: 500, a: 0 }]);
      const b = sim.dynamics[0];
      for (let i = 0; i < 200; i++) {
        if (b.position.y < 450) Matter_setVel(b, 0, 60); // каждый шаг пытаемся разогнать сверх предела
        sim.step();
        if (b.speed > MAX_SPEED + 1e-6) ok = false;
      }
      if (b.position.y > 500) ok = false;
    }
    check(ok, `тело на предельной скорости (${MAX_SPEED}) не пролетает сквозь доску и не превышает предел`);
  }

  // ---------- Фаззинг ----------
  console.log(`Фаззинг (зерно ${SEED}):`);
  {
    const R = rng(SEED);
    const pick = (a) => a[Math.floor(R() * a.length)];
    // 1) случайные расстановки на каждом уровне
    let runs = 0, errors = 0, escaped = 0, nonFinite = 0;
    for (const L of LEVELS) {
      for (let k = 0; k < 15; k++) {
        const parts = [];
        const n = 1 + Math.floor(R() * 8);
        for (let i = 0; i < n; i++) {
          const z = pick(L.zones);
          parts.push({ type: pick(PART_ORDER), x: Math.round(z.x0 + R() * (z.x1 - z.x0)), y: Math.round(z.y0 + R() * (z.y1 - z.y0)), a: pick([-180, -90, -45, -15, 0, 15, 30, 45, 90, 165]) });
        }
        try {
          findOverlaps(L, parts);
          validateParts(L, parts);
          const sim = createSim(L, parts);
          for (let i = 0; i < 400; i++) sim.step();
          for (const b of sim.dynamics) {
            if (!Number.isFinite(b.position.x) || !Number.isFinite(b.position.y)) nonFinite++;
            else if (b.position.x < -80 || b.position.x > WORLD_W + 80 || b.position.y > WORLD_H + 80 || b.position.y < -800) escaped++;
          }
          sim.destroy();
          runs++;
        } catch (e) { errors++; console.log('    исключение:', e.message, JSON.stringify(parts)); }
      }
    }
    check(errors === 0, `${runs} случайных расстановок без исключений`);
    check(nonFinite === 0 && escaped === 0, `тела остаются внутри мира и с конечными координатами (вылетов: ${escaped}, NaN: ${nonFinite})`);

    // 2) случайные ссылки
    const alphabet = 'lsbpdfq0123456789._-=&#%?!+ /\\аяёЖ€\u0000‮';
    let linkErrors = 0, broken = 0;
    for (let i = 0; i < 3000; i++) {
      let h;
      if (i % 3 === 0) {
        h = '#';
        for (let j = 0; j < 1 + R() * 60; j++) h += pick([...alphabet]);
      } else {
        const lvl = pick(LEVELS);
        const chunks = Array.from({ length: Math.floor(R() * 40) }, () => `${pick(['p', 'd', 'b', 's', 'f', 'x', ''])}${Math.floor(R() * 400 - 50)}.${Math.floor(R() * 400 - 50)}.${Math.floor(R() * 60 - 30)}`);
        h = `#l=${i % 7 === 0 ? pick(['0', '-1', '99', 'abc', '']) : lvl.id}&s=${chunks.join(pick(['_', '__', '.', '_x']))}`;
      }
      try {
        const res = resolveLink(LEVELS, h);
        if (res) {
          const L = LEVELS[res.idx];
          if (!checkInventory(L, res.parts) || !res.parts.every((p) => inZones(L, p.x, p.y) && Number.isFinite(p.a))) broken++;
          createSim(L, res.parts).destroy();
        }
      } catch (e) { linkErrors++; if (linkErrors < 3) console.log('    исключение:', e.message, JSON.stringify(h)); }
    }
    check(linkErrors === 0 && broken === 0, `3000 случайных и битых ссылок: без исключений, всё в рамках правил уровня (нарушений: ${broken})`);

    // 3) случайные действия игрока в сессии (стройка, отмена, пуск, сброс, смена уровня)
    let sessErrors = 0;
    const s = createSession(LEVELS);
    s.loadLevel(0);
    for (let i = 0; i < 1500; i++) {
      const act = R();
      try {
        if (act < 0.3 && s.mode === 'build') {
          s.pushUndo();
          const z = pick(s.level.zones);
          s.parts.push({ type: pick(PART_ORDER), x: z.x0 + R() * (z.x1 - z.x0), y: z.y0 + R() * (z.y1 - z.y0), a: 0 });
          s.rebuild();
        } else if (act < 0.4) s.undo();
        else if (act < 0.5) s.startRun();
        else if (act < 0.6) s.toBuild();
        else if (act < 0.63) s.loadLevel(Math.floor(R() * LEVELS.length), pick([[], s.level.solution]));
        else s.tick(R() * 0.1);
        if (s.undoStack.length > 50) throw new Error('история «Отменить» не ограничена');
        if (s.mode === 'run' && s.sim.destroyed) throw new Error('пуск на уничтоженном мире');
      } catch (e) { sessErrors++; if (sessErrors < 3) console.log('    исключение:', e.message); }
    }
    check(sessErrors === 0, '1500 случайных действий игрока без исключений и с целым состоянием');

    // 4) мусор в сохранении
    let saveErrors = 0;
    for (let i = 0; i < 500; i++) {
      const { st } = memStore();
      const junk = pick([
        () => JSON.stringify({ version: Math.floor(R() * 8) - 3, levels: { [Math.floor(R() * 30) - 5]: { stars: R() * 10 - 3 } }, settings: { sfx: R() * 4 - 2, music: 'громко' } }),
        () => Array.from({ length: Math.floor(R() * 40) }, () => pick([...'{}[]":,0123456789versionlvs'])).join(''),
        () => JSON.stringify(defaultSave()).slice(0, Math.floor(R() * 60)),
      ])();
      st.set(SAVE_KEY, junk);
      if (R() < 0.5) st.set(BAK_KEY, junk.split('').reverse().join(''));
      try {
        const p = createProgress(st);
        if (!(p.settings.sfx >= 0 && p.settings.sfx <= 1) || !(p.totalStars() >= 0)) throw new Error('недопустимые значения');
      } catch (e) { saveErrors++; }
    }
    check(saveErrors === 0, '500 случайно испорченных сохранений: старт без исключений');
  }

  // ---------- Площадка: Яндекс Игры ----------
  console.log('Яндекс Игры (SDK на подделке):');
  {
    const { yandexPlatform, webPlatform, detectPlatform, isYandexHost } = await import('../src/platform.js');
    const calls = [];
    let cloud = { save: { version: 3, levels: { 1: { stars: 2 }, 3: { stars: 3 } }, tutorialDone: true } };
    const fake = {
      environment: { i18n: { lang: 'ru' } },
      features: { LoadingAPI: { ready: () => calls.push('ready') }, GameplayAPI: { start: () => calls.push('start'), stop: () => calls.push('stop') } },
      adv: { showFullscreenAdv: ({ callbacks }) => { calls.push('ad'); callbacks.onOpen(); setTimeout(() => callbacks.onClose(true), 5); } },
      getPlayer: async () => ({ getData: async () => cloud, setData: async (d) => { calls.push('setData'); cloud = d; } }),
      on: () => {},
    };
    const y = yandexPlatform(fake, { debounceMs: 5 });
    y.ready();
    y.setGameplay(true); y.setGameplay(true); y.setGameplay(false); y.setGameplay(false);
    check(calls.join() === 'ready,start,stop', `ready и start/stop уходят в SDK без повторов (${calls.join()})`);
    const ev = [];
    const shown = await y.interstitial({ onOpen: () => ev.push('open'), onClose: () => ev.push('close') });
    check(shown && ev.join() === 'open,close', 'реклама: игра узнаёт о начале и конце показа');
    check(!y.canShare, 'на Яндексе нет кнопки «Поделиться» (ссылки наружу запрещены)');
    const { st } = memStore();
    const p = createProgress(st, { onSave: (d) => y.saveCloud(d) });
    p.complete(2, 3);
    check(p.mergeCloud(await y.loadCloud()) && p.stars(1) === 2 && p.stars(3) === 3 && p.stars(2) === 3 && p.tutorialDone, 'прогресс из облака сливается с местным (лучшие звёзды)');
    check(!p.mergeCloud({ version: 3, levels: { 1: { stars: 1 } } }), 'худший облачный результат не затирает местный');
    check(!p.mergeCloud('мусор') && !p.mergeCloud({ version: 0 }), 'битые облачные данные игнорируются');
    p.complete(4, 1); p.complete(5, 1); p.complete(6, 2);
    await new Promise((r) => setTimeout(r, 40));
    check(calls.filter((c) => c === 'setData').length === 1 && cloud.save.levels[6].stars === 2, 'запись в облако склеивается: несколько сохранений — один запрос');
    const broken = yandexPlatform({ features: {}, adv: { showFullscreenAdv() { throw new Error('нет рекламы'); } }, getPlayer: () => { throw new Error('нет игрока'); } });
    check(noThrow(() => { broken.ready(); broken.setGameplay(true); broken.saveCloud({}); }) && !(await broken.interstitial()) && (await broken.loadCloud()) === null, 'SDK без функций или с ошибками не роняет игру');
    check((await detectPlatform({ location: { hostname: 'example.com' } })).name === 'web', 'вне Яндекса — обычный веб, SDK не грузится');
    check((await detectPlatform({ location: { hostname: 'x' }, YaGames: { init: async () => fake } })).name === 'yandex', 'есть YaGames — адаптер Яндекса');
    check((await detectPlatform({ location: { hostname: 'x' }, YaGames: { init: async () => { throw new Error('x'); } } })).name === 'web', 'YaGames.init с ошибкой — откат на обычный веб');
    check(isYandexHost({ hostname: 'app-123.games.s3.yandex.net' }) && !isYandexHost({ hostname: 'notyandex.net' }) && !isYandexHost({ hostname: 'moodrustam-tech.github.io' }), 'домен Яндекс Игр распознаётся, похожие чужие — нет');
    check(webPlatform().canShare, 'в обычном вебе «Поделиться» есть');
  }

  // ---------- Площадка: CrazyGames ----------
  console.log('CrazyGames (SDK на подделке):');
  {
    const { crazyPlatform, detectPlatform, isCrazyHost } = await import('../src/platform.js');
    const calls = [];
    const store = new Map();
    const fake = {
      environment: 'crazygames',
      init: async () => calls.push('init'),
      user: { systemInfo: { locale: 'en-US' } },
      game: {
        loadingStart: () => calls.push('loadingStart'), loadingStop: () => calls.push('loadingStop'),
        gameplayStart: () => calls.push('start'), gameplayStop: () => calls.push('stop'), happytime: () => calls.push('happy'),
      },
      ad: { requestAd: (type, cb) => { calls.push('ad:' + type); cb.adStarted(); setTimeout(cb.adFinished, 5); } },
      data: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    };
    const det = await detectPlatform({ location: { hostname: 'x' }, CrazyGames: { SDK: fake } });
    check(det.name === 'crazygames' && calls.join() === 'init,loadingStart', `SDK инициализирован, загрузка начата (${calls.join()})`);
    calls.length = 0;
    det.ready(); det.setGameplay(true); det.setGameplay(true); det.setGameplay(false); det.celebrate();
    check(calls.join() === 'loadingStop,start,stop,happy', `loadingStop, gameplayStart/Stop без повторов, happytime (${calls.join()})`);
    const ev = [];
    check(await det.interstitial({ onOpen: () => ev.push('open'), onClose: () => ev.push('close') }) && calls.includes('ad:midgame') && ev.join() === 'open,close', 'midgame-реклама: игра знает о начале и конце показа');
    check(!det.canShare && det.lang === 'en-US', 'на CrazyGames нет «Поделиться», язык берётся из SDK');
    det.saveCloud({ version: 3, levels: { 1: { stars: 3 } } });
    check((await det.loadCloud()).levels[1].stars === 3, 'прогресс сохраняется в SDK.data и читается обратно');
    store.set('cr_save', '{битые');
    check((await det.loadCloud()) === null, 'битые данные SDK.data игнорируются');
    {
      let listener = null;
      const seen = [];
      const cp = crazyPlatform({ ...fake, game: { ...fake.game, settings: { muteAudio: true }, addSettingsChangeListener: (l) => { listener = l; } } });
      cp.onMute((m) => seen.push(m));
      listener({ muteAudio: false }); listener({ muteAudio: true });
      check(seen.join() === 'true,false,true', `звук: игра узнаёт, что площадка выключила и включила звук (${seen.join()})`);
      check(noThrow(() => crazyPlatform({ game: {} }).onMute(() => {})), 'SDK без настроек звука не роняет игру');
    }
    const broken = crazyPlatform({ game: {}, ad: { requestAd() { throw new Error('нет рекламы'); } } });
    check(noThrow(() => { broken.ready(); broken.setGameplay(true); broken.celebrate(); broken.saveCloud({}); }) && !(await broken.interstitial()) && (await broken.loadCloud()) === null, 'SDK без функций или с ошибками не роняет игру');
    check((await detectPlatform({ location: { hostname: 'x' }, CrazyGames: { SDK: { ...fake, environment: 'disabled' } } })).name === 'web', 'environment=disabled (вне CrazyGames) — обычный веб');
    check(isCrazyHost({ hostname: 'games.crazygames.com' }) && isCrazyHost({ hostname: 'x.y' }, 'https://www.crazygames.com/game/chain-reaction') && !isCrazyHost({ hostname: 'notcrazygames.com' }) && !isCrazyHost({ hostname: 'moodrustam-tech.github.io' }, ''), 'домен CrazyGames распознаётся, похожие чужие — нет');
  }

  // ---------- Площадка: GameDistribution ----------
  console.log('GameDistribution (SDK на подделке):');
  {
    const { gdPlatform, gdGameId, detectPlatform } = await import('../src/platform.js');
    const id = '0123456789abcdef0123456789abcdef';
    check(gdGameId({ href: `https://html5.gamedistribution.com/${id}/` }) === id
      && gdGameId({ href: 'https://partner.example/' }, `https://html5.gamedistribution.com/${id}/?gd_sdk_referrer_url=x`) === id
      && gdGameId({ href: 'https://moodrustam-tech.github.io/chain-reaction-game/' }) === null
      && gdGameId({ href: `https://evilgamedistribution.com/${id}/` }) === null, 'Game ID берётся из адреса на хостинге GameDistribution, чужие домены не подходят');
    let emit = null;
    const shown = [];
    const sdk = { showAd: async (t) => { shown.push(t); emit('SDK_GAME_PAUSE'); await new Promise((r) => setTimeout(r, 5)); emit('SDK_GAME_START'); } };
    const gd = gdPlatform(sdk, (l) => { emit = l; });
    const paused = [];
    gd.onPause((p) => paused.push(p));
    const ev = [];
    check(await gd.interstitial({ onOpen: () => ev.push('open'), onClose: () => ev.push('close') }) && shown[0] === 'interstitial' && ev.join() === 'open,close', 'реклама между уровнями через showAd(): игра знает о начале и конце');
    check(paused.join() === 'true,false', 'SDK_GAME_PAUSE / SDK_GAME_START — пауза и продолжение');
    check(!gd.canShare, 'на GameDistribution нет «Поделиться»');
    const bad = gdPlatform({ showAd: () => Promise.reject(new Error('нет рекламы')) }, () => {});
    check(!(await bad.interstitial()) && !(await gdPlatform(null, () => {}).interstitial()), 'ошибка рекламы или нет SDK — игра продолжается');
    const fakeWin = { location: { href: `https://html5.gamedistribution.com/${id}/`, hostname: 'html5.gamedistribution.com', search: '' }, document: { referrer: '' }, gdsdk: sdk };
    const det = detectPlatform(fakeWin);
    await new Promise((r) => setTimeout(r, 0));
    fakeWin.GD_OPTIONS.onEvent({ name: 'SDK_READY' });
    const d = await det;
    check(d.name === 'gamedistribution' && fakeWin.GD_OPTIONS.gameId === id, 'на их хостинге SDK получает Game ID из адреса');
  }

  // ---------- Площадка: ВКонтакте ----------
  console.log('ВКонтакте (VK Bridge на подделке):');
  {
    const { vkPlatform, vkLaunchParams, detectPlatform } = await import('../src/platform.js');
    const calls = [];
    const store = {};
    const subs = [];
    const sub = (e) => subs.forEach((f) => f(e));
    let adsAvailable = true;
    const bridge = {
      subscribe: (f) => { subs.push(f); },
      send: async (m, d) => {
        calls.push(m);
        if (m === 'VKWebAppCheckNativeAds') return { result: adsAvailable };
        if (m === 'VKWebAppShowNativeAds') return { result: true };
        if (m === 'VKWebAppStorageSet') { store[d.key] = d.value; return { result: true }; }
        if (m === 'VKWebAppStorageGet') return { keys: d.keys.map((k) => ({ key: k, value: store[k] || '' })) };
        return { result: true };
      },
    };
    check(vkLaunchParams({ search: '?vk_app_id=123&vk_language=ua&sign=abc' }).lang === 'ua' && vkLaunchParams({ search: '?vk_app_id=123' }) === null && vkLaunchParams({ search: '' }) === null, 'ВК распознаётся по параметрам запуска (vk_app_id и подпись)');
    const det = await detectPlatform({ location: { hostname: 'x', search: '?vk_app_id=1&vk_language=en&sign=s' }, vkBridge: bridge });
    check(det.name === 'vk' && calls[0] === 'VKWebAppInit' && det.lang === 'en' && !det.canShare, 'VKWebAppInit при запуске, язык из vk_language, без «Поделиться»');
    check(vkPlatform(bridge, { lang: 'ua' }).lang === 'uk' && vkPlatform(bridge, { lang: 'kz' }).lang === 'kk', 'коды языков ВК (ua, kz) приводятся к обычным');
    const ev = [];
    check(await det.interstitial({ onOpen: () => ev.push('open'), onClose: () => ev.push('close') }) && calls.includes('VKWebAppShowNativeAds') && ev.join() === 'open,close', 'реклама между уровнями: игра знает о начале и конце показа');
    adsAvailable = false; ev.length = 0;
    check(!(await det.interstitial({ onOpen: () => ev.push('open'), onClose: () => ev.push('close') })) && ev.length === 0, 'нет рекламы — игра не ставится на паузу зря');
    det.saveCloud({ version: 3, levels: { 1: { stars: 2 } } });
    await new Promise((r) => setTimeout(r, 0));
    check((await det.loadCloud()).levels[1].stars === 2, 'прогресс сохраняется в хранилище ВК и читается обратно');
    store.cr_save = '{битые';
    check((await det.loadCloud()) === null, 'битые данные хранилища ВК игнорируются');
    const paused = [];
    det.onPause((p) => paused.push(p));
    sub({ detail: { type: 'VKWebAppViewHide' } }); sub({ detail: { type: 'VKWebAppViewRestore' } });
    check(paused.join() === 'true,false', 'ВК свернул и вернул приложение — пауза и продолжение');
    const broken = vkPlatform({ send() { throw new Error('нет bridge'); } });
    check(noThrow(() => { broken.ready(); broken.saveCloud({}); broken.setGameplay(true); }) && !(await broken.interstitial()) && (await broken.loadCloud()) === null, 'сломанный bridge не роняет игру');
  }

  // ---------- Языки ----------
  console.log('Английская версия:');
  {
    const i18n = await import('../src/i18n.js');
    const { CHAPTERS } = await import('../src/core/levels.js');
    check(LEVELS.every((l) => i18n.LEVELS_EN[l.id] && ['name', 'task', 'hint'].every((k) => typeof i18n.LEVELS_EN[l.id][k] === 'string' && i18n.LEVELS_EN[l.id][k].length > 2)), 'у каждого уровня есть английские название, задание и подсказка');
    check(CHAPTERS.every((c) => i18n.CHAPTERS_EN[c.id] && i18n.CHAPTERS_EN[c.id].name), 'у каждой главы есть английское название');
    check(PART_ORDER.every((t) => i18n.PARTS_EN[t] && i18n.PARTS_EN[t].name && i18n.PARTS_EN[t].about), 'у каждой детали есть английские название и описание');
    const cyr = /[А-Яа-яЁё]/;
    check(!Object.values(i18n.LEVELS_EN).some((l) => cyr.test(l.name + l.task + l.hint)), 'в английских текстах уровней нет кириллицы');
    check(i18n.pickLang(null, 'ru', []) === 'ru' && i18n.pickLang(null, 'tr', []) === 'en' && i18n.pickLang(null, 'kk', []) === 'ru' && i18n.pickLang(null, null, ['en-US']) === 'en' && i18n.pickLang(null, null, ['uk-UA']) === 'ru' && i18n.pickLang(null, null, []) === 'ru', 'язык: русский для ru/kk/uk/be, английский для остальных, по умолчанию русский');
    check(i18n.pickLang('en', 'ru', ['ru']) === 'en' && i18n.pickLang('ru', 'en', ['en']) === 'ru', 'выбор игрока в настройках важнее языка площадки и браузера');
    i18n.setLang('en');
    check(i18n.plural(1, 'деталь', 'детали', 'деталей', 'part', 'parts') === 'part' && i18n.plural(3, 'деталь', 'детали', 'деталей', 'part', 'parts') === 'parts', 'английское множественное число');
    check(i18n.levelText(LEVELS[0], 'name') === 'First Step' && i18n.tr('да', 'yes') === 'yes', 'тексты переключаются на английский');
    i18n.setLang('ru');
    check(i18n.levelText(LEVELS[0], 'name') === LEVELS[0].name && i18n.plural(5, 'деталь', 'детали', 'деталей', 'part', 'parts') === 'деталей', 'и обратно на русский');
    const { st } = memStore();
    const p = createProgress(st);
    p.setSetting('lang', 'en'); check(p.settings.lang === 'en', 'язык сохраняется в настройках');
    p.setSetting('lang', 'de'); check(p.settings.lang === null, 'неизвестный язык — автоматический выбор');
  }

  // ---------- Палитра ----------
  console.log('Палитра и доступность:');
  {
    const { rows, cvd } = paletteReport();
    for (const r of rows) check(r.ratio >= r.need, `${r.name}: ${r.ratio.toFixed(2)}:1 ≥ ${r.need}:1`);
    check(cvd.deutan.min >= 10 && cvd.protan.min >= 10 && cvd.tritan.min >= 10, `цвета деталей различимы при дальтонизме (мин. ΔE: протан ${cvd.protan.min.toFixed(0)}, дейтан ${cvd.deutan.min.toFixed(0)}, тритан ${cvd.tritan.min.toFixed(0)})`);
    const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
    const vars = { ink: '--ink', inkSoft: '--ink-soft', paper: '--paper', paperDeep: '--paper-deep', go: '--go', warm: '--warm', accent: '--accent', star: '--star', danger: '--danger', focus: '--focus' };
    const mismatch = Object.entries(vars).filter(([k, v]) => !new RegExp(`${v}:\\s*${PALETTE[k]};`, 'i').test(css));
    check(mismatch.length === 0, 'CSS-переменные совпадают с палитрой' + (mismatch.length ? ': ' + mismatch.map((m) => m[1]).join(', ') : ''));
    check(Object.keys(PART_COLORS).length >= 6, 'у каждой детали свой цвет');
  }
}

// Matter.Body.setVelocity без импорта Matter в тест
function Matter_setVel(b, x, y) {
  b.positionPrev.x = b.position.x - x;
  b.positionPrev.y = b.position.y - y;
  b.velocity.x = x;
  b.velocity.y = y;
}
