/**
 * Песочница интерфейса: /sandbox/ui.html в dev-режиме. Все экраны на заглушке store
 * с переключением фаз. Параметры URL для быстрых снимков:
 *   ?phase=holeResult&level=1&strokes=3&paused=1&record=1&save=0&best=&motion=0&panel=0
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { UiSandbox } from './UiSandbox'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiSandbox />
  </StrictMode>,
)
