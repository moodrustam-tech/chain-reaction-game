// Площадки. Одна сборка работает везде: на GitHub Pages и itch.io — обычный веб,
// на Яндекс Играх — с их SDK. Игра не зависит от площадки: main.js говорит только с адаптером,
// а если SDK не загрузился за несколько секунд, игра работает как в обычном вебе.
//
// Что требует Яндекс (и что делает адаптер):
// - LoadingAPI.ready() — игра загружена и в неё можно играть;
// - GameplayAPI.start()/stop() — идёт ли сейчас игровой процесс (не меню, не пауза, не реклама);
// - во время рекламы звук выключен, игра на паузе;
// - никаких ссылок наружу: кнопка «Поделиться» на Яндексе скрыта;
// - прогресс сохраняется и в облако игрока (player.setData), чтобы он переезжал между устройствами.

const SDK_TIMEOUT_MS = 6000;
export const CLOUD_DEBOUNCE_MS = 3000; // лимит Яндекса на запись данных игрока — не чаще раза в пару секунд

// Веб без площадки: всё — заглушки
export function webPlatform() {
  return {
    name: 'web',
    canShare: true,
    ready() {},
    setGameplay() {},
    async interstitial() { return false; },
    async loadCloud() { return null; },
    saveCloud() {},
    onPause() {},
  };
}

// Игра запущена на Яндекс Играх? (их хостинг отдаёт /sdk.js с того же домена)
export function isYandexHost(loc) {
  const host = (loc && loc.hostname) || '';
  return /(^|\.)yandex\.(net|ru|com|com\.tr|by|kz|uz)$/.test(host) || /(^|\.)playhop\.com$/.test(host);
}

function loadScript(src, timeoutMs) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const t = setTimeout(() => { s.remove(); reject(new Error('timeout')); }, timeoutMs);
    s.src = src;
    s.async = true;
    s.onload = () => { clearTimeout(t); resolve(); };
    s.onerror = () => { clearTimeout(t); s.remove(); reject(new Error('load error')); };
    document.head.appendChild(s);
  });
}

function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })]).finally(() => clearTimeout(t));
}

/**
 * Адаптер над уже созданным ysdk. Вынесен отдельно, чтобы его можно было проверить в Node
 * на поддельном ysdk (tests/robust.mjs).
 */
export function yandexPlatform(ysdk, { debounceMs = CLOUD_DEBOUNCE_MS } = {}) {
  let gameplay = false;
  let player = null;
  let playerPromise = null;
  let pendingSave = null;
  let saveTimer = 0;
  const pauseHandlers = [];
  const safe = (fn) => { try { return fn(); } catch { return undefined; } };

  const getPlayer = () => {
    if (!playerPromise) {
      playerPromise = Promise.resolve(safe(() => ysdk.getPlayer({ scopes: false })))
        .then((p) => { player = p || null; return player; })
        .catch(() => null);
    }
    return playerPromise;
  };

  // Площадка сама ставит игру на паузу (вкладка, системное окно) — передаём это игре
  safe(() => ysdk.on && ysdk.on('game_api_pause', () => pauseHandlers.forEach((h) => h(true))));
  safe(() => ysdk.on && ysdk.on('game_api_resume', () => pauseHandlers.forEach((h) => h(false))));

  function flush() {
    saveTimer = 0;
    const data = pendingSave;
    pendingSave = null;
    if (!data) return;
    getPlayer().then((p) => {
      if (p && p.setData) Promise.resolve(safe(() => p.setData({ save: data }, false))).catch(() => {});
    });
  }

  return {
    name: 'yandex',
    canShare: false,
    lang: safe(() => ysdk.environment.i18n.lang) || 'ru',
    ready() { safe(() => ysdk.features.LoadingAPI && ysdk.features.LoadingAPI.ready()); },
    // Вызывать при каждом изменении; повторные одинаковые вызовы в SDK не уходят
    setGameplay(on) {
      on = !!on;
      if (on === gameplay) return;
      gameplay = on;
      safe(() => { const g = ysdk.features.GameplayAPI; if (g) (on ? g.start() : g.stop()); });
    },
    // Полноэкранная реклама. onOpen/onClose — чтобы игра выключила звук и встала на паузу.
    // Возвращает true, если реклама действительно была показана.
    interstitial({ onOpen, onClose } = {}) {
      return new Promise((resolve) => {
        let opened = false;
        let done = false;
        const timers = [];
        const finish = (shown) => {
          if (done) return;
          done = true;
          timers.forEach(clearTimeout);
          if (opened && onClose) onClose();
          resolve(!!shown);
        };
        const ok = safe(() => {
          ysdk.adv.showFullscreenAdv({
            callbacks: {
              onOpen: () => { opened = true; if (onOpen) onOpen(); },
              onClose: (wasShown) => finish(wasShown),
              onError: () => finish(false),
              onOffline: () => finish(false),
            },
          });
          return true;
        });
        if (!ok) finish(false);
        // Если площадка так и не ответила, не держим игрока вечно
        if (!done) {
          timers.push(setTimeout(() => { if (!opened) finish(false); }, 8000));
          timers.push(setTimeout(() => finish(opened), 120000));
        }
      });
    },
    async loadCloud() {
      const p = await getPlayer();
      if (!p || !p.getData) return null;
      try {
        const d = await withTimeout(Promise.resolve(p.getData(['save'])), 5000);
        return d && d.save ? d.save : null;
      } catch { return null; }
    },
    saveCloud(data) {
      pendingSave = data;
      if (!saveTimer) saveTimer = setTimeout(flush, debounceMs);
    },
    flushCloud() { if (saveTimer) { clearTimeout(saveTimer); flush(); } },
    onPause(h) { pauseHandlers.push(h); },
  };
}

// Определить площадку. Никогда не бросает: при любой ошибке — обычный веб.
export async function detectPlatform(win = globalThis.window) {
  try {
    let YaGames = win && win.YaGames;
    if (!YaGames && win && isYandexHost(win.location)) {
      await loadScript('/sdk.js', SDK_TIMEOUT_MS);
      YaGames = win.YaGames;
    }
    if (!YaGames || typeof YaGames.init !== 'function') return webPlatform();
    const ysdk = await withTimeout(YaGames.init(), SDK_TIMEOUT_MS);
    return yandexPlatform(ysdk);
  } catch {
    return webPlatform();
  }
}
