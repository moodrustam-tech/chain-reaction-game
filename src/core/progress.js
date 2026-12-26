// Прогресс игрока: пройденные уровни, лучшие звёзды, настройки.
// Формат версионируется (поле version). Старые форматы мигрируются по цепочке v→v+1,
// более новый формат (из будущей версии игры) не перезаписывается.
//
// Загрузка никогда не бросает исключение: основной ключ → резервная копия .bak → чистый прогресс.
// Любое неизвестное значение версии (0, -3, 1.5, "2", null), ошибка миграции или проверки
// считается повреждённым сохранением.
// Запись: перед сохранением прошлая версия копируется в .bak, но только если она сама читается —
// иначе битый основной ключ затёр бы хорошую резервную копию.

export const SAVE_KEY = 'cr_save';
export const BAK_KEY = SAVE_KEY + '.bak';
export const SAVE_VERSION = 3;
const LEGACY_PROGRESS_KEY = 'cr_progress'; // v1: { done: [id, ...] }
const LEGACY_MUTED_KEY = 'cr_muted'; // v1: '1' | '0'
const MAX_LEVEL_ID = 10000;

export const DEFAULT_SETTINGS = Object.freeze({
  sfx: 0.8, // громкость звуков 0..1
  music: 0.5, // громкость музыки 0..1
  vibration: true,
  reducedMotion: null, // null — как в системе (prefers-reduced-motion), иначе true/false
  lang: null, // null — автоматически (площадка, браузер), иначе 'ru' | 'en'
});

export function defaultSave() {
  return { version: SAVE_VERSION, levels: {}, settings: { ...DEFAULT_SETTINGS }, tutorialDone: false };
}

// Миграции: каждая — чистая функция из формата версии N в формат N+1. Не удалять.
const MIGRATIONS = {
  // v1 → v2: список пройденных уровней превращается в карту { id: { stars } }.
  // В v1 звёзд не было — старым прохождениям ставим 1 звезду, её можно улучшить.
  1: (d) => {
    const levels = {};
    for (const id of Array.isArray(d.done) ? d.done : []) {
      if (Number.isInteger(id) && id > 0) levels[id] = { stars: 1 };
    }
    return { version: 2, levels, settings: { muted: !!d.muted }, tutorialDone: levels[1] !== undefined };
  },
  // v2 → v3: один флаг «звук выключен» превращается в отдельные громкости звуков и музыки,
  // добавляются вибрация и уменьшенная анимация.
  2: (d) => {
    const muted = !!(d.settings && d.settings.muted);
    return {
      version: 3,
      levels: d.levels,
      tutorialDone: d.tutorialDone,
      settings: { ...DEFAULT_SETTINGS, ...(muted ? { sfx: 0, music: 0 } : {}) },
    };
  },
};

const vol = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : def);

function validate(d) {
  const out = defaultSave();
  if (d.levels && typeof d.levels === 'object') {
    for (const [id, v] of Object.entries(d.levels)) {
      const n = Number(id);
      const stars = Math.round(Number(v && v.stars));
      if (Number.isInteger(n) && n > 0 && n <= MAX_LEVEL_ID && stars >= 1) out.levels[n] = { stars: Math.min(3, stars) };
    }
  }
  const s = d.settings && typeof d.settings === 'object' ? d.settings : {};
  out.settings.sfx = vol(s.sfx, DEFAULT_SETTINGS.sfx);
  out.settings.music = vol(s.music, DEFAULT_SETTINGS.music);
  out.settings.vibration = typeof s.vibration === 'boolean' ? s.vibration : DEFAULT_SETTINGS.vibration;
  out.settings.reducedMotion = typeof s.reducedMotion === 'boolean' ? s.reducedMotion : null;
  out.settings.lang = s.lang === 'ru' || s.lang === 'en' ? s.lang : null;
  out.tutorialDone = !!d.tutorialDone;
  return out;
}

/**
 * Разобрать сохранение. Никогда не бросает.
 * Возвращает { data, status }: status — 'ok' | 'migrated' | 'newer' | 'empty' | 'corrupt'.
 */
