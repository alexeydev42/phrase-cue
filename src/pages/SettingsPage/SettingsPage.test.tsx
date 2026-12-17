// @vitest-environment jsdom

import { configureStore, type Middleware } from '@reduxjs/toolkit'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Provider } from 'react-redux'

import { phraseReducer } from '../../features/phrase/phraseSlice'
import { settingsReducer } from '../../features/settings/settingsSlice'
import { hydrateShows, setActiveEpisodeId, sourceReducer } from '../../features/source/sourceSlice'
import type { Show } from '../../features/source/sourceTypes'
import { SettingsPage } from './SettingsPage'
import { ThemeSync } from '../../features/settings/ThemeSync'

import { createBackup } from '../../features/backup/backup'
import { loadRestoredData, replaceBackupData } from '../../features/backup/backupStorage'
import { backupRestored } from '../../features/backup/backupActions'
import { DataOperationsBlockedError, setPersistenceStatus } from '../../app/persistenceStatus'
import { PersistenceGuard } from '../../components/PersistenceGuard/PersistenceGuard'
import { version } from '../../../package.json'

vi.mock('../../app/db', () => ({ dbPromise: Promise.resolve({}) }))
vi.mock('../../features/settings/settingsStorage', () => ({
  saveLearningLimit: vi.fn(),
  loadLearningLimit: vi.fn(),
}))

vi.mock('../../features/backup/backupStorage', () => ({
  replaceBackupData: vi.fn(),
  loadRestoredData: vi.fn(),
}))

const mockedReplaceBackup = vi.mocked(replaceBackupData)

const renderSettings = (middleware?: Middleware) => {
  const store = configureStore({
    middleware: (defaults) => (middleware ? defaults().concat(middleware) : defaults()),
    reducer: {
      phrase: phraseReducer,
      settings: settingsReducer,
      source: sourceReducer,
    },
  })

  const view = render(
    <Provider store={store}>
      <ThemeSync />
      <PersistenceGuard>
        <SettingsPage />
      </PersistenceGuard>
    </Provider>,
  )

  return { store, ...view }
}

const addThemeColorMeta = () => {
  const meta = document.createElement('meta')
  meta.name = 'theme-color'
  document.head.append(meta)
  return meta
}

const selectBackupFile = (container: HTMLElement, content: string) => {
  const input = container.querySelector('input[type="file"]')

  if (!input) {
    throw new Error('Backup file input not found')
  }

  const file = new File([content], 'backup.json', {
    type: 'application/json',
  })

  Object.defineProperty(file, 'text', {
    value: async () => content,
  })

  fireEvent.change(input, {
    target: { files: [file] },
  })
}

beforeEach(() => {
  localStorage.clear()

  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )

  mockedReplaceBackup.mockReset()
  mockedReplaceBackup.mockResolvedValue(undefined)

  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }

  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})

afterEach(() => {
  cleanup()
  setPersistenceStatus(null)
  vi.restoreAllMocks()
  delete document.documentElement.dataset.theme
  vi.unstubAllGlobals()
  document.querySelector('meta[name="theme-color"]')?.remove()
})

