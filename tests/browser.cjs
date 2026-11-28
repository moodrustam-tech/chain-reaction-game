// Проверка игры в headless-браузере: npm run test:browser
// Нужен Playwright с Chromium (require('playwright')). Собирает игру, поднимает vite preview и проверяет:
// ошибки в консоли, выбор уровня, прогресс и звёзды после перезагрузки, «Поделиться» на телефоне и ПК,
// отмену, звук, заблокированное хранилище, частоту кадров на замедленном CPU и отсутствие утечек.
const { spawn } = require('node:child_process');
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.log('Playwright не найден — браузерная проверка пропущена (npm i -D playwright)');
  process.exit(0);
}

const PORT = 4178;
const URL = `http://localhost:${PORT}/`;
let failed = 0;
const check = (cond, msg) => { if (!cond) { failed++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(URL); if (r.ok) return; } catch { /* ещё стартует */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('vite preview не запустился');
}

async function newPage(browser, opts = {}, init) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
  return { ctx, page, errors };
}

// Пройти уровень эталонным решением и дождаться экрана победы
async function winLevel(page, idx) {
  await page.evaluate((i) => { const g = window.__game; g.loadLevel(i, g.LEVELS[i].solution); g.startRun(); }, idx);
  await page.waitForSelector('#overlay:not(.hidden) .card.win', { timeout: 30000 });
}

