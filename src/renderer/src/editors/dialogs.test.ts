import { afterEach, describe, expect, it, vi } from 'vitest'
import { ask, setDialogHost } from './dialogs'

afterEach(() => {
  setDialogHost(null)
  delete (globalThis as { window?: unknown }).window
})

describe('ask', () => {
  it("is window.confirm in this app", async () => {
    const confirm = vi.fn(() => true)
    ;(globalThis as { window?: unknown }).window = { confirm }
    expect(await ask('Renumber?')).toBe(true)
    expect(confirm).toHaveBeenCalledWith('Renumber?')
  })

  it('is the host’s dialog once one is installed, and never window.confirm', async () => {
    const confirm = vi.fn(() => false)
    ;(globalThis as { window?: unknown }).window = { confirm }
    const asked: string[] = []
    setDialogHost({
      confirm: async (message) => {
        asked.push(message)
        return true
      }
    })
    expect(await ask('Renumber?')).toBe(true)
    expect(asked).toEqual(['Renumber?'])
    expect(confirm).not.toHaveBeenCalled()
  })
})
