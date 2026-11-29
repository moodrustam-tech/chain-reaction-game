// Машина для титульного экрана: шар скатывается с горки и роняет ряд домино, кот просыпается.
// Своя, не из уровней — чтобы фон меню не подсказывал решения. Проверяется в npm test.
const dominoes = Array.from({ length: 5 }, (_, i) => ({ type: 'domino', x: 320 + i * 40, y: 482, a: 0 }));

export const DEMO = {
  id: 0,
  name: 'Демо',
  inventory: {},
  zones: [],
  walls: [{ x: 190, y: 250, w: 320, h: 16, a: 22 }, { x: 500, y: 520, w: 520, h: 16 }],
  objects: [{ type: 'ball', x: 70, y: 120, target: true }],
  goal: { type: 'cat', x: 700, y: 512 },
  solution: dominoes,
};