(async () => {
  const root = path.join(__dirname, '..');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  const browser = await chromium.launch();
  try {
    await waitForServer();

    console.log('Компьютер:');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      check((await page.textContent('#level-name')).startsWith('1.'), 'игра открывается на уровне 1');
      check(await page.isVisible('#coach'), 'на первом уровне видна подсказка обучения');

      await page.click('#btn-menu');
      const locked = await page.$$eval('.lvl.locked', (els) => els.length);
      check(locked === 14, `в списке уровней закрыто 14 из 15 (закрыто: ${locked})`);
      await page.click('.lvl[data-i="0"]');
      check(await page.isHidden('#overlay'), 'выбор уровня закрывает список');

      // Отмена: тап по детали в панели ставит её, «Отменить» убирает
      await page.click('.inv[data-type="plank"]', { force: true });
      check(await page.evaluate(() => window.__game.state.parts.length) === 1, 'тап по детали в панели ставит её на поле');
      await page.click('#btn-rot-r', { force: true });
      check(await page.evaluate(() => window.__game.state.parts[0].a) === 15, 'поворот кнопкой ⟳');
      await page.click('#btn-undo');
      check(await page.evaluate(() => window.__game.state.parts[0].a) === 0, '«Отменить» возвращает поворот');
      await page.click('#btn-undo');
      check(await page.evaluate(() => window.__game.state.parts.length) === 0, '«Отменить» убирает поставленную деталь');
      check(await page.isDisabled('#btn-undo'), 'когда отменять нечего, кнопка неактивна');

      await winLevel(page, 0);
      const stars = await page.$$eval('.big-stars .star.on', (els) => els.length);
      check(stars === 3, `экран победы показывает 3 звезды (${stars})`);

      await page.click('[data-act="share"]');
      await page.waitForSelector('#toast:not(.hidden)');
      check((await page.textContent('#toast')).includes('скопирована'), 'на компьютере «Поделиться» копирует ссылку и показывает уведомление');
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      check(/#l=1&s=p\d+\.\d+\.\d+/.test(clip), `в буфере ссылка на решение (${clip.replace(URL, '')})`);

      await page.click('[data-act="next"]');
      check((await page.textContent('#level-name')).startsWith('2.'), '«Дальше» открывает уровень 2');

      await page.click('#btn-sound');
      check((await page.textContent('#btn-sound')) === '🔇', 'звук выключается');

      await page.goto(URL); // перезагрузка без хэша
      await page.waitForFunction(() => window.__game);
      check((await page.textContent('#level-name')).startsWith('2.'), 'после перезагрузки игра продолжает с первого непройденного уровня');
      check((await page.textContent('#btn-sound')) === '🔇', 'настройка звука сохранилась');
      await page.click('#btn-menu');
      check((await page.$$eval('.lvl.locked', (els) => els.length)) === 13, 'после прохождения уровня 1 открыт уровень 2');
      check((await page.textContent('.lvl[data-i="0"] .lvl-stars')).startsWith('★★★'), 'в списке уровней видны звёзды');
      check((await page.textContent('.total-stars')).includes('3 из 45'), 'общий счёт звёзд');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cr_save')));
      check(saved && saved.version === 2 && saved.levels[1].stars === 3, 'прогресс сохранён с номером версии формата');

      // Ссылка на решение открывает конструкцию
      await page.goto(clip);
      await page.waitForFunction(() => window.__game);
      check(await page.evaluate(() => window.__game.state.parts.length) === 1, 'ссылка восстанавливает конструкцию');

      // Старая победа не всплывает после сброса (ошибка из ревью)
      await page.evaluate(() => { const g = window.__game; g.loadLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForFunction(() => window.__game.state.winTimer > 0, null, { timeout: 30000 });
      await page.evaluate(() => { window.__game.toBuild(); window.__game.startRun(); });
      await page.waitForTimeout(1800);
      check(await page.isHidden('#overlay'), 'после сброса экран прошлой победы не появляется');

      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('Телефон:');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }, () => {
        window.__shared = null;
        navigator.share = (d) => { window.__shared = d; return Promise.resolve(); };
        navigator.canShare = () => true;
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      const sizes = await page.$$eval('button', (bs) => bs.filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); }));
      check(Math.min(...sizes) >= 44, `все кнопки не меньше 44 px (минимум ${Math.min(...sizes).toFixed(0)})`);
      await page.tap('#btn-share');
      await page.waitForFunction(() => window.__shared);
      const shared = await page.evaluate(() => window.__shared);
      check(shared && shared.url.includes('#l=1'), 'на телефоне «Поделиться» открывает системное меню (Web Share API)');
      await page.screenshot({ path: path.join(root, 'tests', 'screenshot-phone.png') });
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('Заблокированное хранилище:');
    {
      const { ctx, page, errors } = await newPage(browser, {}, () => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access denied', 'SecurityError'); } });
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      await winLevel(page, 0);
      check(await page.evaluate(() => window.__game.progress.stars(1)) === 3, 'игра работает и запоминает прогресс в памяти');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('Производительность (CPU замедлен в 4 раза):');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      // Самый «тяжёлый» уровень по числу тел — домино (уровень 7). Меряем работу JS за кадр
      // (физика + отрисовка): именно она должна влезать в бюджет 16,7 мс. Растеризацию headless-Chromium
      // делает программно, без GPU, поэтому полное время кадра здесь не показательно для телефона.
      const perf = await page.evaluate(() => new Promise((resolve) => {
        const g = window.__game, R = g.renderer, st = g.state;
        const draw = R.draw.bind(R), tick = st.tick;
        const work = [];
        let cur = 0;
        st.tick = (d, cb) => { const t = performance.now(); const o = tick(d, cb); cur = performance.now() - t; return o; };
        R.draw = (v, d) => { const t = performance.now(); draw(v, d); work.push(cur + performance.now() - t); };
        g.loadLevel(6, g.LEVELS[6].solution);
        g.startRun();
        const t0 = performance.now();
        const wait = () => (work.length < 300 ? requestAnimationFrame(wait) : resolve({ work: work.slice(10), frame: (performance.now() - t0) / work.length }));
        requestAnimationFrame(wait);
      }));
      const sorted = [...perf.work].sort((a, b) => a - b);
      const avg = sorted.reduce((s, v) => s + v, 0) / sorted.length;
      const p95 = sorted[Math.floor(sorted.length * 0.95)];
      console.log(`    работа JS за кадр: среднее ${avg.toFixed(1)} мс, p95 ${p95.toFixed(1)} мс; полный кадр в headless ${perf.frame.toFixed(1)} мс`);
      check(p95 < 8, 'физика и отрисовка занимают меньше половины бюджета 60 FPS (p95 < 8 мс) при 4× замедлении CPU');

      // Утечки: 40 циклов «пуск → сброс»
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6; };
      const cycles = (n) => page.evaluate((k) => new Promise((resolve) => {
        const g = window.__game;
        let i = 0;
        const step = () => {
          if (i++ >= k) return resolve();
          g.startRun();
          setTimeout(() => { g.toBuild(); setTimeout(step, 30); }, 120);
        };
        step();
      }), n);
      await cycles(10);
      const before = await heap();
      await cycles(40);
      const after = await heap();
      console.log(`    память после 10 циклов ${before.toFixed(1)} МБ, после ещё 40 — ${after.toFixed(1)} МБ`);
      check(after - before < 3, 'многократный пуск и сброс не копят память (рост < 3 МБ)');
      check(await page.evaluate(() => window.__game.state.sim.engine.world.bodies.length > 0), 'текущая попытка цела после циклов');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  if (failed) { console.log(`\nПровалено проверок: ${failed}`); process.exit(1); }
  console.log('\nВсе браузерные проверки пройдены.');
})().catch((e) => { console.error(e); process.exit(1); });
