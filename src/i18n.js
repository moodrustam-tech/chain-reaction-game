// Языки игры: русский и английский.
// Язык выбирается так: настройка игрока → язык площадки (Яндекс Игры) → язык браузера.
// Русский — для ru и соседних языков (по рекомендации Яндекс Игр), остальным — английский.
// Тексты интерфейса пишутся прямо в коде парой tr('по-русски', 'in English') — так перевод
// всегда рядом с оригиналом. Тексты уровней, глав и деталей — в LEVELS_EN / CHAPTERS_EN / PARTS_EN.

export const LANGS = ['ru', 'en'];
const RU_GROUP = ['ru', 'be', 'kk', 'uk', 'uz', 'ky', 'tg', 'tt'];

let lang = 'ru';

export function normLang(code) {
  const c = String(code || '').toLowerCase().split(/[-_]/)[0];
  if (!c) return null;
  return RU_GROUP.includes(c) ? 'ru' : 'en';
}

// setting: 'ru' | 'en' | null (авто); platformLang и browserLangs — подсказки, если авто
export function pickLang(setting, platformLang, browserLangs = []) {
  if (LANGS.includes(setting)) return setting;
  return normLang(platformLang) || normLang(browserLangs[0]) || 'ru';
}

export function setLang(l) { lang = LANGS.includes(l) ? l : 'ru'; }
export function getLang() { return lang; }
export const tr = (ru, en) => (lang === 'en' ? en : ru);

