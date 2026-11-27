import { LEVELS } from './core/levels.js';
import { createSim, simFailed, STEP_MS, WORLD_W, WORLD_H } from './core/sim.js';
import { PARTS, PART_ORDER, SNAP_POS, SNAP_ANGLE } from './core/parts.js';
import { inZones, findOverlaps, checkInventory } from './core/rules.js';
import { buildHash, parseHash, normAngle } from './core/share.js';
import { Renderer, drawPartIcon } from './render.js';
import { sfx, unlockAudio, isMuted, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);

const state = {
  levelIdx: 0,
  parts: [],
  mode: 'build', // 'build' | 'run'
  sim: null,
  selected: -1,
  invalid: new Set(),
  drag: null,
  pending: null, // перетаскивание из инвентаря
  acc: 0,
  finished: false,
  winTimer: 0,
};

// ---------- Прогресс ----------
const progress = loadProgress();
function loadProgress() {
  try { return JSON.parse(localStorage.getItem('cr_progress')) || { done: [] }; } catch { return { done: [] }; }
}
function saveProgress() { localStorage.setItem('cr_progress', JSON.stringify(progress)); }
function isUnlocked(idx) { return idx === 0 || progress.done.includes(LEVELS[idx - 1].id) || progress.done.includes(LEVELS[idx].id); }

const level = () => LEVELS[state.levelIdx];
const snap = (v, s) => Math.round(v / s) * s;

// ---------- Уровни ----------
function loadLevel(idx, parts = [], fromLink = false) {
  state.levelIdx = idx;
  state.parts = parts.map((p) => ({ ...p }));
  state.selected = -1;
  buildInventory();
  toBuild();
  $('level-name').textContent = `${level().id}. ${level().name}`;
  $('level-task').textContent = level().task;
  closeOverlay();
  if (fromLink && parts.length) toast('Конструкция из ссылки загружена — жми «Пуск»!', 4000);
  else if (idx === 0 && !parts.length) toast('Перетащи доску с панели на поле и жми «Пуск»', 4500);
  else toast(level().task, 2500);
}

function rebuild() {
  state.sim = createSim(level(), state.parts);
  const bad = findOverlaps(level(), state.parts, state.sim);
  state.parts.forEach((p, i) => { if (!inZones(level(), p.x, p.y)) bad.add(i); });
  state.invalid = bad;
  updateUI();
  history.replaceState(null, '', buildHash(level().id, state.parts));
}

function toBuild() {
  state.mode = 'build';
  state.finished = false;
  document.body.classList.remove('running');
  rebuild();
}

function startRun() {
  if (state.invalid.size) {
    toast('Красные детали пересекаются с чем-то или стоят вне светлой зоны');
    sfx.fail();
    return;
  }
  state.mode = 'run';
  state.selected = -1;
  state.sim = createSim(level(), state.parts);
  state.acc = 0;
  state.finished = false;
  document.body.classList.add('running');
  sfx.start();
  updateUI();
}

// ---------- Интерфейс ----------
function countUsed(type) { return state.parts.filter((p) => p.type === type).length; }

function buildInventory() {
  const inv = $('inventory');
  inv.innerHTML = '';
  for (const type of PART_ORDER) {
    const total = level().inventory[type];
    if (!total) continue;
    const b = document.createElement('button');
    b.className = 'inv';
    b.dataset.type = type;
    b.title = PARTS[type].name;
    b.setAttribute('aria-label', PARTS[type].name);
    const c = document.createElement('canvas');
    drawPartIcon(c, type);
    b.appendChild(c);
    const cnt = document.createElement('span');
    cnt.className = 'count';
    b.appendChild(cnt);
    b.addEventListener('pointerdown', (e) => onInventoryDown(e, type));
    inv.appendChild(b);
  }
}

function updateUI() {
  for (const b of document.querySelectorAll('.inv')) {
    const t = b.dataset.type;
    const left = (level().inventory[t] || 0) - countUsed(t);
    b.querySelector('.count').textContent = left;
    b.classList.toggle('empty', left <= 0);
  }
  $('edit-tools').classList.toggle('disabled', !(state.mode === 'build' && state.selected >= 0));
  const run = $('btn-run');
  run.textContent = state.mode === 'run' ? '↺ Сброс' : '▶ Пуск';
  run.classList.toggle('reset', state.mode === 'run');
  if (state.mode === 'build') run.classList.remove('pulse');
  $('btn-sound').textContent = isMuted() ? '🔇' : '🔊';
}

