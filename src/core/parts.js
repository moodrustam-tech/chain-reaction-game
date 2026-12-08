// Детали, которые игрок может ставить. Размеры — в единицах мира (800×800).
export const PARTS = {
  plank: { name: 'Доска', w: 150, h: 14, isStatic: true },
  domino: { name: 'Домино', w: 10, h: 60, isStatic: false },
  ball: { name: 'Шар', r: 18, isStatic: false },
  spring: { name: 'Батут', w: 90, h: 16, isStatic: true },
  fan: { name: 'Вентилятор', w: 44, h: 44, isStatic: true },
};

export const PART_ORDER = ['plank', 'domino', 'ball', 'spring', 'fan'];

// Параметры «особых» деталей
export const SPRING_SPEED = 15; // скорость отскока от батута (единиц за шаг)
export const FAN_RANGE = 300; // длина воздушного потока
export const FAN_WIDTH = 90; // ширина потока
export const FAN_ACCEL_NEAR = 0.0018; // ускорение (в единицах гравитации Matter) у вентилятора
export const FAN_ACCEL_FAR = 0.0005; // на дальнем конце потока

export const SNAP_POS = 5; // шаг сетки при перетаскивании
export const SNAP_ANGLE = 15; // шаг поворота, градусы

// Габаритный радиус детали — для попадания пальцем и ограничения рамками мира
export function isPartType(type) {
  return typeof type === 'string' && Object.hasOwn(PARTS, type);
}

export function partRadius(type) {
  if (!isPartType(type)) return 0;
  const p = PARTS[type];
  if (p.r) return p.r;
  return Math.hypot(p.w, p.h) / 2;
}