describe('SettingsPage', () => {
  it('renders English UI by default', () => {
    renderSettings()
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
  })

  it('shows the author, version and external links', () => {
    renderSettings()

    expect(screen.getByRole('heading', { name: 'About PhraseCue' })).toBeTruthy()
    expect(screen.getByText('Developed by Alexey Surkov')).toBeTruthy()
    expect(screen.getByText(`v${version}`)).toBeTruthy()

    const portfolio = screen.getByRole('link', { name: 'Portfolio' })
    const github = screen.getByRole('link', { name: 'GitHub' })

    expect(portfolio.getAttribute('href')).toBe('https://alexeydev42.com/')
    expect(github.getAttribute('href')).toBe('https://github.com/alexeydev42')
    expect(portfolio.getAttribute('target')).toBe('_blank')
    expect(github.getAttribute('target')).toBe('_blank')
  })

  it('translates author details into Russian', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))

    expect(screen.getByRole('heading', { name: 'О приложении' })).toBeTruthy()
    expect(screen.getByText('Разработал Алексей Сурков')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Портфолио' })).toBeTruthy()
  })

  it('switches the interface language to Russian', () => {
    const { store } = renderSettings()
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))

    expect(screen.getByRole('heading', { name: 'Настройки' })).toBeTruthy()
    expect(store.getState().settings.language).toBe('ru')
    expect(localStorage.getItem('phrase-cue-language')).toBe('ru')
  })

  it('applies and persists the selected dark theme', () => {
    const { store } = renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))

    expect(store.getState().settings.theme).toBe('dark')
    expect(localStorage.getItem('phrase-cue-theme')).toBe('dark')
    expect(screen.getByRole('button', { name: 'Dark', pressed: true })).toBeTruthy()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('applies and persists the selected system theme after dark', () => {
    const { store } = renderSettings()

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')

    fireEvent.click(screen.getByRole('button', { name: 'System' }))

    expect(store.getState().settings.theme).toBe('system')
    expect(localStorage.getItem('phrase-cue-theme')).toBe('system')
    expect(screen.getByRole('button', { name: 'System', pressed: true })).toBeTruthy()
    expect(document.documentElement.dataset.theme).toBe('system')
  })

  it('updates the browser theme color when switching themes', () => {
    const meta = addThemeColorMeta()
    renderSettings()

    expect(meta.content).toBe('#f5f7fa')

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(meta.content).toBe('#17212b')

    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(meta.content).toBe('#f5f7fa')
  })

  it('updates the browser theme color when system preference changes', () => {
    const meta = addThemeColorMeta()

    let onChange: (() => void) | undefined

    const mediaQuery = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn((_event: string, listener: () => void) => {
        onChange = listener
      }),
      removeEventListener: vi.fn(),
    }

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => mediaQuery),
    )

    renderSettings()
    expect(meta.content).toBe('#f5f7fa')

    mediaQuery.matches = true
    onChange?.()

    expect(meta.content).toBe('#17212b')
  })
})