let toastTimer = 0;
function toast(text, ms = 3000) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

function openOverlay(html) {
  $('card').innerHTML = html;
  $('overlay').classList.remove('hidden');
}
function closeOverlay() { $('overlay').classList.add('hidden'); }

function showMenu() {
  const items = LEVELS.map((l, i) => {
    const done = progress.done.includes(l.id);
    const open = isUnlocked(i) || i === state.levelIdx;
    return `<button class="lvl ${done ? 'done' : ''} ${open ? '' : 'locked'}" data-i="${i}" ${open ? '' : 'disabled'}>${open ? l.id : '🔒'}${done ? '<small>✓</small>' : ''}</button>`;
  }).join('');
  openOverlay(`<h2>Уровни</h2><div class="levels">${items}</div>
    <p style="font-size:14px;opacity:.75">Собери цепочку из деталей, нажми «Пуск» и смотри, что получится. Смешные провалы — тоже часть игры!</p>
    <div class="row"><button class="secondary" data-act="close">Закрыть</button></div>`);
}

function showWin() {
  const secs = (state.sim.winStep * STEP_MS / 1000).toFixed(1);
  const last = state.levelIdx === LEVELS.length - 1;
  openOverlay(`<h2>🎉 Получилось!</h2>
    <p>Цепочка сработала за <b>${secs} с</b>.<br>${last ? 'Ты прошёл все уровни прототипа!' : 'Отправь решение другу — пусть повторит!'}</p>
    <div class="row">
      ${last ? '' : '<button class="primary" data-act="next">Дальше ▶</button>'}
      <button class="secondary" data-act="share">Поделиться</button>
      <button class="secondary" data-act="again">Ещё раз</button>
    </div>`);
}

async function share() {
  const url = location.origin + location.pathname + buildHash(level().id, state.parts);
  const text = `Цепная реакция, уровень ${level().id} «${level().name}». Повтори, если сможешь!`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Цепная реакция', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Ссылка на решение скопирована!');
  } catch {
    openOverlay(`<h2>Поделиться</h2><p>Скопируй ссылку на своё решение:</p>
      <input class="share-input" readonly value="${url}" onclick="this.select()">
      <div class="row"><button class="secondary" data-act="close">Готово</button></div>`);
  }
}

$('overlay').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) { if (e.target.id === 'overlay') closeOverlay(); return; }
  if (btn.dataset.i) loadLevel(Number(btn.dataset.i));
  const act = btn.dataset.act;
  if (act === 'close') closeOverlay();
  if (act === 'next') loadLevel(state.levelIdx + 1);
  if (act === 'again') { closeOverlay(); toBuild(); }
  if (act === 'share') share();
});

$('btn-menu').addEventListener('click', showMenu);
$('btn-hint').addEventListener('click', () => toast('Подсказка: ' + level().hint, 5000));
$('btn-sound').addEventListener('click', () => { unlockAudio(); setMuted(!isMuted()); updateUI(); });
$('btn-run').addEventListener('click', () => { unlockAudio(); state.mode === 'run' ? toBuild() : startRun(); });
$('btn-share').addEventListener('click', share);
$('btn-rot-l').addEventListener('click', () => rotateSelected(-SNAP_ANGLE));
$('btn-rot-r').addEventListener('click', () => rotateSelected(SNAP_ANGLE));
$('btn-del').addEventListener('click', deleteSelected);

function rotateSelected(d) {
  const p = state.parts[state.selected];
  if (!p || state.mode !== 'build') return;
  p.a = normAngle((p.a || 0) + d);
  sfx.rotate();
  rebuild();
}
function deleteSelected() {
  if (state.selected < 0 || state.mode !== 'build') return;
  state.parts.splice(state.selected, 1);
  state.selected = -1;
  sfx.place();
  rebuild();
}

// ---------- Ввод на поле ----------
function hitPart(w) {
  const pad = 16 / renderer.scale; // запас для пальца
  for (let i = state.parts.length - 1; i >= 0; i--) {
    const p = state.parts[i];
    const def = PARTS[p.type];
    const dx = w.x - p.x, dy = w.y - p.y;
    if (def.r) { if (Math.hypot(dx, dy) <= def.r + pad) return i; continue; }
    const a = -(p.a || 0) * Math.PI / 180;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= def.w / 2 + pad && Math.abs(ly) <= Math.max(def.h / 2 + pad, 22 / renderer.scale)) return i;
  }
  return -1;
}

