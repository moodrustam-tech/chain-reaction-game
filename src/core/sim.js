// Детерминированная симуляция уровня. Не зависит от DOM: работает и в браузере, и в Node.
import Matter from 'matter-js';
import {
  PARTS, isPartType, SPRING_SPEED, CONVEYOR_SPEED, CONVEYOR_GRIP, MAGNET_RANGE, MAGNET_ACCEL, FAN_RANGE, FAN_WIDTH, FAN_ACCEL_NEAR, FAN_ACCEL_FAR,
} from './parts.js';

const { Engine, Bodies, Body, Composite, Events, Common } = Matter;

export const WORLD_W = 800;
export const WORLD_H = 800;
export const FLOOR_Y = 780; // верх пола
export const STEP_MS = 1000 / 60; // фиксированный шаг физики
export const MAX_STEPS = 60 * 20; // 20 секунд на попытку
const BASKET_HOLD = 30; // сколько шагов шар должен пролежать в корзине
const REST_STEPS = 90; // если всё замерло столько шагов — попытка закончилась
// Замершим считается и дрожащее тело: шар, прижатый вентилятором к полке, всё время чуть-чуть
// шевелится, но за REST_STEPS шагов не уходит дальше STILL_PX от прежней точки
const STILL_PX = 3;
const STILL_RAD = 0.05;
// Вентилятор может бесконечно гонять шар туда-сюда по одной горке. С вентилятором попытка
// заканчивается и тогда, когда NOVEL_STEPS шагов ни одно тело не заглядывало в новую клетку
// NOVEL_CELL × NOVEL_CELL. Без вентилятора движение затухает само, и правило не нужно
const NOVEL_CELL = 20;
const NOVEL_STEPS = 180;
// Зона провала уровня (level.failZones): шар, пролежавший в ней столько шагов, уже не дойдёт до цели —
// сообщаем о неудаче сразу, а не ждём, пока он докатится и замрёт
const FAIL_ZONE_STEPS = 20;

const DEG = Math.PI / 180;
// Потолок скорости (единиц мира за шаг) против туннелирования: тело не должно за один шаг
// пролететь сквозь самую тонкую пару «домино 10 + доска 14». Эталонные решения разгоняются
// максимум до ~20,3 (уровень «Пинг-понг»), поэтому ограничение их не меняет.
export const MAX_SPEED = 22;

const COLORS = {
  wall: '#3d4a6b',
  plank: '#f2994a',
  domino: ['#eb5757', '#2f80ed', '#27ae60', '#f2c94c', '#9b51e0'],
  ball: '#56ccf2',
  target: '#ff5fa2',
  spring: '#27ae60',
  fan: '#9b51e0',
  box: '#f2c94c',
};

function rect(x, y, w, h, angleDeg, opts) {
  return Bodies.rectangle(x, y, w, h, { angle: (angleDeg || 0) * DEG, ...opts });
}

const DYNAMIC_OPTS = {
  ball: { density: 0.003, friction: 0.05, frictionAir: 0.002, restitution: 0.35 },
  domino: { density: 0.002, friction: 0.15, frictionAir: 0.001, restitution: 0.05 },
  box: { density: 0.002, friction: 0.8, frictionStatic: 1, frictionAir: 0.001, restitution: 0.1 },
};
const STATIC_OPTS = { isStatic: true, friction: 0.3, restitution: 0.1 };