// Русские формы: 1 деталь, 2 детали, 5 деталей; английские: 1 part, 2 parts
export function plural(n, one, few, many, enOne, enMany) {
  if (lang === 'en') return n === 1 ? enOne : enMany;
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const PARTS_EN = {
  plank: { name: 'Plank', about: 'A fixed ramp or bridge' },
  domino: { name: 'Domino', about: 'Falls and pushes the next one' },
  ball: { name: 'Ball', about: 'Your own ball: rolls and pushes' },
  spring: { name: 'Trampoline', about: 'Bounces things in the direction of its arrow' },
  fan: { name: 'Fan', about: 'Blows where its arrow points' },
  conveyor: { name: 'Conveyor', about: 'Carries balls and dominoes along the arrows; turn it 180° to reverse' },
  magnet: { name: 'Magnet', about: 'Pulls balls inside the dotted circle. Only balls!' },
};

export const CHAPTERS_EN = {
  1: { name: 'Workshop', about: 'Planks, dominoes and your own ball' },
  2: { name: 'Garden', about: 'Trampolines and high jumps' },
  3: { name: 'Wind Tower', about: 'Wind and big machines' },
  4: { name: 'Factory', about: 'Conveyors take things where they need to go' },
  5: { name: 'Observatory', about: 'Magnets and the final machines' },
};

export const LEVELS_EN = {
  1: { name: 'First Step', task: 'Get the pink ball into the basket', hint: 'Put a plank under the falling ball so it rolls to the basket.' },
  2: { name: 'Let There Be Light', task: 'Press the button to turn on the lamp', hint: 'The ball has to fly over the post. Give it a plank ramp.' },
  3: { name: 'Domino Effect', task: 'Wake the cat at the end of the shelf', hint: 'Line up the dominoes with gaps a bit shorter than their height.' },
  4: { name: 'Hop Skip', task: 'Throw the ball into the basket on the high shelf', hint: 'The trampoline bounces everything that falls on it. Tilt it!' },
  5: { name: 'Cat in the Attic', task: 'Wake the cat on the top shelf', hint: 'First catch the ball, then bounce it to the cat.' },
  6: { name: 'Tailwind', task: 'Turn on the lamp behind the wall', hint: 'The fan blows where its arrow points.' },
  7: { name: 'Over the Barrier', task: 'Wake the cat: the domino chain has to get over the barrier', hint: 'You can stand one domino right on the barrier.' },
  8: { name: 'Your Own Ball', task: 'Press the button under the canopy with your ball', hint: 'Place the ball high up and use a plank to send it under the canopy.' },
  9: { name: 'Ball Pusher', task: 'Wake the cat behind the gap', hint: 'Your ball is a part too. Roll it down the ramp: it gets stuck in the gap and the domino falls across to the cat.' },
  10: { name: 'High Button', task: 'Press the button on the high shelf', hint: 'Drop your ball on a tilted trampoline and it will flip it over the post.' },
  11: { name: 'Draft', task: 'Blow the ball off the shelf into the basket', hint: 'The fan blows where its arrow points. Turn it on its side, and a plank becomes a bridge.' },
  12: { name: 'Lift', task: 'Carry the ball over the gap into the basket', hint: 'Put the fan under the edge of the ramp and tilt it forward.' },
  13: { name: 'Ping-Pong', task: 'Throw the ball into the basket on the left shelf', hint: 'One trampoline is not enough. Let the ball bounce twice.' },
  14: { name: 'Climb', task: 'Wake the cat on the top shelf', hint: 'Bounce the ball onto the shelf with a trampoline. A domino at the very edge will do the rest.' },
  15: { name: 'Big Machine', task: 'Build the whole machine: wind, trampoline, dominoes', hint: 'First blow the ball off the shelf, then catch it with a trampoline.' },
  16: { name: 'Little Bridge', task: 'Get the ball into the basket across the gap', hint: 'Lay a plank as a bridge between the shelves.' },
  17: { name: 'U-Turn', task: 'Turn the ball back towards the basket', hint: 'The ball rolls to the right. Place a plank so it sends the ball back to the left.' },
  18: { name: 'Long Pass', task: 'Press the button on the far shelf', hint: 'Roll your ball down the ramp. A plank up top will show it the way.' },
  19: { name: 'Step Up', task: 'Bounce the ball up to the button on the shelf', hint: 'A trampoline under the falling ball sends it up and to the side.' },
  20: { name: 'Over the Fence', task: 'Throw the ball over the fence into the basket', hint: 'Tilt the trampoline towards the fence.' },
  21: { name: 'Ricochet', task: 'Throw the ball into the basket on the shelf', hint: 'A bounce off the wall is part of the way too.' },
  22: { name: 'Breeze', task: 'Blow the ball off the shelf into the basket', hint: 'Put the fan on its side behind the ball.' },
  23: { name: 'Updraft', task: 'Lift the ball onto the upper shelf', hint: 'Wind from below can lift the ball.' },
  24: { name: 'Wind and Jump', task: 'Press the button behind the wall', hint: 'The trampoline throws the ball up and the wind carries it over.' },
  25: { name: 'Belt', task: 'Carry the ball to the basket', hint: 'The conveyor carries the ball where its arrows point.' },
  26: { name: 'Reverse', task: 'Send the ball left into the basket', hint: 'Turn the conveyor 180° and the belt runs the other way.' },
  27: { name: 'Escalator', task: 'Lift the ball onto the shelf with the cat', hint: 'A tilted conveyor can carry things uphill too.' },
  28: { name: 'Domino Shop', task: 'Wake the cat at the end of the shop', hint: 'Let the belt bring the ball to the first domino.' },
  29: { name: 'Spring Shop', task: 'Throw the ball into the basket on the shelf', hint: 'The belt rolls the ball off the shelf, the trampoline sends it up.' },
  30: { name: 'There and Back', task: 'Get the ball into the basket under the shelf', hint: 'One belt runs right, the other runs back left.' },
  31: { name: 'Mountain Pass', task: 'Throw the ball over the wall into the basket', hint: 'Point the belt at the wall and raise its end: the ball will fly over.' },
  32: { name: 'Assembly Line', task: 'Wake the cat on the far shelf', hint: 'The belt speeds the ball up and the trampoline throws it to the cat.' },
  33: { name: 'Attraction', task: 'Pull the ball into the basket', hint: 'A magnet pulls balls towards it. Only balls!' },
  34: { name: 'Tow Truck', task: 'Pull the ball off the shelf into the basket', hint: 'A magnet can move a ball that is just lying there.' },
  35: { name: 'Orbit', task: 'Press the button under the canopy', hint: 'The magnet bends the ball’s path, and a plank helps it roll there.' },
  36: { name: 'Magnetic Bridge', task: 'Pull the ball across the gap into the basket', hint: 'The ball can’t jump the gap by itself. A magnet above the basket will pull it across.' },
  37: { name: 'Magnetic Dominoes', task: 'Wake the cat behind the dominoes', hint: 'Pull the ball to the first domino.' },
  38: { name: 'Stellar Wind', task: 'Press the button on the right shelf', hint: 'The wind keeps the ball in the air. Pull it to the shelf with a magnet.' },
  39: { name: 'Meteor', task: 'Get the ball into the far basket', hint: 'The belt throws the ball and the magnet pulls it to the basket.' },
  40: { name: 'Great Machine', task: 'Build the last machine and wake the cat', hint: 'Three steps: the belt rolls the ball, the magnet pulls it over the gap, the trampoline throws it to the cat.' },
};

// Тексты уровня, главы и детали на текущем языке (русский — из самих данных)
export const levelText = (l, key) => (lang === 'en' && LEVELS_EN[l.id] ? LEVELS_EN[l.id][key] : l[key]);
export const chapterText = (c, key) => (lang === 'en' && CHAPTERS_EN[c.id] ? CHAPTERS_EN[c.id][key] : c[key]);
export const partText = (parts, type, key) => (lang === 'en' && PARTS_EN[type] ? PARTS_EN[type][key] : parts[type][key]);
