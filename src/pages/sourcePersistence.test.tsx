// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { createMemoryRouter, HashRouter, MemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { store } from '../app/store'
import { setLanguage } from '../features/settings/settingsSlice'
import { hydrateShows } from '../features/source/sourceSlice'

const { put } = vi.hoisted(() => ({ put: vi.fn() }))
vi.mock('../app/db', () => ({ dbPromise: Promise.resolve({ put }) }))

const showPath = '/episode/shows/a'
const seasonPath = showPath + '/seasons/s'
const episode = { id: 'e', number: 1, cues: [] }
const season = { id: 's', number: 1, episodes: [episode] }
const show = { id: 'a', title: 'Test show', seasons: [season] }

const openPage = (path: string) =>
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </Provider>,
  )

const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  put.mockReset()
  store.dispatch(hydrateShows([show]))
  store.dispatch(setLanguage('en'))
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  ['/episode/shows/new', 'Show title', 'My show', 'Save show', 'My show'],
  [showPath + '/seasons/new', 'Season number', '2', 'Save season', 'Test show'],
])(
  'keeps form input on failure and navigates after retry at %s',
  async (path, label, value, submit, destination) => {
    put.mockRejectedValueOnce(new Error('abort'))
    openPage(path)
    const field = screen.getByLabelText(label)
    fireEvent.change(field, { target: { value } })
    fireEvent.click(button(submit))
    expect(button(submit)).toHaveProperty('disabled', true)
    fireEvent.click(button(submit))
    expect((await screen.findByRole('alert')).textContent).toContain('Could not save')
    expect(field).toHaveProperty('value', value)
    expect(put).toHaveBeenCalledOnce()
    fireEvent.click(button(submit))
    await screen.findByRole('heading', { name: destination, level: 1 })
    expect(put).toHaveBeenCalledTimes(2)
  },
)

it.each([
  [showPath, 'Delete show', 'Shows'],
  [seasonPath, 'Delete season', 'Test show'],
  [seasonPath + '/episodes/e', 'Delete episode', 'Season 1'],
])('keeps the confirmation open after failed deletion at %s', async (path, label, destination) => {
  put.mockRejectedValueOnce(new Error('abort'))
  openPage(path)
  fireEvent.click(button(label))
  fireEvent.click(button('Delete'))
  expect(button('Delete')).toHaveProperty('disabled', true)
  expect((await screen.findByRole('alert')).textContent).toContain('Could not delete')
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(store.getState().source.shows).toEqual([show])
  fireEvent.click(button('Delete'))
  await screen.findByRole('heading', { name: destination, level: 1 })
  expect(put).toHaveBeenCalledTimes(2)
})

it('preserves the manual file number after a rejected batch and reports only committed episodes', async () => {
  store.dispatch(setLanguage('ru'))
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello'
  const files = [
    { name: 'S01E02.srt', text: async () => srt },
    { name: 'manual.srt', text: async () => srt },
    { name: 'bad.srt', text: async () => 'invalid' },
  ]
  const { container } = openPage(seasonPath + '/import')
  const picker = container.querySelector('input[type="file"]')!
  fireEvent.change(picker, { target: { files } })
  const number = await screen.findByRole('spinbutton')
  fireEvent.change(number, { target: { value: '3' } })

  let reject!: (error: Error) => void
  put.mockReturnValueOnce(
    new Promise<void>((_, fail) => {
      reject = fail
    }),
  )
  const submit = button('Импортировать корректные файлы')
  fireEvent.click(submit)
  await waitFor(() => expect(put).toHaveBeenCalledOnce())
  expect(submit).toHaveProperty('disabled', true)
  expect(picker).toHaveProperty('disabled', true)
  expect(number).toHaveProperty('disabled', true)
  expect(screen.queryByText('Импорт завершён')).toBeNull()
  expect(store.getState().source.shows).toEqual([show])
  reject(new Error('abort'))
  expect((await screen.findByRole('alert')).textContent).toContain('Не удалось сохранить эпизоды')
  expect(number).toHaveProperty('value', '3')
  expect(screen.queryByText('Импорт завершён')).toBeNull()

  fireEvent.click(submit)
  await screen.findByText('Импорт завершён')
  expect(screen.getByText('Импортировано эпизодов: 2')).toBeTruthy()
  expect(screen.getByText('Пропущено файлов: 1')).toBeTruthy()
  expect(put).toHaveBeenCalledTimes(2)
  expect(store.getState().source.shows[0].seasons[0].episodes.map((item) => item.number)).toEqual([
    1, 2, 3,
  ])
})

it('does not navigate back to a submitted form after the user leaves', async () => {
  let finish!: () => void
  put.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve
    }),
  )
  openPage('/episode/shows/new')
  fireEvent.change(screen.getByLabelText('Show title'), { target: { value: 'Another show' } })
  fireEvent.click(button('Save show'))
  fireEvent.click(screen.getByRole('link', { name: 'Shows' }))
  await screen.findByRole('heading', { name: 'Shows' })
  await act(async () => {
    finish()
  })
  expect(screen.getByRole('heading', { name: 'Shows' })).toBeTruthy()
  expect(screen.getByText('Another show')).toBeTruthy()
})

