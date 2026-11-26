/**
 * Keeps the installed app (Add to Home Screen) up to date. A home-screen app is rarely closed, so the browser seldom looks for a new version.
 * This asks for one when the app is opened or comes back to the front, and every 10 minutes while it is open. When a new version has taken over
 * (the service worker is set to take over at once), the page reloads the next time the app returns to the front, never while someone is typing.
 */
export function initUpdates() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let ready = false
  const check = () => { void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined) }
  const hadController = Boolean(navigator.serviceWorker.controller)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return          // the very first install is not an update
    if (document.visibilityState === 'hidden') location.reload()
    else ready = true
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (ready) { location.reload(); return }
      check()
    } else if (ready) location.reload()
  })
  window.addEventListener('online', check)
  setInterval(check, 10 * 60 * 1000)
  check()
}
