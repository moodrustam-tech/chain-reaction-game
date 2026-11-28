// Звёзды за уровень: чем меньше деталей использовано, тем больше звёзд.
// level.par — число деталей для 3 звёзд (по умолчанию — длина эталонного решения),
// level.par2 — для 2 звёзд (по умолчанию par + 1). Любое прохождение даёт минимум 1 звезду.
export function parFor(level) {
  const par = level.par ?? level.solution.length;
  return { par, par2: level.par2 ?? par + 1 };
}

export function starsFor(level, partsUsed) {
  const { par, par2 } = parFor(level);
  if (partsUsed <= par) return 3;
  if (partsUsed <= par2) return 2;
  return 1;
}
