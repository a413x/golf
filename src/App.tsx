import { Game } from './scene/Game'
import { GameUiConnected } from './ui/GameUiConnected'
import { SHOT_MODE } from './debug/flag'
import { hasWebGL2, NoWebGL } from './ui/NoWebGL'

const webgl2 = hasWebGL2()

export function App() {
  if (!webgl2) return <NoWebGL />
  return (
    <div className="app">
      <Game />
      {!SHOT_MODE && <GameUiConnected />}
    </div>
  )
}