function clampWorld(x, y) {
  return { x: Math.max(10, Math.min(WORLD_W - 10, x)), y: Math.max(10, Math.min(WORLD_H - 10, y)) };
}

function moveDrag(e) {
  const d = state.drag;
  const w = renderer.toWorld(e.clientX, e.clientY);
  const p = state.parts[d.index];
  const c = clampWorld(snap(w.x + d.dx, SNAP_POS), snap(w.y + d.dy, SNAP_POS));
  if (c.x === p.x && c.y === p.y) return;
  p.x = c.x;
  p.y = c.y;
  if (inZones(level(), p.x, p.y)) d.lastValid = { x: p.x, y: p.y };
  rebuild();
}

function endDrag() {
  const d = state.drag;
  state.drag = null;
  const p = state.parts[d.index];
  if (!inZones(level(), p.x, p.y)) {
    if (d.lastValid) { p.x = d.lastValid.x; p.y = d.lastValid.y; }
    else { state.parts.splice(d.index, 1); state.selected = -1; }
    toast('Детали можно ставить только в светлой зоне', 2000);
  }
  sfx.place();
  rebuild();
}

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (state.mode !== 'build') return;
  const w = renderer.toWorld(e.clientX, e.clientY);
  const i = hitPart(w);
  state.selected = i;
  if (i >= 0) {
    const p = state.parts[i];
    state.drag = { index: i, dx: p.x - w.x, dy: p.y - w.y, lastValid: { x: p.x, y: p.y } };
    canvas.setPointerCapture(e.pointerId);
  }
  updateUI();
});
canvas.addEventListener('pointermove', (e) => { if (state.drag && !state.pending) moveDrag(e); });
canvas.addEventListener('pointerup', () => { if (state.drag && !state.pending) endDrag(); });
canvas.addEventListener('pointercancel', () => { if (state.drag && !state.pending) endDrag(); });
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'build') return;
  e.preventDefault();
  const i = state.selected >= 0 ? state.selected : hitPart(renderer.toWorld(e.clientX, e.clientY));
  if (i < 0) return;
  state.selected = i;
  rotateSelected(e.deltaY > 0 ? SNAP_ANGLE : -SNAP_ANGLE);
}, { passive: false });

// Перетаскивание из инвентаря (или тап — деталь появится в зоне)
function onInventoryDown(e, type) {
  unlockAudio();
  if (state.mode !== 'build') return;
  if ((level().inventory[type] || 0) - countUsed(type) <= 0) { toast('Такие детали закончились'); return; }
  e.preventDefault();
  state.pending = { type, pointerId: e.pointerId, created: false, touch: e.pointerType === 'touch' };
}

function overCanvas(e) {
  const r = canvas.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}

window.addEventListener('pointermove', (e) => {
  const pd = state.pending;
  if (!pd || e.pointerId !== pd.pointerId) return;
  if (!pd.created && overCanvas(e)) {
    const w = renderer.toWorld(e.clientX, e.clientY);
    const lift = pd.touch ? 50 / renderer.scale : 0; // чтобы палец не закрывал деталь
    const c = clampWorld(snap(w.x, SNAP_POS), snap(w.y - lift, SNAP_POS));
    state.parts.push({ type: pd.type, x: c.x, y: c.y, a: 0 });
    state.selected = state.parts.length - 1;
    state.drag = { index: state.selected, dx: 0, dy: -lift, lastValid: inZones(level(), c.x, c.y) ? c : null };
    pd.created = true;
    rebuild();
  } else if (pd.created) {
    moveDrag(e);
  }
});
window.addEventListener('pointerup', (e) => {
  const pd = state.pending;
  if (!pd || e.pointerId !== pd.pointerId) return;
  state.pending = null;
  if (pd.created) { endDrag(); return; }
  // Тап по кнопке: ставим деталь в свободное место зоны
  const spot = findFreeSpot(pd.type);
  state.parts.push({ type: pd.type, x: spot.x, y: spot.y, a: 0 });
  state.selected = state.parts.length - 1;
  sfx.place();
  rebuild();
  toast('Перетащи деталь на нужное место, поверни кнопками ⟲ ⟳', 2500);
});

