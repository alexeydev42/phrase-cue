// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { store } from '../../app/store'
import { exportBackup } from '../backup/backupThunks'
import { hydrateShows, selectActiveEpisodeId, selectShows, setActiveEpisodeId } from './sourceSlice'
import {
  loadActiveEpisodeId,
  saveActiveEpisodeId,
  subscribeToActiveEpisodePersistence,
} from './sourceStorage'
import { createShow, deleteEpisode } from './sourceThunks'
import type { Show } from './sourceTypes'

const { put } = vi.hoisted(() => ({
  put: vi.fn<(store: 'source', shows: Show[], key: 'shows') => Promise<void>>(),
}))

vi.mock('../../app/db', () => ({ dbPromise: Promise.resolve({ put }) }))

const episode = { id: 'episode-1', number: 1, cues: [] }
const season = { id: 'season-1', number: 1, episodes: [episode] }
const showA: Show = { id: 'a', title: 'A', seasons: [season] }
const showB: Show = { id: 'b', title: 'B', seasons: [] }
const showC: Show = { id: 'c', title: 'C', seasons: [] }

let persistedShows: Show[]

beforeEach(() => {
  persistedShows = structuredClone([showA])
  put.mockReset().mockImplementation(async (_, shows) => {
    persistedShows = structuredClone(shows)
  })

  store.dispatch(hydrateShows([showA]))
  store.dispatch(setActiveEpisodeId(null))
  const unsubscribeActiveEpisode = subscribeToActiveEpisodePersistence(store)

  return () => {
    unsubscribeActiveEpisode()
    saveActiveEpisodeId(null)
    vi.restoreAllMocks()
  }
})

const rejectNextWrite = () => {
  const failure = new Error('Simulated source write failure')
  put.mockRejectedValueOnce(failure)
  return failure
}

describe('source persistence', () => {
  it('R-01 keeps Redux unchanged until the write completes', async () => {
    let complete!: () => void
    const pending = new Promise<void>((resolve) => {
      complete = resolve
    })
    put.mockImplementationOnce(async (_, shows) => {
      await pending
      persistedShows = structuredClone(shows)
    })

    const write = store.dispatch(createShow(showB))

    try {
      await vi.waitFor(() => expect(put).toHaveBeenCalledWith('source', [showA, showB], 'shows'))
      expect(persistedShows).toEqual([showA])
      expect.soft(selectShows(store.getState())).toEqual([showA])
    } finally {
      complete()
      await expect(write).resolves.toBe(true)
    }

    expect(persistedShows).toEqual([showA, showB])
    expect(selectShows(store.getState())).toEqual(persistedShows)
  })

  it('R-03 excludes a rejected addition from the next successful write', async () => {
    const failure = rejectNextWrite()
    await expect(store.dispatch(createShow(showB))).rejects.toBe(failure)
    expect(put.mock.settledResults[0]).toEqual({ type: 'rejected', value: failure })
    expect(persistedShows).toEqual([showA])

    await expect(store.dispatch(createShow(showC))).resolves.toBe(true)

    expect(put).toHaveBeenCalledTimes(2)
    expect(put.mock.settledResults[1].type).toBe('fulfilled')
    expect(selectShows(store.getState())).toEqual(persistedShows)
    expect(persistedShows).toEqual([showA, showC])
  })

  it('R-04 excludes a rejected addition from the exported backup', async () => {
    const failure = rejectNextWrite()
    const write = store.dispatch(createShow(showB))
    const backup = store.dispatch(exportBackup())
    await expect(write).rejects.toBe(failure)
    const json = await backup

    expect(put.mock.settledResults[0]).toEqual({ type: 'rejected', value: failure })
    expect(persistedShows).toEqual([showA])
    expect(JSON.parse(json).shows).toEqual(persistedShows)
  })

  it('R-06 keeps the active episode when its deletion fails', async () => {
    store.dispatch(setActiveEpisodeId(episode.id))
    expect(selectActiveEpisodeId(store.getState())).toBe(episode.id)
    expect(loadActiveEpisodeId()).toBe(episode.id)

    const failure = rejectNextWrite()
    await expect(
      store.dispatch(
        deleteEpisode({ showId: showA.id, seasonId: season.id, episodeId: episode.id }),
      ),
    ).rejects.toBe(failure)

    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.settledResults[0]).toEqual({ type: 'rejected', value: failure })
    expect(persistedShows).toEqual([showA])
    expect.soft(selectActiveEpisodeId(store.getState())).toBe(episode.id)
    expect.soft(loadActiveEpisodeId()).toBe(episode.id)
    expect(selectShows(store.getState())).toEqual(persistedShows)
  })
})
