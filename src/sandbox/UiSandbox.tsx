/** Песочница интерфейса: экраны на заглушке store и dev-панель. Точка входа — ui.tsx. */
import { useEffect, useState } from 'react'
import type { Phase } from '../core/types'
import { settingsStore } from '../stores/settings'
import { fakeCourse, useFakeGame } from '../ui/dev/fakeGame'
import { GameUi } from '../ui/GameUi'
import './ui-sandbox.css'

const PHASES: Phase[] = [
  'menu',
  'loading',
  'aiming',
  'dragging',
  'rolling',
  'outOfBounds',
  'holed',
  'holeResult',
  'final',
]

function applyUrlParams() {
  const q = new URLSearchParams(location.search)
  const g = useFakeGame.getState()
  if (q.get('motion') === '0') settingsStore.getState().setReduceMotion(true)
  if (q.has('save'))
    g.devSetRecords({
      sets: g.records.sets.map((s, i) =>
        i === 0 ? { ...s, savedLevelIndex: q.get('save') === '0' ? null : 2 } : s,
      ),
    })
  if (q.get('unlocked') === '1')
    g.devSetRecords({ sets: g.records.sets.map((s) => ({ ...s, unlocked: true })) })
  if (q.has('record')) g.devSetRecords({ newRecord: q.get('record') === '1' })
  if (q.has('best'))
    g.devSetRecords({ bestRun: q.get('best') === '' ? null : Number(q.get('best')) })
  if (q.has('level')) g.devSet({ levelIndex: Number(q.get('level')) })
  if (q.has('strokes')) g.devSet({ strokes: Number(q.get('strokes')) })
  const phase = q.get('phase') as Phase | null
  if (phase && PHASES.includes(phase)) g.devSetPhase(phase)
  if (q.has('strokes')) g.devSet({ strokes: Number(q.get('strokes')) })
  if (q.get('paused') === '1') g.devSet({ paused: true })
}

/** Набросок трассы вместо canvas: видно, перекрывает ли HUD игровое поле. */
function FakeScene() {
  return (
    <svg className="sb-scene" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7cc3ec" />
          <stop offset="1" stopColor="#cdeaf8" />
        </linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#sb-sky)" />
      <path d="M0 560 Q400 500 800 540 T1600 520 V900 H0Z" fill="#8fd17f" />
      <path d="M0 640 Q500 600 900 640 T1600 630 V900 H0Z" fill="#6cbf5e" />
      <g transform="translate(800 600) scale(1 0.42)">
        <path
          d="M-520 120 H-120 V-380 H380 V-160 H120 V340 H-520Z"
          fill="#3f9a4b"
          stroke="#e9e1c9"
          strokeWidth="26"
          strokeLinejoin="round"
        />
        <circle cx="250" cy="-270" r="26" fill="#1f3a2a" />
      </g>
      <line x1="1050" y1="486" x2="1050" y2="380" stroke="#fff" strokeWidth="5" />
      <path d="M1052 382 L1110 400 L1052 418Z" fill="#ef5b4a" />
      <circle cx="560" cy="688" r="14" fill="#fff" stroke="#c9d3cc" strokeWidth="3" />
      <ellipse cx="560" cy="702" rx="16" ry="5" fill="rgb(0 0 0 / 0.18)" />
    </svg>
  )
}

function DevPanel() {
  const g = useFakeGame()
  const [open, setOpen] = useState(true)
  if (!open) {
    return (
      <button className="sb-panel sb-panel--closed" onClick={() => setOpen(true)}>
        dev
      </button>
    )
  }
  const act = (label: string, fn: () => void) => (
    <button key={label} onClick={fn}>
      {label}
    </button>
  )
  return (
    <div className="sb-panel">
      <header>
        <b>Фаза</b>
        <button onClick={() => setOpen(false)}>×</button>
      </header>
      <div className="sb-grid">
        {PHASES.map((p) => (
          <button key={p} className={g.phase === p ? 'is-on' : ''} onClick={() => g.devSetPhase(p)}>
            {p}
          </button>
        ))}
      </div>
      <b>Сцена (экшены)</b>
      <div className="sb-grid">
        {act('beginAim', g.beginAim)}
        {act('cancelAim', g.cancelAim)}
        {act('shoot', () => g.shoot([1, 0, 0]))}
        {act('ballStopped', () => g.ballStopped([0, 0, 0]))}
        {act('outOfBounds', g.outOfBounds)}
        {act('respawned', g.respawned)}
        {act('holed', g.holed)}
        {act('animDone', g.holeAnimationDone)}
      </div>
      <b>Данные</b>
      <label>
        лунка
        <select
          value={g.levelIndex}
          onChange={(e) => g.devSet({ levelIndex: Number(e.target.value) })}
        >
          {fakeCourse.map((h, i) => (
            <option key={h.id} value={i}>
              {i + 1}. {h.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        удары
        <span>
          <button onClick={() => g.devSet({ strokes: Math.max(0, g.strokes - 1) })}>−</button>
          <code>{g.strokes}</code>
          <button onClick={() => g.devSet({ strokes: g.strokes + 1 })}>+</button>
        </span>
      </label>
      <label>
        <input
          type="checkbox"
          checked={g.paused}
          onChange={(e) => g.devSet({ paused: e.target.checked })}
        />
        paused
      </label>
      <label>
        <input
          type="checkbox"
          checked={g.records.sets[0]?.savedLevelIndex != null}
          onChange={(e) =>
            g.devSetRecords({
              sets: g.records.sets.map((s, i) =>
                i === 0 ? { ...s, savedLevelIndex: e.target.checked ? 2 : null } : s,
              ),
            })
          }
        />
        есть сохранение
      </label>
      <label>
        <input
          type="checkbox"
          checked={g.records.bestRun !== null}
          onChange={(e) => g.devSetRecords({ bestRun: e.target.checked ? 16 : null })}
        />
        есть рекорд
      </label>
      <label>
        <input
          type="checkbox"
          checked={g.records.newRecord}
          onChange={(e) => g.devSetRecords({ newRecord: e.target.checked })}
        />
        новый рекорд
      </label>
    </div>
  )
}

export function UiSandbox() {
  const game = useFakeGame()
  const showPanel = new URLSearchParams(location.search).get('panel') !== '0'
  useEffect(applyUrlParams, [])
  return (
    <div className="sb-stage">
      <FakeScene />
      <GameUi game={game} course={fakeCourse} records={game.records} />
      {showPanel && <DevPanel />}
    </div>
  )
}
