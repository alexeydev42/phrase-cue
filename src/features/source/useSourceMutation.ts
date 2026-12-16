import { useLayoutEffect, useRef, useState } from 'react'
import { DataOperationsBlockedError } from '../../app/persistenceStatus'

export const useSourceMutation = () => {
  const [phase, setPhase] = useState<'pending' | 'failed' | null>(null)
  const current = useRef<symbol | null>(null)

  // A committed write may outlive its page. Only the initiating page may navigate.
  useLayoutEffect(
    () => () => {
      current.current = null
    },
    [],
  )

  const run = async (operation: () => Promise<boolean>) => {
    if (current.current) return false
    const request = Symbol()
    current.current = request
    setPhase('pending')
    try {
      const applied = await operation()
      if (current.current !== request) return false
      setPhase(null)
      return applied
    } catch (error) {
      if (current.current === request && !(error instanceof DataOperationsBlockedError)) {
        setPhase('failed')
      }
      return false
    } finally {
      if (current.current === request) current.current = null
    }
  }

  return {
    run,
    pending: phase === 'pending',
    failed: phase === 'failed',
    clearError: () => setPhase(null),
  }
}
