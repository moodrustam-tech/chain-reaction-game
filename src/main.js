import { LEVELS } from './core/levels.js';
import { WORLD_W, WORLD_H } from './core/sim.js';
import { createSession } from './core/session.js';
import { storage } from './core/storage.js';
import { createProgress, isUnlocked as levelUnlocked } from './core/progress.js';
import { parFor } from './core/stars.js';
import { tutorialStep, tutorialGhost } from './core/tutorial.js';
import { PARTS, PART_ORDER, SNAP_POS, SNAP_ANGLE } from './core/parts.js';
import { inZones, findOverlaps, checkInventory } from './core/rules.js';
import { buildHash, parseHash, normAngle } from './core/share.js';
import { Renderer, drawPartIcon } from './render.js';
import { sfx, unlockAudio, isMuted, setMuted, suspendAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);

// Логика попытки (стройка/пуск, таймер победы, отмена) живёт в core/session.js
const state = createSession(LEVELS);
state.selected = -1;
state.drag = null;
state.pending = null; // перетаскивание из инвентаря

// ---------- Прогресс ----------
const progress = createProgress(storage());
setMuted(progress.muted);
const isUnlocked = (idx) => levelUnlocked(LEVELS, progress, idx);

const level = () => state.level;
const snap = (v, s) => Math.round(v / s) * s;
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const starsHtml = (n, total = 3) => '★'.repeat(n) + '<span class="off">' + '★'.repeat(total - n) + '</span>';

function vibrate(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch { /* не везде разрешено */ }
}

// ---------- Уровни ----------
function loadLevel(idx, parts = [], fromLink = false) {
  state.selected = -1;
  state.drag = null;
  state.pending = null;
  state.loadLevel(idx, parts);
  renderer.pops.clear();
  renderer.particles.length = 0;
  buildInventory();
  afterBuild();
  $('level-name').textContent = `${level().id}. ${level().name}`;
  $('level-task').textContent = level().task;
  closeOverlay();
  if (fromLink && parts.length) toast('Конструкция из ссылки загружена — жми «Пуск»!', 4000);
  else if (!tutorialActive()) toast(level().task, 2500);
}

function rebuild() {
  state.rebuild();
  afterBuild();
}

function afterBuild() {
  if (state.mode === 'build') document.body.classList.remove('running');
  updateUI();
  lastHash = buildHash(level().id, state.parts);
  history.replaceState(null, '', lastHash);
}

function toBuild() {
  closeOverlay();
  state.toBuild();
  afterBuild();
}

function startRun() {
  if (state.invalid.size) {
    toast('Красные детали пересекаются с чем-то или стоят вне светлой зоны');
    sfx.fail();
    vibrate([20, 40, 20]);
    return;
  }
  state.selected = -1;
  state.startRun();
  document.body.classList.add('running');
  sfx.start();
  updateUI();
}

// ---------- Обучение ----------
function tutorialActive() { return state.levelIdx === 0 && !progress.tutorialDone; }

function updateTutorial() {
  const coach = $('coach');
  document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
  const st = tutorialActive() ? tutorialStep(level(), state.parts, state.mode) : null;
  renderer.ghost = st ? tutorialGhost(level()) : null;
  if (!st) { coach.classList.add('hidden'); return; }
  coach.textContent = st.text;
  coach.classList.remove('hidden');
  const target = {
    inventory: document.querySelector('.inv'),
    'rotate-r': $('btn-rot-r'),
    'rotate-l': $('btn-rot-l'),
    run: $('btn-run'),
  }[st.target];
  if (target) target.classList.add('coach-target');
  // Чтобы повернуть, деталь должна быть выбрана — выбираем её сами
  if (st.target.startsWith('rotate') && state.selected < 0) {
    state.selected = state.parts.findIndex((p) => p.type === tutorialGhost(level()).type);
    $('edit-tools').classList.toggle('disabled', state.selected < 0);
  }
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
  $('btn-undo').disabled = !state.canUndo();
  const run = $('btn-run');
  run.textContent = state.mode === 'run' ? '↺ Сброс' : '▶ Пуск';
  run.classList.toggle('reset', state.mode === 'run');
  if (state.mode === 'build') run.classList.remove('pulse');
  const muted = isMuted();
  $('btn-sound').textContent = muted ? '🔇' : '🔊';
  $('btn-sound').setAttribute('aria-pressed', String(!muted));
  $('btn-sound').setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  updateTutorial();
}

