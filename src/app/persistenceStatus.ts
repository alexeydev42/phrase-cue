type PersistenceStatus = 'activeEpisodeWarning' | 'blocked' | null

// A failed Redux dispatch must not prevent the queue or the UI from seeing a fatal error.
let status: PersistenceStatus = null
const listeners = new Set<() => void>()

export const getPersistenceStatus = () => status

export const subscribeToPersistenceStatus = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const setPersistenceStatus = (next: PersistenceStatus) => {
  if (status === 'blocked' || status === next) return
  status = next
  listeners.forEach((listener) => listener())
}

export class DataOperationsBlockedError extends Error {
  constructor(cause?: unknown) {
    super('Data synchronization failed. Reload required.', { cause })
  }
}

// Only call after commit, inside the queued operation. Recovery never repeats the write.
export const synchronizeCommittedData = async <T>(
  committed: T,
  apply: (data: T) => void,
  matches: (data: T) => boolean,
  reload: () => Promise<T>,
  beforeBlock?: () => void,
) => {
  const tryApply = (data: T) => {
    try {
      apply(data)
    } catch (error) {
      // A subscriber may have thrown after the reducer applied the entire snapshot.
      if (!matches(data)) throw error
      return
    }
    if (!matches(data)) throw new Error('Redux did not apply the committed data')
  }

  try {
    tryApply(committed)
  } catch {
    try {
      tryApply(await reload())
    } catch (error) {
      try {
        beforeBlock?.()
      } catch {
        // A cleanup error must never prevent blocking or mask the recovery failure.
      }
      setPersistenceStatus('blocked')
      throw new DataOperationsBlockedError(error)
    }
  }
}
