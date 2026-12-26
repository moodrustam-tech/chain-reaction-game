import { LEVELS, CHAPTERS } from './core/levels.js';
import { DEMO } from './core/demo.js';
import { WORLD_W, WORLD_H, STEP_MS, createSim, simFailed } from './core/sim.js';
import { createSession, destroySim } from './core/session.js';
import { storage } from './core/storage.js';
import { createProgress, isUnlocked as levelUnlocked } from './core/progress.js';
import { parFor } from './core/stars.js';
import { tutorialStep, tutorialGhost } from './core/tutorial.js';
import { PARTS, PART_ORDER, SNAP_POS, SNAP_ANGLE } from './core/parts.js';
import { inZones, findOverlaps } from './core/rules.js';
import { buildHash, resolveLink, normAngle, shareUrl } from './core/share.js';
import { PORTAL_PAGES } from './config.js';
import { Renderer, drawPartIcon, canRotate, handleAxis } from './render.js';
import { sfx, music, unlockAudio, setVolumes, getVolumes, suspendAudio, resumeAudio } from './audio.js';
import { createModals } from './ui/modals.js';
import { webPlatform, detectPlatform } from './platform.js';
import { tr, plural, setLang, getLang, pickLang, levelText, chapterText, partText } from './i18n.js';

const pn = (t) => partText(PARTS, t, 'name');
const pa = (t) => partText(PARTS, t, 'about');
const lt = (l, k) => levelText(l, k);
const ct = (c, k) => chapterText(c, k);

const $ = (id) => document.getElementById(id);
const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const snap = (v, s) => Math.round(v / s) * s;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const canvas = $('game');
const renderer = new Renderer(canvas);
const titleCanvas = $('title-bg');
const titleRenderer = new Renderer(titleCanvas, { theme: 'workshop' });
const modals = createModals($('modals'));

// Логика попытки (стройка/пуск, таймер победы, отмена) живёт в core/session.js
const state = createSession(LEVELS);
state.selected = -1;
state.drag = null; // { mode: 'move'|'rotate', index, pointerId, ... }
state.pending = null; // перетаскивание из панели
state.paused = false;
state.fails = 0; // неудачные пуски на текущем уровне
state.ghostCount = 0; // сколько деталей эталона показано контуром (подсказка)

// Площадка (Яндекс Игры или обычный веб). До ответа SDK игра работает как веб.
let platform = webPlatform();
const progress = createProgress(storage(), { onSave: (data) => platform.saveCloud(data) });
const isUnlocked = (idx) => levelUnlocked(LEVELS, progress, idx);
const level = () => state.level;
const chapterOf = (lvl) => CHAPTERS.find((c) => c.id === lvl.chapter) || CHAPTERS[0];
const levelNum = (idx) => idx + 1;
let screen = 'title';

// ---------- Настройки ----------
const systemReduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const reducedMotion = () => progress.settings.reducedMotion ?? !!(systemReduced && systemReduced.matches);

let platformMuted = false; // площадка выключила звук своей кнопкой (CrazyGames)
function applySettings() {
  const s = progress.settings;
  setVolumes({ sfx: platformMuted ? 0 : s.sfx, music: platformMuted ? 0 : s.music });
  const rm = reducedMotion();
  renderer.setReducedMotion(rm);
  titleRenderer.setReducedMotion(rm);
  document.documentElement.classList.toggle('reduce-motion', rm);
  document.documentElement.classList.toggle('allow-motion', !rm);
}
if (systemReduced && systemReduced.addEventListener) systemReduced.addEventListener('change', applySettings);
applySettings();

// ---------- Язык ----------
// Настройка игрока → язык площадки (Яндекс Игры) → язык браузера
let platformLang = null;
const browserLangs = () => (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [];
function currentLangChoice() { return pickLang(progress.settings.lang, platformLang, browserLangs()); }

// Статичные тексты из index.html: русский — в разметке, английский — в data-en*
function applyStaticTexts() {
  const en = getLang() === 'en';
  document.documentElement.lang = getLang();
  document.title = tr('Цепная реакция', 'Chain Reaction');
  for (const el of document.querySelectorAll('[data-en]')) {
    if (el.dataset.ru === undefined) el.dataset.ru = el.textContent;
    el.textContent = en ? el.dataset.en : el.dataset.ru;
  }
  for (const [attr, data] of [['aria-label', 'enAria'], ['title', 'enTitle']]) {
    for (const el of document.querySelectorAll(`[data-${attr === 'aria-label' ? 'en-aria' : 'en-title'}]`)) {
      const key = data === 'enAria' ? 'ruAria' : 'ruTitle';
      if (el.dataset[key] === undefined) el.dataset[key] = el.getAttribute(attr) || '';
      el.setAttribute(attr, en ? el.dataset[data] : el.dataset[key]);
    }
  }
}

// Сменить язык на лету: перерисовать всё, где есть текст
function applyLang(next = currentLangChoice()) {
  const changed = next !== getLang();
  setLang(next);
  applyStaticTexts();
  if (!changed || typeof state === 'undefined' || !state.level) return;
  refreshLevelTexts();
  buildInventory();
  updateUI();
  if (screen === 'title') updateTitle();
  if (screen === 'levels') renderLevels();
}
setLang(currentLangChoice());

function vibrate(pattern) {
  if (!progress.settings.vibration) return;
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* не везде разрешено */ }
}

// ---------- Экраны ----------
const SCREENS = { title: $('scr-title'), levels: $('scr-levels'), game: $('scr-game') };

function showScreen(name) {
  modals.closeAll();
  hideSheet();
  for (const [k, el] of Object.entries(SCREENS)) el.hidden = k !== name;
  screen = name;
  const theme = name === 'game' ? chapterOf(level()).theme : 'workshop';
  document.body.dataset.theme = theme;
  music.play(name === 'game' ? theme : 'menu');
  music.setQuiet(name === 'game' && state.mode === 'build');
  if (name !== 'game') clearHash();
  if (name === 'title') { updateTitle(); resizeTitle(); }
  if (name === 'levels') renderLevels();
  if (name === 'game') { resize(); afterBuild(); if (!state.fromLink) showNewPart(state.levelIdx); }
  last = performance.now();
}

function updateTitle() {
  const anyDone = LEVELS.some((l) => progress.isDone(l.id));
  const idx = continueIdx();
  $('play-label').textContent = anyDone ? `${tr('Продолжить', 'Continue')} · ${levelNum(idx)}` : tr('Играть', 'Play');
  const total = progress.totalStars();
  $('title-stars').innerHTML = total ? `<span class="pill">${icon('star')} ${total} ${tr('из', 'of')} ${LEVELS.length * 3}</span>` : '';
}

