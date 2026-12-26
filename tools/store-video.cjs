// Ролики геймплея для карточки площадки: 16:9 и 9:16, до 28 с, MP4.
// Запуск: npm run build && node tools/store-video.cjs [en] → docs/yandex/[en/]video-*.mp4 (нужен ffmpeg)
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const PORT = 4182, URL = `http://localhost:${PORT}/`;
const LANG = process.argv[2] === 'en' ? 'en' : 'ru';
const OUT = path.join(__dirname, '..', 'docs', 'yandex', LANG === 'en' ? 'en' : '');
fs.mkdirSync(OUT, { recursive: true });
const TMP = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'crvid-'));

async function wait() { for (let i = 0; i < 100; i++) { try { if ((await fetch(URL)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); } throw new Error('preview'); }

// Сценарий: меню → собрать уровень и запустить → победа → ещё два уровня из новых глав
async function scene(page) {
  await page.waitForFunction(() => window.__game);
  await page.waitForTimeout(3000); // живая машина в меню
  const play = async (id, buildMs, runMs) => {
    await page.evaluate((i) => { const g = window.__game; g.modals.closeAll(); const k = g.LEVELS.findIndex((l) => l.id === i); g.openLevel(k, []); }, id);
    await page.waitForTimeout(700);
    // детали появляются по одной — как будто их ставит игрок
    const n = await page.evaluate((i) => window.__game.LEVELS.find((l) => l.id === i).solution.length, id);
    for (let j = 0; j < n; j++) {
      await page.evaluate(([i, jj]) => { const g = window.__game; const L = g.LEVELS.find((l) => l.id === i); g.state.pushUndo(); g.state.parts.push({ ...L.solution[jj] }); g.state.selected = g.state.parts.length - 1; g.state.rebuild(); }, [id, j]);
      await page.waitForTimeout(buildMs / n);
    }
    await page.evaluate(() => { window.__game.state.selected = -1; window.__game.startRun(); });
    await page.waitForTimeout(runMs);
  };
  await play(3, 1500, 5200); // домино и кот
  await play(30, 1400, 4200); // две ленты
  await play(36, 900, 5500); // магнитный мост
}

(async () => {
  const root = path.join(__dirname, '..');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  const browser = await chromium.launch();
  try {
    await wait();
    for (const [name, vp] of [['video-16x9', { width: 1280, height: 720 }], ['video-9x16', { width: 720, height: 1280 }]]) {
      const ctx = await browser.newContext({ viewport: vp, recordVideo: { dir: TMP, size: vp }, locale: LANG === 'en' ? 'en-US' : 'ru-RU' });
      await ctx.addInitScript(() => { try { localStorage.setItem('cr_save', JSON.stringify({ version: 3, levels: { 1: { stars: 3 } }, settings: { sfx: 0, music: 0, vibration: false, reducedMotion: false }, tutorialDone: true })); } catch {} });
      const page = await ctx.newPage();
      await page.goto(URL);
      await scene(page);
      const video = page.video();
      await ctx.close();
      const src = await video.path();
      const dst = path.join(OUT, `${name}.mp4`);
      // первые полсекунды — пустой экран загрузки; режем, ограничиваем 27 с, H.264 для любых плееров
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '0.6', '-i', src, '-t', '27', '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', '20', '-an', '-movflags', '+faststart', dst]);
      console.log(dst, (fs.statSync(dst).size / 1e6).toFixed(1) + ' МБ');
    }
  } finally { await browser.close(); server.kill(); fs.rmSync(TMP, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
