// Прогресс игрока: пройденные уровни, лучшие звёзды, настройки.
// Формат версионируется (поле version). Старые форматы мигрируются по цепочке v→v+1,
// более новый формат (из будущей версии игры) не перезаписывается.
// Запись: перед сохранением прошлая версия копируется в ключ .bak; при битом основном ключе
// загрузка берёт копию.

export const SAVE_KEY = 'cr_save';
export const SAVE_VERSION = 2;
const LEGACY_PROGRESS_KEY = 'cr_progress'; // v1: { done: [id, ...] }
const LEGACY_MUTED_KEY = 'cr_muted'; // v1: '1' | '0'

export function defaultSave() {
  return { version: SAVE_VERSION, levels: {}, settings: { muted: false }, tutorialDone: false };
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
};

function validate(d) {
  const out = defaultSave();
  if (d && typeof d === 'object') {
    if (d.levels && typeof d.levels === 'object') {
      for (const [id, v] of Object.entries(d.levels)) {
        const n = Number(id);
        const stars = Math.round(Number(v && v.stars));
        if (Number.isInteger(n) && n > 0 && stars >= 1) out.levels[n] = { stars: Math.min(3, stars) };
      }
    }
    if (d.settings && typeof d.settings === 'object') out.settings.muted = !!d.settings.muted;
    out.tutorialDone = !!d.tutorialDone;
  }
  return out;
}

// Разобрать сохранение. Возвращает { data, status }: status — 'ok' | 'migrated' | 'newer' | 'empty' | 'corrupt'
export function parseSave(raw) {
  if (raw == null) return { data: null, status: 'empty' };
  let d;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return { data: null, status: 'corrupt' }; }
  if (!d || typeof d !== 'object') return { data: null, status: 'corrupt' };
  let v = Number.isInteger(d.version) ? d.version : 1;
  if (v > SAVE_VERSION) return { data: null, status: 'newer' };
  const migrated = v < SAVE_VERSION;
  while (v < SAVE_VERSION) {
    d = MIGRATIONS[v](d);
    v += 1;
    d.version = v;
  }
  return { data: validate(d), status: migrated ? 'migrated' : 'ok' };
}

export function createProgress(store) {
  let readOnly = false; // сохранение из более новой версии игры — не трогаем его
  let data = null;
  let status = 'empty';

  for (const key of [SAVE_KEY, SAVE_KEY + '.bak']) {
    const r = parseSave(store.get(key));
    if (r.status === 'newer') { readOnly = true; status = 'newer'; break; }
    if (r.data) { data = r.data; status = key === SAVE_KEY ? r.status : 'restored'; break; }
    if (r.status === 'corrupt') status = 'corrupt';
  }
  if (!data && !readOnly) {
    // Прототип хранил прогресс в двух отдельных ключах
    const legacy = store.getJSON(LEGACY_PROGRESS_KEY, null);
    if (legacy || store.get(LEGACY_MUTED_KEY) !== null) {
      const r = parseSave({ ...(legacy || {}), muted: store.get(LEGACY_MUTED_KEY) === '1' });
      if (r.data) { data = r.data; status = 'migrated'; }
    }
  }
  if (!data) data = defaultSave();

  function save() {
    if (readOnly) return false;
    const prev = store.get(SAVE_KEY);
    if (prev !== null) store.set(SAVE_KEY + '.bak', prev);
    return store.set(SAVE_KEY, JSON.stringify(data));
  }
  if (status === 'migrated' || status === 'restored') save();

  return {
    get status() { return status; },
    get data() { return data; },
    stars(id) { return (data.levels[id] && data.levels[id].stars) || 0; },
    isDone(id) { return this.stars(id) > 0; },
    // Записать результат; возвращает true, если это новый рекорд
    complete(id, stars) {
      const best = this.stars(id);
      if (stars <= best) return false;
      data.levels[id] = { stars };
      save();
      return true;
    },
    totalStars() { return Object.values(data.levels).reduce((s, l) => s + l.stars, 0); },
    get muted() { return data.settings.muted; },
    setMuted(m) { data.settings.muted = !!m; save(); },
    get tutorialDone() { return data.tutorialDone; },
    setTutorialDone() { if (!data.tutorialDone) { data.tutorialDone = true; save(); } },
    reset() { data = defaultSave(); save(); },
  };
}

// Открыт ли уровень: первый всегда, остальные — после прохождения предыдущего
export function isUnlocked(levels, progress, idx) {
  if (idx <= 0) return true;
  return progress.isDone(levels[idx - 1].id) || progress.isDone(levels[idx].id);
}
