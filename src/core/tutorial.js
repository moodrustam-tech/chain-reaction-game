// Обучение на первом уровне: короткие подсказки по шагам, без длинного текста.
// Шаг выбирается по текущей стройке, поэтому игрок может делать что угодно —
// подсказка просто показывает следующее действие. Контур-призрак — место из эталонного решения.
export const NEAR = 30; // насколько близко к контуру нужно поставить деталь

export function tutorialGhost(level) {
  return level.solution[0];
}

/**
 * Возвращает { step, text, target } или null, если подсказывать нечего.
 * target — что подсветить: 'inventory' | 'canvas' | 'rotate' | 'run'.
 */
export function tutorialStep(level, parts, mode = 'build') {
  if (mode !== 'build') return null;
  const ghost = tutorialGhost(level);
  const part = parts.find((p) => p.type === ghost.type);
  if (!part) return { step: 1, text: 'Перетащи доску на поле', target: 'inventory' };
  if (Math.hypot(part.x - ghost.x, part.y - ghost.y) > NEAR) {
    return { step: 2, text: 'Двигай доску к контуру', target: 'canvas' };
  }
  if ((part.a || 0) !== ghost.a) {
    return { step: 3, text: (part.a || 0) < ghost.a ? 'Поверни доску ⟳' : 'Поверни доску ⟲', target: (part.a || 0) < ghost.a ? 'rotate-r' : 'rotate-l' };
  }
  return { step: 4, text: 'Жми «Пуск»!', target: 'run' };
}
