import '@fontsource-variable/figtree/wght.css'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.cburnett.css'
import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { checkForGames, home } from './screens/home.ts'

try {
  registerSW({ immediate: true })
} catch {
  // Offline use isn't available here; everything else still works.
}
// Ask the phone not to clear saved progress when it is short of space.
navigator.storage?.persist?.().catch(() => {})
home()
checkForGames()
