// Кодирование решения в строку для URL (#l=3&s=...). Сервер не нужен.
// Формат детали: буква типа + x/5 + '.' + y/5 + '.' + угол/15, детали разделены '_'.
// Пример: p69.92.1_d53.76.0
// Разбор чужой или битой ссылки никогда не бросает исключение и не даёт выйти за правила уровня.
import { SNAP_POS, SNAP_ANGLE, isPartType } from './parts.js';
import { inZones } from './rules.js';

const TYPE_TO_CHAR = { plank: 'p', domino: 'd', ball: 'b', spring: 's', fan: 'f', conveyor: 'c', magnet: 'm' };
const CHAR_TO_TYPE = Object.fromEntries(Object.entries(TYPE_TO_CHAR).map(([k, v]) => [v, k]));
export const MAX_LINK_PARTS = 30;
const MAX_HASH_LEN = 2000;

export function encodeParts(parts) {
  return (Array.isArray(parts) ? parts : [])
    .filter((p) => p && isPartType(p.type) && Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => `${TYPE_TO_CHAR[p.type]}${Math.round(p.x / SNAP_POS)}.${Math.round(p.y / SNAP_POS)}.${Math.round((Number.isFinite(p.a) ? p.a : 0) / SNAP_ANGLE)}`)
    .join('_');
}

export function decodeParts(str) {
  if (typeof str !== 'string' || !str) return [];
  const out = [];
  for (const chunk of str.slice(0, MAX_HASH_LEN).split('_')) {
    const m = /^([a-z])(-?\d{1,4})\.(-?\d{1,4})\.(-?\d{1,3})$/.exec(chunk);
    if (!m || !Object.hasOwn(CHAR_TO_TYPE, m[1])) continue;
    out.push({
      type: CHAR_TO_TYPE[m[1]],
      x: Number(m[2]) * SNAP_POS,
      y: Number(m[3]) * SNAP_POS,
      a: normAngle(Number(m[4]) * SNAP_ANGLE),
    });
    if (out.length >= MAX_LINK_PARTS) break;
  }
  return out;
}

export function normAngle(a) {
  if (!Number.isFinite(a)) return 0;
  let r = ((a % 360) + 360) % 360;
  if (r > 180) r -= 360;
  return r === 0 ? 0 : r; // без -0
}

export function buildHash(levelId, parts) {
  const s = encodeParts(parts);
  return `#l=${levelId}` + (s ? `&s=${s}` : '');
}

export function parseHash(hash) {
  const str = typeof hash === 'string' ? hash : '';
  if (!str || str.length > MAX_HASH_LEN) return null;
  let params;
  try { params = new URLSearchParams(str.replace(/^#/, '')); } catch { return null; }
  const raw = params.get('l');
  if (!raw || !/^\d{1,5}$/.test(raw)) return null;
  const l = Number(raw);
  if (!l) return null;
  return { levelId: l, parts: decodeParts(params.get('s') || '') };
}

/**
 * Применить ссылку к набору уровней. Возвращает null, если уровня нет,
 * иначе { idx, parts, dropped }: детали вне зон и сверх инвентаря отбрасываются по одной,
 * а не все разом, чтобы ссылка из чуть другой версии уровня всё равно что-то показала.
 */
export function resolveLink(levels, hash) {
  const h = parseHash(hash);
  if (!h) return null;
  const idx = levels.findIndex((l) => l.id === h.levelId);
  if (idx < 0) return null;
  const level = levels[idx];
  const used = Object.create(null);
  const parts = [];
  for (const p of h.parts) {
    const limit = Object.hasOwn(level.inventory, p.type) ? level.inventory[p.type] : 0;
    if ((used[p.type] || 0) >= limit) continue;
    if (!inZones(level, p.x, p.y)) continue;
    used[p.type] = (used[p.type] || 0) + 1;
    parts.push(p);
  }
  return { idx, parts, dropped: h.parts.length - parts.length };
}

// Адрес для «Поделиться»: страница игры на площадке, если игра запущена
// с её служебного домена, иначе текущий адрес без старого hash.
export function shareUrl(loc, hash, portals = []) {
  const host = String(loc?.hostname || '').toLowerCase();
  const portal = portals.find((p) => p.hosts.some((h) => host === h || host.endsWith('.' + h)));
  const base = portal ? portal.page : String(loc?.origin || '') + String(loc?.pathname || '');
  return base + hash;
}
