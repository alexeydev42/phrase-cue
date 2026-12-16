// @vitest-environment jsdom

import { configureStore } from '@reduxjs/toolkit'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { enqueueDataOperation } from '../../app/dataOperationQueue'
import { phraseReducer } from '../phrase/phraseSlice'
import { settingsReducer } from '../settings/settingsSlice'
import { hydrateShows, setActiveEpisodeId, sourceReducer } from './sourceSlice'
import {
  loadActiveEpisodeId,
  loadShows,
  subscribeToActiveEpisodePersistence,
} from './sourceStorage'
import { createShow } from './sourceThunks'
import type { Show } from './sourceTypes'

const mocks = vi.hoisted(() => ({
  put: vi.fn(),
  get: vi.fn(),
}))

vi.mock('../../app/db', () => ({
  dbPromise: Promise.resolve({
    put: mocks.put,
    get: mocks.get,
  }),
}))

const createStore = () =>
  configureStore({
    reducer: {
      settings: settingsReducer,
      source: sourceReducer,
      phrase: phraseReducer,
    },
  })

const show: Show = { id: 'show-1', title: 'Friends', seasons: [] }

beforeEach(() => {
  mocks.put.mockReset()
  mocks.put.mockResolvedValue(undefined)
})

describe('source storage', () => {
  it('waits for preceding queued operations before saving source data', async () => {
    const store = createStore()

    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    const precedingOperation = enqueueDataOperation(() => pending)

    const write = store.dispatch(createShow(show))

    await Promise.resolve()
    expect(mocks.put).not.toHaveBeenCalled()

    release()
    await precedingOperation
    await write

    expect(mocks.put).toHaveBeenCalledTimes(1)
    expect(mocks.put).toHaveBeenCalledWith('source', [show], 'shows')
  })

  it('persists successive show changes in dispatch order', async () => {
    const store = createStore()
    const secondShow: Show = { id: 'show-2', title: 'Breaking Bad', seasons: [] }

    const first = store.dispatch(createShow(show))
    const second = store.dispatch(createShow(secondShow))
    await Promise.all([first, second])

    expect(mocks.put).toHaveBeenCalledTimes(2)
    expect(mocks.put).toHaveBeenNthCalledWith(1, 'source', [show], 'shows')
    expect(mocks.put).toHaveBeenNthCalledWith(2, 'source', [show, secondShow], 'shows')
  })

  it('loads the last committed snapshot on restart without writing it back', async () => {
    let saved: Show[] | undefined
    mocks.get.mockImplementation(() => structuredClone(saved))
    mocks.put.mockImplementation(async (_, shows: Show[]) => {
      saved = structuredClone(shows)
    })
    expect(await loadShows()).toEqual([])
    await createStore().dispatch(createShow(show))
    const store = createStore()
    store.dispatch(hydrateShows(await loadShows()))
    await enqueueDataOperation(async () => {})
    expect(mocks.get).toHaveBeenCalledWith('source', 'shows')
    expect(store.getState().source.shows).toEqual([show])
    expect(mocks.put).toHaveBeenCalledOnce()
  })

  it('does not save shows when only activeEpisodeId changes', async () => {
    const store = createStore()

    const unsubscribe = subscribeToActiveEpisodePersistence(store)
    try {
      store.dispatch(setActiveEpisodeId('episode-1'))
      await enqueueDataOperation(async () => {})
      expect(loadActiveEpisodeId()).toBe('episode-1')
      expect(mocks.put).not.toHaveBeenCalled()
    } finally {
      unsubscribe()
      localStorage.clear()
    }
  })
})
