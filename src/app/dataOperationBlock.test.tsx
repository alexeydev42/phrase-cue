// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { expect, it, vi } from 'vitest'
import { PersistenceGuard } from '../components/PersistenceGuard/PersistenceGuard'
import { createBackup } from '../features/backup/backup'
import { exportBackup, restoreBackup } from '../features/backup/backupThunks'
import { removePhrase } from '../features/phrase/phraseThunks'
import { hydratePhrases } from '../features/phrase/phraseSlice'
import { updateLearningLimit } from '../features/settings/settingsThunks'
import { createShow } from '../features/source/sourceThunks'
import { DataOperationsBlockedError, getPersistenceStatus } from './persistenceStatus'
import { store } from './store'

const db = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), transaction: vi.fn() }))
vi.mock('./db', () => ({ dbPromise: Promise.resolve(db) }))

// The blocked state intentionally lasts for the lifetime of this module instance.
it('blocks queued and future writes, restores and exports after unrecoverable divergence', async () => {
  const show = { id: 'a', title: 'A', seasons: [] }
  store.dispatch(
    hydratePhrases([
      {
        id: 'p',
        englishText: 'Hi',
        status: 'new',
        createdAt: '2026-01-01T00:00:00.000Z',
        statusChangedAt: '2026-01-01T00:00:00.000Z',
        source: { showTitle: 'A', seasonNumber: 1, episodeNumber: 1, timecodeMs: 0 },
      },
    ]),
  )
  const enqueueAll = () => [
    store.dispatch(createShow(show)),
    store.dispatch(removePhrase('p')),
    store.dispatch(updateLearningLimit(5)),
    store.dispatch(restoreBackup(createBackup([], 3, []))),
    store.dispatch(exportBackup()),
  ]
  db.get.mockRejectedValueOnce(new Error('Recovery read failed'))
  render(
    <Provider store={store}>
      <PersistenceGuard>Content</PersistenceGuard>
    </Provider>,
  )

  await act(async () => {
    const interrupted = createShow(show)(() => {
      throw new Error('Redux failed')
    }, store.getState)
    expect(getPersistenceStatus()).toBeNull()
    const queued = await Promise.allSettled([interrupted, ...enqueueAll()])
    const later = await Promise.allSettled(enqueueAll())
    for (const result of [...queued, ...later]) {
      expect(result).toMatchObject({
        status: 'rejected',
        reason: expect.any(DataOperationsBlockedError),
      })
    }
  })

  expect(db.put).toHaveBeenCalledOnce()
  expect(db.get).toHaveBeenCalledOnce()
  expect(db.transaction).not.toHaveBeenCalled()
  expect(getPersistenceStatus()).toBe('blocked')
  expect(screen.queryByText('Content')).toBeNull()
  expect(screen.getByRole('alert').textContent).toContain('Data was saved')
  expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy()
  cleanup()
})
