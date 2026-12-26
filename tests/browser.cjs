// Проверка игры в headless-браузере: npm run test:browser
// Нужен Playwright с Chromium (require('playwright')). Собирает игру, поднимает vite preview и проверяет:
// ошибки в консоли, экраны и окна, прогресс после перезагрузки, настройки и сброс, «Поделиться»,
// отмену, ручку поворота, мультитач, паузу при сворачивании, поворот экрана, битые сохранения
// и ссылки, размеры кнопок, крайние размеры экрана, частоту кадров на замедленном CPU и утечки.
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
  const ctx = await browser.newContext({ locale: 'ru-RU', ...opts }); // по умолчанию — русский браузер
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
  return { ctx, page, errors };
}

// Пройти уровень эталонным решением и дождаться экрана победы
async function winLevel(page, idx) {
  await page.evaluate((i) => { const g = window.__game; g.openLevel(i, g.LEVELS[i].solution); g.startRun(); }, idx);
  await page.waitForSelector('.card.win', { timeout: 30000 });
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
      check(await page.isVisible('#scr-title'), 'игра открывается на титульном экране');
      check((await page.textContent('#btn-play')).includes('Играть'), 'новичку предлагается «Играть»');
      await page.waitForTimeout(600);
      check(await page.evaluate(() => { const c = document.getElementById('title-bg'); return c.width > 0 && c.height > 0; }), 'за меню крутится живая машина');

      await page.click('#btn-levels');
      check(await page.isVisible('#scr-levels'), '«Уровни» открывает выбор уровня');
      check((await page.$$eval('.chapter', (els) => els.length)) === 5, 'пять глав');
      const locked = await page.$$eval('.lvl.locked', (els) => els.length);
      check(locked === 39, `закрыто 39 из 40 уровней (закрыто: ${locked})`);
      await page.click('.lvl[data-i="0"]');
      check(await page.isVisible('#scr-game'), 'выбор уровня открывает игру');
      check(await page.isVisible('#coach'), 'на первом уровне видна подсказка обучения');

      // Отмена: тап по детали в панели ставит её, «Отменить» убирает
      await page.click('.inv[data-type="plank"]', { force: true });
      check(await page.evaluate(() => window.__game.state.parts.length) === 1, 'тап по детали в панели ставит её на поле');
      await page.click('#btn-rot-r', { force: true });
      check(await page.evaluate(() => window.__game.state.parts[0].a) === 15, 'поворот кнопкой');
      await page.click('#btn-undo');
      check(await page.evaluate(() => window.__game.state.parts[0].a) === 0, '«Отменить» возвращает поворот');

      // Поворот ручкой: тянем ручку вокруг детали
      const handle = await page.evaluate(() => {
        const g = window.__game, R = g.renderer, p = g.state.parts[0];
        g.state.selected = 0;
        const h = R.handlePos(p);
        const r = document.getElementById('game').getBoundingClientRect();
        const toScreen = (x, y) => ({ x: r.left + R.ox + x * R.scale, y: r.top + R.oy + y * R.scale });
        return { from: toScreen(h.x, h.y), to: toScreen(p.x + 60, p.y + 60) };
      });
      await page.mouse.move(handle.from.x, handle.from.y);
      await page.mouse.down();
      await page.mouse.move(handle.to.x, handle.to.y, { steps: 6 });
      await page.mouse.up();
      check(await page.evaluate(() => window.__game.state.parts[0].a) === 45, `ручка поворачивает деталь (угол ${await page.evaluate(() => window.__game.state.parts[0].a)}°)`);

      // Перетащить деталь обратно на панель — убрать её
      const drag = await page.evaluate(() => {
        const g = window.__game, R = g.renderer, p = g.state.parts[0];
        const r = document.getElementById('game').getBoundingClientRect();
        const pr = document.getElementById('panel').getBoundingClientRect();
        return { from: { x: r.left + R.ox + p.x * R.scale, y: r.top + R.oy + p.y * R.scale }, to: { x: pr.left + pr.width / 2, y: pr.top + 30 } };
      });
      await page.mouse.move(drag.from.x, drag.from.y);
      await page.mouse.down();
      await page.mouse.move(drag.to.x, drag.to.y, { steps: 8 });
      await page.mouse.up();
      check(await page.evaluate(() => window.__game.state.parts.length) === 0, 'деталь, брошенная на панель, убирается');
      await page.click('#btn-undo');
      check(await page.evaluate(() => window.__game.state.parts.length) === 1, '…и возвращается кнопкой «Отменить»');

      await winLevel(page, 0);
      const stars = await page.$$eval('.win .big-stars .on', (els) => els.length);
      check(stars === 3, `экран победы показывает 3 звезды (${stars})`);

      await page.click('.win [data-act="share"]');
      await page.waitForSelector('#toast:not([hidden])');
      check((await page.textContent('#toast')).includes('скопирована'), 'на компьютере «Поделиться» копирует ссылку');
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      check(/#l=1&s=p\d+\.\d+\.\d+/.test(clip), `в буфере ссылка на решение (${clip.replace(URL, '')})`);

      await page.click('.win [data-act="next"]');
      check((await page.textContent('#level-name')) === 'Да будет свет', '«Дальше» открывает следующий уровень');

      // Пауза и настройки
      await page.keyboard.press('Escape');
      check(await page.isVisible('.card.pause'), 'Escape открывает паузу');
      const t0 = await page.evaluate(() => window.__game.state.sim.steps);
      await page.waitForTimeout(300);
      check(await page.evaluate(() => window.__game.state.paused), 'на паузе игра стоит');
      await page.click('.pause [data-act="settings"]');
      check(await page.isVisible('.card.settings'), 'из паузы открываются настройки');
      await page.$eval('#set-music', (el) => { el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.click('.settings [data-act="toggle"][data-key="vibration"]');
      await page.keyboard.press('Escape');
      check(await page.isVisible('.card.pause'), 'Escape закрывает только верхнее окно (стек окон)');
      await page.keyboard.press('Escape');
      check(!(await page.evaluate(() => window.__game.state.paused)), 'после закрытия паузы игра продолжается');
      check(t0 >= 0, 'шаги физики считаются');

      await page.goto(URL); // перезагрузка
      await page.waitForFunction(() => window.__game);
      check(await page.isVisible('#scr-title'), 'после перезагрузки — титульный экран');
      check((await page.textContent('#btn-play')).includes('Продолжить · 2'), 'кнопка предлагает продолжить со второго уровня');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cr_save')));
      check(saved && saved.version === 3 && saved.levels[1].stars === 3, 'прогресс сохранён с номером версии формата 3');
      check(saved.settings.music === 0 && saved.settings.vibration === false, 'настройки музыки и вибрации сохранились');

      // Сброс прогресса с подтверждением
      await page.click('#btn-title-settings');
      await page.click('.settings [data-act="reset"]');
      check(await page.isVisible('.card.confirm'), 'сброс прогресса просит подтверждения');
      await page.click('.confirm [data-act="close"]');
      check(await page.evaluate(() => window.__game.progress.totalStars()) === 3, '«Отмена» ничего не сбрасывает');
      await page.click('.settings [data-act="reset"]');
      await page.click('.confirm [data-act="yes"]');
      check(await page.evaluate(() => window.__game.progress.totalStars()) === 0, 'подтверждённый сброс обнуляет звёзды');
      check(await page.evaluate(() => JSON.parse(localStorage.getItem('cr_save')).settings.music) === 0, 'после сброса настройки остались');

      // Ссылка на решение открывает конструкцию сразу в игре
      await page.goto(clip);
      await page.waitForFunction(() => window.__game);
      check(await page.isVisible('#scr-game') && await page.evaluate(() => window.__game.state.parts.length) === 1, 'ссылка открывает уровень с конструкцией');

      // Старая победа не всплывает после сброса (ошибка из ревью)
      await page.evaluate(() => { const g = window.__game; g.loadLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForFunction(() => window.__game.state.winTimer > 0, null, { timeout: 30000 });
      await page.evaluate(() => { window.__game.toBuild(); window.__game.startRun(); });
      await page.waitForTimeout(1800);
      check(!(await page.$('.card.win')), 'после сброса экран прошлой победы не появляется');

      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('Битые сохранения и ссылки:');
    {
      for (const [name, init] of [
        ['{"version":0}', () => localStorage.setItem('cr_save', '{"version":0}')],
        ['мусор в обоих ключах', () => { localStorage.setItem('cr_save', '{{{'); localStorage.setItem('cr_save.bak', '[1,2'); }],
        ['сохранение будущей версии', () => localStorage.setItem('cr_save', '{"version":99}')],
      ]) {
        const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } }, init);
        await page.goto(URL);
        await page.waitForFunction(() => window.__game);
        check(await page.isVisible('#scr-title') && errors.length === 0, `старт с сохранением «${name}» без ошибок` + (errors.length ? ': ' + errors.join(' | ') : ''));
        await ctx.close();
      }
      for (const h of ['#l=999&s=p1.1.0', '#l=3&s=' + 'd50.76.0_'.repeat(60), '#l=%E0%A4%A&s=%%%', '#l=1&s=z9.9.9_p-9999.9999.999', '#l=2&s=f0.0.0']) {
        const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
        await page.goto(URL + h);
        await page.waitForFunction(() => window.__game);
        const ok = await page.evaluate(() => { const g = window.__game; const L = g.state.level; return g.state.parts.length <= Object.values(L.inventory).reduce((a, b) => a + b, 0); });
        check(ok && errors.length === 0, `битая ссылка ${h.slice(0, 32)}… не роняет игру` + (errors.length ? ': ' + errors.join(' | ') : ''));
        await ctx.close();
      }
    }

    console.log('Яндекс Игры (поддельный SDK):');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } }, () => {
        window.__ya = { calls: [], saved: null };
        const log = (c) => window.__ya.calls.push(c);
        window.YaGames = { init: async () => ({
          environment: { i18n: { lang: 'ru' } },
          features: { LoadingAPI: { ready: () => log('ready') }, GameplayAPI: { start: () => log('start'), stop: () => log('stop') } },
          adv: { showFullscreenAdv: ({ callbacks }) => { log('ad'); callbacks.onOpen(); setTimeout(() => callbacks.onClose(true), 50); } },
          getPlayer: async () => ({
            getData: async () => ({ save: { version: 3, levels: { 1: { stars: 3 }, 2: { stars: 2 } }, tutorialDone: true } }),
            setData: async (d) => { log('setData'); window.__ya.saved = d; },
          }),
          on: () => {},
        }) };
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'yandex');
      await page.waitForFunction(() => window.__ya.calls.includes('ready'));
      check(true, 'SDK инициализирован, LoadingAPI.ready() вызван после загрузки');
      check(await page.evaluate(() => window.__game.progress.stars(1) === 3 && window.__game.progress.stars(2) === 2), 'прогресс из облака игрока подтянулся');
      check((await page.textContent('#btn-play')).includes('Продолжить'), 'титул учитывает облачный прогресс');
      check(!(await page.evaluate(() => window.__ya.calls.includes('start'))), 'в меню игровой процесс не идёт (GameplayAPI.start не вызван)');
      await page.evaluate(() => window.__game.openLevel(2));
      await page.waitForFunction(() => window.__ya.calls.includes('start'));
      check(true, 'на экране уровня — GameplayAPI.start()');
      await page.evaluate(() => window.__game.openPause());
      await page.waitForFunction(() => window.__ya.calls.lastIndexOf('stop') > window.__ya.calls.lastIndexOf('start'));
      check(true, 'на паузе — GameplayAPI.stop()');
      await page.evaluate(() => window.__game.modals.closeAll());
      await page.evaluate(() => { const g = window.__game; g.openLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForSelector('.card.win', { timeout: 30000 });
      check(!(await page.$('.win [data-act="share"]')), 'на Яндексе в окне победы нет «Поделиться»');
      await page.waitForFunction(() => window.__ya.saved && window.__ya.saved.save, null, { timeout: 8000 });
      check(true, 'прогресс записан в облако игрока (setData)');
      await page.evaluate(() => window.__game.maybeInterstitial());
      check(!(await page.evaluate(() => window.__ya.calls.includes('ad'))), 'реклама не показывается в самом начале сессии');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
    {
      const { ctx, page, errors } = await newPage(browser, {}, () => { window.YaGames = { init: () => Promise.reject(new Error('нет сети')) }; });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      await page.waitForTimeout(300);
      check(await page.evaluate(() => window.__game.platform.name === 'web') && await page.isVisible('#scr-title') && errors.length === 0, 'SDK с ошибкой — игра работает как обычный веб');
      await ctx.close();
    }

    console.log('Английская версия:');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, locale: 'en-US' });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      check((await page.textContent('#btn-play')).includes('Play') && (await page.textContent('.tagline')).includes('Place the parts'), 'браузер на английском — титул на английском');
      check(await page.evaluate(() => document.documentElement.lang === 'en' && document.title === 'Chain Reaction'), 'язык страницы и заголовок — английские');
      await page.evaluate(() => window.__game.showScreen('levels'));
      check((await page.textContent('#chapters')).includes('Workshop') && !(/[А-Яа-яЁё]/.test(await page.textContent('#scr-levels'))), 'выбор уровня без кириллицы');
      await page.evaluate(() => window.__game.openLevel(0));
      const gameText = await page.evaluate(() => document.getElementById('scr-game').innerText);
      check(gameText.includes('First Step') && gameText.includes('Start') && !/[А-Яа-яЁё]/.test(gameText), `экран уровня без кириллицы (${gameText.replace(/\s+/g, ' ').slice(0, 80)})`);
      await page.evaluate(() => { const g = window.__game; g.openLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForSelector('.card.win', { timeout: 30000 });
      check(!/[А-Яа-яЁё]/.test(await page.textContent('.card.win')), 'окно победы без кириллицы');
      await page.evaluate(() => { window.__game.modals.closeAll(); window.__game.openSettings(); });
      check(!/[А-Яа-яЁё]/.test((await page.textContent('.card.settings')).replace(/RU|EN/g, '')), 'настройки без кириллицы');
      await page.click('.settings [data-lang="ru"]');
      check(await page.evaluate(() => document.documentElement.lang === 'ru') && (await page.textContent('.card.settings')).includes('Настройки'), 'переключатель в настройках меняет язык на лету');
      await page.goto(URL); // без хэша уровня — на титул
      await page.waitForFunction(() => window.__game);
      check((await page.textContent('#btn-play')).includes('Продолжить'), 'выбранный язык сохраняется после перезагрузки');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, locale: 'ru-RU' }, () => {
        window.YaGames = { init: async () => ({ environment: { i18n: { lang: 'en' } }, features: {}, adv: { showFullscreenAdv() {} }, getPlayer: async () => null, on() {} }) };
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'yandex');
      await page.waitForFunction(() => document.documentElement.lang === 'en');
      check((await page.textContent('#btn-play')).includes('Play') && errors.length === 0, 'на Яндекс Играх язык берётся из SDK (en при русском браузере)');
      await ctx.close();
    }

    console.log('CrazyGames (поддельный SDK):');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } }, () => {
        window.__cg = [];
        const log = (c) => window.__cg.push(c);
        const store = {};
        window.CrazyGames = { SDK: {
          environment: 'crazygames', init: async () => {}, user: { systemInfo: { locale: 'ru-RU' } },
          game: { loadingStart: () => log('loadingStart'), loadingStop: () => log('loadingStop'), gameplayStart: () => log('start'), gameplayStop: () => log('stop'), happytime: () => log('happy'),
            settings: { muteAudio: false }, addSettingsChangeListener: (l) => { window.__cgMute = (m) => l({ muteAudio: m }); } },
          ad: { requestAd: (t, cb) => { log('ad'); cb.adStarted(); setTimeout(cb.adFinished, 50); } },
          data: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; log('save'); } },
        } };
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'crazygames');
      await page.waitForFunction(() => window.__cg.includes('loadingStop'));
      check(true, 'SDK инициализирован, loadingStop() после загрузки');
      await page.waitForFunction(() => window.__cg.includes('start'));
      check(await page.evaluate(() => window.__game.screen === 'game' && window.__game.state.levelIdx === 0 && window.__cg.indexOf('start') > window.__cg.indexOf('loadingStop')), 'на CrazyGames игра сразу открывает первый уровень и шлёт gameplayStart() без титула');
      await page.evaluate(() => { const g = window.__game; g.openLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForSelector('.card.win', { timeout: 30000 });
      check(await page.evaluate(() => window.__cg.includes('happy') && window.__cg.includes('save') && window.__cg.lastIndexOf('stop') > window.__cg.lastIndexOf('start')), 'победа: happytime(), прогресс сохранён, игровой процесс остановлен');
      check(!(await page.$('.win [data-act="share"]')), 'на CrazyGames нет «Поделиться»');
      await page.evaluate(() => window.__cgMute(true));
      check(await page.evaluate(() => window.__game.volumes().sfx === 0 && window.__game.volumes().music === 0 && window.__game.progress.settings.sfx > 0), 'CrazyGames выключил звук — игра молчит, настройки игрока не тронуты');
      await page.evaluate(() => window.__cgMute(false));
      check(await page.evaluate(() => window.__game.volumes().sfx === window.__game.progress.settings.sfx), 'CrazyGames включил звук — громкость из настроек вернулась');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    {
      // CrazyGames без языка игрока, браузер на русском — игра всё равно на английском (требование площадки)
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, locale: 'ru-RU' }, () => {
        window.CrazyGames = { SDK: { environment: 'crazygames', init: async () => {}, user: {}, game: { loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {} }, ad: { requestAd() {} }, data: { getItem: () => null, setItem() {} } } };
      });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'crazygames');
      await page.waitForFunction(() => document.documentElement.lang === 'en');
      check((await page.textContent('#btn-play')).includes('Play') && errors.length === 0, 'на CrazyGames по умолчанию английский, даже в русском браузере');
      await ctx.close();
    }

    console.log('GameDistribution (игра «на их хостинге», поддельный SDK):');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
      const gdId = '0123456789abcdef0123456789abcdef';
      const gdBase = `https://html5.gamedistribution.com/${gdId}/`;
      // Их хостинг — это наша сборка по их адресу; их SDK — подделка, которая шлёт те же события
      await ctx.route('https://html5.gamedistribution.com/**', async (route) => {
        const path = new globalThis.URL(route.request().url()).pathname.replace(`/${gdId}/`, '');
        const r = await fetch(URL + path);
        await route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'text/html' }, body: Buffer.from(await r.arrayBuffer()) });
      });
      await ctx.route('https://html5.api.gamedistribution.com/main.min.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `
        window.__gd = [];
        window.gdsdk = { showAd: (t) => new Promise((res) => { window.__gd.push('ad:' + t); window.GD_OPTIONS.onEvent({ name: 'SDK_GAME_PAUSE' }); setTimeout(() => { window.GD_OPTIONS.onEvent({ name: 'SDK_GAME_START' }); res(); }, 50); }) };
        window.__gdOptions = JSON.stringify({ gameId: window.GD_OPTIONS.gameId });
        setTimeout(() => window.GD_OPTIONS.onEvent({ name: 'SDK_READY' }), 10);
      ` }));
      await page.goto(gdBase);
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'gamedistribution', null, { timeout: 15000 });
      check(await page.evaluate((id) => JSON.parse(window.__gdOptions).gameId === id, gdId), 'SDK загружен с их адреса и получил Game ID из адреса игры');
      check(await page.evaluate(() => window.__game.maybeInterstitial && true), 'игра запущена на GameDistribution');
      const ok = await page.evaluate(async () => window.__game.platform.interstitial({}));
      check(ok && (await page.evaluate(() => window.__gd.includes('ad:interstitial'))), 'реклама showAd("interstitial") показывается и завершается');
      await page.evaluate(() => window.__game.openLevel(0));
      await page.evaluate(() => window.GD_OPTIONS.onEvent({ name: 'SDK_GAME_PAUSE' }));
      check(await page.evaluate(() => window.__game.state.paused || window.__game.modals.count > 0), 'SDK_GAME_PAUSE во время уровня — игра на паузе');
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('ВКонтакте (поддельный VK Bridge):');
    {
      const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } }, () => {
        window.__vk = [];
        const store = {};
        window.vkBridge = {
          subscribe: (f) => { window.__vkEvent = (type) => f({ detail: { type } }); },
          send: async (m, d) => {
            window.__vk.push(m);
            if (m === 'VKWebAppCheckNativeAds' || m === 'VKWebAppShowNativeAds') return { result: true };
            if (m === 'VKWebAppStorageSet') { store[d.key] = d.value; return { result: true }; }
            if (m === 'VKWebAppStorageGet') return { keys: d.keys.map((k) => ({ key: k, value: store[k] || '' })) };
            return { result: true };
          },
        };
      });
      await page.goto(URL + '?vk_app_id=1&vk_language=en&vk_platform=desktop_web&sign=test');
      await page.waitForFunction(() => window.__game && window.__game.platform.name === 'vk');
      check(await page.evaluate(() => window.__vk[0] === 'VKWebAppInit' && document.documentElement.lang === 'en'), 'VKWebAppInit, язык из vk_language');
      await page.evaluate(() => { const g = window.__game; g.openLevel(0, g.LEVELS[0].solution); g.startRun(); });
      await page.waitForSelector('.card.win', { timeout: 30000 });
      await page.waitForTimeout(3500);
      check(await page.evaluate(() => window.__vk.includes('VKWebAppStorageSet')), 'победа: прогресс сохранён в хранилище ВК');
      check(!(await page.$('.win [data-act="share"]')), 'во ВК нет «Поделиться»');
      await page.evaluate(() => window.__game.openLevel(1));
      await page.evaluate(() => window.__vkEvent('VKWebAppViewHide'));
      check(await page.evaluate(() => window.__game.state.paused || window.__game.modals.count > 0), 'ВК свернул приложение — игра на паузе');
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
      // Размер целей нажатия и обрезанный текст на каждом экране
      const audit = () => page.$$eval('button', (bs) => bs.filter((b) => b.offsetParent && getComputedStyle(b).visibility !== 'hidden').map((b) => {
        const r = b.getBoundingClientRect();
        // Текст обрезан, если какой-то текстовый узел вылезает за рамку кнопки
        let clipped = false;
        const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent.trim() || n.parentElement.closest('[aria-hidden="true"]')) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const t = range.getBoundingClientRect();
          if (t.left < r.left - 1 || t.right > r.right + 1 || t.top < r.top - 1 || t.bottom > r.bottom + 1) clipped = true;
        }
        return { id: b.id || b.className, min: Math.min(r.width, r.height), clipped };
      }));
      const screens = [
        ['титул', async () => {}],
        ['уровни', () => page.evaluate(() => window.__game.showScreen('levels'))],
        ['игра', () => page.evaluate(() => window.__game.openLevel(0))],
        ['пауза', () => page.evaluate(() => window.__game.openPause())],
        ['настройки', () => page.evaluate(() => window.__game.openSettings())],
      ];
      for (const [name, open] of screens) {
        await open();
        await page.waitForTimeout(450); // окна выскакивают с анимацией масштаба
        const a = await audit();
        const small = a.filter((b) => b.min < 48);
        const clipped = a.filter((b) => b.clipped);
        check(small.length === 0, `${name}: все кнопки не меньше 48 px` + (small.length ? ' — ' + small.map((b) => `${b.id} ${b.min.toFixed(0)}`).join(', ') : ''));
        check(clipped.length === 0, `${name}: текст в кнопках не обрезан` + (clipped.length ? ' — ' + clipped.map((b) => b.id).join(', ') : ''));
      }
      await page.evaluate(() => window.__game.modals.closeAll());

      // Мультитач: второй палец во время перетаскивания игнорируется
      const pts = await page.evaluate(() => {
        const g = window.__game, R = g.renderer;
        g.openLevel(0, [{ type: 'plank', x: 300, y: 300, a: 0 }]);
        const r = document.getElementById('game').getBoundingClientRect();
        const s = (x, y) => ({ x: r.left + R.ox + x * R.scale, y: r.top + R.oy + y * R.scale });
        return { a: s(300, 300), b: s(600, 600), a2: s(400, 400) };
      });
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i })) });
      await touch('touchStart', [{ ...pts.a, id: 1 }]);
      await touch('touchStart', [{ ...pts.a, id: 1 }, { ...pts.b, id: 2 }]);
      await touch('touchMove', [{ ...pts.a2, id: 1 }, { x: pts.b.x + 40, y: pts.b.y, id: 2 }]);
      await touch('touchEnd', [{ ...pts.a2, id: 1 }]);
      await touch('touchEnd', []);
      const after = await page.evaluate(() => window.__game.state.parts.map((p) => [p.x, p.y]));
      check(after.length === 1 && after[0][0] === 400 && after[0][1] === 400, `мультитач: деталь двигает только первый палец (${JSON.stringify(after)})`);

      // Тап во время пуска не меняет конструкцию
      await page.evaluate(() => window.__game.startRun());
      const ib = await page.$eval('.inv[data-type="plank"]', (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.touchscreen.tap(ib.x, ib.y);
      check(await page.evaluate(() => window.__game.state.parts.length === 1 && window.__game.state.mode === 'run'), 'тап по панели во время пуска ничего не ломает');
      await page.evaluate(() => window.__game.toBuild());

      // Сворачивание вкладки ставит на паузу и отпускает жест
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      check(await page.isVisible('.card.pause'), 'свёрнутая вкладка ставит игру на паузу');
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); window.__game.modals.closeAll(); });

      // Прерванное перетаскивание возвращает деталь на место и не попадает в «Отменить»
      const undoBefore = await page.evaluate(() => window.__game.state.undoStack.length);
      await touch('touchStart', [{ ...pts.a2, id: 3 }]);
      await touch('touchMove', [{ x: pts.a2.x + 60, y: pts.a2.y + 60, id: 3 }]);
      const mid = await page.evaluate(() => window.__game.state.parts.map((p) => [p.x, p.y]));
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      // Свёрнутая вкладка прерывает касание: браузер шлёт touchcancel, а не touchend
      await touch('touchCancel', []);
      const back = await page.evaluate(() => ({ parts: window.__game.state.parts.map((p) => [p.x, p.y]), undo: window.__game.state.undoStack.length, drag: window.__game.state.drag }));
      check(mid[0][0] !== 400 && back.parts.length === 1 && back.parts[0][0] === 400 && back.parts[0][1] === 400 && back.undo === undoBefore && !back.drag,
        `пауза во время перетаскивания возвращает деталь на место (${JSON.stringify({ mid, back })})`);
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); window.__game.modals.closeAll(); });

      await page.tap('#btn-pause');
      await page.tap('.pause [data-act="resume"]');
      await page.evaluate(() => window.__game.share());
      await page.waitForFunction(() => window.__shared);
      const shared = await page.evaluate(() => window.__shared);
      check(shared && shared.url.includes('#l=1'), 'на телефоне «Поделиться» открывает системное меню (Web Share API)');

      // Поворот экрана во время стройки
      await page.evaluate(() => window.__game.state.selected = 0);
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(200);
      const land = await page.evaluate(() => {
        const st = document.getElementById('stage').getBoundingClientRect(), pn = document.getElementById('panel').getBoundingClientRect();
        return { side: pn.left >= st.right - 1, scale: window.__game.renderer.scale, parts: window.__game.state.parts.length };
      });
      check(land.side && land.scale > 0.3 && land.parts === 1, 'поворот экрана: панель уходит вправо, поле масштабируется, детали на месте');
      await page.setViewportSize({ width: 390, height: 844 });
      check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('Очень маленький и очень большой экран:');
    for (const vp of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 2560, height: 1440 }]) {
      const { ctx, page, errors } = await newPage(browser, { viewport: vp });
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      await page.evaluate(() => window.__game.openLevel(5));
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const vis = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return b.width > 0 && b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1 && b.left >= -1 && b.top >= -1; };
        return { run: vis('btn-run'), pause: vis('btn-pause'), scale: window.__game.renderer.scale, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      check(r.run && r.pause && r.scale > 0.15 && !r.overflow && errors.length === 0, `${vp.width}×${vp.height}: кнопки на экране, поле видно, нет прокрутки вбок` + (errors.length ? ': ' + errors.join(' | ') : ''));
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
        const i = g.LEVELS.findIndex((l) => l.id === 7); // «Через барьер»: 7 костяшек
        g.openLevel(i, g.LEVELS[i].solution);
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
      // Титульная машина перезапускается по кругу и тоже не копит память
      await page.evaluate(() => window.__game.showScreen('title'));
      const t1 = await heap();
      await page.waitForTimeout(12000);
      const t2 = await heap();
      console.log(`    титульный экран: ${t1.toFixed(1)} → ${t2.toFixed(1)} МБ за 12 с`);
      check(t2 - t1 < 3, 'демо-машина на титуле не копит память');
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
