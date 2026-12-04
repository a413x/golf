const params = new URLSearchParams(window.location.search)

/**
 * Режим съёмки превью (`?shot`, его открывает `npm run previews`): без интерфейса и отладочных
 * панелей, но с доступом к игре из консоли (window.__golf), чтобы скрипт выбрал лунку.
 */
export const SHOT_MODE = params.has('shot')

/**
 * Отладка включена только в dev-сборке (`npm run dev`); в режиме съёмки — нет. Флаг `?debug`
 * в production временно отключён: опубликованная игра без отладочной панели и `window.__golf`.
 */
export const DEBUG_ENABLED = import.meta.env.DEV && !SHOT_MODE

/** Доступ к игре из консоли (window.__golf, __golfBall): в отладке и в режиме съёмки. */
export const EXPOSE_API = DEBUG_ENABLED || SHOT_MODE

/** Debug-рендер коллайдеров Rapier по умолчанию — по `?debug` в dev-сборке, иначе переключателем в leva. */
export const PHYSICS_DEBUG_DEFAULT = DEBUG_ENABLED && params.has('debug')
