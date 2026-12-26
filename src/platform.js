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
//
// CrazyGames (SDK v3, грузится с sdk.crazygames.com только на их домене):
// - loadingStart()/loadingStop() — загрузка игры;
// - gameplayStart()/gameplayStop() — как GameplayAPI Яндекса;
// - midgame-реклама в естественных паузах (между уровнями), звук на время показа выключен;
// - happytime() — радостный момент (пройден уровень);
// - прогресс — в SDK.data: у вошедших игроков он хранится в их аккаунте CrazyGames;
// - звук: игра слушает game.settings.muteAudio и выключает звук, когда площадка просит;
// - ссылок наружу нет: «Поделиться» скрыта.
//
// GameDistribution (SDK с html5.api.gamedistribution.com, только на их домене; игру разносят по сайтам-партнёрам):
// - Game ID берётся из адреса игры на их хостинге (html5.gamedistribution.com/<gameId>/);
// - реклама между уровнями — gdsdk.showAd(); SDK_GAME_PAUSE/SDK_GAME_START — игра на паузе и без звука на время
//   любой их рекламы (в том числе той, что они показывают при запуске);
// - ссылок наружу нет: «Поделиться» скрыта; прогресс — в localStorage, как в обычном вебе.
//
// ВКонтакте (мини-приложение / VK Игры, VK Bridge — грузится отдельным файлом только внутри ВК):
// - VKWebAppInit — игра загружена;
// - реклама между уровнями — VKWebAppShowNativeAds (interstitial), звук на время показа выключен;
// - прогресс — VKWebAppStorageGet/Set (хранилище ВК, привязано к аккаунту игрока);
// - язык — из параметра запуска vk_language;
// - ВК свернул приложение (VKWebAppViewHide) — пауза, вернул (VKWebAppViewRestore) — продолжение.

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
    onMute() {},
    celebrate() {},
  };
}

export const GD_SDK_URL = 'https://html5.api.gamedistribution.com/main.min.js';

/** Игра на хостинге GameDistribution? Возвращает Game ID из адреса (32 шестнадцатеричных символа) или null */
export function gdGameId(loc, referrer = '') {
  const pick = (u) => {
    try {
      const url = new URL(u);
      if (!/(^|\.)gamedistribution\.com$/.test(url.hostname)) return null;
      const m = url.pathname.match(/\/([0-9a-f]{32})(\/|$)/i);
      return m ? m[1].toLowerCase() : '';
    } catch { return null; }
  };
  const fromLoc = loc && loc.href ? pick(loc.href) : null;
  if (fromLoc !== null) return fromLoc || null;
  const fromRef = referrer ? pick(referrer) : null;
  return fromRef || null;
}

/** Адаптер над gdsdk; events — подписка на их события (onEvent из GD_OPTIONS). Проверяется в Node на подделке. */
export function gdPlatform(sdk, events) {
  const pauseHandlers = [];
  let adOpen = false;
  events((name) => {
    if (name === 'SDK_GAME_PAUSE') pauseHandlers.forEach((h) => h(true));
    if (name === 'SDK_GAME_START') pauseHandlers.forEach((h) => h(false));
  });
  return {
    name: 'gamedistribution',
    canShare: false,
    lang: null,
    ready() {},
    setGameplay() {},
    async interstitial({ onOpen, onClose } = {}) {
      if (adOpen || !sdk || typeof sdk.showAd !== 'function') return false;
      adOpen = true;
      if (onOpen) onOpen();
      try {
        await withTimeout(Promise.resolve(sdk.showAd('interstitial')), 120000);
        return true;
      } catch {
        return false;
      } finally {
        adOpen = false;
        if (onClose) onClose();
      }
    },
    async loadCloud() { return null; },
    saveCloud() {},
    onPause(h) { pauseHandlers.push(h); },
    onMute() {},
    celebrate() {},
  };
}

const VK_SAVE_KEY = 'cr_save';
const VK_LANGS = { ua: 'uk', kz: 'kk' };