// Создаёт тело детали игрока или объекта уровня
function makeBody(o, source, index) {
  const a = o.a || 0;
  let body;
  const meta = { source, index, kind: o.type };
  switch (o.type) {
    case 'plank':
      body = rect(o.x, o.y, PARTS.plank.w, PARTS.plank.h, a, { ...STATIC_OPTS, friction: 0.2 });
      meta.color = COLORS.plank;
      break;
    case 'spring':
      body = rect(o.x, o.y, PARTS.spring.w, PARTS.spring.h, a, { ...STATIC_OPTS, restitution: 0 });
      meta.color = COLORS.spring;
      break;
    case 'fan':
      body = rect(o.x, o.y, PARTS.fan.w, PARTS.fan.h, a, STATIC_OPTS);
      meta.color = COLORS.fan;
      break;
    case 'conveyor':
      body = rect(o.x, o.y, PARTS.conveyor.w, PARTS.conveyor.h, a, { ...STATIC_OPTS, friction: 0, restitution: 0 }); // скорость задаёт лента, а не трение
      break;
    case 'magnet':
      body = rect(o.x, o.y, PARTS.magnet.w, PARTS.magnet.h, a, STATIC_OPTS);
      break;
    case 'domino':
      body = rect(o.x, o.y, o.w || PARTS.domino.w, o.h || PARTS.domino.h, a, DYNAMIC_OPTS.domino);
      meta.color = COLORS.domino[index % COLORS.domino.length];
      break;
    case 'ball': {
      const r = o.r || PARTS.ball.r;
      body = Bodies.circle(o.x, o.y, r, { ...DYNAMIC_OPTS.ball, density: o.density || DYNAMIC_OPTS.ball.density });
      meta.color = o.target ? COLORS.target : COLORS.ball;
      meta.target = !!o.target;
      break;
    }
    case 'box':
      body = rect(o.x, o.y, o.w, o.h, a, { ...DYNAMIC_OPTS.box, density: o.density || DYNAMIC_OPTS.box.density });
      meta.color = COLORS.box;
      break;
    case 'wall':
      body = rect(o.x, o.y, o.w, o.h, a, STATIC_OPTS);
      meta.color = COLORS.wall;
      break;
    default:
      throw new Error('Неизвестный тип: ' + o.type);
  }
  body.plugin = meta;
  return body;
}

/**
 * level: описание уровня (см. levels.js)
 * parts: [{type, x, y, a}] — детали игрока
 */
