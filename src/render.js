// Отрисовка мира из примитивов Canvas 2D в стиле «цветной картон» (docs/ART_DIRECTION.md).
import { WORLD_W, WORLD_H, FLOOR_Y } from './core/sim.js';
import { PARTS, FAN_RANGE, FAN_WIDTH, MAGNET_RANGE, CONVEYOR_SPEED, isPartType } from './core/parts.js';
import { tr } from './i18n.js';
import { PALETTE as P, PART_COLORS as PC, THEMES } from './ui/palette.js';

const MAX_PARTICLES = 260; // потолок частиц: на слабом телефоне конфетти не должно ронять FPS
const DEG = Math.PI / 180;
const FONT = "'Nunito', system-ui, sans-serif";
const SHADOW = 'rgba(31,35,64,0.16)';
const easeOutBack = (t) => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

// Куда смотрит ручка поворота: у вытянутых деталей — вдоль длины, у остальных — «вверх» детали
// (у вентилятора и батута это направление потока и отскока).
export function handleAxis(type) { return type === 'plank' ? 'x' : 'up'; }
export const canRotate = (type) => isPartType(type) && type !== 'ball' && type !== 'magnet';

export class Renderer {
  constructor(canvas, { theme = 'workshop' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.dpr = 1;
    this.cssW = 1;
    this.cssH = 1;
    this.trauma = 0; // 0..1, тряска = trauma² (скилл game-feel)
    this.shakeT = 0;
    this.reducedMotion = false;
    this.particles = [];
    this.pops = new Map(); // индекс детали → время начала «пружинки»
    this.ghosts = []; // контуры-подсказки [{type, x, y, a}]
    this.theme = theme;
    this.bg = null; // закэшированный фон под размер экрана
    this.patterns = null;
    this.time = 0;
    this.padTop = 0; // отступы под интерфейс поверх холста (титульный экран)
    this.padBottom = 0;
    this.padLeft = 0;
    this.padRight = 0;
  }

  setTheme(name) {
    if (!THEMES[name] || name === this.theme) return;
    this.theme = name;
    this.bg = null;
  }
  setReducedMotion(on) { this.reducedMotion = !!on; if (on) this.trauma = 0; }

  pop(index) { this.pops.set(index, this.time); }

  resize(cssW, cssH) {
    // Больше 2 на телефоне визуально не заметно, а заливка пикселей дорожает квадратично
    this.dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const w = Math.max(1, Math.round(cssW * this.dpr)), h = Math.max(1, Math.round(cssH * this.dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.cssW = cssW;
    this.cssH = cssH;
    const availH = Math.max(1, cssH - this.padTop - this.padBottom);
    const availW = Math.max(1, cssW - this.padLeft - this.padRight);
    this.scale = Math.max(0.05, Math.min(availW / WORLD_W, availH / WORLD_H));
    this.ox = this.padLeft + (availW - WORLD_W * this.scale) / 2;
    this.oy = this.padTop + (availH - WORLD_H * this.scale) / 2;
    this.bg = null;
  }

  toWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.ox) / this.scale, y: (clientY - r.top - this.oy) / this.scale };
  }

