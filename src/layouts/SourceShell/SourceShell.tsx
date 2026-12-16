import { Outlet, useParams } from 'react-router'
import { Header } from '../../components/Header/Header'
import { AuthorFooter } from '../../components/AuthorFooter/AuthorFooter'

import styles from './SourceShell.module.css'

export const SourceShell = () => {
  const { showId, seasonId, episodeId } = useParams()
  // Dialogs, selected files and pending UI belong to the target, not the history entry.
  const target = JSON.stringify([showId, seasonId, episodeId])

  return (
    <div className={styles.shell}>
      <Header />
      <main className={styles.main}>
        <Outlet key={target} />
      </main>
      <AuthorFooter />
    </div>
  )
}