function continueIdx() {
  const firstOpen = LEVELS.findIndex((l, i) => !progress.isDone(l.id) && isUnlocked(i));
  return firstOpen < 0 ? LEVELS.length - 1 : firstOpen;
}

function starsHtml(n, cls = '') {
  return `<span class="stars ${cls}">${[0, 1, 2].map((i) => icon('star', i < n ? 'on' : 'off')).join('')}</span>`;
}

function renderLevels() {
  $('levels-stars').innerHTML = `${icon('star')} ${progress.totalStars()} / ${LEVELS.length * 3}`;
  const cur = state.levelIdx;
  $('chapters').innerHTML = CHAPTERS.map((ch) => {
    const items = LEVELS.map((l, i) => ({ l, i })).filter(({ l }) => l.chapter === ch.id);
    const stars = items.reduce((s, { l }) => s + progress.stars(l.id), 0);
    const done = items.filter(({ l }) => progress.isDone(l.id)).length;
    const pct = Math.round((stars / (items.length * 3)) * 100);
    const cards = items.map(({ l, i }) => {
      const st = progress.stars(l.id);
      if (!isUnlocked(i)) {
        return `<button class="btn lvl locked" disabled aria-label="${tr(`Уровень ${levelNum(i)} закрыт: пройди предыдущий`, `Level ${levelNum(i)} is locked: finish the previous one`)}">${icon('lock')}<span class="lvl-num" aria-hidden="true">${levelNum(i)}</span></button>`;
      }
      const label = tr(`Уровень ${levelNum(i)}, ${esc(lt(l, 'name'))}${st ? `, звёзд: ${st} из 3` : ', не пройден'}`, `Level ${levelNum(i)}, ${esc(lt(l, 'name'))}${st ? `, ${st} of 3 stars` : ', not completed'}`);
      return `<button class="btn lvl ${st ? 'done' : ''} ${i === cur && !st ? 'current' : ''}" data-i="${i}" aria-label="${label}" title="${esc(lt(l, 'name'))}">
        <span class="lvl-num">${levelNum(i)}</span>${starsHtml(st)}</button>`;
    }).join('');
    return `<section class="chapter" data-theme="${ch.theme}" aria-label="${tr('Глава', 'Chapter')} ${ch.id}: ${ct(ch, 'name')}">
      <div class="chapter-head">
        <div class="chapter-badge" aria-hidden="true">${ch.id}</div>
        <div><div class="chapter-name">${ct(ch, 'name')}</div><div class="chapter-about">${ct(ch, 'about')}</div></div>
        <div class="chapter-meta"><div>${icon('star')} ${stars}/${items.length * 3}</div><div class="chapter-about">${done} ${tr('из', 'of')} ${items.length}</div></div>
      </div>
      <div class="progress" role="progressbar" aria-label="${tr('Звёзды главы', 'Chapter stars')}" aria-valuemin="0" aria-valuemax="${items.length * 3}" aria-valuenow="${stars}"><i style="width:${pct}%"></i></div>
      <div class="level-grid">${cards}</div>
    </section>`;
  }).join('');
  const focus = $('chapters').querySelector('.lvl.current') || $('chapters').querySelector('.lvl:not(.locked)');
  if (focus && document.activeElement && document.activeElement.tagName !== 'BODY') focus.focus({ preventScroll: true });
}

$('chapters').addEventListener('click', (e) => {
  const b = e.target.closest('.lvl[data-i]');
  if (!b) return;
  sfx.tap();
  openLevel(Number(b.dataset.i));
});

// ---------- Уровни ----------
function openLevel(idx, parts = [], fromLink = false) {
  loadLevel(idx, parts, fromLink);
  showScreen('game');
}

function loadLevel(idx, parts = [], fromLink = false) {
  idx = clamp(idx | 0, 0, LEVELS.length - 1);
  cancelInput();
  state.paused = false;
  state.fails = 0;
  state.ghostCount = 0;
  state.loadLevel(idx, parts);
  clearTimeout(toastTimer);
  $('toast').hidden = true; // подсказка прошлого уровня не переезжает на новый
  renderer.clearEffects();
  renderer.setTheme(chapterOf(level()).theme);
  if (screen === 'game') document.body.dataset.theme = chapterOf(level()).theme;
  hideSheet();
  buildInventory();
  afterBuild();
  refreshLevelTexts();
  const ch = chapterOf(level());
  $('task').classList.remove('dim');
  state.fromLink = fromLink && parts.length > 0;
  if (state.fromLink) toast(tr('Конструкция из ссылки загружена — жми «Пуск»', 'The machine from the link is loaded — press Start'), 4000);
  if (screen === 'game') music.play(ch.theme);
}

function refreshLevelTexts() {
  const ch = chapterOf(level());
  $('level-meta').textContent = `${tr('Глава', 'Chapter')} ${ch.id} · ${ct(ch, 'name')} · ${levelNum(state.levelIdx)} ${tr('из', 'of')} ${LEVELS.length}`;
  $('level-name').textContent = lt(level(), 'name');
  $('task').textContent = lt(level(), 'task');
  $('level-task').textContent = lt(level(), 'task');
}

// Уровень, где деталь встречается впервые, коротко её представляет (кроме обучения на уровне 1)
const firstUse = {};
LEVELS.forEach((l, i) => { for (const t of Object.keys(l.inventory)) if (!(t in firstUse)) firstUse[t] = i; });
function showNewPart(idx) {
  const type = Object.keys(firstUse).find((t) => firstUse[t] === idx && idx > 0);
  if (!type || progress.isDone(LEVELS[idx].id)) return;
  showSheet(`<div class="newpart"><canvas width="56" height="56" aria-hidden="true"></canvas>
    <div><h3 id="sheet-title">${tr('Новая деталь', 'New part')}: ${esc(pn(type))}</h3><p>${esc(pa(type))}</p></div></div>
    <div class="row"><button class="btn btn-go" data-act="ok">${icon('check')}${tr('Понятно', 'Got it')}</button></div>`, () => hideSheet());
  drawPartIcon($('sheet').querySelector('canvas'), type, 56);
}

function rebuild() {
  state.rebuild();
  afterBuild();
}

let lastHash = '';
// Ссылка в адресной строке есть только на экране игры: на титуле перезагрузка ведёт на титул
function clearHash() {
  lastHash = '';
  if (!location.hash) return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandbox */ }
}
function afterBuild() {
  if (state.mode === 'build') document.body.classList.remove('running');
  updateUI();
  if (screen !== 'game') return;
  lastHash = buildHash(level().id, state.parts);
  try { history.replaceState(null, '', lastHash); } catch { /* sandbox-iframe площадки может запрещать */ }
}

function toBuild() {
  hideSheet();
  state.toBuild();
  music.setQuiet(true);
  afterBuild();
}

