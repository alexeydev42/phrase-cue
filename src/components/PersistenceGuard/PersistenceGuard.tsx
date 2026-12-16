import { useSyncExternalStore, type ReactNode } from 'react'
import {
  getPersistenceStatus,
  setPersistenceStatus,
  subscribeToPersistenceStatus,
} from '../../app/persistenceStatus'
import { useTranslation } from '../../i18n/useTranslation'
import { Button } from '../Button/Button'
import styles from './PersistenceGuard.module.css'

export const PersistenceGuard = ({ children }: { children: ReactNode }) => {
  const status = useSyncExternalStore(subscribeToPersistenceStatus, getPersistenceStatus)
  const t = useTranslation()

  if (status === 'blocked') {
    return (
      <main className={styles.notice}>
        <p role='alert'>{t.persistence.blocked}</p>
        <Button variant='primary' onClick={() => window.location.reload()}>
          {t.persistence.reload}
        </Button>
      </main>
    )
  }

  return (
    <>
      {status === 'activeEpisodeWarning' && (
        <aside className={styles.notice}>
          <p role='status'>{t.persistence.activeWarning}</p>
          <Button variant='secondary' onClick={() => setPersistenceStatus(null)}>
            {t.persistence.dismiss}
          </Button>
        </aside>
      )}
      {children}
    </>
  )
}
