import { Game } from './scene/Game'
import { GameUiConnected } from './ui/GameUiConnected'
import { hasWebGL2, NoWebGL } from './ui/NoWebGL'

const webgl2 = hasWebGL2()

export function App() {
  if (!webgl2) return <NoWebGL />
  return (
    <div className="app">
      <Game />
      <GameUiConnected />
    </div>
  )
}
