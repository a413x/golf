/**
 * Все строки интерфейса (N-40). Английский добавим вторым файлом с тем же типом `Strings`.
 */
export const ru = {
  // Название выбрано 2026-11-30: оставить нейтральное «Мини-гольф».
  title: 'Мини-гольф',
  subtitle: 'Тяни, целься, попадай',

  menu: {
    play: 'Играть',
    continue: 'Продолжить',
    continueHole: (hole: number) => `лунка ${hole}`,
    newRun: 'Новая партия',
    restart: 'Заново',
    level: (n: number) => `Уровень ${n}`,
    holesPar: (holes: number, par: number) => `${holes} ${holesWord(holes)} · пар ${par}`,
    locked: (prev: number) => `Откроется после уровня ${prev}`,
    completed: 'Пройден',
    chooseLevel: 'Выбор уровня',
    record: 'Рекорд',
    settings: 'Настройки',
    about: 'Об игре',
    best: 'Лучший результат',
    bestNone: 'пока нет — самое время',
    bestValue: (strokes: number, par: number) => `${strokes} ${strokesWord(strokes)} (пар ${par})`,
    back: 'Назад',
  },

  about: {
    title: 'Об игре',
    text: 'Браузерный мини-гольф: оттяните мяч мышью, отпустите и попадите в лунку за как можно меньшее число ударов.',
    credits: 'Благодарности',
    // N-41: только CC0 или аналогичные лицензии.
    assets: [
      { what: 'Модели трасс', who: 'Kenney — Minigolf Kit (kenney.nl)', license: 'CC0' },
      { what: 'Освещение', who: 'Poly Haven — HDR неба (polyhaven.com)', license: 'CC0' },
      { what: 'Звуки', who: 'синтезированы для игры', license: 'CC0' },
    ],
    tech: 'Сделано на React Three Fiber и Rapier.',
  },

  hud: {
    hole: 'Лунка',
    holeOf: (hole: number, total: number) => `${hole} из ${total}`,
    par: 'Пар',
    strokes: 'Удары',
    pause: 'Пауза (Esc)',
    restart: 'Начать лунку заново',
    loading: 'Готовим лунку…',
    outOfBounds: 'Мяч ушёл с трассы · +1 удар',
    holed: 'В лунке!',
  },

  hint: {
    title: 'Как бить',
    aim: 'Зажмите левую кнопку на мяче и тяните назад',
    power: 'Чем дальше тянете, тем сильнее удар',
    cancel: 'Esc или правая кнопка — отменить удар',
    camera: 'Правая кнопка или A / D — повернуть камеру, колесо — зум',
    overview: 'Пробел — посмотреть на трассу сверху',
    dismiss: 'Понятно',
  },

  noWebgl: {
    title: 'Браузер не поддерживает 3D',
    text: 'Игре нужен WebGL 2. Откройте её в свежей версии Chrome, Firefox, Edge или Safari на компьютере. Если браузер свежий, проверьте, что в его настройках включено аппаратное ускорение.',
  },

  pause: {
    title: 'Пауза',
    resume: 'Продолжить',
    restart: 'Начать лунку заново',
    menu: 'Выйти в меню',
  },

  settings: {
    volume: 'Громкость',
    mute: 'Без звука',
    reduceMotion: 'Уменьшить движение',
    reduceMotionHint: 'Без тряски камеры и резких анимаций',
  },

  result: {
    title: (hole: number) => `Лунка ${hole}`,
    strokes: (n: number) => `${n} ${strokesWord(n)}`,
    par: (par: number) => `пар ${par}`,
    next: 'Дальше',
    toFinal: 'К итогам',
  },

  final: {
    title: 'Партия сыграна!',
    hole: 'Лунка',
    par: 'Пар',
    strokes: 'Удары',
    total: 'Итого',
    vsPar: 'Относительно пара',
    newRecord: 'Новый рекорд!',
    best: (n: number) => `Рекорд: ${n}`,
    again: 'Ещё раз',
    menu: 'В меню',
    unlocked: (n: number) => `Открыт уровень ${n}!`,
    nextSet: (n: number) => `Уровень ${n}`,
  },

  /** Термины относительно пара (F-23). */
  terms: {
    holeInOne: 'Хоул-ин-уан!',
    albatross: 'Альбатрос',
    eagle: 'Игл',
    birdie: 'Бёрди',
    par: 'Пар',
    bogey: 'Богги',
    doubleBogey: 'Дабл-богги',
    tripleBogey: 'Трипл-богги',
    over: (n: number) => `+${n} к пару`,
    under: (n: number) => `${n} к пару`,
  },
}

export type Strings = typeof ru

/** «удар / удара / ударов» по правилам русского склонения. */
/** «лунка / лунки / лунок» по числу. */
export function holesWord(n: number): string {
  const d = n % 10
  const dd = n % 100
  if (d === 1 && dd !== 11) return 'лунка'
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'лунки'
  return 'лунок'
}

export function strokesWord(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'удар'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'удара'
  return 'ударов'
}

/** Счёт относительно пара со знаком: «−2», «±0», «+3». */
export function formatVsPar(diff: number): string {
  if (diff === 0) return '±0'
  return diff > 0 ? `+${diff}` : `−${-diff}`
}
