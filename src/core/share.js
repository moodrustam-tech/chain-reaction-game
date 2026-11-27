// Кодирование решения в строку для URL (#l=3&s=...). Сервер не нужен.
// Формат детали: буква типа + x/5 + '.' + y/5 + '.' + угол/15, детали разделены '_'.
// Пример: p69.92.1_d53.76.0
import { SNAP_POS, SNAP_ANGLE } from './parts.js';

const TYPE_TO_CHAR = { plank: 'p', domino: 'd', ball: 'b', spring: 's', fan: 'f' };
const CHAR_TO_TYPE = Object.fromEntries(Object.entries(TYPE_TO_CHAR).map(([k, v]) => [v, k]));

export function encodeParts(parts) {
  return parts
    .map((p) => `${TYPE_TO_CHAR[p.type]}${Math.round(p.x / SNAP_POS)}.${Math.round(p.y / SNAP_POS)}.${Math.round((p.a || 0) / SNAP_ANGLE)}`)
    .join('_');
}

export function decodeParts(str) {
  if (!str) return [];
  const out = [];
  for (const chunk of str.split('_')) {
    const m = /^([a-z])(-?\d{1,4})\.(-?\d{1,4})\.(-?\d{1,3})$/.exec(chunk);
    if (!m || !CHAR_TO_TYPE[m[1]]) continue;
    out.push({
      type: CHAR_TO_TYPE[m[1]],
      x: Number(m[2]) * SNAP_POS,
      y: Number(m[3]) * SNAP_POS,
      a: normAngle(Number(m[4]) * SNAP_ANGLE),
    });
    if (out.length >= 30) break;
  }
  return out;
}

export function normAngle(a) {
  let r = ((a % 360) + 360) % 360;
  if (r > 180) r -= 360;
  return r;
}

export function buildHash(levelId, parts) {
  const s = encodeParts(parts);
  return `#l=${levelId}` + (s ? `&s=${s}` : '');
}

export function parseHash(hash) {
  const params = new URLSearchParams((hash || '').replace(/^#/, ''));
  const l = Number(params.get('l'));
  if (!l) return null;
  return { levelId: l, parts: decodeParts(params.get('s') || '') };
}