let toastTimer = 0;
function toast(text, ms = 3000) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

function openOverlay(html, cls = '') {
  const card = $('card');
  card.className = 'card ' + cls;
  card.innerHTML = html;
  $('overlay').classList.remove('hidden');
  const first = card.querySelector('button.primary, button:not([disabled])');
  if (first) first.focus({ preventScroll: true });
}
function closeOverlay() { $('overlay').classList.add('hidden'); }
const overlayOpen = () => !$('overlay').classList.contains('hidden');

function showMenu() {
  const items = LEVELS.map((l, i) => {
    const stars = progress.stars(l.id);
    const open = isUnlocked(i) || i === state.levelIdx;
    const cur = i === state.levelIdx ? ' current' : '';
    if (!open) return `<button class="lvl locked" disabled aria-label="Уровень ${l.id} закрыт">🔒</button>`;
    return `<button class="lvl ${stars ? 'done' : ''}${cur}" data-i="${i}" aria-label="Уровень ${l.id}${stars ? ', звёзд: ' + stars : ''}">
      <b>${l.id}</b><span class="lvl-stars">${starsHtml(stars)}</span></button>`;
  }).join('');
  openOverlay(`<h2>Уровни</h2>
    <div class="total-stars">★ ${progress.totalStars()} из ${LEVELS.length * 3}</div>
    <div class="levels">${items}</div>
    <p class="muted">Меньше деталей — больше звёзд. Следующий уровень открывается после прохождения.</p>
    ${progress.status === 'newer' ? '<p class="muted">Прогресс сохранён более новой версией игры и здесь не меняется.</p>' : ''}
    <div class="row"><button class="secondary" data-act="close">Закрыть</button></div>`, 'menu');
}

function showWin() {
  const { stars, secs } = state.result;
  const last = state.levelIdx === LEVELS.length - 1;
  const { par } = parFor(level());
  const used = state.parts.length;
  const tip = stars < 3 ? `<p class="muted">Деталей: ${used}. Для ★★★ хватит ${par}.</p>` : `<p class="muted">Деталей: ${used} — идеально!</p>`;
  openOverlay(`<h2>Получилось!</h2>
    <div class="big-stars" aria-label="Звёзд: ${stars} из 3">${[0, 1, 2].map((i) => `<span class="star ${i < stars ? 'on' : ''}" style="animation-delay:${0.15 + i * 0.25}s">★</span>`).join('')}</div>
    <p>Цепочка сработала за <b>${secs.toFixed(1)} с</b>.${last ? '<br>Ты прошёл все уровни!' : ''}</p>
    ${tip}
    <div class="row">
      ${last ? '<button class="primary" data-act="menu">Уровни</button>' : '<button class="primary" data-act="next">Дальше ▶</button>'}
      <button class="secondary" data-act="share">Поделиться</button>
      <button class="secondary" data-act="again">Ещё раз</button>
    </div>`, 'win');
  for (let i = 0; i < stars; i++) setTimeout(() => sfx.star(i), 150 + i * 250);
}

// ---------- Поделиться ----------
const isPhone = () => matchMedia('(pointer: coarse)').matches;

async function share() {
  const url = location.origin + location.pathname + buildHash(level().id, state.parts);
  const text = `Цепная реакция, уровень ${level().id} «${level().name}». Повтори, если сможешь!`;
  const data = { title: 'Цепная реакция', text, url };
  // На телефоне — системное меню «Поделиться»
  if (isPhone() && navigator.share && (!navigator.canShare || navigator.canShare(data))) {
    try { await navigator.share(data); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'aborted'; }
  }
  // На компьютере (и если меню недоступно) — копируем ссылку
  try {
    await navigator.clipboard.writeText(url);
    toast('Ссылка скопирована — отправь её другу!');
    return 'copied';
  } catch {
    openOverlay(`<h2>Поделиться</h2><p>Скопируй ссылку на своё решение:</p>
      <input class="share-input" readonly value="${esc(url)}" aria-label="Ссылка на решение">
      <div class="row"><button class="secondary" data-act="close">Готово</button></div>`);
    const input = document.querySelector('.share-input');
    input.addEventListener('focus', () => input.select());
    input.focus();
    return 'manual';
  }
}

