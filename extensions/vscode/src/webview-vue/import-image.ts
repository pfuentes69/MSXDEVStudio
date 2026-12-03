/**
 * The desktop's Import image dialog on its own (`ImportImageDialog.vue`,
 * `standalone`): a picture into a new tileset and the map that redraws it,
 * as the desktop Resources panel's "Import image…" opens it. It writes its
 * files through the bridge, so each lands on disk as an undoable VS Code edit;
 * the panel's document is the project file, which it never changes. Closing
 * the dialog closes the panel.
 */

import { h } from 'vue'
import ImportImageDialog from '../../../../src/renderer/src/components/ImportImageDialog.vue'
import type { HostToVue, VueEditorState } from '../core/vue-protocol'
import { commonState, mountEditor, post } from './common'

let importSaved: string | null = null

function stateOf(): VueEditorState {
  return { ...commonState(), loading: false, error: null, text: '', importSaved }
}

/** Waits for `probe` to answer, as the dialog works in its worker. */
async function until<T>(probe: () => T | null | undefined, what: string): Promise<T> {
  const started = Date.now()
  for (;;) {
    const value = probe()
    if (value) return value
    if (Date.now() - started > 15000) throw new Error(`no ${what} within 15 s`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/**
 * Test hook: the dialog as a person uses it — pick a picture (`width` × 16,
 * red then green), name it, press Create tileset — and report the line it shows.
 */
async function importPicture(name: string, width: number): Promise<string> {
  const canvas = new OffscreenCanvas(width, 16)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(0, 0, 8, 16)
  ctx.fillStyle = '#00ff00'
  ctx.fillRect(8, 0, width - 8, 16)
  const file = new File([await canvas.convertToBlob({ type: 'image/png' })], `${name}.png`, { type: 'image/png' })
  const picker = await until(() => document.querySelector<HTMLInputElement>('input[type=file]'), 'image picker')
  const files = new DataTransfer()
  files.items.add(file)
  picker.files = files.files
  picker.dispatchEvent(new Event('change'))
  // The button stays enabled on the previous picture's result while this one converts: wait for this one's size.
  await until(() => [...document.querySelectorAll('td')].some((cell) => cell.textContent?.trim() === `${width} × 16`), `the ${width} × 16 conversion`)
  const field = await until(() => document.querySelector<HTMLInputElement>('footer input[type=text]'), '"Save as" field')
  field.value = name
  field.dispatchEvent(new Event('input'))
  const create = await until(
    () => [...document.querySelectorAll<HTMLButtonElement>('footer button')].find((button) => button.textContent?.trim() === 'Create tileset' && !button.disabled),
    'enabled Create tileset button (the conversion)'
  )
  const before = document.querySelector('.saved')?.textContent ?? ''
  create.click()
  return until(() => {
    const line = document.querySelector('.saved')?.textContent ?? ''
    return line && line !== before ? line : null
  }, 'saved line')
}

async function main(): Promise<void> {
  const onTest = async (message: Extract<HostToVue, { type: 'test' }>): Promise<void> => {
    if (message.op === 'importPicture') {
      importSaved = null
      try {
        importSaved = await importPicture(message.name, message.width)
      } catch (error) {
        importSaved = `probe failed: ${error instanceof Error ? error.message : String(error)}`
      }
    }
    if (message.op === 'closeDialog') document.querySelector<HTMLButtonElement>('header button.close, header button[title="Close"]')?.click()
    post({ type: 'state', state: stateOf() })
  }
  const component = { render: () => h(ImportImageDialog, { standalone: true, onClose: () => post({ type: 'close' }) }) }
  const { app } = await mountEditor({ component, onTest })
  app.mount('#app')
  post({ type: 'state', state: stateOf() })
}

void main()
