// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPersistenceStatus, setPersistenceStatus } from '../../app/persistenceStatus'
import { store } from '../../app/store'
import { createBackup, parseBackupJson } from '../backup/backup'
import { exportBackup, restoreBackup } from '../backup/backupThunks'
import { hydrateShows, selectActiveEpisode, setActiveEpisodeId } from './sourceSlice'
import { loadActiveEpisodeId, subscribeToActiveEpisodePersistence } from './sourceStorage'
import {
  createSeason,
  createShow,
  deleteEpisode,
  deleteSeason,
  deleteShow,
  importEpisodes,
} from './sourceThunks'
import type { Show } from './sourceTypes'

const db = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), replace: vi.fn() }))
vi.mock('../../app/db', () => ({ dbPromise: Promise.resolve(db) }))
vi.mock('../backup/backupStorage', () => ({ replaceBackupData: db.replace }))

const first = { id: 'one', number: 1, cues: [{ id: 'cue', startMs: 1, endMs: 2, text: 'Hi' }] }
const second = { id: 'two', number: 2, cues: [] }
const season = { id: 's1', number: 1, episodes: [first, second] }
const show: Show = { id: 'a', title: 'A', seasons: [season] }
const other: Show = { id: 'b', title: 'B', seasons: [] }
const target = { showId: show.id, seasonId: season.id, episodeId: first.id }

beforeEach(() => {
  vi.resetAllMocks()
  store.dispatch(hydrateShows([show]))
  store.dispatch(setActiveEpisodeId(null))
  const unsubscribe = subscribeToActiveEpisodePersistence(store)
  store.dispatch(setActiveEpisodeId(first.id))
  return () => {
    unsubscribe()
    vi.restoreAllMocks()
    localStorage.clear()
    setPersistenceStatus(null)
  }
})

