import { PerformanceMonitor } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useState } from 'react'

/**
 * Нижний предел плотности пикселей. Ниже 1 не опускаемся: сцена лёгкая (≈2–3 мс GPU на кадр
 * при 1080p на встроенной графике), а частоту кадров режут и не видеокартой: фоновая вкладка,
 * экран 30 Гц, энергосбережение. Снижение качества нужно на HiDPI-экранах (dpr 2 → 1).
 */
const MIN_DPR = 1

/**
 * Адаптивное качество (N-10): drei `PerformanceMonitor` следит за средним FPS
 * и плавно снижает плотность пикселей на HiDPI-экранах, если кадры проседают, и возвращает её, когда запас есть.
 * После нескольких колебаний остаётся на минимуме, чтобы картинка не «дышала».
 */
export function AdaptiveQuality() {
  const setDpr = useThree((s) => s.setDpr)
  const [maxDpr] = useState(() => Math.min(window.devicePixelRatio || 1, 2))
  const apply = (factor: number) => {
    const dpr = MIN_DPR + Math.max(maxDpr - MIN_DPR, 0) * factor
    setDpr(Math.round(dpr * 20) / 20)
  }
  return (
    <PerformanceMonitor
      factor={1}
      flipflops={3}
      onChange={({ factor }) => apply(factor)}
      onFallback={() => apply(0)}
    />
  )
}