function startRun() {
  if (state.mode !== 'build' || state.paused) return;
  cancelInput();
  if (state.invalid.size) {
    toast(tr('Детали со значком ✕ пересекаются с чем-то или стоят вне светлой зоны', 'Parts marked ✕ overlap something or are outside the light area'));
    sfx.denied();
    vibrate([20, 40, 20]);
    return;
  }
  state.selected = -1;
  hideSheet();
  state.startRun();
  document.body.classList.add('running');
  $('task').classList.add('dim');
  music.setQuiet(false);
  sfx.start();
  vibrate(12);
  updateUI();
}

// ---------- Обучение ----------
function tutorialActive() { return state.levelIdx === 0 && !progress.tutorialDone; }

function updateTutorial() {
  const coach = $('coach');
  document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
  const st = tutorialActive() && screen === 'game' ? tutorialStep(level(), state.parts, state.mode) : null;
  const ghosts = level().solution.slice(0, state.ghostCount);
  if (st && !ghosts.length) ghosts.push(tutorialGhost(level()));
  renderer.ghosts = ghosts;
  if (!st) { coach.hidden = true; return; }
  coach.textContent = st.text;
  coach.hidden = false;
  $('task').classList.add('dim');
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
    updateTools();
  }
}

// ---------- Панель ----------
function countUsed(type) { return state.parts.filter((p) => p.type === type).length; }
const leftOf = (type) => (level().inventory[type] || 0) - countUsed(type);

function buildInventory() {
  const inv = $('inventory');
  inv.innerHTML = '';
  for (const type of PART_ORDER) {
    const total = level().inventory[type];
    if (!total) continue;
    const b = document.createElement('button');
    b.className = 'btn inv';
    b.dataset.type = type;
    b.title = `${pn(type)}: ${tr('перетащи на поле или нажми', 'drag onto the field or tap')}`;
    const c = document.createElement('canvas');
    drawPartIcon(c, type, 44);
    b.appendChild(c);
    const name = document.createElement('span');
    name.className = 'inv-name';
    name.textContent = pn(type);
    b.appendChild(name);
    const cnt = document.createElement('span');
    cnt.className = 'count';
    cnt.setAttribute('aria-hidden', 'true');
    b.appendChild(cnt);
    b.addEventListener('pointerdown', (e) => onInventoryDown(e, type));
    b.addEventListener('click', (e) => { if (e.detail === 0) placeByTap(type); }); // клавиатура: Enter/Space
    inv.appendChild(b);
  }
}

function updateTools() {
  const build = state.mode === 'build' && !state.paused;
  const p = state.parts[state.selected];
  const has = build && !!p;
  $('btn-rot-l').disabled = !(has && canRotate(p.type));
  $('btn-rot-r').disabled = !(has && canRotate(p.type));
  $('btn-del').disabled = !has;
  $('btn-undo').disabled = !(build && state.canUndo());
}

function updateUI() {
  for (const b of document.querySelectorAll('.inv')) {
    const t = b.dataset.type;
    const left = leftOf(t);
    b.querySelector('.count').textContent = left;
    b.classList.toggle('empty', left <= 0);
    b.setAttribute('aria-label', `${pn(t)}, ${tr('осталось', 'left:')} ${left}`);
  }
  updateTools();
  const run = $('btn-run');
  const running = state.mode === 'run';
  run.innerHTML = running ? `${icon('reset')}<span>${tr('Сброс', 'Reset')}</span>` : `${icon('play')}<span>${tr('Пуск', 'Start')}</span>`;
  run.classList.toggle('reset', running);
  run.setAttribute('aria-label', running ? tr('Сброс: вернуться к стройке', 'Reset: back to building') : tr('Пуск: запустить машину', 'Start: run the machine'));
  if (!running) run.classList.remove('pulse');
  updateTutorial();
}

let toastTimer = 0;
function toast(text, ms = 3000) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- Нижний лист: неудача и подсказка ----------
function showSheet(html, onAction) {
  const sh = $('sheet');
  sh.innerHTML = html;
  sh.hidden = false;
  sh.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    sfx.tap();
    onAction(b.dataset.act);
  };
  const first = sh.querySelector('.btn-go') || sh.querySelector('button');
  if (first && matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
}
function hideSheet() { const sh = $('sheet'); sh.hidden = true; sh.innerHTML = ''; }

function showFail() {
  state.fails++;
  const soft = state.fails >= 1; // подсказку и «Показать место» даём уже после первой неудачи
  const canGhost = state.ghostCount < level().solution.length;
  // Насколько близко «герой» подошёл к цели: близкий промах мотивирует попробовать ещё раз
  const miss = state.sim ? state.sim.closest : Infinity;
  const near = miss < 90;
  const title = near ? tr('Почти! Совсем чуть-чуть', 'So close! Just a little more') : tr('Цепочка остановилась', 'The chain stopped');
  const close = near ? `<p class="near">${tr(`До цели не хватило ${missLabel(miss)}.`, `Missed the goal by ${missLabel(miss)}.`)}</p>` : '';
  showSheet(`<h3 id="sheet-title">${title}</h3>${close}
    <p>${soft ? esc(lt(level(), 'hint')) : tr('Поправь детали и запусти ещё раз.', 'Adjust the parts and try again.')}</p>
    <div class="row">
      <button class="btn btn-go" data-act="fix">${icon('reset')}${tr('Поправить', 'Adjust')}</button>
      ${soft && canGhost ? `<button class="btn" data-act="ghost">${icon('hint')}${tr('Показать место', 'Show the spot')}</button>` : ''}
    </div>`, (act) => {
    if (act === 'fix') toBuild();
    if (act === 'ghost') { toBuild(); revealGhost(); }
  });
}

// Промах в понятных словах: мир 800 единиц, считаем 10 единиц за «сантиметр»
function missLabel(d) {
  const cm = Math.max(1, Math.round(d / 10));
  return cm <= 2 ? tr('пары сантиметров', 'a hair') : `${cm} ${plural(cm, 'сантиметра', 'сантиметров', 'сантиметров', 'centimetre', 'centimetres')}`;
}

// Анонс следующего уровня на экране победы: новая деталь или просто название
function nextTeaser(nextIdx) {
  const next = LEVELS[nextIdx];
  if (!next) return '';
  const seen = new Set();
  for (let i = 0; i < nextIdx; i++) for (const t of Object.keys(LEVELS[i].inventory)) seen.add(t);
  const fresh = Object.keys(next.inventory).find((t) => !seen.has(t));
  if (fresh) {
    return `<div class="teaser"><span class="teaser-tag">${tr('Дальше', 'Next')}</span>${tr('Новая деталь', 'New part')} — <b>${esc(pn(fresh))}</b></div>`;
  }
  return `<div class="teaser"><span class="teaser-tag">${tr('Дальше', 'Next')}</span>«${esc(lt(next, 'name'))}»</div>`;
}