describe('queued source changes', () => {
  it.each([
    ['episode', deleteEpisode(target)],
    ['season', deleteSeason(target)],
    ['show', deleteShow(target)],
  ] as const)(
    'F-04 clears the selection when deleting the active %s with a duplicate ID elsewhere',
    async (kind, deletion) => {
      const duplicate = { ...season, id: 's2', number: 2, episodes: [{ ...first, number: 3 }] }
      const shows =
        kind === 'show'
          ? [show, { ...other, seasons: [duplicate] }]
          : [{ ...show, seasons: [season, duplicate] }]
      const backup = parseBackupJson(JSON.stringify(createBackup([], 8, shows)))
      if (!backup) throw new Error('Expected a valid v1 backup')
      await store.dispatch(restoreBackup(backup))
      store.dispatch(setActiveEpisodeId(first.id))
      expect(selectActiveEpisode(store.getState())).toEqual(first)
      await store.dispatch(deletion)
      expect(store.getState().source.shows.flatMap((s) => s.seasons)).toContainEqual(duplicate)
      expect.soft(selectActiveEpisode(store.getState())).toBeUndefined()
      expect.soft(store.getState().source.activeEpisodeId).toBeNull()
      expect(loadActiveEpisodeId()).toBeNull()
    },
  )

  it.each([
    ['episode', deleteEpisode(target)],
    ['season', deleteSeason(target)],
    ['show', deleteShow(target)],
  ] as const)('preserves a rejected %s deletion through the next write', async (_, deletion) => {
    db.put.mockRejectedValueOnce(new Error('abort'))
    await expect(store.dispatch(deletion)).rejects.toThrow('abort')
    await store.dispatch(createShow(other))
    expect(db.put).toHaveBeenLastCalledWith('source', [show, other], 'shows')
    expect(store.getState().source).toEqual({ shows: [show, other], activeEpisodeId: first.id })
    expect(loadActiveEpisodeId()).toBe(first.id)
    expect(parseBackupJson(await store.dispatch(exportBackup()))?.shows).toEqual([show, other])
  })

  it.each([
    ['episode', deleteEpisode(target)],
    ['season', deleteSeason(target)],
    ['show', deleteShow(target)],
  ] as const)('clears the active episode only after deleting its %s', async (_, deletion) => {
    let finish!: () => void
    db.put.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve
      }),
    )
    const write = store.dispatch(deletion)
    await vi.waitFor(() => expect(db.put).toHaveBeenCalledOnce())
    expect.soft(store.getState().source.activeEpisodeId).toBe(first.id)
    expect.soft(loadActiveEpisodeId()).toBe(first.id)
    finish()
    await write
    expect(store.getState().source.activeEpisodeId).toBeNull()
    expect(loadActiveEpisodeId()).toBeNull()
  })

  it('respects a new active selection made during an in-flight deletion', async () => {
    let finish!: () => void
    db.put.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve
      }),
    )
    const deletion = store.dispatch(deleteEpisode(target))
    await vi.waitFor(() => expect(db.put).toHaveBeenCalledOnce())
    store.dispatch(setActiveEpisodeId(second.id))
    finish()
    await deletion
    expect(store.getState().source.activeEpisodeId).toBe(second.id)
    expect(loadActiveEpisodeId()).toBe(second.id)
  })

  it('skips missing targets and empty imports without reporting success', async () => {
    const missing = { showId: 'gone', seasonId: 'gone', episodeId: 'gone' }
    for (const change of [
      deleteShow(missing),
      deleteSeason({ ...target, seasonId: 'gone' }),
      deleteEpisode({ ...target, episodeId: 'gone' }),
      createSeason({ ...missing, season }),
      importEpisodes({ ...missing, episodes: [first] }),
      importEpisodes({ ...target, episodes: [] }),
    ]) {
      await expect(store.dispatch(change)).resolves.toBe(false)
    }
    expect(db.put).not.toHaveBeenCalled()
  })

  it('writes one prepared batch and exports its cues only after commit', async () => {
    const extra = { ...season, id: 's2', episodes: [] }
    const add = store.dispatch(createSeason({ showId: show.id, season: extra }))
    const episodes = [
      { ...first, id: 'third' },
      { ...second, id: 'fourth' },
    ]
    const batch = { showId: show.id, seasonId: extra.id, episodes }
    db.put.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('abort'))
    const rejected = store.dispatch(importEpisodes(batch))
    await add
    await expect(rejected).rejects.toThrow('abort')
    expect(store.getState().source.shows[0].seasons[1].episodes).toEqual([])
    const retry = store.dispatch(importEpisodes(batch))
    const json = store.dispatch(exportBackup())
    await retry
    const saved = [{ ...show, seasons: [season, { ...extra, episodes }] }]
    expect(db.put).toHaveBeenCalledTimes(3)
    expect(db.put).toHaveBeenLastCalledWith('source', saved, 'shows')
    expect(parseBackupJson(await json)?.shows).toEqual(saved)
    expect(store.getState().source.activeEpisodeId).toBe(first.id)
  })

  it('applies queued changes to the restored library without writing the restore twice', async () => {
    let finish!: () => void
    db.replace.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve
      }),
    )
    const restoration = store.dispatch(restoreBackup(createBackup([], 7, [other])))
    await vi.waitFor(() => expect(db.replace).toHaveBeenCalledOnce())
    const stale = store.dispatch(deleteShow(target))
    const addition = store.dispatch(createSeason({ showId: other.id, season }))
    expect.soft(db.put).not.toHaveBeenCalled()
    finish()
    await restoration
    await expect(stale).resolves.toBe(false)
    await expect(addition).resolves.toBe(true)
    expect(db.put).toHaveBeenCalledOnce()
    expect(db.put).toHaveBeenCalledWith('source', [{ ...other, seasons: [season] }], 'shows')
    expect(loadActiveEpisodeId()).toBeNull()
  })

  it('does not repeat a committed write when a subscriber throws after Redux updated', async () => {
    const unsubscribe = store.subscribe(() => {
      throw new Error('subscriber')
    })
    try {
      await expect(store.dispatch(createShow(other))).resolves.toBe(true)
    } finally {
      unsubscribe()
    }
    expect(store.getState().source.shows).toEqual([show, other])
    expect(db.put).toHaveBeenCalledOnce()
    expect(db.get).not.toHaveBeenCalled()
  })

  it('F-05 clears the warning when the subscription retries a failed restore cleanup', async () => {
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('denied')
    })
    await store.dispatch(restoreBackup(createBackup([], 4, [show])))
    expect(remove).toHaveBeenCalledTimes(2)
    expect(store.getState().source.activeEpisodeId).toBeNull()
    expect(loadActiveEpisodeId()).toBeNull()
    expect(getPersistenceStatus()).toBeNull()
  })

  it('F-05 finishes restoration and allows export when localStorage cleanup keeps failing', async () => {
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const backup = createBackup(
      [
        {
          id: 'p',
          englishText: 'Hi',
          status: 'new',
          createdAt: '2026-01-01T00:00:00.000Z',
          statusChangedAt: '2026-01-01T00:00:00.000Z',
          source: { showTitle: 'A', seasonNumber: 1, episodeNumber: 1, timecodeMs: 1 },
        },
      ],
      4,
      [show],
    )
    await store.dispatch(restoreBackup(backup))
    expect(getPersistenceStatus()).toBe('activeEpisodeWarning')
    expect(loadActiveEpisodeId()).toBe(first.id)
    expect(store.getState().source.activeEpisodeId).toBeNull()
    expect(parseBackupJson(await store.dispatch(exportBackup()))).toEqual(backup)
    expect(db.replace).toHaveBeenCalledOnce()
    expect(db.put).not.toHaveBeenCalled()
    await store.dispatch(deleteShow(target))
    expect(store.getState().phrase.phrases).toEqual(backup.phrases)

    // Redux already has a null selection, so only the restore itself can retry cleanup.
    remove.mockRestore()
    await store.dispatch(restoreBackup(backup))
    expect(loadActiveEpisodeId()).toBeNull()
    expect(getPersistenceStatus()).toBeNull()
  })
})
