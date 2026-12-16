import { dbPromise } from '../../app/db'
import type { Show } from './sourceTypes'
import type { AppStore } from '../../app/store'
import { selectActiveEpisodeId } from './sourceSlice'
import { getPersistenceStatus, setPersistenceStatus } from '../../app/persistenceStatus'

export const saveShows = async (shows: Show[]) => {
  const db = await dbPromise
  await db.put('source', shows, 'shows')
}

const readShows = async () => (await dbPromise).get('source', 'shows')

export const loadShows = async (): Promise<Show[]> => (await readShows()) ?? []

export const loadSavedShows = async (): Promise<Show[]> => {
  const shows = await readShows()
  if (!shows) throw new Error('Missing committed shows')
  return shows
}

const ACTIVE_EPISODE_ID_KEY = 'phrase-cue-active-episode-id'

export const loadActiveEpisodeId = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_EPISODE_ID_KEY)
  } catch {
    setPersistenceStatus('activeEpisodeWarning')
    return null
  }
}

export const saveActiveEpisodeId = (episodeId: string | null) => {
  if (getPersistenceStatus() === 'blocked') return
  try {
    if (episodeId === null) {
      localStorage.removeItem(ACTIVE_EPISODE_ID_KEY)
    } else {
      localStorage.setItem(ACTIVE_EPISODE_ID_KEY, episodeId)
    }
    setPersistenceStatus(null)
  } catch {
    setPersistenceStatus('activeEpisodeWarning')
  }
}

export const subscribeToActiveEpisodePersistence = (store: AppStore) => {
  let previousActiveEpisodeId = selectActiveEpisodeId(store.getState())

  return store.subscribe(() => {
    const currentActiveEpisodeId = selectActiveEpisodeId(store.getState())

    if (currentActiveEpisodeId === previousActiveEpisodeId) {
      return
    }

    previousActiveEpisodeId = currentActiveEpisodeId
    saveActiveEpisodeId(currentActiveEpisodeId)
  })
}