function showHint() {
  const canGhost = state.ghostCount < level().solution.length;
  showSheet(`<h3 id="sheet-title">${tr('Подсказка', 'Hint')}</h3>
    <p>${esc(lt(level(), 'hint'))}</p>
    <div class="row">
      <button class="btn btn-go" data-act="ok">${icon('check')}${tr('Понятно', 'Got it')}</button>
      ${canGhost ? `<button class="btn" data-act="ghost">${icon('hint')}${state.ghostCount ? tr('Ещё одно место', 'One more spot') : tr('Показать место', 'Show the spot')}</button>` : ''}
    </div>`, (act) => {
    hideSheet();
    if (act === 'ghost') { if (state.mode === 'run') toBuild(); revealGhost(); }
  });
}

// Контур одной детали эталонного решения: мягкая подсказка, которую игрок просит сам
function revealGhost() {
  state.ghostCount = Math.min(level().solution.length, state.ghostCount + 1);
  updateTutorial();
  const g = level().solution[state.ghostCount - 1];
  toast(tr(`Пунктир — место для детали «${pn(g.type)}»`, `The dotted outline shows where the ${pn(g.type).toLowerCase()} goes`), 3000);
}

// ---------- Окна ----------
function openPause() {
  if (screen !== 'game' || modals.count) return;
  cancelInput();
  state.paused = true;
  updateTools();
  modals.open(`<h2>${tr('Пауза', 'Paused')}</h2>
    <p class="muted">${esc(lt(level(), 'name'))} · ${tr('уровень', 'level')} ${levelNum(state.levelIdx)}</p>
    <div class="stack">
      <button class="btn btn-go btn-block" data-act="resume" data-autofocus>${icon('play')}${tr('Продолжить', 'Resume')}</button>
      <button class="btn btn-block" data-act="clear">${icon('reset')}${tr('Начать уровень заново', 'Restart level')}</button>
      <div class="row">
        <button class="btn" data-act="levels">${icon('levels')}${tr('Уровни', 'Levels')}</button>
        <button class="btn" data-act="settings">${icon('gear')}${tr('Настройки', 'Settings')}</button>
      </div>
      <button class="btn btn-ghost btn-block" data-act="home">${icon('home')}${tr('Главное меню', 'Main menu')}</button>
    </div>`, {
    cls: 'pause', label: tr('Пауза', 'Paused'),
    onClose: () => { state.paused = false; last = performance.now(); updateTools(); },
    onAction(act) {
      sfx.tap();
      if (act === 'resume') modals.close();
      if (act === 'clear') { modals.close(); clearLevel(); }
      if (act === 'levels') showScreen('levels');
      if (act === 'settings') openSettings();
      if (act === 'home') showScreen('title');
    },
  });
}

function clearLevel() {
  if (state.mode === 'run') state.toBuild();
  if (state.parts.length) { state.pushUndo(); state.parts = []; }
  state.selected = -1;
  renderer.pops.clear();
  rebuild();
}

function settingsHtml() {
  const s = progress.settings;
  const range = (key, ic, label) => `<div class="setting">${icon(ic)}<label for="set-${key}">${label}</label>
    <input type="range" id="set-${key}" data-key="${key}" min="0" max="100" step="5" value="${Math.round(s[key] * 100)}" aria-valuetext="${Math.round(s[key] * 100)}%">
    <output for="set-${key}">${Math.round(s[key] * 100)}</output></div>`;
  const sw = (key, ic, label, on) => `<div class="setting">${icon(ic)}<span class="label" id="lbl-${key}">${label}</span>
    <button class="btn switch" role="switch" data-act="toggle" data-key="${key}" aria-checked="${on}" aria-labelledby="lbl-${key}"></button></div>`;
  return `<h2>${tr('Настройки', 'Settings')}</h2>
    <button class="btn btn-icon btn-ghost card-close" data-act="close" aria-label="${tr('Закрыть', 'Close')}">${icon('close')}</button>
    ${range('sfx', 'sound', tr('Звуки', 'Sounds'))}
    ${range('music', 'music', tr('Музыка', 'Music'))}
    ${sw('vibration', 'vibe', tr('Вибрация', 'Vibration'), s.vibration)}
    ${sw('reducedMotion', 'motion', tr('Меньше движения', 'Reduce motion'), reducedMotion())}
    <div class="setting">${icon('globe')}<span class="label" id="lbl-lang">${tr('Язык', 'Language')}</span>
      <div class="seg" role="group" aria-labelledby="lbl-lang">
        <button class="btn seg-btn" data-act="lang" data-lang="ru" aria-pressed="${getLang() === 'ru'}" lang="ru">RU</button>
        <button class="btn seg-btn" data-act="lang" data-lang="en" aria-pressed="${getLang() === 'en'}" lang="en">EN</button>
      </div></div>
    <div class="stack">
      <button class="btn btn-go btn-block" data-act="close">${icon('check')}${tr('Готово', 'Done')}</button>
      <button class="btn btn-ghost btn-block" data-act="reset">${tr('Сбросить прогресс…', 'Reset progress…')}</button>
    </div>
    ${progress.readOnly ? `<p class="muted">${tr('Прогресс сохранён более новой версией игры и здесь не меняется.', 'Progress was saved by a newer version of the game and can’t be changed here.')}</p>` : ''}`;
}

function openSettings() {
  const m = modals.open(settingsHtml(), {
    cls: 'settings', label: tr('Настройки', 'Settings'),
    onAction(act, btn) {
      if (act === 'toggle') {
        const key = btn.dataset.key;
        const next = btn.getAttribute('aria-checked') !== 'true';
        progress.setSetting(key, next);
        btn.setAttribute('aria-checked', String(next));
        applySettings();
        sfx.tap();
        if (key === 'vibration' && next) vibrate(15);
      }
      if (act === 'reset') confirmReset();
      if (act === 'lang') {
        sfx.tap();
        progress.setSetting('lang', btn.dataset.lang);
        applyLang();
        modals.close();
        openSettings(); // окно настроек — заново, уже на новом языке
      }
    },
  });
  m.card.addEventListener('input', (e) => {
    const r = e.target;
    if (r.type !== 'range') return;
    const v = Number(r.value) / 100;
    progress.setSetting(r.dataset.key, v);
    r.setAttribute('aria-valuetext', `${r.value}%`);
    r.nextElementSibling.textContent = r.value;
    unlockAudio();
    applySettings();
  });
  m.card.addEventListener('change', (e) => { if (e.target.dataset.key === 'sfx') sfx.place(); });
}

