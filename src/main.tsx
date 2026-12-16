import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { Provider } from 'react-redux'
import { store } from './app/store'
import { App } from './App'
import {
  loadActiveEpisodeId,
  loadShows,
  saveActiveEpisodeId,
  subscribeToActiveEpisodePersistence,
} from './features/source/sourceStorage'
import { loadPhrases } from './features/phrase/phraseStorage'
import { hasEpisode, hydrateShows, setActiveEpisodeId } from './features/source/sourceSlice'
import { hydratePhrases } from './features/phrase/phraseSlice'
import { hydrateLearningLimit } from './features/settings/settingsThunks'
import { setLanguage, setTheme } from './features/settings/settingsSlice'
import { loadLanguage, loadTheme } from './features/settings/settingsPreferencesStorage'
import { initCloudflareAnalytics } from './utils/cloudflareAnalytics'

import './styles/global.css'

const startApp = async () => {
  const shows = await loadShows()
  store.dispatch(hydrateShows(shows))
  const phrases = await loadPhrases()
  store.dispatch(hydratePhrases(phrases))

  await store.dispatch(hydrateLearningLimit())

  store.dispatch(setLanguage(loadLanguage()))
  store.dispatch(setTheme(loadTheme()))

  const activeEpisodeId = loadActiveEpisodeId()
  if (activeEpisodeId && hasEpisode(shows, activeEpisodeId)) {
    store.dispatch(setActiveEpisodeId(activeEpisodeId))
  } else {
    store.dispatch(setActiveEpisodeId(null))
    if (activeEpisodeId) {
      saveActiveEpisodeId(null)
    }
  }

  subscribeToActiveEpisodePersistence(store)

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Provider store={store}>
        <HashRouter>
          <App />
        </HashRouter>
      </Provider>
    </StrictMode>,
  )
}

startApp()

initCloudflareAnalytics()