$('overlay').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) { if (e.target.id === 'overlay') closeOverlay(); return; }
  sfx.tap();
  if (btn.dataset.i) loadLevel(Number(btn.dataset.i));
  const act = btn.dataset.act;
  if (act === 'close') closeOverlay();
  if (act === 'next') loadLevel(state.levelIdx + 1);
  if (act === 'menu') showMenu();
  if (act === 'again') toBuild();
  if (act === 'share') share();
});

function onTap(id, fn) {
  $(id).addEventListener('click', (e) => { unlockAudio(); fn(e); });
}
onTap('btn-menu', () => { sfx.tap(); showMenu(); });
onTap('btn-hint', () => { sfx.tap(); toast('Подсказка: ' + level().hint, 5000); });
onTap('btn-sound', () => { setMuted(!isMuted()); progress.setMuted(isMuted()); sfx.tap(); updateUI(); });
onTap('btn-run', () => { state.mode === 'run' ? (sfx.tap(), toBuild()) : startRun(); });
onTap('btn-share', () => { sfx.tap(); share(); });
onTap('btn-rot-l', () => rotateSelected(-SNAP_ANGLE));
onTap('btn-rot-r', () => rotateSelected(SNAP_ANGLE));
onTap('btn-del', deleteSelected);
onTap('btn-undo', undo);

function rotateSelected(d) {
  const p = state.parts[state.selected];
  if (!p || state.mode !== 'build') return;
  state.pushUndo();
  p.a = normAngle((p.a || 0) + d);
  sfx.rotate();
  renderer.pop(state.selected);
  rebuild();
}
function deleteSelected() {
  if (state.selected < 0 || state.mode !== 'build') return;
  state.pushUndo();
  state.parts.splice(state.selected, 1);
  state.selected = -1;
  renderer.pops.clear();
  sfx.remove();
  vibrate(8);
  rebuild();
}
function undo() {
  if (!state.canUndo()) return;
  state.undo();
  state.selected = -1;
  renderer.pops.clear();
  sfx.undo();
  afterBuild();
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
  if (!p) return;
  if (!inZones(level(), p.x, p.y)) {
    if (d.lastValid) { p.x = d.lastValid.x; p.y = d.lastValid.y; }
    else { state.parts.splice(d.index, 1); state.selected = -1; }
    toast('Детали можно ставить только в светлой зоне', 2000);
  }
  // В историю попадает только реальное изменение
  if (JSON.stringify(d.before) !== JSON.stringify(state.snapshot())) {
    state.pushUndo(d.before);
    sfx.place();
    vibrate(10);
    if (state.parts[d.index]) renderer.pop(d.index);
  }
  rebuild();
}

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (state.mode !== 'build' || state.pending) return;
  const w = renderer.toWorld(e.clientX, e.clientY);
  const i = hitPart(w);
  state.selected = i;
  if (i >= 0) {
    const p = state.parts[i];
    state.drag = { index: i, dx: p.x - w.x, dy: p.y - w.y, lastValid: { x: p.x, y: p.y }, before: state.snapshot() };
    canvas.setPointerCapture(e.pointerId);
    sfx.pick();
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
  if (state.mode !== 'build') { toast('Сначала нажми «Сброс»'); return; }
  if ((level().inventory[type] || 0) - countUsed(type) <= 0) { toast('Такие детали закончились'); sfx.fail(); return; }
  e.preventDefault();
  sfx.pick();
  state.pending = { type, pointerId: e.pointerId, created: false, touch: e.pointerType === 'touch', before: state.snapshot() };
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
    state.drag = { index: state.selected, dx: 0, dy: -lift, lastValid: inZones(level(), c.x, c.y) ? c : null, before: pd.before };
    pd.created = true;
    rebuild();
  } else if (pd.created) {
    moveDrag(e);
  }
});
function endPending(e) {
  const pd = state.pending;
  if (!pd || e.pointerId !== pd.pointerId) return;
  state.pending = null;
  if (pd.created) { endDrag(); return; }
  if (e.type === 'pointercancel') return;
  // Тап по кнопке: ставим деталь в свободное место зоны
  const spot = findFreeSpot(pd.type);
  state.pushUndo(pd.before);
  state.parts.push({ type: pd.type, x: spot.x, y: spot.y, a: 0 });
  state.selected = state.parts.length - 1;
  renderer.pop(state.selected);
  sfx.place();
  vibrate(10);
  rebuild();
  if (!tutorialActive()) toast('Перетащи деталь на нужное место, поверни кнопками ⟲ ⟳', 2500);
}
window.addEventListener('pointerup', endPending);
window.addEventListener('pointercancel', endPending);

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
  if (overlayOpen()) { if (e.key === 'Escape') closeOverlay(); return; }
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); unlockAudio(); state.mode === 'run' ? toBuild() : startRun(); }
  if (state.mode !== 'build') return;
  if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'я')) { e.preventDefault(); undo(); return; }
  if (e.key === 'q' || e.key === 'й' || e.key === 'ArrowLeft') rotateSelected(-SNAP_ANGLE);
  if (e.key === 'e' || e.key === 'у' || e.key === 'ArrowRight') rotateSelected(SNAP_ANGLE);
  if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
});