function confirmReset() {
  modals.open(`<h2>${tr('Сбросить прогресс?', 'Reset progress?')}</h2>
    <p>${tr('Все звёзды и открытые уровни пропадут. Настройки звука останутся.', 'All stars and unlocked levels will be lost. Sound settings will stay.')}</p>
    <div class="row">
      <button class="btn" data-act="close" data-autofocus>${tr('Отмена', 'Cancel')}</button>
      <button class="btn btn-danger" data-act="yes">${tr('Сбросить', 'Reset')}</button>
    </div>`, {
    cls: 'confirm', label: tr('Подтверждение сброса', 'Confirm reset'),
    onAction(act) {
      if (act !== 'yes') return;
      progress.reset();
      modals.closeAll();
      loadLevel(0);
      showScreen('title');
      toast(tr('Прогресс сброшен', 'Progress reset'));
    },
  });
}

let starTimers = [];
function showWin() {
  if (modals.count) modals.closeAll();
  hideSheet();
  const { stars, secs, record } = state.result;
  const idx = state.levelIdx;
  const lastLevel = idx === LEVELS.length - 1;
  const nextIdx = idx + 1;
  const chapterDone = !lastLevel && LEVELS[nextIdx].chapter !== level().chapter;
  const { par } = parFor(level());
  const used = state.parts.length;
  const title = lastLevel ? tr('Ты собрал все машины!', 'You built every machine!') : chapterDone ? tr('Глава пройдена!', 'Chapter complete!') : tr('Сработало!', 'It worked!');
  const tip = stars < 3 ? tr(`Для трёх звёзд хватит ${par} ${plural(par, 'детали', 'деталей', 'деталей')}.`, `${par} ${plural(par, '', '', '', 'part is', 'parts are')} enough for three stars.`) : tr('Идеально — меньше деталей не бывает.', 'Perfect — you can’t use fewer parts.');
  modals.open(`${record ? `<div class="badge">${tr('Новый рекорд', 'New record')}</div>` : ''}<h2>${title}</h2>
    <div class="big-stars" aria-label="${tr(`Звёзд: ${stars} из 3`, `${stars} of 3 stars`)}">${[0, 1, 2].map((i) => `<span class="${i === 1 ? 'mid' : ''}">${icon('star', i < stars ? 'on' : '')}</span>`).join('')}</div>
    <div class="facts">
      <div class="fact"><b>${secs.toFixed(1)} ${tr('с', 's')}</b>${tr('время', 'time')}</div>
      <div class="fact"><b>${used}</b>${plural(used, 'деталь', 'детали', 'деталей', 'part', 'parts')}</div>
    </div>
    <p class="muted">${tip}${chapterDone ? `<br>${tr('Открыта глава', 'Chapter unlocked:')} «${esc(ct(chapterOf(LEVELS[nextIdx]), 'name'))}».` : ''}</p>
    ${lastLevel ? '' : nextTeaser(nextIdx)}
    <div class="stack">
      ${lastLevel ? `<button class="btn btn-go btn-block btn-xl" data-act="levels">${icon('levels')}${tr('К уровням', 'To levels')}</button>`
        : `<button class="btn btn-go btn-block btn-xl" data-act="next">${tr('Дальше', 'Next')}${icon('next')}</button>`}
      <div class="row">
        <button class="btn" data-act="again">${icon('reset')}${tr('Ещё раз', 'Again')}</button>
        ${platform.canShare ? `<button class="btn" data-act="share">${icon('share')}${tr('Поделиться', 'Share')}</button>` : ''}
      </div>
    </div>`, {
    cls: 'win', label: tr('Уровень пройден', 'Level complete'), dismissible: false,
    onAction(act) {
      sfx.tap();
      if (act === 'next') { modals.closeAll(); maybeInterstitial().then(() => { loadLevel(nextIdx); showScreen('game'); }); }
      if (act === 'levels') showScreen('levels');
      if (act === 'again') { modals.closeAll(); toBuild(); }
      if (act === 'share') share();
    },
  });
  starTimers.forEach(clearTimeout);
  starTimers = [];
  const delay = reducedMotion() ? 0 : 1;
  for (let i = 0; i < stars; i++) starTimers.push(setTimeout(() => { sfx.star(i); vibrate(8); }, (150 + i * 250) * delay));
  const starEls = document.querySelectorAll('.win .big-stars .on');
  starEls.forEach((el, i) => { el.style.animationDelay = `${(0.15 + i * 0.25) * delay}s`; });
}

// ---------- Поделиться ----------
const isPhone = () => matchMedia('(pointer: coarse)').matches;

async function share() {
  const url = shareUrl(location, buildHash(level().id, state.parts), PORTAL_PAGES);
  const text = tr(`«Цепная реакция», уровень ${levelNum(state.levelIdx)} «${lt(level(), 'name')}». Повтори, если сможешь!`, `Chain Reaction, level ${levelNum(state.levelIdx)} “${lt(level(), 'name')}”. Can you repeat it?`);
  const data = { title: tr('Цепная реакция', 'Chain Reaction'), text, url };
  if (isPhone() && navigator.share && (!navigator.canShare || navigator.canShare(data))) {
    try { await navigator.share(data); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'aborted'; }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(tr('Ссылка скопирована — отправь её другу', 'Link copied — send it to a friend'));
    return 'copied';
  } catch {
    modals.open(`<h2>${tr('Поделиться', 'Share')}</h2><p>${tr('Скопируй ссылку на своё решение:', 'Copy the link to your solution:')}</p>
      <input class="share-input" readonly value="${esc(url)}" aria-label="${tr('Ссылка на решение', 'Link to the solution')}">
      <div class="stack"><button class="btn btn-go btn-block" data-act="close">${tr('Готово', 'Done')}</button></div>`, { cls: 'share', label: tr('Поделиться', 'Share') });
    const input = document.querySelector('.share-input');
    input.addEventListener('focus', () => input.select());
    input.focus();
    return 'manual';
  }
}

// ---------- Кнопки ----------
function onTap(id, fn) {
  $(id).addEventListener('click', (e) => { unlockAudio(); fn(e); });
}
onTap('btn-play', () => { sfx.tap(); openLevel(continueIdx()); });
onTap('btn-levels', () => { sfx.tap(); showScreen('levels'); });
onTap('btn-title-settings', () => { sfx.tap(); openSettings(); });
document.querySelector('#scr-levels [data-act="home"]').addEventListener('click', () => { sfx.tap(); showScreen('title'); });
onTap('btn-pause', () => { sfx.tap(); openPause(); });
onTap('btn-hint', () => { sfx.tap(); if ($('sheet').hidden) showHint(); else hideSheet(); });
onTap('btn-run', () => {
  if (state.paused) return;
  if (state.mode === 'run') { sfx.tap(); toBuild(); } else startRun();
});
onTap('btn-rot-l', () => rotateSelected(-SNAP_ANGLE));
onTap('btn-rot-r', () => rotateSelected(SNAP_ANGLE));
onTap('btn-del', deleteSelected);
onTap('btn-undo', undo);