export function createSim(level, parts) {
  // Сбрасываем глобальные счётчики Matter, чтобы id тел (и порядок пар) были одинаковыми
  Common._nextId = 0;
  Common._seed = 0;

  const engine = Engine.create({ enableSleeping: false });
  engine.gravity.x = 0;
  engine.gravity.y = 1;
  engine.positionIterations = 10;
  engine.velocityIterations = 8;

  const bodies = [];
  const add = (b) => { bodies.push(b); return b; };

  // Рамка мира
  add(rect(WORLD_W / 2, FLOOR_Y + 30, WORLD_W + 200, 60, 0, STATIC_OPTS)).plugin = { kind: 'floor', color: COLORS.wall };
  add(rect(-30, WORLD_H / 2 - 200, 60, WORLD_H + 400, 0, STATIC_OPTS)).plugin = { kind: 'border' };
  add(rect(WORLD_W + 30, WORLD_H / 2 - 200, 60, WORLD_H + 400, 0, STATIC_OPTS)).plugin = { kind: 'border' };

  (level.walls || []).forEach((w, i) => add(makeBody({ ...w, type: 'wall' }, 'level', i)));
  (level.objects || []).forEach((o, i) => add(makeBody(o, 'level', i)));

  // Цель
  const goal = { ...level.goal, done: false, hold: 0 };
  let goalBody = null;
  if (goal.type === 'basket') {
    const t = 10;
    const { x, y, w, h } = goal;
    const opts = { ...STATIC_OPTS, friction: 0.6, restitution: 0 };
    add(rect(x, y + t / 2, w + 2 * t, t, 0, opts)).plugin = { kind: 'basket' };
    add(rect(x - w / 2 - t / 2, y - h / 2, t, h, 0, opts)).plugin = { kind: 'basket' };
    add(rect(x + w / 2 + t / 2, y - h / 2, t, h, 0, opts)).plugin = { kind: 'basket' };
  } else if (goal.type === 'button') {
    goalBody = add(rect(goal.x, goal.y - 6, goal.w || 60, 12, 0, STATIC_OPTS));
    goalBody.plugin = { kind: 'button' };
  } else if (goal.type === 'cat') {
    goalBody = add(rect(goal.x, goal.y - 22, 76, 44, 0, { ...STATIC_OPTS, friction: 0.5 }));
    goalBody.plugin = { kind: 'cat' };
  }

  // Детали игрока: неизвестный тип или нечисловые координаты пропускаем, а не роняем игру.
  // Индекс (plugin.index) остаётся индексом в массиве parts.
  const placed = [];
  parts.forEach((p, i) => {
    if (!p || !isPartType(p.type) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    placed.push(add(makeBody({ ...p, a: Number.isFinite(p.a) ? p.a : 0 }, 'player', i)));
  });

  Composite.add(engine.world, bodies);

  const dynamics = bodies.filter((b) => !b.isStatic);
  const springs = placed.filter((b) => b.plugin.kind === 'spring');
  const fans = bodies.filter((b) => b.plugin && b.plugin.kind === 'fan'); // и детали игрока, и закреплённые в уровне
  // Конвейеры и магниты бывают и деталями игрока, и частью уровня
  const conveyors = bodies.filter((b) => b.plugin && b.plugin.kind === 'conveyor');
  const magnets = bodies.filter((b) => b.plugin && b.plugin.kind === 'magnet');
  const target = dynamics.find((b) => b.plugin.target) || null;

  const sim = {
    level, parts, engine, bodies, dynamics, goal, goalBody, target,
    steps: 0,
    won: false,
    winStep: -1,
    restSteps: 0,
    stillSteps: 0,
    novelSteps: 0,
    seenCells: new Set(),
    zoneSteps: 0,
    closest: Infinity, // ближайший подход «героя» к цели (для «Почти!»)
    events: [], // события текущего шага для звука и эффектов
    pendingBounces: [],
  };

  Events.on(engine, 'collisionStart', (ev) => {
    for (const pair of ev.pairs) {
      const a = pair.bodyA, b = pair.bodyB;
      // Батут: запоминаем, применим после шага
      for (const [s, o] of [[a, b], [b, a]]) {
        if (s.plugin && s.plugin.kind === 'spring' && !o.isStatic) sim.pendingBounces.push([s, o]);
      }
      // Кнопка / кот
      if (goalBody && (a === goalBody || b === goalBody)) {
        const other = a === goalBody ? b : a;
        if (!other.isStatic) sim.goal.done = true;
      }
      // Удар — для звука и пыли
      const rv = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.y - b.velocity.y);
      if (rv > 1.5) {
        const c = pair.collision.supports && pair.collision.supports[0];
        const kinds = [a.plugin && a.plugin.kind, b.plugin && b.plugin.kind];
        sim.events.push({ type: 'impact', x: c ? c.x : a.position.x, y: c ? c.y : a.position.y, speed: rv, kinds });
      }
    }
  });

  sim.forces = { conveyors, magnets };
  sim.step = () => stepSim(sim, springs, fans);
  sim.destroyed = false;
  sim.destroy = () => {
    if (sim.destroyed) return;
    sim.destroyed = true;
    Events.off(engine);
    Composite.clear(engine.world, false);
    Engine.clear(engine);
    sim.pendingBounces.length = 0;
    sim.events.length = 0;
  };
  return sim;
}

function applyFans(sim, fans) {
  for (const fan of fans) {
    // Вентилятор дует «вверх» относительно своего поворота
    const dx = Math.sin(fan.angle), dy = -Math.cos(fan.angle);
    for (const b of sim.dynamics) {
      const rx = b.position.x - fan.position.x, ry = b.position.y - fan.position.y;
      const along = rx * dx + ry * dy;
      const side = rx * -dy + ry * dx;
      if (along > 0 && along < FAN_RANGE && Math.abs(side) < FAN_WIDTH / 2) {
        const k = FAN_ACCEL_NEAR + (FAN_ACCEL_FAR - FAN_ACCEL_NEAR) * (along / FAN_RANGE);
        Body.applyForce(b, b.position, { x: dx * k * b.mass, y: dy * k * b.mass });
      }
    }
  }
}

function applyMagnets(sim) {
  for (const m of sim.forces.magnets) {
    for (const b of sim.dynamics) {
      if (b.plugin.kind !== 'ball') continue;
      const dx = m.position.x - b.position.x, dy = m.position.y - b.position.y;
      const d = Math.hypot(dx, dy);
      if (d >= MAGNET_RANGE || d < 1) continue;
      const k = MAGNET_ACCEL * (1 - d / MAGNET_RANGE);
      Body.applyForce(b, b.position, { x: (dx / d) * k * b.mass, y: (dy / d) * k * b.mass });
    }
  }
}

