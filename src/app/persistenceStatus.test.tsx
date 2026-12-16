// @vitest-environment jsdom

import { configureStore, type Middleware } from '@reduxjs/toolkit'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { afterEach, expect, it, vi } from 'vitest'
import { PersistenceGuard } from '../components/PersistenceGuard/PersistenceGuard'
import { createBackup } from '../features/backup/backup'
import { backupRestored } from '../features/backup/backupActions'
import { exportBackup, restoreBackup } from '../features/backup/backupThunks'
import { phraseReducer } from '../features/phrase/phraseSlice'
import { settingsReducer, setLanguage } from '../features/settings/settingsSlice'
import { applySavedShows, setActiveEpisodeId, sourceReducer } from '../features/source/sourceSlice'
import { subscribeToActiveEpisodePersistence } from '../features/source/sourceStorage'
import { createShow } from '../features/source/sourceThunks'
import { getPersistenceStatus } from './persistenceStatus'

const db = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), transaction: vi.fn() }))
vi.mock('./db', () => ({ dbPromise: Promise.resolve(db) }))

const show = { id: 'a', title: 'A', seasons: [] }
const phrase = {
  id: 'p',
  englishText: 'Hello',
  status: 'new' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  statusChangedAt: '2026-01-01T00:00:00.000Z',
  source: { showTitle: 'A', seasonNumber: 1, episodeNumber: 1, timecodeMs: 0 },
}
const backup = createBackup([phrase], 5, [show])

const createStore = () => {
  let fail = true
  const interruptOnce: Middleware = () => (next) => (action) => {
    if (fail && (applySavedShows.match(action) || backupRestored.match(action))) {
      fail = false
      throw new Error('Interrupted before applying Redux update')
    }
    return next(action)
  }
  return configureStore({
    reducer: { source: sourceReducer, settings: settingsReducer, phrase: phraseReducer },
    middleware: (defaults) => defaults().concat(interruptOnce),
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('reloads a committed library before executing the next operation without repeating the write', async () => {
  const store = createStore()
  const reloaded = structuredClone([show])
  db.get.mockResolvedValueOnce(reloaded)
  const write = store.dispatch(createShow(show))
  const json = store.dispatch(exportBackup())
  await expect(write).resolves.toBe(true)
  expect(JSON.parse(await json).shows).toEqual(reloaded)
  expect(store.getState().source.shows).toBe(reloaded)
  expect(db.get).toHaveBeenCalledWith('source', 'shows')
  expect(db.put).toHaveBeenCalledOnce()
})

it('recovers all three stores from a single read-only transaction after a committed restore', async () => {
  const store = createStore()
  const put = vi.fn()
  const values = { source: [show], phrases: [phrase], settings: 5 }
  db.transaction
    .mockReturnValueOnce({ objectStore: () => ({ put }), done: Promise.resolve() })
    .mockReturnValueOnce({
      objectStore: (name: keyof typeof values) => ({ get: () => Promise.resolve(values[name]) }),
      done: Promise.resolve(),
    })
  await store.dispatch(restoreBackup(backup))
  expect(put).toHaveBeenCalledTimes(3)
  expect(db.transaction).toHaveBeenCalledTimes(2)
  expect(db.transaction).toHaveBeenLastCalledWith(['source', 'phrases', 'settings'], 'readonly')
  expect(JSON.parse(await store.dispatch(exportBackup()))).toEqual(backup)
})

it('warns without blocking on localStorage write failure and allows dismissal', async () => {
  const store = createStore()
  store.dispatch(setLanguage('ru'))
  const unsubscribe = subscribeToActiveEpisodePersistence(store)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('denied')
  })
  render(
    <Provider store={store}>
      <PersistenceGuard>Content</PersistenceGuard>
    </Provider>,
  )
  act(() => {
    store.dispatch(setActiveEpisodeId('episode'))
  })
  expect(screen.getByRole('status').textContent).toContain('активного эпизода')
  expect(screen.getByText('Content')).toBeTruthy()
  expect(store.getState().source.activeEpisodeId).toBe('episode')
  await expect(store.dispatch(exportBackup())).resolves.toBeTypeOf('string')
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
  expect(getPersistenceStatus()).toBeNull()
  unsubscribe()
})