function rotateSelected(d) {
  const p = state.parts[state.selected];
  if (!p || state.mode !== 'build' || state.paused || !canRotate(p.type)) return;
  state.pushUndo();
  p.a = normAngle((p.a || 0) + d);
  sfx.rotate();
  renderer.pop(state.selected);
  rebuild();
}
function deleteSelected() {
  if (state.selected < 0 || state.mode !== 'build' || state.paused) return;
  state.pushUndo();
  state.parts.splice(state.selected, 1);
  state.selected = -1;
  renderer.pops.clear();
  sfx.remove();
  vibrate(8);
  rebuild();
}
function undo() {
  if (!state.canUndo() || state.paused) return;
  cancelInput();
  state.undo();
  state.selected = -1;
  renderer.pops.clear();
  sfx.undo();
  afterBuild();
}

// ---------- Ввод на поле ----------
function hitPart(w) {
  const pad = 18 / renderer.scale; // запас для пальца
  for (let i = state.parts.length - 1; i >= 0; i--) {
    const p = state.parts[i];
    const def = PARTS[p.type];
    if (!def) continue;
    const dx = w.x - p.x, dy = w.y - p.y;
    if (def.r) { if (Math.hypot(dx, dy) <= def.r + pad) return i; continue; }
    const a = -(p.a || 0) * Math.PI / 180;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= Math.max(def.w / 2 + pad, 24 / renderer.scale) && Math.abs(ly) <= Math.max(def.h / 2 + pad, 24 / renderer.scale)) return i;
  }
  return -1;
}

function hitHandle(w) {
  const p = state.parts[state.selected];
  const h = renderer.handlePos(p);
  if (!h) return false;
  return Math.hypot(w.x - h.x, w.y - h.y) <= h.r + 12 / renderer.scale;
}

function clampWorld(x, y) {
  return { x: clamp(x, 10, WORLD_W - 10), y: clamp(y, 10, WORLD_H - 10) };
}

function overPanel(e) {
  const r = $('panel').getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}

function moveDrag(e) {
  const d = state.drag;
  const p = state.parts[d.index];
  if (!p) return;
  const w = renderer.toWorld(e.clientX, e.clientY);
  if (d.mode === 'rotate') {
    const dx = w.x - p.x, dy = w.y - p.y;
    if (Math.hypot(dx, dy) < 8) return;
    const deg = handleAxis(p.type) === 'x' ? Math.atan2(dy, dx) * 180 / Math.PI : Math.atan2(dx, -dy) * 180 / Math.PI;
    const a = normAngle(snap(deg, SNAP_ANGLE));
    if (a === p.a) return;
    p.a = a;
    sfx.rotate();
    rebuild();
    return;
  }
  const c = clampWorld(snap(w.x + d.dx, SNAP_POS), snap(w.y + d.dy, SNAP_POS));
  d.overPanel = overPanel(e);
  if (c.x === p.x && c.y === p.y) return;
  p.x = c.x;
  p.y = c.y;
  if (inZones(level(), p.x, p.y)) d.lastValid = { x: p.x, y: p.y };
  rebuild();
}

function endDrag(cancelled = false) {
  const d = state.drag;
  state.drag = null;
  if (!d) return;
  if (cancelled) {
    // Жест прерван (пауза, сворачивание, пуск, системный cancel) — возвращаем всё как было до него
    if (d.before) state.parts = d.before.map((q) => ({ ...q }));
    if (state.selected >= state.parts.length) state.selected = -1;
    renderer.pops.clear();
    rebuild();
    return;
  }
  const p = state.parts[d.index];
  if (!p) { rebuild(); return; }
  if (d.mode === 'move' && d.overPanel) {
    // Бросили деталь обратно на панель — убираем её
    state.parts.splice(d.index, 1);
    state.selected = -1;
    renderer.pops.clear();
    sfx.remove();
  } else if (d.mode === 'move' && !inZones(level(), p.x, p.y)) {
    if (d.lastValid) { p.x = d.lastValid.x; p.y = d.lastValid.y; }
    else { state.parts.splice(d.index, 1); state.selected = -1; }
    toast(tr('Детали ставятся только в светлой зоне', 'Parts can only go in the light area'), 2000);
  }
  // В историю попадает только реальное изменение
  if (JSON.stringify(d.before) !== JSON.stringify(state.snapshot())) {
    state.pushUndo(d.before);
    if (d.mode === 'move') { sfx.place(); vibrate(10); }
    if (state.parts[d.index] && d.mode === 'move') renderer.pop(d.index);
  }
  rebuild();
}

// Отменить незаконченный жест (сворачивание вкладки, пауза, пуск, смена уровня)
function cancelInput() {
  if (state.pending) {
    state.pending = null;
    document.querySelectorAll('.inv.dragging').forEach((b) => b.classList.remove('dragging'));
  }
  if (state.drag) endDrag(true);
}

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  // Второй палец, пока первый что-то тащит, игнорируем: иначе два жеста дерутся за одну деталь
  if (state.mode !== 'build' || state.paused || state.pending || state.drag) return;
  if (!$('sheet').hidden) hideSheet();
  const w = renderer.toWorld(e.clientX, e.clientY);
  if (state.selected >= 0 && hitHandle(w)) {
    state.drag = { mode: 'rotate', index: state.selected, pointerId: e.pointerId, before: state.snapshot() };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* указатель уже ушёл */ }
    sfx.pick();
    return;
  }
  const i = hitPart(w);
  state.selected = i;
  if (i >= 0) {
    const p = state.parts[i];
    state.drag = { mode: 'move', index: i, pointerId: e.pointerId, dx: p.x - w.x, dy: p.y - w.y, lastValid: { x: p.x, y: p.y }, before: state.snapshot() };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* указатель уже ушёл */ }
    sfx.pick();
  }
  updateUI();
});
const sameDragPointer = (e) => state.drag && !state.pending && e.pointerId === state.drag.pointerId;
canvas.addEventListener('pointermove', (e) => { if (sameDragPointer(e)) moveDrag(e); });
canvas.addEventListener('pointerup', (e) => { if (sameDragPointer(e)) endDrag(); });
canvas.addEventListener('pointercancel', (e) => { if (sameDragPointer(e)) endDrag(true); });
canvas.addEventListener('lostpointercapture', (e) => { if (sameDragPointer(e)) endDrag(); });
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'build' || state.paused) return;
  e.preventDefault();
  const i = state.selected >= 0 ? state.selected : hitPart(renderer.toWorld(e.clientX, e.clientY));
  if (i < 0) return;
  state.selected = i;
  rotateSelected(e.deltaY > 0 ? SNAP_ANGLE : -SNAP_ANGLE);
}, { passive: false });