// Лента: тело, которое касается конвейера, плавно подхватывает скорость ленты вдоль её длины.
// Направление задаёт поворот: 0° — вправо, 180° — влево (стрелки на ленте это показывают)
function applyConveyors(sim) {
  const belts = sim.forces.conveyors;
  if (!belts.length) return;
  const touching = new Set(); // пары «лента — тело»: касание по данным Matter
  for (const pair of sim.engine.pairs.list) {
    if (!pair.isActive) continue;
    if (belts.includes(pair.bodyA) && !pair.bodyB.isStatic) touching.add(pair.bodyA.id + ':' + pair.bodyB.id);
    if (belts.includes(pair.bodyB) && !pair.bodyA.isStatic) touching.add(pair.bodyB.id + ':' + pair.bodyA.id);
  }
  const half = PARTS.conveyor.h / 2;
  for (const belt of belts) {
    const tx = Math.cos(belt.angle), ty = Math.sin(belt.angle);
    for (const o of sim.dynamics) {
      let on = touching.has(belt.id + ':' + o.id);
      // Шар подпрыгивает на ленте и теряет касание на шаг-другой — считаем «на ленте» и чуть над ней
      if (!on && o.circleRadius) {
        const rx = o.position.x - belt.position.x, ry = o.position.y - belt.position.y;
        const along = rx * tx + ry * ty, across = -rx * ty + ry * tx;
        on = Math.abs(along) <= PARTS.conveyor.w / 2 && Math.abs(across) <= half + o.circleRadius + 10;
      }
      if (!on) continue;
      const vt = o.velocity.x * tx + o.velocity.y * ty;
      const dv = (CONVEYOR_SPEED - vt) * CONVEYOR_GRIP;
      Body.setVelocity(o, { x: o.velocity.x + dv * tx, y: o.velocity.y + dv * ty });
    }
  }
}

function applyBounces(sim) {
  for (const [s, o] of sim.pendingBounces) {
    const nx = Math.sin(s.angle), ny = -Math.cos(s.angle);
    // отскакиваем только если тело с «лицевой» стороны батута
    const side = (o.position.x - s.position.x) * nx + (o.position.y - s.position.y) * ny;
    if (side <= 0) continue;
    const v = o.velocity;
    const vn = v.x * nx + v.y * ny;
    const tx = v.x - vn * nx, ty = v.y - vn * ny;
    Body.setVelocity(o, { x: tx * 0.9 + nx * SPRING_SPEED, y: ty * 0.9 + ny * SPRING_SPEED });
    sim.events.push({ type: 'bounce', x: o.position.x, y: o.position.y, speed: SPRING_SPEED });
  }
  sim.pendingBounces.length = 0;
}

function clampSpeeds(sim) {
  for (const b of sim.dynamics) {
    const v = b.velocity;
    const sp = Math.hypot(v.x, v.y);
    if (!Number.isFinite(sp)) { Body.setVelocity(b, { x: 0, y: 0 }); continue; }
    if (sp > MAX_SPEED) Body.setVelocity(b, { x: (v.x / sp) * MAX_SPEED, y: (v.y / sp) * MAX_SPEED });
  }
}

function checkGoal(sim) {
  const g = sim.goal;
  if (g.type === 'basket' && sim.target) {
    const p = sim.target.position;
    const inside = p.x > g.x - g.w / 2 && p.x < g.x + g.w / 2 && p.y > g.y - g.h - 10 && p.y < g.y;
    g.hold = inside ? g.hold + 1 : 0;
    if (g.hold >= BASKET_HOLD) g.done = true;
  }
  if (g.done && !sim.won) {
    sim.won = true;
    sim.winStep = sim.steps;
    sim.events.push({ type: 'win', x: g.x, y: g.y - (g.h || 30) / 2 });
  }
}