describe('Settings backup UI', () => {
  const success = 'Backup restored successfully.'

  const confirmRestore = async (container: HTMLElement) => {
    selectBackupFile(container, JSON.stringify(createBackup([], 10, [])))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  }

  it('updates the existing live region only after closing the dialog', async () => {
    const { container } = renderSettings()
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    const close = HTMLDialogElement.prototype.close
    let textBeforeClose: string | null = null
    vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
      this: HTMLDialogElement,
    ) {
      textBeforeClose = status.textContent
      close.call(this)
    })

    await confirmRestore(container)
    expect(await screen.findByText(success)).toBe(status)
    expect(textBeforeClose).toBe('')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('waits for persistence and Redux recovery even when the limit stays the same', async () => {
    let interrupt = true
    const { container } = renderSettings(() => (next) => (action) => {
      if (interrupt && backupRestored.match(action)) {
        interrupt = false
        throw new Error('Redux update interrupted')
      }
      return next(action)
    })
    let commit!: () => void
    let recover!: () => void
    mockedReplaceBackup.mockReturnValueOnce(new Promise((resolve) => (commit = resolve)))
    vi.mocked(loadRestoredData).mockReturnValueOnce(
      new Promise((resolve) => {
        recover = () => resolve(createBackup([], 10, []))
      }),
    )

    await confirmRestore(container)
    await waitFor(() => expect(mockedReplaceBackup).toHaveBeenCalledOnce())
    expect(screen.queryByText(success)).toBeNull()
    commit()
    await waitFor(() => expect(loadRestoredData).toHaveBeenCalledOnce())
    expect(screen.queryByText(success)).toBeNull()
    recover()
    expect(await screen.findByText(success)).toBe(screen.getByRole('status'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mockedReplaceBackup).toHaveBeenCalledOnce()
  })

  it('translates the confirmation and clears it on the next file selection', async () => {
    const { container } = renderSettings()
    await confirmRestore(container)
    await screen.findByText(success)
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))
    expect(screen.getByRole('status').textContent).toBe('Резервная копия успешно восстановлена.')
    selectBackupFile(container, '{invalid')
    expect(screen.getByRole('status').textContent).toBe('')
    await screen.findByRole('alert')
  })

  it('clears the confirmation when export starts', async () => {
    const { container } = renderSettings()
    await confirmRestore(container)
    await screen.findByText(success)
    vi.stubGlobal('URL', {
      createObjectURL: () => {
        throw new Error('Download unavailable')
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    expect(screen.queryByText(success)).toBeNull()
    await screen.findByRole('alert')
  })

  it('keeps the active episode warning alongside the confirmation', async () => {
    const { container } = renderSettings()
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('denied')
    })
    await confirmRestore(container)
    await screen.findByText(success)
    expect(screen.getByText(/active episode may not be remembered/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('status').textContent).toBe(success)
  })

  it('suppresses the local restore error when the thunk rejects with DataOperationsBlockedError', async () => {
    const { container } = renderSettings()
    mockedReplaceBackup.mockRejectedValueOnce(new DataOperationsBlockedError())
    await confirmRestore(container)
    await waitFor(() => expect(mockedReplaceBackup).toHaveBeenCalledOnce())
    expect(screen.queryByText(success)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('rejects an invalid backup without changing data', async () => {
    const { store, container } = renderSettings()
    const previousState = store.getState()

    selectBackupFile(container, '{invalid')

    expect(await screen.findByText('Invalid backup file')).toBeTruthy()
    expect(screen.getByText('Nothing was changed.')).toBeTruthy()
    expect(screen.queryByText(success)).toBeNull()

    expect(store.getState()).toEqual(previousState)
    expect(mockedReplaceBackup).not.toHaveBeenCalled()
  })

  it('requires confirmation before restoring', async () => {
    const { store, container } = renderSettings()
    const backup = createBackup([], 5, [])

    selectBackupFile(container, JSON.stringify(backup))

    expect(await screen.findByRole('dialog', { name: 'Restore backup?' })).toBeTruthy()

    expect(mockedReplaceBackup).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(success)).toBeNull()

    expect(mockedReplaceBackup).not.toHaveBeenCalled()
    expect(store.getState().settings.learningLimit).toBe(10)
  })

  it('restores Learning limit after confirmation', async () => {
    const { store, container } = renderSettings()
    const backup = createBackup([], 5, [])

    selectBackupFile(container, JSON.stringify(backup))

    expect(await screen.findByRole('dialog', { name: 'Restore backup?' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))

    await waitFor(() => {
      expect(mockedReplaceBackup).toHaveBeenCalledWith(backup)
      expect(store.getState().settings.learningLimit).toBe(5)
    })

    expect(screen.getByRole('spinbutton')).toHaveProperty('value', '5')
    expect(await screen.findByText(success)).toBe(screen.getByRole('status'))
    expect(store.getState().phrase.phrases).toEqual([])
  })

  it('restores shows and subtitle cues after confirmation', async () => {
    const { store, container } = renderSettings()
    const oldShows: Show[] = [{ id: 'old-show', title: 'Old show', seasons: [] }]
    const shows: Show[] = [
      {
        id: 'show-1',
        title: 'Friends',
        seasons: [
          {
            id: 'season-1',
            number: 1,
            episodes: [
              {
                id: 'episode-1',
                number: 1,
                cues: [
                  {
                    id: 'cue-1',
                    startMs: 1000,
                    endMs: 3000,
                    text: 'How are you?',
                  },
                ],
              },
            ],
          },
        ],
      },
    ]
    const backup = createBackup([], 5, shows)

    store.dispatch(hydrateShows(oldShows))
    store.dispatch(setActiveEpisodeId('old-episode'))

    selectBackupFile(container, JSON.stringify(backup))

    await screen.findByRole('dialog', { name: 'Restore backup?' })
    expect(mockedReplaceBackup).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))

    await waitFor(() => {
      expect(mockedReplaceBackup).toHaveBeenCalledWith(backup)
      expect(store.getState().source.shows).toEqual(shows)
      expect(store.getState().source.activeEpisodeId).toBeNull()
      expect(store.getState().settings.learningLimit).toBe(5)
    })
  })

  it('rejects a backup with invalid subtitle data before confirmation', async () => {
    const { store, container } = renderSettings()
    const previousState = store.getState()
    const invalidBackup = createBackup([], 5, [
      {
        id: 'show-1',
        title: 'Friends',
        seasons: [
          {
            id: 'season-1',
            number: 1,
            episodes: [
              {
                id: 'episode-1',
                number: 1,
                cues: [{ id: 'cue-1', startMs: 3000, endMs: 1000, text: 'Invalid cue' }],
              },
            ],
          },
        ],
      },
    ])

    selectBackupFile(container, JSON.stringify(invalidBackup))

    expect(await screen.findByText('Invalid backup file')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Restore backup?' })).toBeNull()
    expect(mockedReplaceBackup).not.toHaveBeenCalled()
    expect(store.getState()).toEqual(previousState)
  })

  it('keeps the confirmation open when persistence fails', async () => {
    const { store, container } = renderSettings()
    const backup = createBackup([], 5, [])
    const previousState = store.getState()

    mockedReplaceBackup.mockRejectedValueOnce(new Error('Storage failed'))

    selectBackupFile(container, JSON.stringify(backup))

    expect(await screen.findByRole('dialog', { name: 'Restore backup?' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))

    expect(
      await screen.findByText('Could not restore the backup. Nothing was changed.'),
    ).toBeTruthy()

    expect(store.getState()).toEqual(previousState)
    expect(screen.queryByText(success)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText(success)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
