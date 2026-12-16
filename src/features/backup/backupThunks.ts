import type { AppDispatch, RootState } from '../../app/store'
import { enqueueDataOperation } from '../../app/dataOperationQueue'
import { synchronizeCommittedData } from '../../app/persistenceStatus'
import { backupRestored } from './backupActions'
import { selectPhrases } from '../phrase/phraseSlice'
import { selectLearningLimit } from '../settings/settingsSlice'
import { selectActiveEpisodeId, selectShows } from '../source/sourceSlice'
import { saveActiveEpisodeId } from '../source/sourceStorage'
import { createBackup, type PhraseCueBackup } from './backup'
import { loadRestoredData, replaceBackupData } from './backupStorage'

export const restoreBackup = (backup: PhraseCueBackup) => {
  return (dispatch: AppDispatch, getState: () => RootState) => {
    return enqueueDataOperation(async () => {
      await replaceBackupData(backup)
      // The restore is committed even if Redux and its subscribers never run.
      // When Redux clears a selection, the subscription repeats this idempotent cleanup.
      saveActiveEpisodeId(null)

      await synchronizeCommittedData(
        backup,
        (data) => dispatch(backupRestored(data)),
        (data) => {
          const state = getState()
          return (
            selectShows(state) === data.shows &&
            selectActiveEpisodeId(state) === null &&
            selectPhrases(state) === data.phrases &&
            selectLearningLimit(state) === data.settings.learningLimit
          )
        },
        () => loadRestoredData(),
      )
    })
  }
}

export const exportBackup = () => {
  return (_dispatch: AppDispatch, getState: () => RootState) => {
    return enqueueDataOperation(async () => {
      const state = getState()

      return JSON.stringify(
        createBackup(selectPhrases(state), selectLearningLimit(state), selectShows(state)),
        null,
        2,
      )
    })
  }
}
