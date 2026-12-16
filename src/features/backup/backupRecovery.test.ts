// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBackup, type PhraseCueBackup } from './backup'

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  reload: vi.fn(),
  put: vi.fn(),
  get: vi.fn(),
  render: vi.fn(),
}))

vi.mock('./backupStorage', () => ({
  replaceBackupData: mocks.replace,
  loadRestoredData: mocks.reload,
}))
vi.mock('../../app/db', () => ({ dbPromise: Promise.resolve({ get: mocks.get, put: mocks.put }) }))
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render: mocks.render }) }))
vi.mock('../../App', () => ({ App: () => null }))

const episode = { id: 'e', number: 1, cues: [] }
const show = { id: 'a', title: 'Restored', seasons: [{ id: 's', number: 1, episodes: [episode] }] }
const backup = createBackup([], 6, [show])

beforeEach(async () => {
  vi.resetModules()
  vi.resetAllMocks()
  const { store } = await import('../../app/store')
  const { hydrateShows, setActiveEpisodeId } = await import('../source/sourceSlice')
  const { saveActiveEpisodeId, subscribeToActiveEpisodePersistence } =
    await import('../source/sourceStorage')
  store.dispatch(hydrateShows([{ ...show, title: 'Old' }]))
  store.dispatch(setActiveEpisodeId(episode.id))
  saveActiveEpisodeId(episode.id)
  return subscribeToActiveEpisodePersistence(store)
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

// Start the actual hydration sequence with fresh modules and the committed database.
async function restart(committed: PhraseCueBackup) {
  mocks.get.mockImplementation(
    async (name: string) =>
      ({
        source: committed.shows,
        phrases: committed.phrases,
        settings: committed.settings.learningLimit,
      })[name],
  )
  vi.resetModules()
  await import('../../main')
  await vi.waitFor(() => expect(mocks.render).toHaveBeenCalledOnce())
  const { store } = await import('../../app/store')
  return store.getState()
}

it('F-03 preserves the selection if the restore transaction aborts', async () => {
  const { store } = await import('../../app/store')
  const { restoreBackup } = await import('./backupThunks')
  const { loadActiveEpisodeId } = await import('../source/sourceStorage')
  mocks.replace.mockRejectedValueOnce(new Error('abort'))
  await expect(store.dispatch(restoreBackup(backup))).rejects.toThrow('abort')
  expect(loadActiveEpisodeId()).toBe(episode.id)
  expect(store.getState().source.activeEpisodeId).toBe(episode.id)
})

it.each(['read failure', 'second dispatch failure', 'localStorage failure'])(
  'F-03 keeps a committed restore blocked after %s',
  async (failure) => {
    const { store } = await import('../../app/store')
    const { restoreBackup, exportBackup } = await import('./backupThunks')
    const { getPersistenceStatus, DataOperationsBlockedError } =
      await import('../../app/persistenceStatus')
    const { loadActiveEpisodeId } = await import('../source/sourceStorage')
    const dispatch = vi.fn(() => {
      throw new Error('Redux unavailable')
    })
    if (failure === 'second dispatch failure') {
      mocks.reload.mockResolvedValueOnce(structuredClone(backup))
    } else {
      mocks.reload.mockRejectedValueOnce(new Error('read unavailable'))
    }
    const remove = vi.spyOn(Storage.prototype, 'removeItem')
    if (failure === 'localStorage failure') {
      remove.mockImplementation(() => {
        throw new Error('denied')
      })
    }

    const restoration = restoreBackup(backup)(dispatch, store.getState)
    const queued = store.dispatch(exportBackup())
    await expect(restoration).rejects.toBeInstanceOf(DataOperationsBlockedError)
    await expect(queued).rejects.toBeInstanceOf(DataOperationsBlockedError)
    expect(getPersistenceStatus()).toBe('blocked')
    expect(mocks.replace).toHaveBeenCalledOnce()
    expect(mocks.reload).toHaveBeenCalledOnce()
    expect(dispatch).toHaveBeenCalledTimes(failure === 'second dispatch failure' ? 2 : 1)
    expect.soft(remove).toHaveBeenCalled()
    if (failure === 'localStorage failure') return
    expect.soft(loadActiveEpisodeId()).toBeNull()

    const fresh = await restart(mocks.replace.mock.calls[0][0])
    expect(fresh.source.shows).toEqual(backup.shows)
    expect(fresh.settings.learningLimit).toBe(6)
    expect(fresh.source.activeEpisodeId).toBeNull()
  },
)

it.each(['read failure', 'second dispatch failure', 'localStorage failure'])(
  'F-04 attempts to clear the deleted selection before blocking on %s',
  async (failure) => {
    const { store } = await import('../../app/store')
    const { getPersistenceStatus, DataOperationsBlockedError } =
      await import('../../app/persistenceStatus')
    const { hydrateShows } = await import('../source/sourceSlice')
    const { deleteEpisode } = await import('../source/sourceThunks')
    const { loadActiveEpisodeId } = await import('../source/sourceStorage')
    const duplicate = { id: 's2', number: 2, episodes: [{ ...episode, number: 2 }] }
    const season = show.seasons[0]
    store.dispatch(hydrateShows([{ ...show, seasons: [season, duplicate] }]))
    const dispatch = vi.fn(() => {
      throw new Error('Redux unavailable')
    })
    if (failure === 'second dispatch failure') {
      mocks.get.mockImplementationOnce(() => structuredClone(mocks.put.mock.calls[0][1]))
    } else {
      mocks.get.mockRejectedValueOnce(new Error('read unavailable'))
    }
    const remove = vi.spyOn(Storage.prototype, 'removeItem')
    if (failure === 'localStorage failure') {
      remove.mockImplementation(() => {
        throw new Error('denied')
      })
    }

    const deletion = deleteEpisode({ showId: show.id, seasonId: season.id, episodeId: episode.id })
    await expect(deletion(dispatch, store.getState)).rejects.toBeInstanceOf(
      DataOperationsBlockedError,
    )
    expect(getPersistenceStatus()).toBe('blocked')
    expect(mocks.put).toHaveBeenCalledOnce()
    expect(mocks.get).toHaveBeenCalledOnce()
    expect(dispatch).toHaveBeenCalledTimes(failure === 'second dispatch failure' ? 2 : 1)
    expect.soft(remove).toHaveBeenCalledOnce()
    if (failure === 'localStorage failure') {
      expect(loadActiveEpisodeId()).toBe(episode.id)
      return
    }
    expect.soft(loadActiveEpisodeId()).toBeNull()
    const fresh = await restart({ ...backup, shows: mocks.put.mock.calls[0][1] })
    expect(fresh.source.shows[0].seasons).toEqual([{ ...season, episodes: [] }, duplicate])
    expect(fresh.source.activeEpisodeId).toBeNull()
    expect(mocks.put).toHaveBeenCalledOnce()
  },
)

it.each(['write', 'recovery'])(
  'F-04 respects a selection change during %s when recovery fails',
  async (phase) => {
    const { store } = await import('../../app/store')
    const { DataOperationsBlockedError } = await import('../../app/persistenceStatus')
    const { hydrateShows, setActiveEpisodeId } = await import('../source/sourceSlice')
    const { deleteEpisode } = await import('../source/sourceThunks')
    const { loadActiveEpisodeId } = await import('../source/sourceStorage')
    const other = { ...episode, id: 'other', number: 2 }
    const season = { ...show.seasons[0], episodes: [episode, other] }
    store.dispatch(hydrateShows([{ ...show, seasons: [season] }]))
    mocks.put.mockImplementationOnce(async () => {
      store.dispatch(setActiveEpisodeId(other.id))
    })
    mocks.get.mockImplementationOnce(async () => {
      if (phase === 'recovery') store.dispatch(setActiveEpisodeId(episode.id))
      throw new Error('read unavailable')
    })
    const deletion = deleteEpisode({ showId: show.id, seasonId: season.id, episodeId: episode.id })
    const dispatch = () => {
      throw new Error('Redux unavailable')
    }
    await expect(deletion(dispatch, store.getState)).rejects.toBeInstanceOf(
      DataOperationsBlockedError,
    )
    expect(loadActiveEpisodeId()).toBe(phase === 'write' ? other.id : null)
  },
)
