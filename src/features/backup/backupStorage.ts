import { dbPromise } from '../../app/db'
import { createBackup, type PhraseCueBackup } from './backup'

export const replaceBackupData = async (backup: PhraseCueBackup): Promise<void> => {
  const db = await dbPromise
  const transaction = db.transaction(['source', 'phrases', 'settings'], 'readwrite')

  await Promise.all([
    transaction.objectStore('source').put(backup.shows, 'shows'),
    transaction.objectStore('phrases').put(backup.phrases, 'items'),
    transaction.objectStore('settings').put(backup.settings.learningLimit, 'learningLimit'),
    transaction.done,
  ])
}

export const loadRestoredData = async (): Promise<PhraseCueBackup> => {
  const db = await dbPromise
  const transaction = db.transaction(['source', 'phrases', 'settings'], 'readonly')
  const [shows, phrases, limit] = await Promise.all([
    transaction.objectStore('source').get('shows'),
    transaction.objectStore('phrases').get('items'),
    transaction.objectStore('settings').get('learningLimit'),
    transaction.done,
  ])
  if (!shows || !phrases || limit === undefined) throw new Error('Missing restored data')
  return createBackup(phrases, limit, shows)
}
