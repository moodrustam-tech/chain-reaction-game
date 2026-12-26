// Вся игра в одном index.html: код, стили и шрифты внутри (для CrazyGames, где архивы не принимают,
// а подпапки неудобно загружать). Запуск: npm run single → dist-single/index.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const indexHtml = readFileSync(join(dist, 'index.html'), 'utf8');
// Главный скрипт и стили — те, что подключены в index.html (остальные файлы — части для других площадок, например VK Bridge)
const jsFile = indexHtml.match(/src="[^"]*assets\/([^"]+\.js)"/)[1];
const cssFile = indexHtml.match(/href="[^"]*assets\/([^"]+\.css)"/)[1];
let css = readFileSync(join(dist, 'assets', cssFile), 'utf8');
const js = readFileSync(join(dist, 'assets', jsFile), 'utf8');
// Шрифты — прямо в CSS (data: URL)
css = css.replace(/url\((?:\.\.\/)?fonts\/([^)]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(join(dist, 'fonts', f)).toString('base64')})`);
let html = indexHtml;
html = html.replace(/<link rel="preload"[^>]*woff2[^>]*>\s*/g, '');
html = html.replace(/<link rel="stylesheet"[^>]*href="[^"]*\.css"[^>]*>/, () => `<style>${css}</style>`);
html = html.replace(/<script type="module"[^>]*src="[^"]*\.js"[^>]*><\/script>/, '');
html = html.replace('</body>', () => `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>\n</body>`);
if (/(src|href)="\.?\/?(assets|fonts)\//.test(html)) throw new Error('в index.html остались ссылки на внешние файлы');
mkdirSync(join(root, 'dist-single'), { recursive: true });
writeFileSync(join(root, 'dist-single', 'index.html'), html);
console.log(`dist-single/index.html: ${(html.length / 1024).toFixed(0)} КБ`);
