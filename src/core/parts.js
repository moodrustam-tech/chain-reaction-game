// Детали, которые игрок может ставить. Размеры — в единицах мира (800×800).
export const PARTS = {
  plank: { name: 'Доска', about: 'Неподвижная наклонная горка или мостик', w: 150, h: 14, isStatic: true },
  domino: { name: 'Домино', about: 'Падает и толкает следующую', w: 10, h: 60, isStatic: false },
  ball: { name: 'Шар', about: 'Свой шар: катится и толкает', r: 18, isStatic: false },
  spring: { name: 'Батут', about: 'Подбрасывает в сторону стрелки', w: 90, h: 16, isStatic: true },
  fan: { name: 'Вентилятор', about: 'Дует туда, куда смотрит стрелка', w: 44, h: 44, isStatic: true },
  conveyor: { name: 'Конвейер', about: 'Везёт шары и костяшки по стрелкам; поверни на 180°, чтобы ехала обратно', w: 130, h: 18, isStatic: true },
  magnet: { name: 'Магнит', about: 'Притягивает шары в пунктирном круге. Только шары!', w: 40, h: 40, isStatic: true },
};

export const PART_ORDER = ['plank', 'domino', 'ball', 'spring', 'fan', 'conveyor', 'magnet'];

// Параметры «особых» деталей
export const SPRING_SPEED = 15; // скорость отскока от батута (единиц за шаг)
export const FAN_RANGE = 300; // длина воздушного потока
export const FAN_WIDTH = 90; // ширина потока
export const FAN_ACCEL_NEAR = 0.0018; // ускорение (в единицах гравитации Matter) у вентилятора
export const FAN_ACCEL_FAR = 0.0005; // на дальнем конце потока

// Конвейер везёт то, что его касается, вдоль своей длины (поворот на 180° — в обратную сторону)
export const CONVEYOR_SPEED = 5; // скорость ленты, единиц за шаг
export const CONVEYOR_GRIP = 0.35; // как быстро тело подхватывает скорость ленты (0..1 за шаг)
// Магнит притягивает шары (только шары) в круге радиуса MAGNET_RANGE; сила растёт к центру
export const MAGNET_RANGE = 230;
export const MAGNET_ACCEL = 0.0016; // у самого магнита, в единицах гравитации Matter (гравитация = 0,001)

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
