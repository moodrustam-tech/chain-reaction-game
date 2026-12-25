// Скриншоты основных экранов: телефон 390×844 (портрет) и компьютер 1440×900.
// Запуск: npm run build && node tools/screenshots.cjs  → docs/screenshots/*.png
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const PORT = 4179;
const URL = `http://localhost:${PORT}/`;
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const only = process.argv[2];

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(URL); if (r.ok) return; } catch { /* ждём */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('vite preview не запустился');
}

const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  'phone-landscape': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// Прогресс «середины игры»: пройдена первая глава и часть второй
const MID_SAVE = JSON.stringify({ version: 3, levels: { 1: { stars: 3 }, 2: { stars: 3 }, 3: { stars: 2 }, 9: { stars: 3 }, 8: { stars: 1 }, 10: { stars: 2 } }, settings: { sfx: 0.8, music: 0.5, vibration: true, reducedMotion: null }, tutorialDone: true });

async function shots(browser, name) {
  const ctx = await browser.newContext(DEVICES[name]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const snap = async (n) => { await page.waitForTimeout(450); await page.screenshot({ path: path.join(OUT, `${name}-${n}.png`) }); };

  await page.goto(URL);
  await page.waitForFunction(() => window.__game);
  await page.waitForTimeout(1600);
  await snap('01-title-new');
  await page.evaluate((s) => localStorage.setItem('cr_save', s), MID_SAVE);
  await page.reload();
  await page.waitForFunction(() => window.__game);
  await page.waitForTimeout(2600);
  await snap('02-title');
  await page.evaluate(() => window.__game.showScreen('levels'));
  await snap('03-levels');
  await page.evaluate(() => { const el = document.getElementById('chapters'); el.scrollTop = el.scrollHeight; });
  await snap('03b-levels-end');
  // Обучение на первом уровне
  await page.evaluate(() => { const g = window.__game; g.progress.data.tutorialDone = false; g.openLevel(0); });
  await snap('04-tutorial');
  // Стройка: уровень с несколькими деталями, одна выбрана, одна стоит неправильно
  await page.evaluate(() => {
    const g = window.__game; g.progress.data.tutorialDone = true;
    const i = g.LEVELS.findIndex((l) => l.id === 14);
    g.openLevel(i, [{ type: 'spring', x: 120, y: 650, a: 15 }, { type: 'domino', x: 470, y: 380, a: 0 }]);
    g.state.selected = 0; g.state.rebuild();
  });
  await snap('05-build');
  // Пуск
  await page.evaluate(() => { const g = window.__game; const i = g.LEVELS.findIndex((l) => l.id === 13); g.openLevel(i, g.LEVELS[i].solution); g.startRun(); });
  await page.waitForTimeout(900);
  await snap('06-run');
  // Победа
  await page.evaluate(() => { const g = window.__game; g.openLevel(1, g.LEVELS[1].solution); g.startRun(); });
  await page.waitForSelector('.card.win', { timeout: 30000 });
  await page.waitForTimeout(1200);
  await snap('07-win');
  // Неудача после нескольких попыток
  await page.evaluate(() => { const g = window.__game; g.modals.closeAll(); const i = g.LEVELS.findIndex((l) => l.id === 11); g.openLevel(i, []); g.state.fails = 1; g.startRun(); });
  await page.waitForSelector('#sheet:not([hidden])', { timeout: 30000 });
  await snap('08-fail-hint');
  await page.evaluate(() => { document.querySelector('#sheet [data-act="ghost"]').click(); });
  await snap('09-ghost');
  await page.evaluate(() => window.__game.openPause());
  await snap('10-pause');
  // Новые главы: карточка новой детали, фабрика и обсерватория
  await page.evaluate(() => { const g = window.__game; g.modals.closeAll(); g.openLevel(g.LEVELS.findIndex((l) => l.id === 25)); });
  await snap('13-new-part');
  await page.evaluate(() => { const g = window.__game; const i = g.LEVELS.findIndex((l) => l.id === 30); g.openLevel(i, g.LEVELS[i].solution); g.state.selected = 1; g.state.rebuild(); });
  await snap('14-factory');
  await page.evaluate(() => { const g = window.__game; const i = g.LEVELS.findIndex((l) => l.id === 40); g.openLevel(i, g.LEVELS[i].solution); });
  await snap('15-observatory');
  await page.evaluate(() => window.__game.startRun());
  await page.waitForTimeout(1500);
  await snap('16-observatory-run');
  await page.evaluate(() => { const g = window.__game; g.toBuild(); g.openPause(); });
  await page.evaluate(() => { window.__game.modals.closeAll(); window.__game.openSettings(); });
  await snap('11-settings');
  await page.evaluate(() => document.querySelector('.settings [data-act="reset"]').click());
  await snap('12-confirm-reset');
  if (errors.length) console.log(name, 'ошибки в консоли:', errors);
  await ctx.close();
}

(async () => {
  const root = path.join(__dirname, '..');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  const browser = await chromium.launch();
  try {
    await waitForServer();
    for (const name of Object.keys(DEVICES)) if (!only || only === name) await shots(browser, name);
  } finally {
    await browser.close();
    server.kill();
  }
  console.log('Скриншоты сохранены в docs/screenshots/');
})().catch((e) => { console.error(e); process.exit(1); });
