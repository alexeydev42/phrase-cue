import { DataOperationsBlockedError, getPersistenceStatus } from './persistenceStatus'

let pendingOperation: Promise<unknown> = Promise.resolve()

export const enqueueDataOperation = <T>(operation: () => Promise<T>): Promise<T> => {
  const result = pendingOperation.then(() => {
    if (getPersistenceStatus() === 'blocked') throw new DataOperationsBlockedError()
    return operation()
  })

  pendingOperation = result.catch(() => {})

  return result
}
