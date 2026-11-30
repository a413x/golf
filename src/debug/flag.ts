const params = new URLSearchParams(window.location.search)

/**
 * Режим съёмки превью (`?shot`, его открывает `npm run previews`): без интерфейса и отладочных
 * панелей, но с доступом к игре из консоли (window.__golf), чтобы скрипт выбрал лунку.
 */
export const SHOT_MODE = params.has('shot')

/** Отладка включена в dev-сборке или по флагу `?debug` в URL (F-53); в режиме съёмки — нет. */
export const DEBUG_ENABLED = (import.meta.env.DEV || params.has('debug')) && !SHOT_MODE

/** Доступ к игре из консоли (window.__golf, __golfBall): в отладке и в режиме съёмки. */
export const EXPOSE_API = DEBUG_ENABLED || SHOT_MODE

/** Debug-рендер коллайдеров Rapier по умолчанию только по явному `?debug`, в dev — переключателем в leva. */
export const PHYSICS_DEBUG_DEFAULT = params.has('debug') && !SHOT_MODE
