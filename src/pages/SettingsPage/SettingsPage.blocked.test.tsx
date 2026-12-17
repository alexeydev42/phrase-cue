// @vitest-environment jsdom

import { configureStore, type Middleware } from '@reduxjs/toolkit'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { afterEach, expect, it, vi } from 'vitest'
import { getPersistenceStatus } from '../../app/persistenceStatus'
import { PersistenceGuard } from '../../components/PersistenceGuard/PersistenceGuard'
import { createBackup } from '../../features/backup/backup'
import { backupRestored } from '../../features/backup/backupActions'
import { loadRestoredData, replaceBackupData } from '../../features/backup/backupStorage'
import { phraseReducer } from '../../features/phrase/phraseSlice'
import { settingsReducer } from '../../features/settings/settingsSlice'
import { sourceReducer } from '../../features/source/sourceSlice'
import { SettingsPage } from './SettingsPage'

vi.mock('../../app/db', () => ({ dbPromise: Promise.resolve({}) }))
vi.mock('../../features/backup/backupStorage', () => ({
  replaceBackupData: vi.fn(),
  loadRestoredData: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// Keep this test isolated because blocked lasts for the lifetime of the module.
it('replaces settings with the global alert when Redux and recovery fail after commit', async () => {
  const interrupt: Middleware = () => (next) => (action) => {
    if (backupRestored.match(action)) throw new Error('Redux update failed')
    return next(action)
  }
  const store = configureStore({
    reducer: { source: sourceReducer, settings: settingsReducer, phrase: phraseReducer },
    middleware: (defaults) => defaults().concat(interrupt),
  })
  vi.mocked(replaceBackupData).mockResolvedValueOnce(undefined)
  vi.mocked(loadRestoredData).mockRejectedValueOnce(new Error('Recovery read failed'))
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  const { container } = render(
    <Provider store={store}>
      <PersistenceGuard>
        <SettingsPage />
      </PersistenceGuard>
    </Provider>,
  )
  const backup = createBackup([], 5, [])
  const status = screen.getByRole('status')
  const input = container.querySelector('input[type="file"]')!
  fireEvent.change(input, { target: { files: [{ text: async () => JSON.stringify(backup) }] } })
  expect(getPersistenceStatus()).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Data was saved, but the app could not update. Reload the page to continue.',
  )
  expect(replaceBackupData).toHaveBeenCalledExactlyOnceWith(backup)
  expect(loadRestoredData).toHaveBeenCalledOnce()
  expect(getPersistenceStatus()).toBe('blocked')
  expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy()
  expect(status.textContent).toBe('')
  expect(status.isConnected).toBe(false)
  expect(screen.queryByText('Backup restored successfully.')).toBeNull()
})