function stepSim(sim, springs, fans) {
  sim.events.length = 0;
  applyFans(sim, fans);
  applyMagnets(sim);
  clampSpeeds(sim); // и до шага: скорость могли задать снаружи (батут, правка в редакторе)
  Engine.update(sim.engine, STEP_MS);
  applyBounces(sim);
  applyConveyors(sim);
  clampSpeeds(sim);
  checkGoal(sim);
  sim.steps++;

  // Всё замерло?
  const pushers = fans.length + sim.forces.conveyors.length + sim.forces.magnets.length;
  let moving = pushers > 0 && sim.dynamics.some((b) => b.speed > 0.01);
  if (!moving) moving = sim.dynamics.some((b) => b.speed > 0.08 || Math.abs(b.angularSpeed) > 0.005);
  sim.restSteps = moving ? 0 : sim.restSteps + 1;
  trackStill(sim);
  if (pushers) trackNovelty(sim);

  trackFailZones(sim);
  trackClosest(sim);
}

// Шары: и объекты уровня, и шары игрока
function balls(sim) { return sim.dynamics.filter((b) => b.plugin.kind === 'ball'); }

// Сдвинулось ли хоть одно тело дальше порога от точки, где оно было, когда отсчёт начался заново
function trackStill(sim) {
  let shifted = false;
  for (const b of sim.dynamics) {
    const a = b.plugin.anchor;
    if (!a || Math.hypot(b.position.x - a.x, b.position.y - a.y) > STILL_PX || Math.abs(b.angle - a.a) > STILL_RAD) { shifted = true; break; }
  }
  if (shifted) {
    for (const b of sim.dynamics) b.plugin.anchor = { x: b.position.x, y: b.position.y, a: b.angle };
    sim.stillSteps = 0;
  } else sim.stillSteps++;
}

function trackNovelty(sim) {
  let fresh = false;
  sim.dynamics.forEach((b, i) => {
    const key = `${i}:${Math.floor(b.position.x / NOVEL_CELL)}:${Math.floor(b.position.y / NOVEL_CELL)}`;
    if (!sim.seenCells.has(key)) { sim.seenCells.add(key); fresh = true; }
  });
  sim.novelSteps = fresh ? 0 : sim.novelSteps + 1;
}

function trackFailZones(sim) {
  const zones = sim.level.failZones;
  if (!zones || !zones.length || sim.won) return;
  const inZone = balls(sim).some((b) => zones.some((z) => b.position.x >= z.x0 && b.position.x <= z.x1 && b.position.y >= z.y0 && b.position.y <= z.y1));
  sim.zoneSteps = inZone ? sim.zoneSteps + 1 : 0;
}

// Точка цели, к которой мерим расстояние
export function goalPoint(goal) {
  if (goal.type === 'basket') return { x: goal.x, y: goal.y - goal.h / 2 };
  if (goal.type === 'cat') return { x: goal.x, y: goal.y - 22 };
  return { x: goal.x, y: goal.y - 6 };
}

const MOVED = 15; // px: смещение, после которого тело считается вовлечённым в цепочку

function trackClosest(sim) {
  const gp = goalPoint(sim.goal);
  const who = sim.goal.type === 'basket' ? (sim.target ? [sim.target] : []) : sim.dynamics;
  for (const b of who) {
    // Считаем только тела, которые реально сдвинулись: домино, стоящее у кнопки с самого начала,
    // не должно превращать любой провал в «почти получилось»
    const s = (b.plugin.start ??= { x: b.position.x, y: b.position.y });
    if (Math.hypot(b.position.x - s.x, b.position.y - s.y) < MOVED) continue;
    // расстояние от края тела, а не от центра: «не долетел 10 px» честнее
    const r = b.circleRadius || 0;
    const d = Math.max(0, Math.hypot(b.position.x - gp.x, b.position.y - gp.y) - r);
    if (d < sim.closest) sim.closest = d;
  }
}

// Попытка закончилась без победы?
export function simFailed(sim) {
  return !sim.won && (sim.steps >= MAX_STEPS || sim.restSteps >= REST_STEPS || sim.stillSteps >= REST_STEPS || sim.novelSteps >= NOVEL_STEPS || sim.zoneSteps >= FAIL_ZONE_STEPS);
}

// Прогнать уровень до конца (для проверок и поиска решений)
export function runToEnd(level, parts, maxSteps = MAX_STEPS) {
  const sim = createSim(level, parts);
  while (sim.steps < maxSteps) {
    sim.step();
    if (sim.won) break;
    if (simFailed(sim)) break;
  }
  return sim;
}
