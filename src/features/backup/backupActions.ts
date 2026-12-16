import { createAction } from '@reduxjs/toolkit'
import type { PhraseCueBackup } from './backup'

export const backupRestored = createAction<PhraseCueBackup>('backup/restored')
