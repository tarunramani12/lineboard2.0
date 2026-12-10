import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/courier-prime/400.css'
import '@fontsource/courier-prime/700.css'
import './index.css'
import App from './App.tsx'
import { initInstall } from './lib/install'
import { initUpdates } from './lib/updates'

// A page open from an older version asks for a script that a newer version removed. Load the newest version once (not in a loop) instead of showing an error.
window.addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem('lb-reloaded-for-script')) return
  sessionStorage.setItem('lb-reloaded-for-script', '1')
  e.preventDefault()
  window.location.reload()
})
setTimeout(() => sessionStorage.removeItem('lb-reloaded-for-script'), 20_000)
initUpdates()   // look for a new version when the installed app comes back to the front
initInstall()   // listen for the install prompt before the page is drawn

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