// Перетаскивание из панели (или тап — деталь появится в зоне)
function onInventoryDown(e, type) {
  unlockAudio();
  if (state.paused) return;
  if (state.pending || state.drag) return;
  if (state.mode !== 'build') { toast(tr('Сначала нажми «Сброс»', 'Press Reset first')); sfx.denied(); return; }
  if (leftOf(type) <= 0) { toast(tr(`${pn(type)}: больше не осталось`, `No more ${pn(type).toLowerCase()} parts left`)); sfx.denied(); return; }
  e.preventDefault();
  sfx.pick();
  hideSheet();
  e.currentTarget.classList.add('dragging');
  state.pending = { type, pointerId: e.pointerId, created: false, touch: e.pointerType !== 'mouse', before: state.snapshot(), x0: e.clientX, y0: e.clientY };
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
    state.drag = { mode: 'move', index: state.selected, pointerId: pd.pointerId, dx: 0, dy: -lift, lastValid: inZones(level(), c.x, c.y) ? c : null, before: pd.before };
    pd.created = true;
    rebuild();
  } else if (pd.created && state.drag) {
    moveDrag(e);
  }
});
function endPending(e) {
  const pd = state.pending;
  if (!pd || e.pointerId !== pd.pointerId) return;
  state.pending = null;
  document.querySelectorAll('.inv.dragging').forEach((b) => b.classList.remove('dragging'));
  if (pd.created) { endDrag(e.type === 'pointercancel'); return; }
  if (e.type === 'pointercancel') return;
  placeByTap(pd.type, pd.before);
}
window.addEventListener('pointerup', endPending);
window.addEventListener('pointercancel', endPending);

// Тап по кнопке детали: ставим её в свободное место зоны
function placeByTap(type, before = state.snapshot()) {
  if (state.mode !== 'build' || state.paused || leftOf(type) <= 0) return;
  const spot = findFreeSpot(type);
  state.pushUndo(before);
  state.parts.push({ type, x: spot.x, y: spot.y, a: 0 });
  state.selected = state.parts.length - 1;
  renderer.pop(state.selected);
  sfx.place();
  vibrate(10);
  rebuild();
  if (!tutorialActive()) toast(canRotate(type) ? tr('Тащи деталь на место, крути за круглую ручку', 'Drag the part into place, turn it with the round handle') : tr('Тащи шар на нужное место', 'Drag the ball where you need it'), 2500);
}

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
  if (modals.count || screen !== 'game') return;
  const tag = e.target && e.target.tagName;
  if (e.key === 'Escape') { e.preventDefault(); openPause(); return; }
  // Пробел и Enter на сфокусированной кнопке нажимают её саму, а не «Пуск»
  if ((e.key === ' ' || e.key === 'Enter') && tag !== 'BUTTON' && tag !== 'INPUT') {
    e.preventDefault();
    unlockAudio();
    if (state.mode === 'run') toBuild(); else startRun();
    return;
  }
  if (state.mode !== 'build') return;
  if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'я')) { e.preventDefault(); undo(); return; }
  // Без мыши: [ и ] выбирают деталь, Shift+стрелки двигают её (WCAG 2.1.1)
  if (e.key === '[' || e.key === ']' || e.key === 'х' || e.key === 'ъ') {
    const n = state.parts.length;
    if (n) { state.selected = ((state.selected < 0 ? -1 : state.selected) + (e.key === '[' || e.key === 'х' ? n - 1 : 1)) % n; sfx.pick(); updateUI(); }
    return;
  }
  if (e.shiftKey && e.key.startsWith('Arrow') && state.parts[state.selected]) {
    e.preventDefault();
    const p = state.parts[state.selected];
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const c = clampWorld(p.x + d[0] * SNAP_POS * 2, p.y + d[1] * SNAP_POS * 2);
    if (!inZones(level(), c.x, c.y)) { sfx.denied(); return; }
    state.pushUndo();
    p.x = c.x; p.y = c.y;
    rebuild();
    return;
  }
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
        renderer.addShake(Math.min(0.3, ev.speed * 0.02));
        renderer.burst(ev.x, ev.y, 5, { colors: ['#FFFFFF', '#E2D5C0'], speed: 2, up: 1, size: 5, shape: 'circle', gravity: 0.05, decay: 0.04 });
      }
    } else if (ev.type === 'bounce') {
      sfx.bounce();
      renderer.addShake(0.15);
      renderer.burst(ev.x, ev.y + 10, 8, { colors: ['#2FA35A', '#F4C542'], speed: 3, size: 5, shape: 'circle', decay: 0.04 });
      vibrate(6);
    } else if (ev.type === 'win') {
      state.sim._wonAt = renderer.time;
      sfx.win(state.sim.goal.type);
      renderer.addShake(0.6);
      renderer.burst(ev.x, ev.y, 90, { speed: 7, up: 5 });
      vibrate([15, 40, 25]);
    }
  }
}

// Демо-машина на титульном экране
const title = { sim: null, acc: 0, restartAt: 0 };
function titleRestart() {
  destroySim(title.sim);
  title.sim = createSim(DEMO, DEMO.solution);
  title.acc = 0;
  title.restartAt = 0;
  titleRenderer.clearEffects();
}
function titleTick(dt, now) {
  if (!title.sim) titleRestart();
  const s = title.sim;
  title.acc += dt * 1000;
  let n = 0;
  while (title.acc >= STEP_MS && n < 4) {
    s.step();
    for (const ev of s.events) {
      if (ev.type === 'win') { s._wonAt = titleRenderer.time; titleRenderer.burst(ev.x, ev.y, 50, { speed: 6, up: 4 }); }
    }
    title.acc -= STEP_MS;
    n++;
    if (!title.restartAt && ((s.won && s.steps > s.winStep + 150) || simFailed(s))) title.restartAt = now + 1200;
  }
  if (n === 4) title.acc = 0;
  if (title.restartAt && now >= title.restartAt) titleRestart();
  titleRenderer.draw({ sim: title.sim, mode: 'run', selected: -1, invalid: null, zones: [], decorOnly: true }, dt);
}

// ---------- Реклама и «идёт игра» для площадки ----------
const AD_MIN_INTERVAL_MS = 120000; // не чаще раза в 2 минуты (площадка может ограничивать и сама)
const AD_AFTER_WINS = 3; // первую рекламу — не раньше третьей победы за сессию
let adShowing = false;
let lastAdAt = performance.now();
let winsThisSession = 0;

