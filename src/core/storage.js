// Безопасная обёртка над localStorage.
// В приватном режиме, в iframe площадки или при запрете cookies браузер может бросать исключение
// уже при обращении к window.localStorage, а setItem — при переполнении квоты.
// Обёртка никогда не бросает: если хранилище недоступно, данные живут в памяти до перезагрузки.

export function createStorage(getBackend = () => globalThis.localStorage) {
  const memory = new Map();
  let backend = null;
  try {
    const b = getBackend();
    if (b) {
      const probe = '__cr_probe__';
      b.setItem(probe, '1');
      b.removeItem(probe);
      backend = b;
    }
  } catch {
    backend = null;
  }

  return {
    // true, если данные переживут перезагрузку страницы
    get persistent() { return backend !== null; },

    // Память — источник правды для всего, что игра записала в этой сессии: если запись
    // в хранилище не удалась (квота), get всё равно вернёт последнее значение, а не старое.
    get(key) {
      if (memory.has(key)) return memory.get(key);
      if (backend) {
        try { return backend.getItem(key); } catch { /* хранилище отвалилось на ходу */ }
      }
      return null;
    },

    set(key, value) {
      const s = String(value);
      memory.set(key, s);
      if (!backend) return false;
      try {
        backend.setItem(key, s);
        return true;
      } catch {
        return false; // квота или запрет: значение осталось в памяти
      }
    },

    remove(key) {
      memory.set(key, null); // удалённый ключ не «воскреснет», даже если removeItem не сработает
      if (!backend) return;
      try { backend.removeItem(key); } catch { /* ignore */ }
    },

    getJSON(key, fallback = null) {
      const raw = this.get(key);
      if (raw === null) return fallback;
      try { return JSON.parse(raw); } catch { return fallback; }
    },

    setJSON(key, value) { return this.set(key, JSON.stringify(value)); },
  };
}

// Общий экземпляр для игры. Создаётся лениво: импорт модуля сам по себе ничего не трогает.
let shared = null;
export function storage() {
  if (!shared) shared = createStorage();
  return shared;
}
