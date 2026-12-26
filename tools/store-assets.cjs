// Материалы для карточки игры на площадках: иконка, обложка, скриншоты.
// Запуск: npm run build && node tools/store-assets.cjs [en] → docs/yandex/ (английская версия — docs/yandex/en/)
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const PORT = 4181, URL = `http://localhost:${PORT}/`;
const LANG = process.argv[2] === 'en' ? 'en' : 'ru';
const OUT = path.join(__dirname, '..', 'docs', 'yandex', LANG === 'en' ? 'en' : '');
require('node:fs').mkdirSync(OUT, { recursive: true });
const LOGO = LANG === 'en' ? ['Chain', 'Reaction'] : ['Цепная', 'реакция'];
const SAVE = JSON.stringify({ version: 3, levels: Object.fromEntries([1, 2, 17, 16, 3, 9, 18, 8, 10, 20, 19, 4, 5].map((id, i) => [id, { stars: 3 - (i % 3 === 2 ? 1 : 0) }])), settings: { sfx: 0.8, music: 0.5, vibration: true, reducedMotion: null }, tutorialDone: true });

async function wait() { for (let i = 0; i < 100; i++) { try { if ((await fetch(URL)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); } throw new Error('preview'); }

(async () => {
  const root = path.join(__dirname, '..');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  const browser = await chromium.launch();
  try {
    await wait();
    // Иконка 512×512 и обложка 800×470 — отдельная страница в стиле игры
    const art = await browser.newPage({ viewport: { width: 800, height: 470 }, locale: LANG === 'en' ? 'en-US' : 'ru-RU' });
    await art.goto(URL);
    await art.waitForFunction(() => window.__game);
    const css = await art.evaluate(() => [...document.styleSheets].map((s) => { try { return [...s.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } }).join('\n'));
    for (const [name, w, h, kind] of [['icon-512.png', 512, 512, 'icon'], ['cover-800x470.png', 800, 470, 'cover']]) {
      await art.setViewportSize({ width: w, height: h });
      await art.setContent(`<html><head><base href="${URL}"><style>${css}
        body{margin:0;width:${w}px;height:${h}px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,#FFF6E4,#FFE3BD)}
        .logo span{font-size:${kind === 'icon' ? 84 : 92}px}
        .dom{position:absolute;bottom:${kind === 'icon' ? 46 : 40}px;left:0;right:0;display:flex;justify-content:center;gap:16px;align-items:flex-end}
        .dom i{display:block;width:16px;height:70px;background:#FFF4DC;border:4px solid #1F2340;border-radius:5px;box-shadow:0 5px 0 rgba(31,35,64,.2)}
        .dom i:nth-child(1){transform:rotate(-28deg);transform-origin:bottom right}.dom i:nth-child(2){transform:rotate(-14deg);transform-origin:bottom right}
        .dom b{display:block;width:46px;height:46px;border-radius:50%;background:#E6457A;border:4px solid #1F2340;margin-left:10px}
      </style></head><body>
        <h1 class="logo" style="margin-top:-${kind === 'icon' ? 60 : 50}px"><span class="logo-a">${LOGO[0]}</span><span class="logo-b">${LOGO[1]}</span></h1>
        <div class="dom"><i></i><i></i><i></i><i></i><b></b></div></body></html>`);
      await art.evaluate(() => document.fonts.ready);
      await art.waitForTimeout(300);
      await art.screenshot({ path: path.join(OUT, name) });
    }
    await art.close();
    // Скриншоты игры: альбом 1920×1080 и портрет 1080×1920
    for (const [suffix, vp, scale] of [['landscape-1920x1080', { width: 1280, height: 720 }, 1.5], ['portrait-1080x1920', { width: 540, height: 960 }, 2]]) {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale, locale: LANG === 'en' ? 'en-US' : 'ru-RU' });
      const page = await ctx.newPage();
      await page.addInitScript((s) => { try { localStorage.setItem('cr_save', s); } catch {} }, SAVE);
      await page.goto(URL);
      await page.waitForFunction(() => window.__game);
      await page.waitForTimeout(2500);
      const shot = async (n) => { await page.waitForTimeout(600); await page.screenshot({ path: path.join(OUT, `${n}-${suffix}.png`) }); };
      await shot('1-menu');
      const run = async (id, ms) => page.evaluate(([i, t]) => new Promise((res) => { const g = window.__game; const k = g.LEVELS.findIndex((l) => l.id === i); g.openLevel(k, g.LEVELS[k].solution); g.startRun(); setTimeout(res, t); }), [id, ms]);
      await run(3, 1600); await shot('2-domino');
      await page.evaluate(() => { const g = window.__game; const k = g.LEVELS.findIndex((l) => l.id === 30); g.openLevel(k, g.LEVELS[k].solution); g.state.selected = 0; g.state.rebuild(); });
      await page.evaluate(() => window.__game.modals.closeAll());
      await shot('3-factory');
      await run(40, 1500); await shot('4-observatory');
      await page.evaluate(() => window.__game.showScreen('levels'));
      await shot('5-levels');
      await ctx.close();
    }
  } finally { await browser.close(); server.kill(); }
  console.log('Готово: docs/yandex/');
})().catch((e) => { console.error(e); process.exit(1); });