// Полноэкранная реклама между уровнями: только по переходу «Дальше», не на обучении
async function maybeInterstitial() {
  if (platform.name === 'web' || adShowing) return;
  if (winsThisSession < AD_AFTER_WINS || performance.now() - lastAdAt < AD_MIN_INTERVAL_MS) return;
  adShowing = true;
  await platform.interstitial({
    onOpen: () => { suspendAudio(); },
    onClose: () => { resumeAudio(); },
  });
  adShowing = false;
  lastAdAt = performance.now();
  last = performance.now();
}

// Площадке сообщаем, когда идёт игровой процесс: экран уровня без пауз, окон и рекламы
function syncGameplay() {
  platform.setGameplay(screen === 'game' && !state.paused && !modals.count && !adShowing && !document.hidden);
}

let last = performance.now();
function frame(now) {
  syncGameplay();
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (screen === 'title') titleTick(dt, now);
  if (screen === 'game') {
    const out = state.paused ? [] : state.tick(dt, handleEvents);
    for (const ev of out) {
      if (ev === 'win') {
        state.result.record = progress.complete(level().id, state.result.stars);
        winsThisSession++;
        platform.celebrate();
        if (state.levelIdx === 0) progress.setTutorialDone();
      }
      if (ev === 'fail') {
        sfx.fail();
        vibrate(20);
        music.setQuiet(true);
        $('btn-run').classList.add('pulse');
        showFail();
      }
      if (ev === 'showWin') showWin();
    }
    renderer.draw({
      sim: state.sim,
      mode: state.mode,
      selected: state.paused ? -1 : state.selected,
      invalid: state.invalid,
      zones: level().zones,
      parts: state.parts,
    }, state.paused ? 0 : dt);
  }
  requestAnimationFrame(frame);
}

function resize() {
  const r = $('stage').getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  // Задание показываем табличкой над полем, если над полем есть место (портрет);
  // иначе — второй строкой в шапке, чтобы табличка ничего не закрывала на поле.
  const chipH = 48;
  const roomAbove = r.height - Math.min(r.width, r.height) >= chipH * 2 - 8;
  document.body.classList.toggle('task-in-header', !roomAbove);
  renderer.padTop = roomAbove ? chipH : 0;
  renderer.resize(r.width, r.height);
}
function resizeTitle() {
  const r = titleCanvas.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const top = document.querySelector('.title-top').getBoundingClientRect();
  const bottom = document.querySelector('.title-bottom').getBoundingClientRect();
  if (r.width > r.height * 1.25) {
    // Альбом: меню слева, машина справа
    titleRenderer.padTop = 24; titleRenderer.padBottom = 24;
    titleRenderer.padLeft = Math.max(top.right, bottom.right) - r.left + 16;
    titleRenderer.padRight = 24;
  } else {
    // Портрет: машина между логотипом и кнопками
    titleRenderer.padLeft = 0; titleRenderer.padRight = 0;
    titleRenderer.padTop = Math.max(0, top.bottom - r.top - 10);
    titleRenderer.padBottom = Math.max(0, r.bottom - bottom.top - 20);
  }
  titleRenderer.resize(r.width, r.height);
}
new ResizeObserver(resize).observe($('stage'));
new ResizeObserver(resizeTitle).observe(titleCanvas);
window.addEventListener('resize', () => { resize(); resizeTitle(); });

// Свёрнутая вкладка: глушим звук, отпускаем жест, ставим игру на паузу;
// после возвращения физика не «догоняет» пропущенное время рывком
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendAudio();
    cancelInput();
    if (screen === 'game' && !modals.count) openPause();
  } else {
    resumeAudio();
  }
  last = performance.now();
  state.acc = 0;
});

// Открыли ссылку на решение в уже запущенной игре (меняется только хэш)
window.addEventListener('hashchange', () => {
  if (location.hash === lastHash) return;
  const link = resolveLink(LEVELS, location.hash);
  if (!link || (!isUnlocked(link.idx) && !link.parts.length)) return;
  openLevel(link.idx, link.parts, link.parts.length > 0);
});

// Долгое нажатие и правый клик не открывают системное меню поверх игры (требование площадок)
document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input')) e.preventDefault(); });

// ---------- Старт ----------
function boot() {
  applyStaticTexts();
  const link = resolveLink(LEVELS, location.hash);
  if (link && (isUnlocked(link.idx) || link.parts.length)) {
    loadLevel(link.idx, link.parts, link.parts.length > 0);
    showScreen('game');
  } else {
    loadLevel(continueIdx());
    showScreen('title');
  }
  if (document.fonts && document.fonts.load) document.fonts.load("800 16px 'Nunito'").catch(() => {});
  requestAnimationFrame(frame);
  detectPlatform().then(initPlatform);
}

async function initPlatform(p) {
  platform = p;
  document.body.dataset.platform = p.name;
  // CrazyGames требует английский по умолчанию: русский — только если площадка сообщила русский язык игрока
  if (p.name === 'crazygames') { platformLang = p.lang || 'en'; applyLang(); }
  else if (p.lang) { platformLang = p.lang; applyLang(); }
  // Звук, выключенный площадкой, не трогает громкости в настройках игрока
  p.onMute((m) => { platformMuted = m; applySettings(); });
  // Пауза от площадки (системное окно, сворачивание) — как пауза игрока
  p.onPause((paused) => {
    if (paused) { suspendAudio(); cancelInput(); if (screen === 'game' && !modals.count) openPause(); }
    else resumeAudio();
  });
  // Прогресс с другого устройства: берём лучшие звёзды
  const cloud = await p.loadCloud();
  if (cloud && progress.mergeCloud(cloud)) {
    if (screen === 'title') updateTitle();
    if (screen === 'levels') renderLevels();
  }
  if (p.name !== 'web') p.saveCloud(progress.data); // в облаке — объединённый прогресс
  p.ready(); // игра загружена и готова: площадка убирает свой экран загрузки
  // CrazyGames хочет, чтобы игра начиналась сразу: без титульного экрана — прямо в уровень,
  // на котором игрок остановился (новичок — в первый, с обучением). Меню — по кнопке «Уровни» и паузе.
  if (p.name === 'crazygames' && screen === 'title' && !modals.count) openLevel(continueIdx());
}

// Для автоматических проверок в браузере
window.__game = {
  state, LEVELS, CHAPTERS, progress, renderer, modals,
  loadLevel, openLevel, startRun, toBuild, share, showScreen, openPause, openSettings, showWin, maybeInterstitial,
  get screen() { return screen; },
  get platform() { return platform; },
  volumes: () => getVolumes(),
};

boot();
