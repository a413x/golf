import { Game } from './scene/Game'
import { GameUiConnected } from './ui/GameUiConnected'

export function App() {
  return (
    <div className="app">
      <Game />
      <GameUiConnected />
    </div>
  )
}