// ---------- Игровой цикл ----------
function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'impact') {
      sfx.impact(ev.speed, ev.kinds);
      if (ev.speed > 5) {
        renderer.addShake(Math.min(0.35, ev.speed * 0.025));
        renderer.burst(ev.x, ev.y, 5, { colors: ['#ffffff', '#d7dde8'], speed: 2, up: 1, size: 5, shape: 'circle', gravity: 0.05, decay: 0.04 });
      }
    } else if (ev.type === 'bounce') {
      sfx.bounce();
      renderer.addShake(0.15);
      renderer.burst(ev.x, ev.y + 10, 8, { colors: ['#27ae60', '#f2c94c'], speed: 3, size: 5, shape: 'circle', decay: 0.04 });
    } else if (ev.type === 'win') {
      state.sim._wonAt = renderer.time;
      sfx.win(state.sim.goal.type);
      renderer.addShake(0.6);
      renderer.burst(ev.x, ev.y, 90, { speed: 7, up: 5 });
      vibrate([15, 40, 25]);
    }
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const ev of state.tick(dt, handleEvents)) {
    if (ev === 'win') {
      progress.complete(level().id, state.result.stars);
      if (state.levelIdx === 0) progress.setTutorialDone();
    }
    if (ev === 'fail') {
      sfx.fail();
      toast('Не сработало 🙈 Жми «Сброс», поправь детали и попробуй снова', 4000);
      $('btn-run').classList.add('pulse');
    }
    if (ev === 'showWin') showWin();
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

// Свёрнутая вкладка: глушим звук, а после возвращения не «догоняем» физику рывком
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendAudio();
  last = performance.now();
  state.acc = 0;
});

// Открыли ссылку на решение в уже запущенной игре (меняется только хэш)
let lastHash = '';
window.addEventListener('hashchange', () => {
  if (location.hash === lastHash) return;
  const h = parseHash(location.hash);
  const i = h ? LEVELS.findIndex((l) => l.id === h.levelId) : -1;
  if (i < 0 || (!isUnlocked(i) && !h.parts.length)) return;
  const parts = h.parts.filter((p) => inZones(LEVELS[i], p.x, p.y));
  loadLevel(i, checkInventory(LEVELS[i], parts) ? parts : [], parts.length > 0);
});

// ---------- Старт ----------
function boot() {
  const fromHash = parseHash(location.hash);
  let idx = -1, parts = [];
  if (fromHash) {
    const i = LEVELS.findIndex((l) => l.id === fromHash.levelId);
    if (i >= 0) {
      idx = i;
      parts = fromHash.parts.filter((p) => inZones(LEVELS[i], p.x, p.y));
      if (!checkInventory(LEVELS[i], parts)) parts = [];
    }
  }
  if (idx < 0) {
    // продолжаем с первого непройденного уровня
    const firstOpen = LEVELS.findIndex((l) => !progress.isDone(l.id));
    idx = firstOpen < 0 ? 0 : firstOpen;
  }
  loadLevel(idx, parts, !!(fromHash && parts.length));
  resize();
  requestAnimationFrame(frame);
}

// Для автоматических проверок в браузере
window.__game = { state, LEVELS, loadLevel, startRun, toBuild, progress, share, showMenu, renderer };

boot();