/** Параметры запуска мини-приложения ВК (vk_app_id и подпись sign в адресе), или null вне ВК */
export function vkLaunchParams(loc) {
  try {
    const q = new URLSearchParams((loc && loc.search) || '');
    if (!q.get('vk_app_id') || !q.get('sign')) return null;
    return { appId: q.get('vk_app_id'), lang: q.get('vk_language'), platform: q.get('vk_platform') };
  } catch { return null; }
}

/** Адаптер над VK Bridge (проверяется в Node на подделке) */
export function vkPlatform(bridge, params = {}) {
  const pauseHandlers = [];
  const send = (method, data) => {
    try { return Promise.resolve(bridge.send(method, data)); } catch (e) { return Promise.reject(e); }
  };
  try {
    bridge.subscribe((e) => {
      const type = e && e.detail && e.detail.type;
      if (type === 'VKWebAppViewHide') pauseHandlers.forEach((h) => h(true));
      if (type === 'VKWebAppViewRestore') pauseHandlers.forEach((h) => h(false));
    });
  } catch { /* старый bridge */ }
  const lang = params.lang ? (VK_LANGS[params.lang] || params.lang) : null;
  return {
    name: 'vk',
    canShare: false,
    lang,
    ready() {},
    setGameplay() {},
    async interstitial({ onOpen, onClose } = {}) {
      let opened = false;
      try {
        const check = await withTimeout(send('VKWebAppCheckNativeAds', { ad_format: 'interstitial' }), 5000);
        if (!check || !check.result) return false;
        opened = true;
        if (onOpen) onOpen();
        const res = await withTimeout(send('VKWebAppShowNativeAds', { ad_format: 'interstitial' }), 120000);
        return !!(res && res.result);
      } catch {
        return false;
      } finally {
        if (opened && onClose) onClose();
      }
    },
    async loadCloud() {
      try {
        const res = await withTimeout(send('VKWebAppStorageGet', { keys: [VK_SAVE_KEY] }), SDK_TIMEOUT_MS);
        const item = res && Array.isArray(res.keys) && res.keys.find((k) => k.key === VK_SAVE_KEY);
        return item && item.value ? JSON.parse(item.value) : null;
      } catch { return null; }
    },
    saveCloud(data) {
      let value;
      try { value = JSON.stringify(data); } catch { return; }
      if (value.length > 4096) return; // лимит хранилища ВК на одно значение
      send('VKWebAppStorageSet', { key: VK_SAVE_KEY, value }).catch(() => {});
    },
    onPause(h) { pauseHandlers.push(h); },
    onMute() {},
    celebrate() {},
  };
}

export const CRAZY_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const CRAZY_SAVE_KEY = 'cr_save';

// Игра открыта на CrazyGames? (игры там живут во фрейме на их доменах)
export function isCrazyHost(loc, referrer = '') {
  const host = (loc && loc.hostname) || '';
  const re = /(^|\.)crazygames\.(com|net|io)$|(^|\.)1001juegos\.com$/;
  if (re.test(host)) return true;
  try { return re.test(new URL(referrer).hostname); } catch { return false; }
}

