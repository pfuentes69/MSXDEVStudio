/**
 * The desktop's sheet import on its own (`SheetImportDialog.vue` with no
 * destination and no target): cut a sheet into a new tileset, map, animated
 * tiles, meta-tiles or sprites, as the desktop Resources panel's "Import
 * sheet…" opens it. Files it creates are written through the bridge and open
 * in VS Code; the panel's document is the project file, which it never
 * changes. Closing the dialog closes the panel.
 */

import { h } from 'vue'
import SheetImportDialog from '../../../../src/renderer/src/components/SheetImportDialog.vue'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'
import { probeSheetImport } from './probes'

let sheetImport: VueEditorState['sheetImport']

function stateOf(): VueEditorState {
  // The dialog is up when its destination picker is: the select offering every kind.
  const open = [...document.querySelectorAll<HTMLSelectElement>('select')].some((select) => [...select.options].some((option) => option.value === 'sprites'))
  return { ...commonState(), loading: false, error: null, text: '', sheetImport, sheetDialog: { open, destinationLocked: false, targetLocked: false, target: '' } }
}

async function main(): Promise<void> {
  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (message.op === 'sheetImportNew') sheetImport = await probeSheetImport(null, message.destination, message.name)
    if (message.op === 'closeDialog') document.querySelector<HTMLButtonElement>('header button.close, header button[title="Close"]')?.click()
    post({ type: 'state', state: stateOf() })
  }
  const component = { render: () => h(SheetImportDialog, { destination: null, target: null, onClose: () => post({ type: 'close' }) }) }
  const { app } = await mountEditor({ component, onTest })
  app.mount('#app')
  post({ type: 'state', state: stateOf() })
}

void main()
