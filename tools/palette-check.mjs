// Проверка палитры: контраст текста по WCAG 2.1 и различимость цветов деталей при дальтонизме.
// Запуск: node tools/palette-check.mjs  (то же проверяется в npm test)
import { PALETTE as P, PART_COLORS } from '../src/ui/palette.js';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// Симуляция дальтонизма (Machado et al. 2009, тяжесть 1.0) в линейном RGB
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function toLab(rgbLin) {
  const [r, g, b] = rgbLin.map((v) => Math.min(1, Math.max(0, v)));
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const sim = (h, m) => { const c = hex(h).map(lin); return m ? m.map((row) => row[0] * c[0] + row[1] * c[1] + row[2] * c[2]) : c; };
const dE = (a, b) => Math.hypot(...toLab(a).map((v, i) => v - toLab(b)[i]));

// Пары «текст на фоне», которые реально встречаются в интерфейсе
export const TEXT_PAIRS = [
  ['Основной текст на карточке', P.ink, P.paper, 4.5],
  ['Вторичный текст на карточке', P.inkSoft, P.paper, 4.5],
  ['Текст на нажатой поверхности', P.ink, P.paperDeep, 4.5],
  ['Белый текст на «Пуск»', '#FFFFFF', P.go, 4.5],
  ['Белый текст на «Сброс»', '#FFFFFF', P.warm, 4.5],
  ['Белый текст на акценте', '#FFFFFF', P.accent, 4.5],
  ['Белый текст на «ошибке»', '#FFFFFF', P.danger, 4.5],
  ['Счётчик: белый на тёмном', '#FFFFFF', P.ink, 4.5],
  ['Рамка фокуса на карточке (не текст)', P.focus, P.paper, 3],
];

export function report() {
  const rows = TEXT_PAIRS.map(([name, fg, bg, need]) => ({ name, fg, bg, need, ratio: contrast(fg, bg) }));
  const keys = ['plank', 'domino', 'ball', 'target', 'spring', 'fan', 'conveyor', 'magnet'];
  const cvd = {};
  for (const [mode, m] of Object.entries({ normal: null, ...CVD })) {
    let min = Infinity, pair = '';
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const d = dE(sim(PART_COLORS[keys[i]].fill, m), sim(PART_COLORS[keys[j]].fill, m));
      if (d < min) { min = d; pair = `${keys[i]}/${keys[j]}`; }
    }
    cvd[mode] = { min, pair };
  }
  return { rows, cvd };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { rows, cvd } = report();
  for (const r of rows) console.log(`${r.ratio >= r.need ? '✓' : '✗'} ${r.name}: ${r.fg} на ${r.bg} — ${r.ratio.toFixed(2)}:1 (нужно ${r.need}:1)`);
  console.log('Различимость деталей (минимальная ΔE76 между парой цветов):');
  for (const [k, v] of Object.entries(cvd)) console.log(`  ${k.padEnd(7)} ${v.min.toFixed(1)} (${v.pair})`);
}