  // Удары добавляют «травму», а не сбрасывают её
  addShake(amount) { if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + amount); }

  burst(x, y, n, opts = {}) {
    if (this.reducedMotion) n = Math.ceil(n / 4);
    n = Math.min(n, MAX_PARTICLES - this.particles.length);
    if (n <= 0) return;
    const colors = opts.colors || [PC.target.fill, P.star, PC.ball.fill, PC.spring.fill, PC.fan.fill, PC.plank.fill];
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (opts.speed || 6) * (0.4 + Math.random());
      this.particles.push({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - (opts.up || 3),
        life: 1,
        decay: opts.decay || (0.012 + Math.random() * 0.012),
        size: opts.size || (5 + Math.random() * 5),
        color: colors[i % colors.length],
        rot: Math.random() * 6,
        g: opts.gravity ?? 0.25,
        shape: opts.shape || 'rect',
      });
    }
  }

  clearEffects() {
    this.particles.length = 0;
    this.pops.clear();
    this.trauma = 0;
  }

  // ---------- Фон ----------
  background() {
    if (this.bg) return this.bg;
    const c = document.createElement('canvas');
    c.width = Math.max(1, this.canvas.width);
    c.height = Math.max(1, this.canvas.height);
    const g = c.getContext('2d');
    const th = THEMES[this.theme];
    const grad = g.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, th.skyTop);
    grad.addColorStop(1, th.skyBottom);
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    const d = this.dpr;
    const W = c.width, H = c.height;
    if (this.theme === 'workshop') {
      // перфорированная стена мастерской и силуэты инструментов
      g.fillStyle = th.far;
      const step = 26 * d;
      for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
        g.beginPath(); g.arc(x, y, 2.2 * d, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = th.near;
      g.globalAlpha = 0.55;
      const tools = Math.max(2, Math.round(W / (180 * d)));
      for (let i = 0; i < tools; i++) {
        const x = (i + 0.5) * (W / tools), y = H * 0.12 + (i % 2) * 40 * d;
        g.save(); g.translate(x, y); g.rotate((i % 2 ? 0.5 : -0.4)); g.scale(d, d);
        if (i % 3 === 0) { roundRect(g, -6, 0, 12, 70, 6); g.fill(); roundRect(g, -22, -14, 44, 20, 6); g.fill(); } // молоток
        else if (i % 3 === 1) { roundRect(g, -5, -10, 10, 80, 5); g.fill(); g.beginPath(); g.arc(0, -16, 14, 0, Math.PI * 2); g.fill(); } // ключ
        else { roundRect(g, -4, -30, 8, 60, 4); g.fill(); roundRect(g, -9, 20, 18, 40, 8); g.fill(); } // отвёртка
        g.restore();
      }
      g.globalAlpha = 1;
    } else if (this.theme === 'garden') {
      // солнце и холмы
      g.fillStyle = '#FFE8A3';
      g.beginPath(); g.arc(W * 0.82, H * 0.12, 46 * d, 0, Math.PI * 2); g.fill();
      for (const [col, base, amp, k] of [[th.far, 0.78, 0.07, 1.3], [th.near, 0.88, 0.05, 2.1]]) {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 8 * d) g.lineTo(x, H * base - Math.sin((x / W) * Math.PI * k + 0.6) * H * amp);
        g.lineTo(W, H);
        g.fill();
      }
    } else if (this.theme === 'factory') {
      // цех: дальние окна и шестерёнки
      const cols = Math.max(3, Math.round(W / (150 * d)));
      for (let i = 0; i < cols; i++) {
        const x = (i + 0.2) * (W / cols), w = (W / cols) * 0.6, h = H * 0.14;
        g.globalAlpha = 0.45; g.fillStyle = th.far;
        roundRect(g, x, H * 0.08, w, h, 10 * d); g.fill();
        g.globalAlpha = 0.7; g.strokeStyle = '#FFFFFF'; g.lineWidth = 3 * d; // переплёт окна
        g.beginPath(); g.moveTo(x + w / 2, H * 0.08); g.lineTo(x + w / 2, H * 0.08 + h); g.moveTo(x, H * 0.08 + h / 2); g.lineTo(x + w, H * 0.08 + h / 2); g.stroke();
      }
      g.globalAlpha = 1;
      g.fillStyle = th.near;
      for (const [fx, fy, r] of [[0.12, 0.82, 60], [0.88, 0.78, 80], [0.5, 0.95, 50]]) gear(g, fx * W, fy * H, r * d);
    } else if (this.theme === 'observatory') {
      // ночное небо: звёзды и купол
      let seed = 11;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      g.fillStyle = '#FFFFFF';
      for (let i = 0; i < 70; i++) {
        g.globalAlpha = 0.35 + rnd() * 0.6;
        g.beginPath(); g.arc(rnd() * W, rnd() * H * 0.7, (0.8 + rnd() * 1.8) * d, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = '#F4EFD0';
      g.beginPath(); g.arc(W * 0.85, H * 0.13, 34 * d, 0, Math.PI * 2); g.fill();
      g.fillStyle = th.skyTop;
      g.beginPath(); g.arc(W * 0.85 + 14 * d, H * 0.13 - 8 * d, 30 * d, 0, Math.PI * 2); g.fill();
      g.fillStyle = th.far;
      g.beginPath(); g.arc(W * 0.15, H, 120 * d, Math.PI, 0); g.fill();
    } else if (this.theme === 'tower') {
      // звёзды и дальние мельницы
      g.fillStyle = '#FFFFFF';
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 26; i++) {
        g.globalAlpha = 0.4 + rnd() * 0.5;
        g.beginPath(); g.arc(rnd() * W, rnd() * H * 0.3, (1 + rnd() * 1.8) * d, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = th.far;
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 8 * d) g.lineTo(x, H * 0.86 - Math.sin((x / W) * Math.PI * 1.6) * H * 0.04);
      g.lineTo(W, H); g.fill();
    }
    this.bg = c;
    return c;
  }

  ensurePatterns() {
    if (this.patterns) return this.patterns;
    const mk = (size, draw) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      return this.ctx.createPattern(c, 'repeat');
    };
    this.patterns = {
      grid: mk(20, (g) => { g.fillStyle = 'rgba(31,35,64,0.13)'; g.beginPath(); g.arc(10, 10, 1.6, 0, Math.PI * 2); g.fill(); }),
      hatch: mk(12, (g, s) => {
        g.strokeStyle = 'rgba(195,38,43,0.55)'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(-2, s + 2); g.lineTo(s + 2, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(s - 2, s + 2); g.lineTo(s + 2, s - 2); g.stroke();
      }),
    };
    return this.patterns;
  }

  // view: { sim, mode, selected, invalid:Set, zones, parts, decorOnly }
  draw(view, dt) {
    const { ctx } = this;
    this.time += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background(), 0, 0);

    // Тряска: сумма синусов под затухающей «травмой» — плавно, без дребезга
    let sx = 0, sy = 0;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.6 * dt);
      this.shakeT += dt * 30;
      const k = this.trauma * this.trauma * 12;
      sx = k * Math.sin(this.shakeT * 1.7);
      sy = k * Math.sin(this.shakeT * 2.3);
    }

    const s = this.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, (this.ox + sx) * this.dpr, (this.oy + sy) * this.dpr);
    this.ensurePatterns();

    // игровое поле — светлая «доска» со скруглёнными углами
    ctx.save();
    roundRect(ctx, 0, 0, WORLD_W, WORLD_H, 18);
    ctx.fillStyle = `rgba(255,255,255,${THEMES[this.theme].board ?? 0.32})`;
    ctx.fill();
    ctx.clip();
    this.drawWorldDecor();

    const { sim } = view;
    const build = view.mode === 'build';
    if (build && !view.decorOnly) this.drawZones(view.zones);
    for (const g of this.ghosts) if (build) this.drawGhost(g);
    this.drawGoalBack(sim);
    for (const b of sim.bodies) this.drawBody(b, view);
    this.drawGoalFront(sim);
    if (build && !view.decorOnly) this.drawGoalMarker(sim);
    this.drawParticles(dt);
    ctx.restore();

    if (build && view.selected >= 0 && view.parts) this.drawHandle(view.parts[view.selected]);

    roundRect(ctx, 0, 0, WORLD_W, WORLD_H, 18);
    ctx.strokeStyle = 'rgba(31,35,64,0.18)';
    ctx.lineWidth = 2 / this.scale;
    ctx.stroke();
  }

  drawWorldDecor() {
    const { ctx } = this;
    if (this.theme === 'garden') {
      // облака плывут
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      const t = this.reducedMotion ? 0 : this.time * 6;
      for (const [x, y, r] of [[120, 90, 26], [520, 60, 20], [700, 150, 16]]) {
        const xx = ((x + t) % (WORLD_W + 120)) - 60;
        ctx.beginPath();
        ctx.arc(xx, y, r, 0, Math.PI * 2);
        ctx.arc(xx + r, y + 6, r * 0.8, 0, Math.PI * 2);
        ctx.arc(xx - r, y + 8, r * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.theme === 'tower') {
      // мельница вдали медленно крутится
      const th = THEMES.tower;
      for (const [x, y, k] of [[110, 300, 1], [720, 250, 0.7]]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(k, k);
        ctx.fillStyle = th.far;
        ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.lineTo(24, 160); ctx.lineTo(-24, 160); ctx.closePath(); ctx.fill();
        ctx.rotate(this.reducedMotion ? 0.3 : this.time * 0.6);
        for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); roundRect(ctx, -6, -70, 12, 64, 4); ctx.fill(); }
        ctx.restore();
      }
    } else if (this.theme === 'factory') {
      // трубы под потолком
      ctx.fillStyle = 'rgba(62,74,82,0.12)';
      ctx.fillRect(0, 40, WORLD_W, 14);
      for (const x of [140, 420, 690]) ctx.fillRect(x, 40, 14, 60);
    } else if (this.theme === 'observatory') {
      // телескоп вдали
      ctx.save();
      ctx.fillStyle = 'rgba(58,63,117,0.18)';
      ctx.translate(690, 150);
      ctx.rotate(-0.5);
      roundRect(ctx, -60, -12, 120, 24, 10); ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(58,63,117,0.18)';
      ctx.fillRect(686, 150, 8, 70);
    } else {
      // мастерская: полка с банками на заднем плане
      ctx.fillStyle = 'rgba(138,75,18,0.12)';
      ctx.fillRect(560, 96, 200, 8);
      for (const [x, h] of [[580, 30], [620, 22], [660, 36], [710, 26]]) roundRectFill(ctx, x, 96 - h, 28, h, 6);
    }
  }

  drawGhost(g) {
    const { ctx } = this;
    if (!isPartType(g.type)) return;
    const p = PARTS[g.type];
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate((g.a || 0) * DEG);
    ctx.globalAlpha = this.reducedMotion ? 0.75 : 0.6 + 0.25 * Math.sin(this.time * 4);
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * 20;
    ctx.strokeStyle = P.accent;
    ctx.fillStyle = 'rgba(199,39,94,0.2)';
    ctx.lineWidth = 4;
    if (p.r) { ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); }
    else roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawZones(zones) {
    const { ctx } = this;
    ctx.save();
    for (const z of zones || []) {
      const x = z.x0 - 8, y = z.y0 - 8, w = z.x1 - z.x0 + 16, h = z.y1 - z.y0 + 16;
      roundRect(ctx, x, y, w, h, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fill();
      ctx.fillStyle = this.patterns.grid;
      ctx.fill();
      ctx.setLineDash([12, 8]);
      ctx.strokeStyle = 'rgba(31,35,64,0.38)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  poly(b, fill, stroke, lw = 3, shadow = true) {
    const { ctx } = this;
    const v = b.vertices;
    const path = (dy) => {
      ctx.beginPath();
      ctx.moveTo(v[0].x, v[0].y + dy);
      for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y + dy);
      ctx.closePath();
    };
    if (shadow) { path(5); ctx.fillStyle = SHADOW; ctx.fill(); }
    path(0);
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
    const isPlayer = m.source === 'player';
    const build = view.mode === 'build';
    const sel = build && isPlayer && view.selected === m.index;
    const bad = build && isPlayer && view.invalid && view.invalid.has(m.index);
    const th = THEMES[this.theme];

    switch (m.kind) {
      case 'floor': {
        this.poly(b, th.floor, null, 0, false);
        ctx.fillStyle = th.floorTop;
        ctx.fillRect(-20, FLOOR_Y, WORLD_W + 40, 7);
        return;
      }
      case 'border':
        return;
      case 'wall':
        this.poly(b, PC.wall.fill, PC.wall.edge, 2.5);
        return;
      case 'basket':
        this.poly(b, '#B06A33', '#6E3B16', 2.5);
        return;
      case 'button':
      case 'cat':
        return; // рисуются в drawGoalFront
      default:
        this.drawPart(b, m);
    }

    // Выбранная или неверно стоящая деталь. Неизвестный тип — просто без рамки (кадр не падает).
    const p = isPartType(m.kind) ? PARTS[m.kind] : null;
    if (!p || !(sel || bad)) return;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    const outline = () => {
      ctx.beginPath();
      if (p.r) ctx.arc(0, 0, p.r + 7, 0, Math.PI * 2);
      else roundRect(ctx, -p.w / 2 - 7, -p.h / 2 - 7, p.w + 14, p.h + 14, 8);
    };
    if (bad) {
      ctx.beginPath();
      if (p.r) ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      else ctx.rect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.fillStyle = this.patterns.hatch;
      ctx.fill();
      outline();
      ctx.strokeStyle = P.danger;
      ctx.lineWidth = 4;
      ctx.stroke();
      // значок ✕ — ошибка видна не только по цвету
      const bx = p.r ? p.r + 4 : p.w / 2 + 4, by = p.r ? -p.r - 4 : -p.h / 2 - 4;
      ctx.rotate(-b.angle);
      const c = rotate(bx, by, b.angle);
      ctx.translate(c.x, c.y);
      const r = 11 / Math.max(0.6, this.scale);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = P.danger; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.4); ctx.lineTo(r * 0.4, r * 0.4); ctx.moveTo(r * 0.4, -r * 0.4); ctx.lineTo(-r * 0.4, r * 0.4); ctx.stroke();
    } else {
      // двухцветная пунктирная рамка: видна и на светлом, и на тёмном
      outline();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.setLineDash([9, 7]);
      ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * 30;
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Ручка поворота у выбранной детали: тянешь — деталь поворачивается (одной рукой)
  handlePos(part) {
    if (!part || !canRotate(part.type)) return null;
    const p = PARTS[part.type];
    const a = (part.a || 0) * DEG;
    const gap = 34 / this.scale;
    const dist = handleAxis(part.type) === 'x' ? p.w / 2 + gap : (p.h || p.w) / 2 + gap;
    const dir = handleAxis(part.type) === 'x' ? { x: Math.cos(a), y: Math.sin(a) } : { x: Math.sin(a), y: -Math.cos(a) };
    return { x: part.x + dir.x * dist, y: part.y + dir.y * dist, r: 19 / this.scale };
  }

  drawHandle(part) {
    const h = this.handlePos(part);
    if (!h) return;
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = P.ink;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 3 / this.scale;
    ctx.setLineDash([5 / this.scale, 5 / this.scale]);
    ctx.beginPath(); ctx.moveTo(part.x, part.y); ctx.lineTo(h.x, h.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(h.x, h.y + 3 / this.scale, h.r, 0, Math.PI * 2); ctx.fillStyle = SHADOW; ctx.fill();
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
    ctx.fillStyle = P.paper; ctx.fill();
    ctx.lineWidth = 3 / this.scale; ctx.strokeStyle = P.ink; ctx.stroke();
    // значок поворота: дуга со стрелкой
    const r = h.r * 0.48;
    ctx.lineWidth = 2.8 / this.scale; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const a0 = -Math.PI * 0.75, a1 = Math.PI * 0.6;
    ctx.beginPath(); ctx.arc(h.x, h.y, r, a0, a1); ctx.stroke();
    const ex = h.x + r * Math.cos(a1), ey = h.y + r * Math.sin(a1);
    const tx = -Math.sin(a1), ty = Math.cos(a1); // касательная по ходу дуги
    const nx = Math.cos(a1), ny = Math.sin(a1);
    const al = r * 0.7;
    ctx.beginPath();
    ctx.moveTo(ex - tx * al + nx * al * 0.6, ey - ty * al + ny * al * 0.6);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - tx * al - nx * al * 0.6, ey - ty * al - ny * al * 0.6);
    ctx.stroke();
    ctx.restore();
  }

  drawPart(b, m) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    if (m.source === 'player' && this.pops.has(m.index)) {
      const t = (this.time - this.pops.get(m.index)) / 0.22;
      if (t >= 1 || this.reducedMotion) this.pops.delete(m.index); // всегда возвращаемся ровно к масштабу 1
      else { const k = 0.75 + 0.25 * easeOutBack(Math.max(0, t)); ctx.scale(k, 2 - k); }
    }
    // тень «картона» — смещена вниз в мировых координатах, до поворота
    ctx.save();
    ctx.translate(0, 5);
    ctx.rotate(b.angle);
    ctx.fillStyle = SHADOW;
    partShape(ctx, m.kind, b);
    ctx.fill();
    ctx.restore();
    ctx.rotate(b.angle);
    const kind = m.kind;
    if (kind === 'ball') {
      const r = b.circleRadius;
      const col = m.target ? PC.target : PC.ball;
      if (m.target && m.source !== 'player') {
        // пульсирующее кольцо вокруг шара-цели
        const k = this.reducedMotion ? 0.5 : (Math.sin(this.time * 3) + 1) / 2;
        ctx.beginPath(); ctx.arc(0, 0, r + 6 + k * 5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(199,39,94,${0.25 + 0.25 * (1 - k)})`; ctx.lineWidth = 3; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = col.fill; ctx.fill();
      ctx.strokeStyle = col.edge; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.62, -0.7, 0.5); ctx.stroke();
      if (m.target) {
        // мордочка у главного шара (не вращается)
        ctx.rotate(-b.angle);
        ctx.fillStyle = P.ink;
        ctx.beginPath(); ctx.arc(-6, -3, 2.8, 0, Math.PI * 2); ctx.arc(6, -3, 2.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = P.ink; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(0, 3, 5, 0.25, Math.PI - 0.25); ctx.stroke();
      }
    } else if (kind === 'plank') {
      const { w, h } = PARTS.plank;
      roundRect(ctx, -w / 2, -h / 2, w, h, 6);
      ctx.fillStyle = PC.plank.fill; ctx.fill();
      ctx.strokeStyle = PC.plank.edge; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-w / 2 + 12, -2); ctx.lineTo(w / 2 - 34, -2); ctx.stroke();
      ctx.strokeStyle = 'rgba(138,75,18,0.35)';
      ctx.beginPath(); ctx.moveTo(-w / 2 + 40, 3); ctx.lineTo(w / 2 - 12, 3); ctx.stroke();
    } else if (kind === 'domino') {
      const { w, h } = PARTS.domino;
      roundRect(ctx, -w / 2, -h / 2, w, h, 3);
      ctx.fillStyle = PC.domino.fill; ctx.fill();
      ctx.strokeStyle = PC.domino.edge; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = P.ink;
      ctx.beginPath(); ctx.arc(0, -h / 4, 2.2, 0, Math.PI * 2); ctx.arc(0, h / 4, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-w / 2 + 2, -1, w - 4, 2);
    } else if (kind === 'box') {
      const w = boxW(b), h = boxH(b);
      roundRect(ctx, -w / 2, -h / 2, w, h, 4);
      ctx.fillStyle = PC.box.fill; ctx.fill();
      ctx.strokeStyle = PC.box.edge; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(156,122,18,0.5)'; ctx.lineWidth = 2;
      for (let y = -h / 2 + 14; y < h / 2 - 6; y += 18) { ctx.beginPath(); ctx.moveTo(-w / 2 + 4, y); ctx.lineTo(w / 2 - 4, y); ctx.stroke(); }
    } else if (kind === 'spring') {
      const { w, h } = PARTS.spring;
      // стрелка направления отскока
      ctx.strokeStyle = 'rgba(22,96,58,0.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(0, -h / 2 - 8); ctx.lineTo(0, -h / 2 - 32); ctx.moveTo(-8, -h / 2 - 24); ctx.lineTo(0, -h / 2 - 33); ctx.lineTo(8, -h / 2 - 24); ctx.stroke();
      roundRect(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.fillStyle = PC.spring.fill; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = '#F4C542';
      for (let i = -w / 2 + 8; i < w / 2; i += 16) ctx.fillRect(i, -h / 2, 7, h);
      ctx.restore();
      roundRect(ctx, -w / 2, -h / 2, w, h, 8);
      ctx.strokeStyle = PC.spring.edge; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (kind === 'conveyor') {
      const { w, h } = PARTS.conveyor;
      roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
      ctx.fillStyle = PC.conveyor.fill; ctx.fill();
      // бегущие шевроны показывают, куда едет лента
      ctx.save();
      roundRect(ctx, -w / 2 + 4, -h / 2 + 3, w - 8, h - 6, (h - 6) / 2); ctx.clip();
      ctx.strokeStyle = '#F4C542'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const step = 22;
      const off = this.reducedMotion ? 0 : (this.time * CONVEYOR_SPEED * 60 * 0.5) % step;
      for (let x = -w / 2 - step + off; x < w / 2 + step; x += step) {
        ctx.beginPath(); ctx.moveTo(x - 4, -4); ctx.lineTo(x + 2, 0); ctx.lineTo(x - 4, 4); ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#C9CED8';
      for (const x of [-w / 2 + h / 2, w / 2 - h / 2]) { ctx.beginPath(); ctx.arc(x, 0, h / 2 - 3, 0, Math.PI * 2); ctx.fill(); }
      roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
      ctx.strokeStyle = PC.conveyor.edge; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (kind === 'magnet') {
      // поле магнита: пунктирный круг дальности
      ctx.save();
      ctx.rotate(-b.angle);
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = this.reducedMotion ? 0 : this.time * 12;
      ctx.strokeStyle = 'rgba(154,46,46,0.28)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, MAGNET_RANGE, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      const pulse = this.reducedMotion ? 0.5 : (this.time * 0.8) % 1;
      ctx.strokeStyle = `rgba(154,46,46,${0.25 * (1 - pulse)})`;
      ctx.beginPath(); ctx.arc(0, 0, 30 + (1 - pulse) * (MAGNET_RANGE - 30), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      drawHorseshoe(ctx);
    } else if (kind === 'fan') {
      const { w, h } = PARTS.fan;
      // поток воздуха
      ctx.save();
      ctx.fillStyle = 'rgba(112,64,200,0.07)';
      ctx.fillRect(-FAN_WIDTH / 2, -h / 2 - FAN_RANGE, FAN_WIDTH, FAN_RANGE);
      ctx.strokeStyle = 'rgba(112,64,200,0.3)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      const speed = this.reducedMotion ? 0 : 220;
      for (let i = 0; i < 5; i++) {
        const xx = -FAN_WIDTH / 2 + 10 + i * ((FAN_WIDTH - 20) / 4);
        const off = (this.time * speed + i * 53) % FAN_RANGE;
        ctx.beginPath(); ctx.moveTo(xx, -h / 2 - off); ctx.lineTo(xx, -h / 2 - Math.min(FAN_RANGE, off + 40)); ctx.stroke();
      }
      ctx.restore();
      roundRect(ctx, -w / 2, -h / 2, w, h, 9);
      ctx.fillStyle = PC.fan.fill; ctx.fill();
      ctx.strokeStyle = PC.fan.edge; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.save();
      ctx.translate(0, 3);
      ctx.rotate(this.reducedMotion ? 0 : this.time * 18);
      ctx.fillStyle = '#E3D6FF';
      for (let i = 0; i < 3; i++) { ctx.rotate((Math.PI * 2) / 3); ctx.beginPath(); ctx.ellipse(0, -8, 4, 9, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(0, -h / 2 + 2); ctx.lineTo(-7, -h / 2 + 10); ctx.lineTo(7, -h / 2 + 10); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Контур и подпись цели во время стройки
  drawGoalMarker(sim) {
    const g = sim.goal;
    const { ctx } = this;
    let x, y, w, h;
    if (g.type === 'basket') { w = g.w + 24; h = g.h + 24; x = g.x - w / 2; y = g.y - g.h - 14; }
    else if (g.type === 'button') { w = (g.w || 60) + 28; h = 36; x = g.x - w / 2; y = g.y - 28; }
    else { w = 110; h = 96; x = g.x - 55; y = g.y - 84; }
    ctx.save();
    roundRect(ctx, x, y, w, h, 12);
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * 15;
    ctx.strokeStyle = P.accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    // табличка «Цель»
    ctx.setLineDash([]);
    const fs = Math.max(15, 13 / this.scale);
    ctx.font = `800 ${fs}px ${FONT}`;
    const label = tr('ЦЕЛЬ', 'GOAL');
    const tw = ctx.measureText(label).width + fs * 1.1;
    const lx = Math.min(WORLD_W - tw - 6, Math.max(6, x + w / 2 - tw / 2));
    const ly = Math.max(6, y - fs * 1.7);
    roundRect(ctx, lx, ly, tw, fs * 1.45, fs * 0.6);
    ctx.fillStyle = P.accent; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + fs * 0.55, ly + fs * 0.75);
    ctx.restore();
  }

  drawGoalBack(sim) {
    const { ctx } = this;
    const g = sim.goal;
    if (g.type === 'basket') {
      ctx.fillStyle = sim.won ? 'rgba(255,183,3,0.5)' : 'rgba(199,39,94,0.12)';
      ctx.fillRect(g.x - g.w / 2, g.y - g.h, g.w, g.h);
      ctx.strokeStyle = 'rgba(110,59,22,0.35)'; ctx.lineWidth = 2;
      for (let x = g.x - g.w / 2 + 12; x < g.x + g.w / 2; x += 16) { ctx.beginPath(); ctx.moveTo(x, g.y - g.h); ctx.lineTo(x, g.y); ctx.stroke(); }
      for (let y = g.y - g.h + 14; y < g.y; y += 16) { ctx.beginPath(); ctx.moveTo(g.x - g.w / 2, y); ctx.lineTo(g.x + g.w / 2, y); ctx.stroke(); }
      // флажок
      const fx = g.x + g.w / 2 + 4;
      ctx.fillStyle = P.ink;
      ctx.fillRect(fx, g.y - g.h - 52, 4, 52);
      const wave = this.reducedMotion ? 0 : Math.sin(this.time * 5) * 3;
      ctx.fillStyle = P.accent;
      ctx.beginPath(); ctx.moveTo(fx + 4, g.y - g.h - 52); ctx.quadraticCurveTo(fx + 18, g.y - g.h - 48 + wave, fx + 32, g.y - g.h - 43); ctx.lineTo(fx + 4, g.y - g.h - 32); ctx.fill();
    } else if (g.type === 'button' && g.lamp) {
      const on = sim.won;
      ctx.strokeStyle = P.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(g.x + (g.w || 60) / 2, g.y - 4); ctx.quadraticCurveTo(g.x + 60, (g.y + g.lamp.y) / 2, g.lamp.x, g.lamp.y + 26); ctx.stroke();
      if (on) {
        const rg = ctx.createRadialGradient(g.lamp.x, g.lamp.y, 5, g.lamp.x, g.lamp.y, 110);
        rg.addColorStop(0, 'rgba(255,214,90,0.9)');
        rg.addColorStop(1, 'rgba(255,214,90,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(g.lamp.x, g.lamp.y, 110, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = on ? '#FFE066' : '#F1ECE3';
      ctx.strokeStyle = P.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(g.lamp.x, g.lamp.y, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7B8199';
      roundRectFill(ctx, g.lamp.x - 9, g.lamp.y + 18, 18, 11, 3);
      ctx.strokeStyle = on ? '#D98E04' : '#A9A39A'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(g.lamp.x - 6, g.lamp.y + 6); ctx.lineTo(g.lamp.x - 3, g.lamp.y - 6); ctx.lineTo(g.lamp.x, g.lamp.y + 2); ctx.lineTo(g.lamp.x + 3, g.lamp.y - 6); ctx.lineTo(g.lamp.x + 6, g.lamp.y + 6); ctx.stroke();
    }
  }

  drawGoalFront(sim) {
    const { ctx } = this;
    const g = sim.goal;
    if (g.type === 'button') {
      const w = g.w || 60;
      const pressed = sim.won;
      ctx.fillStyle = '#7B8199';
      roundRectFill(ctx, g.x - w / 2 - 6, g.y - 6, w + 12, 6, 2);
      ctx.fillStyle = pressed ? '#8E1C22' : P.danger;
      roundRectFill(ctx, g.x - w / 2, g.y - (pressed ? 9 : 15), w, pressed ? 4 : 10, 4);
    } else if (g.type === 'cat') {
      this.drawCat(g.x, g.y, sim.won ? Math.max(0, this.time - (sim._wonAt ?? this.time)) : -1);
    }
  }

  // t < 0 — спит; t >= 0 — проснулся t секунд назад
  drawCat(x, baseY, t) {
    const { ctx } = this;
    const awake = t >= 0;
    const jump = awake && !this.reducedMotion ? Math.max(0, Math.sin(Math.min(t * 6, Math.PI))) * 40 : 0;
    const breathe = awake || this.reducedMotion ? 0 : Math.sin(this.time * 2.5) * 1.5;
    const fur = '#F2994A', dark = '#C46A1E';
    ctx.save();
    ctx.translate(x, baseY - jump);
    ctx.fillStyle = SHADOW;
    ctx.beginPath(); ctx.ellipse(0, -2 + jump, 40, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = dark; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(30, -10);
    if (awake) ctx.quadraticCurveTo(55, -30, 45, -60); else ctx.quadraticCurveTo(50, -5, 38, 4);
    ctx.stroke();
    ctx.fillStyle = fur; ctx.strokeStyle = P.ink; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, -18 - breathe / 2, 38, 18 + breathe, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const hx = -24, hy = awake ? -42 : -26;
    ctx.beginPath();
    ctx.moveTo(hx - 14, hy - 6); ctx.lineTo(hx - 12, hy - 25); ctx.lineTo(hx - 2, hy - 14);
    ctx.moveTo(hx + 14, hy - 6); ctx.lineTo(hx + 12, hy - 25); ctx.lineTo(hx + 2, hy - 14);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(hx, hy, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = dark; ctx.lineWidth = 3;
    for (const dx of [-5, 8, 21]) { ctx.beginPath(); ctx.moveTo(dx, -34); ctx.lineTo(dx - 3, -24); ctx.stroke(); }
    ctx.strokeStyle = P.ink; ctx.fillStyle = P.ink; ctx.lineWidth = 2.2;
    if (awake) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(hx - 6, hy - 2, 5, 0, Math.PI * 2); ctx.arc(hx + 6, hy - 2, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = P.ink;
      ctx.beginPath(); ctx.arc(hx - 6, hy - 2, 2.5, 0, Math.PI * 2); ctx.arc(hx + 6, hy - 2, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy + 7, 3, 0, Math.PI * 2); ctx.fill();
      ctx.font = `900 30px ${FONT}`;
      ctx.fillStyle = P.accent;
      ctx.fillText('!', hx + 18, hy - 22);
    } else {
      ctx.beginPath();
      ctx.arc(hx - 6, hy - 1, 4, 0.1, Math.PI - 0.1);
      ctx.moveTo(hx + 10, hy - 1);
      ctx.arc(hx + 6, hy - 1, 4, 0.1, Math.PI - 0.1);
      ctx.stroke();
      const z = this.reducedMotion ? 0.3 : (this.time * 0.7) % 1;
      ctx.globalAlpha = 1 - z;
      ctx.fillStyle = P.inkSoft;
      ctx.font = `800 ${15 + z * 10}px ${FONT}`;
      ctx.fillText('z', hx + 10 + z * 20, hy - 22 - z * 30);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawParticles(dt) {
    const { ctx } = this;
    const k = dt * 60;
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
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.5));
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.1, p.size * p.life), 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
}

// Подкова магнита в квадрате 40×40: красная дуга, серебристые полюса
function drawHorseshoe(ctx) {
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = PC.magnet.edge; ctx.lineWidth = 16;
  ctx.beginPath(); ctx.arc(0, 2, 12, Math.PI, 0, true); ctx.stroke();
  ctx.strokeStyle = PC.magnet.fill; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.arc(0, 2, 12, Math.PI, 0, true); ctx.stroke();
  ctx.fillStyle = PC.magnet.edge;
  ctx.fillRect(-20, -18, 16, 22); ctx.fillRect(4, -18, 16, 22);
  ctx.fillStyle = PC.magnet.fill;
  ctx.fillRect(-17.5, -6, 11, 9); ctx.fillRect(6.5, -6, 11, 9);
  ctx.fillStyle = '#D9DDE6';
  ctx.fillRect(-17.5, -15.5, 11, 9); ctx.fillRect(6.5, -15.5, 11, 9);
  ctx.restore();
}

function gear(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? r : r * 1.18;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

function rotate(x, y, a) { return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }; }

function partShape(ctx, kind, b) {
  if (kind === 'ball') { ctx.beginPath(); ctx.arc(0, 0, b.circleRadius, 0, Math.PI * 2); return; }
  if (kind === 'box') { const w = boxW(b), h = boxH(b); roundRect(ctx, -w / 2, -h / 2, w, h, 4); return; }
  const p = isPartType(kind) ? PARTS[kind] : { w: 10, h: 10 };
  roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 6);
}

function boxW(b) { const v = b.vertices; return Math.hypot(v[1].x - v[0].x, v[1].y - v[0].y); }
function boxH(b) { const v = b.vertices; return Math.hypot(v[2].x - v[1].x, v[2].y - v[1].y); }

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function roundRectFill(ctx, x, y, w, h, r) { roundRect(ctx, x, y, w, h, r); ctx.fill(); }

// Иконка детали для панели (тот же стиль, что и на поле)
export function drawPartIcon(canvas, type, size = 40) {
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / 40, size / 40);
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const c = PC[type] || PC.wall;
  ctx.fillStyle = c.fill;
  ctx.strokeStyle = c.edge;
  if (type === 'plank') { ctx.rotate(-0.45); roundRect(ctx, -17, -4, 34, 8, 3); ctx.fill(); ctx.stroke(); }
  else if (type === 'domino') {
    roundRect(ctx, -5, -15, 10, 30, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(0, -7, 1.6, 0, Math.PI * 2); ctx.arc(0, 7, 1.6, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'ball') {
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 7, -0.7, 0.5); ctx.stroke();
  } else if (type === 'spring') {
    roundRect(ctx, -16, 5, 32, 9, 4); ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#F4C542'; for (let x = -13; x < 16; x += 8) ctx.fillRect(x, 5, 4, 9); ctx.restore();
    roundRect(ctx, -16, 5, 32, 9, 4); ctx.stroke();
    ctx.strokeStyle = c.edge; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(0, -15); ctx.moveTo(-6, -9); ctx.lineTo(0, -15); ctx.lineTo(6, -9); ctx.stroke();
  } else if (type === 'conveyor') {
    roundRect(ctx, -18, -5, 36, 10, 5); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#F4C542'; ctx.lineWidth = 2;
    for (const x of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(x - 2, -3); ctx.lineTo(x + 1.5, 0); ctx.lineTo(x - 2, 3); ctx.stroke(); }
  } else if (type === 'magnet') {
    ctx.scale(0.75, 0.75);
    drawHorseshoe(ctx);
  } else if (type === 'fan') {
    roundRect(ctx, -12, -3, 24, 18, 5); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(112,64,200,0.7)'; ctx.lineWidth = 2.5;
    for (const x of [-7, 0, 7]) { ctx.beginPath(); ctx.moveTo(x, -8); ctx.lineTo(x, -17); ctx.stroke(); }
    ctx.fillStyle = '#E3D6FF'; ctx.beginPath(); ctx.arc(0, 6, 4, 0, Math.PI * 2); ctx.fill();
  }
}
