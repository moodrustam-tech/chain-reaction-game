// Отрисовка мира из примитивов Canvas 2D.
import { WORLD_W, WORLD_H, FLOOR_Y } from './core/sim.js';
import { PARTS, FAN_RANGE, FAN_WIDTH } from './core/parts.js';

const MAX_PARTICLES = 260; // потолок частиц: на слабом телефоне конфетти не должно ронять FPS
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutBack = (t) => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

const C = {
  skyTop: '#bde4ff',
  skyBottom: '#fff3d6',
  wall: '#3d4a6b',
  wallTop: '#5a6a92',
  floor: '#4b5a80',
  zone: 'rgba(255,255,255,0.45)',
  zoneLine: 'rgba(61,74,107,0.35)',
  basket: '#a0522d',
  basketLight: '#cd853f',
  bad: '#ff3b3b',
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.dpr = 1;
    this.trauma = 0; // 0..1, тряска = trauma² (см. скилл game-feel)
    this.shakeT = 0;
    this.shakeStrength = REDUCED_MOTION ? 0 : 1;
    this.particles = [];
    this.pops = new Map(); // индекс детали → время начала «пружинки» при установке
    this.ghost = null; // контур-подсказка обучения {type, x, y, a}
    this.bg = null; // закэшированный фон
    this.time = 0;
  }

  // Короткая «пружинка» детали при установке или повороте
  pop(index) { this.pops.set(index, this.time); }

  resize(cssW, cssH) {
    // Больше 2 на телефоне визуально не заметно, а заливка пикселей дорожает квадратично
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.cssW = cssW;
    this.cssH = cssH;
    this.scale = Math.min(cssW / WORLD_W, cssH / WORLD_H);
    this.ox = (cssW - WORLD_W * this.scale) / 2;
    this.oy = (cssH - WORLD_H * this.scale) / 2;
    this.bg = null; // фон перерисуется под новый размер
  }

  // Градиент неба рисуется один раз на размер экрана, а не в каждом кадре
  background() {
    if (this.bg) return this.bg;
    const c = document.createElement('canvas');
    c.width = Math.max(1, this.canvas.width);
    c.height = Math.max(1, this.canvas.height);
    const g2 = c.getContext('2d');
    const g = g2.createLinearGradient(0, 0, 0, c.height);
    g.addColorStop(0, C.skyTop);
    g.addColorStop(1, C.skyBottom);
    g2.fillStyle = g;
    g2.fillRect(0, 0, c.width, c.height);
    this.bg = c;
    return c;
  }

  toWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.ox) / this.scale, y: (clientY - r.top - this.oy) / this.scale };
  }

  // Удары добавляют «травму», а не сбрасывают её; значение 0..1
  addShake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  burst(x, y, n, opts = {}) {
    n = Math.min(n, MAX_PARTICLES - this.particles.length);
    if (n <= 0) return;
    const colors = opts.colors || ['#ff5fa2', '#f2c94c', '#56ccf2', '#27ae60', '#9b51e0', '#f2994a'];
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (opts.speed || 6) * (0.4 + Math.random());
      this.particles.push({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - (opts.up || 3),
        life: 1,
        decay: opts.decay || (0.012 + Math.random() * 0.012),
        size: opts.size || (4 + Math.random() * 5),
        color: colors[i % colors.length],
        rot: Math.random() * 6,
        g: opts.gravity ?? 0.25,
        shape: opts.shape || 'rect',
      });
    }
  }

  // view: { sim, mode, selected, invalid:Set, zones, dragging }
  draw(view, dt) {
    const { ctx } = this;
    this.time += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background(), 0, 0);

    // Тряска: сумма синусов под затухающей «травмой» — плавно, без дребезга от random()
    let sx = 0, sy = 0;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.6 * dt);
      this.shakeT += dt * 30;
      const k = this.trauma * this.trauma * this.shakeStrength * 14;
      sx = k * Math.sin(this.shakeT * 1.7);
      sy = k * Math.sin(this.shakeT * 2.3);
    }

    const s = this.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, (this.ox + sx) * this.dpr, (this.oy + sy) * this.dpr);

    // рамка мира
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    this.drawDecor();

    const { sim } = view;
    if (view.mode === 'build') this.drawZones(view.zones);
    if (view.mode === 'build' && this.ghost) this.drawGhost(this.ghost);
    this.drawGoalBack(sim);

    for (const b of sim.bodies) this.drawBody(b, view);
    this.drawGoalFront(sim);
    this.drawParticles(dt);
    ctx.restore();

    // контур мира
    ctx.strokeStyle = 'rgba(61,74,107,0.25)';
    ctx.lineWidth = 2 / this.scale;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);
  }

  drawDecor() {
    const { ctx } = this;
    // облака
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    const t = this.time * 6;
    for (const [x, y, r] of [[120, 90, 28], [520, 60, 22], [700, 140, 18]]) {
      const xx = ((x + t) % (WORLD_W + 120)) - 60;
      ctx.beginPath();
      ctx.arc(xx, y, r, 0, Math.PI * 2);
      ctx.arc(xx + r, y + 6, r * 0.8, 0, Math.PI * 2);
      ctx.arc(xx - r, y + 8, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Пунктирный контур: куда поставить деталь (обучение)
  drawGhost(g) {
    const { ctx } = this;
    const p = PARTS[g.type];
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate((g.a || 0) * Math.PI / 180);
    ctx.globalAlpha = 0.55 + 0.25 * Math.sin(this.time * 4);
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -this.time * 20;
    ctx.strokeStyle = '#ff5fa2';
    ctx.lineWidth = 3;
    roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 5);
    ctx.stroke();
    ctx.restore();
  }

  drawZones(zones) {
    const { ctx } = this;
    ctx.save();
    for (const z of zones || []) {
      ctx.fillStyle = C.zone;
      ctx.fillRect(z.x0 - 6, z.y0 - 6, z.x1 - z.x0 + 12, z.y1 - z.y0 + 12);
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = C.zoneLine;
      ctx.lineWidth = 2;
      ctx.strokeRect(z.x0 - 6, z.y0 - 6, z.x1 - z.x0 + 12, z.y1 - z.y0 + 12);
    }
    ctx.restore();
  }

  poly(b, fill, stroke, lw = 3) {
    const { ctx } = this;
    const v = b.vertices;
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y);
    for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  }

  drawBody(b, view) {
    const { ctx } = this;
    const m = b.plugin || {};
    const sel = view.mode === 'build' && m.source === 'player' && view.selected === m.index;
    const bad = view.mode === 'build' && m.source === 'player' && view.invalid && view.invalid.has(m.index);

    switch (m.kind) {
      case 'floor': {
        this.poly(b, C.floor);
        ctx.fillStyle = '#6fcf97';
        ctx.fillRect(-20, FLOOR_Y, WORLD_W + 40, 6);
        break;
      }
      case 'border':
        return;
      case 'wall':
        this.poly(b, C.wall, C.wallTop, 2);
        break;
      case 'basket':
        this.poly(b, C.basket, C.basketLight, 2);
        break;
      case 'button':
      case 'cat':
        return; // рисуются в drawGoalFront
      default:
        this.drawPart(b, m);
    }

    if (sel || bad) {
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      const p = PARTS[m.kind];
      ctx.setLineDash(bad ? [] : [8, 6]);
      ctx.lineDashOffset = -this.time * 30;
      ctx.strokeStyle = bad ? C.bad : '#ffffff';
      ctx.lineWidth = 3;
      if (p && p.r) {
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 7, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p) {
        ctx.strokeRect(-p.w / 2 - 7, -p.h / 2 - 7, p.w + 14, p.h + 14);
      }
      if (bad) {
        ctx.fillStyle = 'rgba(255,59,59,0.25)';
        if (p.r) { ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
  }

  drawPart(b, m) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    if (m.source === 'player' && this.pops.has(m.index)) {
      const t = (this.time - this.pops.get(m.index)) / 0.22;
      if (t >= 1) this.pops.delete(m.index); // всегда возвращаемся ровно к масштабу 1
      else { const k = 0.75 + 0.25 * easeOutBack(Math.max(0, t)); ctx.scale(k, 2 - k); }
    }
    const kind = m.kind;
    if (kind === 'ball') {
      const r = b.circleRadius;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.2)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // полоска, чтобы было видно вращение
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, -0.6, 0.6);
      ctx.stroke();
      if (m.target) {
        // мордочка у главного шара (не вращается)
        ctx.rotate(-b.angle);
        ctx.fillStyle = '#2b2b3a';
        ctx.beginPath();
        ctx.arc(-6, -3, 2.6, 0, Math.PI * 2);
        ctx.arc(6, -3, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2b2b3a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 3, 5, 0.2, Math.PI - 0.2);
        ctx.stroke();
      }
    } else if (kind === 'plank') {
      const { w, h } = PARTS.plank;
      roundRect(ctx, -w / 2, -h / 2, w, h, 5);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = '#c8702a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 10, -2);
      ctx.lineTo(w / 2 - 30, -2);
      ctx.stroke();
    } else if (kind === 'domino' || kind === 'box') {
      const w = kind === 'box' ? boxW(b) : PARTS.domino.w;
      const h = kind === 'box' ? boxH(b) : PARTS.domino.h;
      roundRect(ctx, -w / 2, -h / 2, w, h, 3);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(0, -h / 4, Math.min(2.5, w / 4), 0, Math.PI * 2);
      ctx.arc(0, h / 4, Math.min(2.5, w / 4), 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'spring') {
      const { w, h } = PARTS.spring;
      roundRect(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.fillStyle = '#f2c94c';
      for (let i = -w / 2 + 10; i < w / 2 - 4; i += 16) ctx.fillRect(i, -h / 2, 8, h);
      ctx.strokeStyle = '#1e7a44';
      ctx.lineWidth = 2;
      roundRect(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.stroke();
      // стрелка направления отскока
      ctx.strokeStyle = 'rgba(39,174,96,0.7)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 - 6);
      ctx.lineTo(0, -h / 2 - 30);
      ctx.moveTo(-8, -h / 2 - 22);
      ctx.lineTo(0, -h / 2 - 31);
      ctx.lineTo(8, -h / 2 - 22);
      ctx.stroke();
    } else if (kind === 'fan') {
      const { w, h } = PARTS.fan;
      // поток воздуха
      ctx.save();
      ctx.strokeStyle = 'rgba(155,81,224,0.25)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const xx = -FAN_WIDTH / 2 + 10 + i * ((FAN_WIDTH - 20) / 4);
        const off = ((this.time * 220 + i * 53) % FAN_RANGE);
        ctx.beginPath();
        ctx.moveTo(xx, -h / 2 - off);
        ctx.lineTo(xx, -h / 2 - Math.min(FAN_RANGE, off + 40));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(155,81,224,0.07)';
      ctx.fillRect(-FAN_WIDTH / 2, -h / 2 - FAN_RANGE, FAN_WIDTH, FAN_RANGE);
      ctx.restore();
      roundRect(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.fillStyle = m.color;
      ctx.fill();
      // лопасти
      ctx.save();
      ctx.translate(0, 2);
      ctx.rotate(this.time * 18);
      ctx.fillStyle = '#e0c3fc';
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.ellipse(0, -8, 4, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      // стрелка
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 + 2);
      ctx.lineTo(-7, -h / 2 + 10);
      ctx.lineTo(7, -h / 2 + 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawGoalBack(sim) {
    const { ctx } = this;
    const g = sim.goal;
    if (g.type === 'basket') {
      ctx.fillStyle = sim.won ? 'rgba(242,201,76,0.55)' : 'rgba(255,95,162,0.15)';
      ctx.fillRect(g.x - g.w / 2, g.y - g.h, g.w, g.h);
      // плетение
      ctx.strokeStyle = 'rgba(160,82,45,0.35)';
      ctx.lineWidth = 2;
      for (let x = g.x - g.w / 2 + 12; x < g.x + g.w / 2; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, g.y - g.h);
        ctx.lineTo(x, g.y);
        ctx.stroke();
      }
      // флажок
      ctx.fillStyle = '#3d4a6b';
      ctx.fillRect(g.x + g.w / 2 + 4, g.y - g.h - 50, 3, 50);
      ctx.fillStyle = '#ff5fa2';
      ctx.beginPath();
      ctx.moveTo(g.x + g.w / 2 + 7, g.y - g.h - 50);
      ctx.lineTo(g.x + g.w / 2 + 32, g.y - g.h - 42);
      ctx.lineTo(g.x + g.w / 2 + 7, g.y - g.h - 34);
      ctx.fill();
    } else if (g.type === 'button' && g.lamp) {
      // провод и лампа
      const on = sim.won;
      ctx.strokeStyle = '#3d4a6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(g.x + (g.w || 60) / 2, g.y - 4);
      ctx.quadraticCurveTo(g.x + 60, (g.y + g.lamp.y) / 2, g.lamp.x, g.lamp.y + 26);
      ctx.stroke();
      if (on) {
        const rg = ctx.createRadialGradient(g.lamp.x, g.lamp.y, 5, g.lamp.x, g.lamp.y, 110);
        rg.addColorStop(0, 'rgba(255,236,120,0.9)');
        rg.addColorStop(1, 'rgba(255,236,120,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(g.lamp.x, g.lamp.y, 110, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = on ? '#fff176' : '#e8e8e8';
      ctx.strokeStyle = '#3d4a6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(g.lamp.x, g.lamp.y, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7f8c8d';
      ctx.fillRect(g.lamp.x - 9, g.lamp.y + 18, 18, 10);
      ctx.strokeStyle = on ? '#f39c12' : '#aaa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(g.lamp.x - 6, g.lamp.y + 6);
      ctx.lineTo(g.lamp.x - 3, g.lamp.y - 6);
      ctx.lineTo(g.lamp.x, g.lamp.y + 2);
      ctx.lineTo(g.lamp.x + 3, g.lamp.y - 6);
      ctx.lineTo(g.lamp.x + 6, g.lamp.y + 6);
      ctx.stroke();
    }
  }

  drawGoalFront(sim) {
    const { ctx } = this;
    const g = sim.goal;
    if (g.type === 'button') {
      const w = g.w || 60;
      const pressed = sim.won;
      ctx.fillStyle = '#7f8c8d';
      roundRect(ctx, g.x - w / 2 - 6, g.y - 6, w + 12, 6, 2);
      ctx.fill();
      ctx.fillStyle = pressed ? '#b71c1c' : '#eb5757';
      roundRect(ctx, g.x - w / 2, g.y - (pressed ? 9 : 14), w, pressed ? 4 : 9, 4);
      ctx.fill();
    } else if (g.type === 'cat') {
      this.drawCat(g.x, g.y, sim.won ? Math.max(0, (this.time - (sim._wonAt ?? this.time))) : -1);
    }
  }

  // t < 0 — спит; t >= 0 — проснулся t секунд назад
  drawCat(x, baseY, t) {
    const { ctx } = this;
    const awake = t >= 0;
    const jump = awake ? Math.max(0, Math.sin(Math.min(t * 6, Math.PI))) * 40 : 0;
    const breathe = awake ? 0 : Math.sin(this.time * 2.5) * 1.5;
    ctx.save();
    ctx.translate(x, baseY - jump);
    // хвост
    ctx.strokeStyle = '#e67e22';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(30, -10);
    if (awake) ctx.quadraticCurveTo(55, -30, 45, -60);
    else ctx.quadraticCurveTo(50, -5, 38, 4);
    ctx.stroke();
    // тело
    ctx.fillStyle = '#f2994a';
    ctx.beginPath();
    ctx.ellipse(0, -18 - breathe / 2, 38, 18 + breathe, 0, 0, Math.PI * 2);
    ctx.fill();
    // голова
    const hx = -24, hy = awake ? -42 : -26;
    ctx.beginPath();
    ctx.arc(hx, hy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - 14, hy - 6); ctx.lineTo(hx - 12, hy - 24); ctx.lineTo(hx - 2, hy - 13);
    ctx.moveTo(hx + 14, hy - 6); ctx.lineTo(hx + 12, hy - 24); ctx.lineTo(hx + 2, hy - 13);
    ctx.fill();
    // полоски
    ctx.strokeStyle = '#d35400';
    ctx.lineWidth = 3;
    for (const dx of [-5, 8, 21]) {
      ctx.beginPath();
      ctx.moveTo(dx, -34);
      ctx.lineTo(dx - 3, -24);
      ctx.stroke();
    }
    // глаза
    ctx.strokeStyle = '#2b2b3a';
    ctx.fillStyle = '#2b2b3a';
    ctx.lineWidth = 2;
    if (awake) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(hx - 6, hy - 2, 5, 0, Math.PI * 2);
      ctx.arc(hx + 6, hy - 2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2b2b3a';
      ctx.beginPath();
      ctx.arc(hx - 6, hy - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(hx + 6, hy - 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy + 7, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 30px sans-serif';
      ctx.fillStyle = '#eb5757';
      ctx.fillText('!', hx + 18, hy - 22);
    } else {
      ctx.beginPath();
      ctx.arc(hx - 6, hy - 1, 4, 0.1, Math.PI - 0.1);
      ctx.moveTo(hx + 10, hy - 1);
      ctx.arc(hx + 6, hy - 1, 4, 0.1, Math.PI - 0.1);
      ctx.stroke();
      // Zzz
      const z = (this.time * 0.7) % 1;
      ctx.globalAlpha = 1 - z;
      ctx.fillStyle = '#3d4a6b';
      ctx.font = `bold ${14 + z * 10}px sans-serif`;
      ctx.fillText('z', hx + 10 + z * 20, hy - 22 - z * 30);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawParticles(dt) {
    const { ctx } = this;
    const k = dt * 60;
    // Удаляем погасшие частицы на месте, без нового массива в каждом кадре
    const ps = this.particles;
    let w = 0;
    for (let i = 0; i < ps.length; i++) if (ps[i].life > 0) ps[w++] = ps[i];
    ps.length = w;
    for (const p of ps) {
      p.vy += p.g * k;
      p.x += p.vx * k;
      p.y += p.vy * k;
      p.vx *= Math.pow(0.98, k);
      p.life -= p.decay * k;
      p.rot += 0.2 * k;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.1, p.size * p.life), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
}

function boxW(b) {
  // ширина прямоугольника из вершин (в локальных координатах)
  const v = b.vertices;
  return Math.hypot(v[1].x - v[0].x, v[1].y - v[0].y);
}
function boxH(b) {
  const v = b.vertices;
  return Math.hypot(v[2].x - v[1].x, v[2].y - v[1].y);
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Маленькая иконка детали для кнопок инвентаря
export function drawPartIcon(canvas, type) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = 40;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(size / 2, size / 2);
  const colors = { plank: '#f2994a', domino: '#eb5757', ball: '#56ccf2', spring: '#27ae60', fan: '#9b51e0' };
  ctx.fillStyle = colors[type];
  if (type === 'plank') { ctx.rotate(-0.4); roundRect(ctx, -17, -3.5, 34, 7, 3); ctx.fill(); }
  else if (type === 'domino') { roundRect(ctx, -4, -14, 8, 28, 2); ctx.fill(); }
  else if (type === 'ball') { ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); }
  else if (type === 'spring') {
    roundRect(ctx, -16, 4, 32, 7, 3); ctx.fill();
    ctx.strokeStyle = '#27ae60'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -14); ctx.moveTo(-6, -8); ctx.lineTo(0, -14); ctx.lineTo(6, -8); ctx.stroke();
  } else if (type === 'fan') {
    roundRect(ctx, -12, -4, 24, 18, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(155,81,224,0.6)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (const x of [-7, 0, 7]) { ctx.beginPath(); ctx.moveTo(x, -8); ctx.lineTo(x, -17); ctx.stroke(); }
  }
}