export function parseSave(raw) {
  if (raw == null) return { data: null, status: 'empty' };
  try {
    let d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { data: null, status: 'corrupt' };
    // Без поля version — формат прототипа (v1). Поле есть, но это не целое ≥ 1 — сохранение битое.
    let v = 'version' in d ? d.version : 1;
    if (!Number.isInteger(v) || v < 1) return { data: null, status: 'corrupt' };
    if (v > SAVE_VERSION) return { data: null, status: 'newer' };
    const migrated = v < SAVE_VERSION;
    while (v < SAVE_VERSION) {
      const step = MIGRATIONS[v];
      if (typeof step !== 'function') return { data: null, status: 'corrupt' };
      d = step(d);
      v += 1;
    }
    return { data: validate(d), status: migrated ? 'migrated' : 'ok' };
  } catch {
    return { data: null, status: 'corrupt' };
  }
}

export function createProgress(store, { onSave } = {}) {
  let readOnly = false; // сохранение из более новой версии игры — не трогаем его
  let data = null;
  let status = 'empty';

  for (const key of [SAVE_KEY, BAK_KEY]) {
    const r = parseSave(store.get(key));
    if (r.status === 'newer') { readOnly = true; status = 'newer'; break; }
    if (r.data) {
      data = r.data;
      if (key === SAVE_KEY) status = r.status;
      else status = 'restored';
      break;
    }
    if (r.status === 'corrupt') status = 'corrupt';
  }
  if (!data && !readOnly && status === 'empty') {
    // Прототип хранил прогресс в двух отдельных ключах
    const legacy = store.getJSON(LEGACY_PROGRESS_KEY, null);
    if (legacy || store.get(LEGACY_MUTED_KEY) !== null) {
      const base = legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? legacy : {};
      const r = parseSave({ done: base.done, muted: store.get(LEGACY_MUTED_KEY) === '1' });
      if (r.data) { data = r.data; status = 'migrated'; }
    }
  }
  if (!data) data = defaultSave();

  function save() {
    if (readOnly) return false;
    const prev = store.get(SAVE_KEY);
    if (prev !== null && parseSave(prev).data) store.set(BAK_KEY, prev);
    if (onSave) { try { onSave(data); } catch { /* облако не должно ломать игру */ } }
    return store.set(SAVE_KEY, JSON.stringify(data));
  }
  // После миграции, восстановления из копии или при битом сохранении сразу записываем рабочее
  if (status === 'migrated' || status === 'restored' || status === 'corrupt') save();

  return {
    get status() { return status; },
    get readOnly() { return readOnly; },
    get data() { return data; },
    stars(id) { return (data.levels[id] && data.levels[id].stars) || 0; },
    isDone(id) { return this.stars(id) > 0; },
    // Записать результат; возвращает true, если это новый рекорд
    complete(id, stars) {
      const best = this.stars(id);
      if (!(stars > best)) return false;
      data.levels[id] = { stars: Math.min(3, Math.max(1, Math.round(stars))) };
      save();
      return true;
    },
    totalStars() { return Object.values(data.levels).reduce((s, l) => s + l.stars, 0); },
    get settings() { return data.settings; },
    setSetting(key, value) {
      if (!(key in DEFAULT_SETTINGS)) return;
      const next = validate({ ...data, settings: { ...data.settings, [key]: value } }).settings;
      data.settings = next;
      save();
    },
    get tutorialDone() { return data.tutorialDone; },
    setTutorialDone() { if (!data.tutorialDone) { data.tutorialDone = true; save(); } },
    // Слить прогресс из облака площадки (другое устройство): по каждому уровню берём лучшие звёзды.
    // Настройки остаются местными. Возвращает true, если что-то добавилось.
    mergeCloud(raw) {
      if (readOnly) return false;
      const r = parseSave(raw);
      if (!r.data) return false;
      let changed = false;
      for (const [id, l] of Object.entries(r.data.levels)) {
        if (l.stars > this.stars(id)) { data.levels[id] = { stars: l.stars }; changed = true; }
      }
      if (r.data.tutorialDone && !data.tutorialDone) { data.tutorialDone = true; changed = true; }
      if (changed) save();
      return changed;
    },
    // Сброс прогресса: уровни и обучение обнуляются, настройки звука остаются
    reset() {
      const settings = data.settings;
      data = defaultSave();
      data.settings = settings;
      readOnly = false;
      status = 'ok';
      store.remove(BAK_KEY);
      save();
    },
  };
}

// Открыт ли уровень: первый всегда, остальные — после прохождения предыдущего
export function isUnlocked(levels, progress, idx) {
  if (idx <= 0) return true;
  if (idx >= levels.length) return false;
  return progress.isDone(levels[idx - 1].id) || progress.isDone(levels[idx].id);
}
