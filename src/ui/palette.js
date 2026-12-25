// Палитра игры — единственный источник цветов для Canvas и проверки контраста.
// CSS-переменные в style.css повторяют эти значения (проверяется в npm test).
export const PALETTE = {
  ink: '#1F2340', // основной текст и контуры
  inkSoft: '#4E5374', // вторичный текст
  paper: '#FFF9EF', // карточки, панели
  paperDeep: '#F3E8D6', // нажатые и неактивные поверхности
  line: '#E2D5C0', // границы карточек
  go: '#13784A', // главное действие («Пуск», «Дальше»)
  goShade: '#0C5233',
  warm: '#B3500E', // «Сброс», вторичный акцент
  warmShade: '#7E3807',
  accent: '#C7275E', // цель: розовый шар, флажок, контур цели
  star: '#FFB703',
  starShade: '#B37A00',
  danger: '#C3262B', // деталь стоит неправильно (плюс штриховка и значок ✕ — не только цвет)
  focus: '#2459C9',
};

// Детали: цвет + своя форма и узор, чтобы различать их и без цвета
export const PART_COLORS = {
  plank: { fill: '#E08A2E', edge: '#8A4B12' },
  domino: { fill: '#FFF4DC', edge: '#1F2340' },
  ball: { fill: '#4AB0F5', edge: '#1F6FA8' },
  target: { fill: '#E6457A', edge: '#8E1C45' },
  spring: { fill: '#2FA35A', edge: '#16603A' },
  fan: { fill: '#7040C8', edge: '#3F2290' },
  conveyor: { fill: '#3A4256', edge: '#1F2340' },
  magnet: { fill: '#9A2E2E', edge: '#4A0F1E' },
  box: { fill: '#F4C542', edge: '#9C7A12' },
  wall: { fill: '#4A5578', edge: '#2E3654' },
};

// Темы глав: небо, дальний план, акцент и пол
export const THEMES = {
  workshop: { skyTop: '#FFE3BD', skyBottom: '#FFF6E4', far: '#EFD2A8', near: '#E4BE8C', floor: '#5B4A3E', floorTop: '#C99A62', accent: '#E08A2E' },
  garden: { skyTop: '#BFE8D0', skyBottom: '#F2FBE6', far: '#A8DDB3', near: '#7FC793', floor: '#4E5F3A', floorTop: '#6FBF5B', accent: '#2FA35A' },
  factory: { skyTop: '#C9DDE3', skyBottom: '#EEF5F2', far: '#A9C3CB', near: '#8FAEB8', floor: '#3E4A52', floorTop: '#D9A441', accent: '#3A4256' },
  observatory: { skyTop: '#2E3366', skyBottom: '#8C86C9', far: '#454B86', near: '#3A3F75', floor: '#2A2D52', floorTop: '#B9B3F0', accent: '#9A2E2E', board: 0.8 },
  tower: { skyTop: '#CFC6F2', skyBottom: '#F3EEFF', far: '#B9ADE8', near: '#9C8FD9', floor: '#403A66', floorTop: '#8E7FD6', accent: '#7B5CD6' },
};
