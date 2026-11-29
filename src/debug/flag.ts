/** Отладка включена в dev-сборке или по флагу `?debug` в URL (F-53). */
export const DEBUG_ENABLED =
  import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug')

/** Debug-рендер коллайдеров Rapier по умолчанию только по явному `?debug`, в dev — переключателем в leva. */
export const PHYSICS_DEBUG_DEFAULT = new URLSearchParams(window.location.search).has('debug')
