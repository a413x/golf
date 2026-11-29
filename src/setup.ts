/**
 * Склейка подсистем, которые живут вне React: звук, тряска камеры, сохранение настроек.
 * Вызывается один раз при старте приложения.
 */
import { createSoundSystem } from './audio/sound'
import { DEBUG_ENABLED } from './debug/flag'
import { gameStore, recordsStore } from './stores/game'
import { initCameraShake, setShakeReduceMotion } from './scene/effects/camera-shake'
import { settingsStore } from './stores/settings'

export function setupGame() {
  const sound = createSoundSystem({
    getSettings: () => {
      const { volume, muted } = settingsStore.getState()
      return { volume, muted }
    },
  })
  settingsStore.subscribe(() => sound.syncSettings())
  setShakeReduceMotion(() => settingsStore.getState().reduceMotion)
  initCameraShake()

  // Отладка из консоли браузера: window.__golf.game.getState().
  if (DEBUG_ENABLED)
    Object.assign(window, {
      __golf: { game: gameStore, records: recordsStore, settings: settingsStore },
    })
}