function findFreeSpot(type) {
  const z = level().zones[0];
  const cx = snap((z.x0 + z.x1) / 2, SNAP_POS), cy = snap((z.y0 + z.y1) / 2, SNAP_POS);
  for (let r = 0; r < 400; r += 30) {
    for (let k = 0; k < 8; k++) {
      const x = snap(cx + Math.cos(k * Math.PI / 4) * r, SNAP_POS);
      const y = snap(cy + Math.sin(k * Math.PI / 4) * r, SNAP_POS);
      if (!inZones(level(), x, y)) continue;
      const parts = [...state.parts, { type, x, y, a: 0 }];
      if (!findOverlaps(level(), parts).has(parts.length - 1)) return { x, y };
      if (r === 0) break;
    }
  }
  return { x: cx, y: cy };
}

window.addEventListener('keydown', (e) => {
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); unlockAudio(); state.mode === 'run' ? toBuild() : startRun(); }
  if (state.mode !== 'build') return;
  if (e.key === 'q' || e.key === 'й' || e.key === 'ArrowLeft') rotateSelected(-SNAP_ANGLE);
  if (e.key === 'e' || e.key === 'у' || e.key === 'ArrowRight') rotateSelected(SNAP_ANGLE);
  if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
});

// ---------- Игровой цикл ----------
function handleEvents(sim) {
  for (const ev of sim.events) {
    if (ev.type === 'impact') {
      sfx.impact(ev.speed, ev.kinds);
      if (ev.speed > 5) {
        renderer.addShake(Math.min(6, ev.speed * 0.4));
        renderer.burst(ev.x, ev.y, 5, { colors: ['#ffffff', '#d7dde8'], speed: 2, up: 1, size: 5, shape: 'circle', gravity: 0.05, decay: 0.04 });
      }
    } else if (ev.type === 'bounce') {
      sfx.bounce();
      renderer.burst(ev.x, ev.y + 10, 8, { colors: ['#27ae60', '#f2c94c'], speed: 3, size: 5, shape: 'circle', decay: 0.04 });
    } else if (ev.type === 'win') {
      sim._wonAt = renderer.time;
      sfx.win(sim.goal.type);
      renderer.addShake(12);
      renderer.burst(ev.x, ev.y, 90, { speed: 7, up: 5 });
      if (!progress.done.includes(level().id)) { progress.done.push(level().id); saveProgress(); }
      state.winTimer = 1.4;
    }
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.mode === 'run' && !state.finished) {
    state.acc += dt * 1000;
    let n = 0;
    while (state.acc >= STEP_MS && n < 5) {
      state.sim.step();
      handleEvents(state.sim);
      state.acc -= STEP_MS;
      n++;
      if (simFailed(state.sim)) {
        state.finished = true;
        sfx.fail();
        toast('Не сработало 🙈 Жми «Сброс», поправь детали и попробуй снова', 4000);
        $('btn-run').classList.add('pulse');
        break;
      }
      if (state.sim.won && state.sim.steps > state.sim.winStep + 180) { state.finished = true; break; }
    }
    if (n === 5) state.acc = 0;
  }
  if (state.winTimer > 0) {
    state.winTimer -= dt;
    if (state.winTimer <= 0 && state.mode === 'run') showWin();
  }
  renderer.draw({
    sim: state.sim,
    mode: state.mode,
    selected: state.selected,
    invalid: state.invalid,
    zones: level().zones,
  }, dt);
  requestAnimationFrame(frame);
}

function resize() {
  const r = $('stage').getBoundingClientRect();
  renderer.resize(Math.max(50, r.width), Math.max(50, r.height));
}
new ResizeObserver(resize).observe($('stage'));
window.addEventListener('resize', resize);

// ---------- Старт ----------
function boot() {
  const fromHash = parseHash(location.hash);
  let idx = 0, parts = [];
  if (fromHash) {
    const i = LEVELS.findIndex((l) => l.id === fromHash.levelId);
    if (i >= 0) {
      idx = i;
      parts = fromHash.parts.filter((p) => inZones(LEVELS[i], p.x, p.y));
      if (!checkInventory(LEVELS[i], parts)) parts = [];
    }
  } else {
    // продолжаем с первого непройденного уровня
    const firstOpen = LEVELS.findIndex((l) => !progress.done.includes(l.id));
    idx = firstOpen < 0 ? 0 : firstOpen;
  }
  loadLevel(idx, parts, !!(fromHash && parts.length));
  resize();
  requestAnimationFrame(frame);
}

// Для автоматических проверок в браузере
window.__game = { state, LEVELS, loadLevel, startRun };

boot();
