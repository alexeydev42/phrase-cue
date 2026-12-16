import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { RootState } from '../../app/store'
import { backupRestored } from '../backup/backupActions'
import type { Show, SourceState } from './sourceTypes'

// Backup v1 only guarantees unique episode IDs within a season.
const findEpisode = (shows: Show[], episodeId: string) => {
  for (const show of shows) {
    for (const season of show.seasons) {
      const episode = season.episodes.find((item) => item.id === episodeId)
      if (episode) return { showId: show.id, seasonId: season.id, episode }
    }
  }
}

export const hasEpisode = (shows: Show[], episodeId: string) =>
  findEpisode(shows, episodeId) !== undefined

export const shouldClearActiveEpisode = (
  current: Show[],
  next: Show[],
  activeId: string | null,
) => {
  if (!activeId) return false
  const before = findEpisode(current, activeId)
  const after = findEpisode(next, activeId)
  return !before || !after || before.showId !== after.showId || before.seasonId !== after.seasonId
}

const initialState: SourceState = {
  shows: [],
  activeEpisodeId: null,
}

const sourceSlice = createSlice({
  name: 'source',
  initialState,
  reducers: {
    setActiveEpisodeId(state, action: PayloadAction<string | null>) {
      state.activeEpisodeId = action.payload
    },
    hydrateShows(state, action: PayloadAction<Show[]>) {
      state.shows = action.payload
    },
    applySavedShows(state, action: PayloadAction<Show[]>) {
      if (shouldClearActiveEpisode(state.shows, action.payload, state.activeEpisodeId)) {
        state.activeEpisodeId = null
      }
      state.shows = action.payload
    },
  },
  extraReducers: (builder) => {
    builder.addCase(backupRestored, (state, { payload }) => {
      state.shows = payload.shows
      state.activeEpisodeId = null
    })
  },
})

export const { setActiveEpisodeId, hydrateShows, applySavedShows } = sourceSlice.actions

export const sourceReducer = sourceSlice.reducer

export const selectShows = (state: RootState) => state.source.shows
export const selectActiveEpisodeId = (state: RootState) => state.source.activeEpisodeId
export const selectActiveEpisode = (state: RootState) => {
  const { shows, activeEpisodeId } = state.source
  return activeEpisodeId ? findEpisode(shows, activeEpisodeId)?.episode : undefined
}