const s2 = { id: 's2', number: 2, episodes: [{ ...episode, id: 'e2', number: 2 }] }
const secondPath = showPath + '/seasons/s2'

function openWithHistory(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] })
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  )
  return {
    go: (to: string) => act(() => router.navigate(to)),
    back: () => act(() => router.navigate(-1)),
  }
}

function openTwoSeasons(path: string) {
  store.dispatch(hydrateShows([{ ...show, seasons: [season, s2] }]))
  return openWithHistory(path)
}

function holdWrite() {
  let finish!: () => void
  put.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve
    }),
  )
  return () =>
    act(async () => {
      finish()
    })
}

it.each([
  [showPath, '/episode/shows/b', 'Delete show', 'Other show'],
  [seasonPath + '/episodes/e', seasonPath + '/episodes/e2', 'Delete episode', 'Episode 2'],
])(
  'F-01 closes the confirmation when leaving %s for another target',
  async (from, to, label, title) => {
    store.dispatch(
      hydrateShows([
        { ...show, seasons: [{ ...season, episodes: [episode, ...s2.episodes] }] },
        { ...show, id: 'b', title: 'Other show' },
      ]),
    )
    const { go } = openWithHistory(from)
    fireEvent.click(button(label))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await go(to)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(put).not.toHaveBeenCalled()
  },
)

it('F-01 closes the old confirmation while deleting S2 and returning to S1', async () => {
  const { go, back } = openTwoSeasons(seasonPath)
  await go(secondPath)
  const finish = holdWrite()
  fireEvent.click(button('Delete season'))
  fireEvent.click(button('Delete'))
  await waitFor(() => expect(put).toHaveBeenCalledOnce())
  await back()
  expect.soft(screen.queryByRole('dialog')).toBeNull()
  await finish()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Season 1')
  const stale = screen.queryByRole('button', { name: 'Delete' })
  if (stale) {
    await act(async () => {
      fireEvent.click(stale)
    })
  }
  expect.soft(store.getState().source.shows[0].seasons).toEqual([season])
  expect(put).toHaveBeenCalledOnce()
})

const importPath = seasonPath + '/import'
async function pendingImport() {
  const finish = holdWrite()
  const file = { name: 'S01E03.srt', text: async () => '1\n00:00:01,000 --> 00:00:02,000\nHello' }
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })
  await waitFor(() => expect(button('Import valid files')).toHaveProperty('disabled', false))
  fireEvent.click(button('Import valid files'))
  await waitFor(() => expect(put).toHaveBeenCalledOnce())
  return finish
}

it('F-02A keeps a pending import through query changes without a second submission', async () => {
  const { go } = openTwoSeasons(importPath)
  const finish = await pendingImport()
  await go(importPath + '?view=1')
  expect.soft(button('Import valid files')).toHaveProperty('disabled', true)
  await finish()
  const retry = screen.queryByRole('button', { name: 'Import valid files' })
  if (retry) {
    await act(async () => {
      fireEvent.click(retry)
    })
  }
  expect.soft(put).toHaveBeenCalledOnce()
  expect
    .soft(store.getState().source.shows[0].seasons[0].episodes.map((e) => e.number))
    .toEqual([1, 3])
  expect(screen.getByText('Import complete')).toBeTruthy()
})

it('F-02B releases the form when returning to the earlier history entry', async () => {
  const { go, back } = openTwoSeasons(importPath)
  const finish = await pendingImport()
  await go(secondPath + '/import')
  await back()
  await finish()
  expect(document.querySelector('input[type=file]')).toHaveProperty('disabled', false)
  expect(screen.queryByText('S01E03.srt')).toBeNull()
  expect(put).toHaveBeenCalledOnce()
})

it('F-02C isolates import results between direct hashes with identical keys', async () => {
  window.history.replaceState(null, '', '#' + importPath)
  store.dispatch(hydrateShows([{ ...show, seasons: [season, s2] }]))
  render(
    <Provider store={store}>
      <HashRouter>
        <App />
      </HashRouter>
    </Provider>,
  )
  const finish = await pendingImport()
  await act(async () => {
    window.history.pushState(null, '', '#' + secondPath + '/import')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.getByText('Season 2')).toBeTruthy()
  await finish()
  expect.soft(screen.queryByText('Import complete')).toBeNull()
  expect.soft(screen.queryByText('S01E03.srt')).toBeNull()
  expect(document.querySelector('input[type=file]')).toHaveProperty('disabled', false)
  expect(
    store.getState().source.shows[0].seasons.map((s) => s.episodes.map((e) => e.number)),
  ).toEqual([[1, 3], [2]])
})