/** Адаптер над уже инициализированным CrazyGames.SDK (проверяется в Node на подделке). */
export function crazyPlatform(sdk) {
  let gameplay = false;
  const safe = (fn) => { try { return fn(); } catch { return undefined; } };
  const sys = safe(() => sdk.user && sdk.user.systemInfo) || {};
  return {
    name: 'crazygames',
    canShare: false,
    lang: sys.locale || sys.language || null,
    ready() { safe(() => sdk.game.loadingStop()); },
    setGameplay(on) {
      on = !!on;
      if (on === gameplay) return;
      gameplay = on;
      safe(() => (on ? sdk.game.gameplayStart() : sdk.game.gameplayStop()));
    },
    interstitial({ onOpen, onClose } = {}) {
      return new Promise((resolve) => {
        let opened = false, done = false;
        const timers = [];
        const finish = (shown) => {
          if (done) return;
          done = true;
          timers.forEach(clearTimeout);
          if (opened && onClose) onClose();
          resolve(!!shown);
        };
        const ok = safe(() => {
          sdk.ad.requestAd('midgame', {
            adStarted: () => { opened = true; if (onOpen) onOpen(); },
            adFinished: () => finish(true),
            adError: () => finish(false),
          });
          return true;
        });
        if (!ok) finish(false);
        if (!done) {
          timers.push(setTimeout(() => { if (!opened) finish(false); }, 8000));
          timers.push(setTimeout(() => finish(opened), 120000));
        }
      });
    },
    async loadCloud() {
      const raw = safe(() => sdk.data && sdk.data.getItem(CRAZY_SAVE_KEY));
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { return null; }
    },
    saveCloud(data) { safe(() => sdk.data && sdk.data.setItem(CRAZY_SAVE_KEY, JSON.stringify(data))); },
    onPause() {},
    // Площадка сама выключает звук игры (своя кнопка): сразу текущее состояние, потом — каждое изменение
    onMute(h) {
      const muted = safe(() => !!(sdk.game.settings && sdk.game.settings.muteAudio));
      h(!!muted);
      safe(() => sdk.game.addSettingsChangeListener((st) => h(!!(st && st.muteAudio))));
    },
    celebrate() { safe(() => sdk.game.happytime()); },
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
    onMute() {},
    celebrate() {},
  };
}

// Определить площадку. Никогда не бросает: при любой ошибке — обычный веб.
export async function detectPlatform(win = globalThis.window) {
  try {
    // Яндекс Игры
    let YaGames = win && win.YaGames;
    if (!YaGames && win && isYandexHost(win.location)) {
      await loadScript('/sdk.js', SDK_TIMEOUT_MS);
      YaGames = win.YaGames;
    }
    if (YaGames && typeof YaGames.init === 'function') {
      const ysdk = await withTimeout(YaGames.init(), SDK_TIMEOUT_MS);
      return yandexPlatform(ysdk);
    }
    // GameDistribution: SDK читает настройки из window.GD_OPTIONS до загрузки скрипта
    const gdId = win && gdGameId(win.location, win.document && win.document.referrer);
    if (gdId) {
      const listeners = [];
      let ready;
      const readyP = new Promise((r) => { ready = r; });
      win.GD_OPTIONS = {
        gameId: gdId,
        onEvent: (e) => {
          const name = e && e.name;
          if (name === 'SDK_READY') ready();
          listeners.forEach((l) => l(name));
        },
      };
      if (!win.gdsdk) await loadScript(GD_SDK_URL, SDK_TIMEOUT_MS);
      await withTimeout(readyP, SDK_TIMEOUT_MS).catch(() => {});
      if (!win.gdsdk) return webPlatform();
      return gdPlatform(win.gdsdk, (l) => listeners.push(l));
    }
    // ВКонтакте: bridge — отдельный файл, грузится только внутри ВК
    const vk = win && vkLaunchParams(win.location);
    if (vk) {
      const bridge = win.vkBridge || (await withTimeout(import('@vkontakte/vk-bridge'), SDK_TIMEOUT_MS)).default;
      await withTimeout(Promise.resolve(bridge.send('VKWebAppInit')), SDK_TIMEOUT_MS);
      return vkPlatform(bridge, vk);
    }
    // CrazyGames
    let crazy = win && win.CrazyGames && win.CrazyGames.SDK;
    if (!crazy && win && isCrazyHost(win.location, win.document && win.document.referrer)) {
      await loadScript(CRAZY_SDK_URL, SDK_TIMEOUT_MS);
      crazy = win.CrazyGames && win.CrazyGames.SDK;
    }
    if (crazy && typeof crazy.init === 'function') {
      await withTimeout(Promise.resolve(crazy.init()), SDK_TIMEOUT_MS);
      if (crazy.environment === 'disabled') return webPlatform();
      try { crazy.game.loadingStart(); } catch { /* старый SDK */ }
      return crazyPlatform(crazy);
    }
    return webPlatform();
  } catch {
    return webPlatform();
  }
}
