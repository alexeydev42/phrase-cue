import { enqueueDataOperation } from '../../app/dataOperationQueue'
import { synchronizeCommittedData } from '../../app/persistenceStatus'
import type { AppDispatch, RootState } from '../../app/store'
import {
  applySavedShows,
  selectActiveEpisodeId,
  selectShows,
  shouldClearActiveEpisode,
} from './sourceSlice'
import { loadSavedShows, saveActiveEpisodeId, saveShows } from './sourceStorage'
import type { Show } from './sourceTypes'
import {
  addEpisodes,
  addSeason,
  addShow,
  removeEpisode,
  removeSeason,
  removeShow,
} from './sourceUpdates'

const persistUpdate =
  <T>(update: (shows: Show[], payload: T) => Show[]) =>
  (payload: T) =>
  (dispatch: AppDispatch, getState: () => RootState) =>
    enqueueDataOperation(async () => {
      const current = selectShows(getState())
      const next = update(current, payload)
      if (next === current) return false

      await saveShows(next)
      await synchronizeCommittedData(
        next,
        (shows) => dispatch(applySavedShows(shows)),
        (shows) => selectShows(getState()) === shows,
        loadSavedShows,
        () => {
          // Redux never applied the deletion. The selection may have changed during recovery.
          if (shouldClearActiveEpisode(current, next, selectActiveEpisodeId(getState()))) {
            saveActiveEpisodeId(null)
          }
        },
      )
      return true
    })

export const createShow = persistUpdate(addShow)
export const createSeason = persistUpdate(addSeason)
export const importEpisodes = persistUpdate(addEpisodes)
export const deleteShow = persistUpdate(removeShow)
export const deleteSeason = persistUpdate(removeSeason)
export const deleteEpisode = persistUpdate(removeEpisode)
