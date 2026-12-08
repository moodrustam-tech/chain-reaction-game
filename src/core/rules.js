import Matter from 'matter-js';
import { PARTS } from './parts.js';
import { createSim } from './sim.js';

const { Collision, Bounds } = Matter;

// Можно ли поставить деталь сюда (центр внутри одной из зон строительства)
export function inZones(level, x, y) {
  return (level.zones || []).some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
}

// Индексы деталей игрока, которые пересекаются с чем-либо (касание допускается)
export function findOverlaps(level, parts, sim = createSim(level, parts)) {
  const bad = new Set();
  const player = sim.bodies.filter((b) => b.plugin.source === 'player');
  for (const pb of player) {
    for (const ob of sim.bodies) {
      if (ob === pb) continue;
      if (!Bounds.overlaps(pb.bounds, ob.bounds)) continue;
      const c = Collision.collides(pb, ob);
      if (c && c.depth > 1) {
        bad.add(pb.plugin.index);
        if (ob.plugin.source === 'player') bad.add(ob.plugin.index);
      }
    }
  }
  return bad;
}

// Укладывается ли набор деталей в инвентарь и зоны уровня
export function checkInventory(level, parts) {
  const used = Object.create(null);
  for (const p of parts) {
    // Object.hasOwn: тип вроде '__proto__' или 'toString' не должен обходить лимит инвентаря
    if (!p || !Object.hasOwn(PARTS, p.type)) return false;
    used[p.type] = (used[p.type] || 0) + 1;
    const limit = Object.hasOwn(level.inventory, p.type) ? level.inventory[p.type] : 0;
    if (used[p.type] > limit) return false;
  }
  return true;
}

// Полная проверка решения: инвентарь, зоны, отсутствие пересечений
export function validateParts(level, parts) {
  if (!checkInventory(level, parts)) return false;
  if (!parts.every((p) => inZones(level, p.x, p.y))) return false;
  return findOverlaps(level, parts).size === 0;
}
