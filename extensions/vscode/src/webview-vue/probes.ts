/**
 * Test hooks more than one webview entry runs (integration tests only).
 */

import { MSX1_PALETTE_RGB } from '../../../../src/shared/msx/palette'
import type { VueEditorState } from '../core/vue-protocol'

/** Test hook: the dialog's own apply step — into this file, or a new file of `destination` — one 16×16 cell, two colours. */
export async function probeSheetImport(path: string | null, destination: 'sprites' | 'tiles' = 'sprites', name = 'imported'): Promise<VueEditorState['sheetImport']> {
  const indices = new Uint8Array(16 * 16)
  for (let i = 0; i < indices.length; i++) indices[i] = i % 16 < 8 ? 8 : 0
  const { applySheetImport } = await import('../../../../src/renderer/src/editors/sheet-import')
  const outcome = await applySheetImport({
    destination,
    target: path,
    name,
    mode: 'sc2',
    bitmapMode: 'sc5',
    tileset: null,
    sprite: { mode: 1, size: 16 },
    cells: [{ width: 16, height: 16, indices }],
    at: [{ col: 0, row: 0 }],
    groups: [[0]],
    palette: null,
    rgb: [...MSX1_PALETTE_RGB],
    blocks: false,
    withMap: false,
    duration: 8,
    maxPlanes: 1
  })
  return { status: outcome.status, failed: Boolean(outcome.failed) }
}
