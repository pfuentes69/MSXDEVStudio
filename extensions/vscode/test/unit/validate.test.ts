import { describe, expect, it } from 'vitest'
import { parseVueMessage } from '../../src/core/validate'

describe('the desktop editors’ webview messages', () => {
  it('accepts what the bridge sends', () => {
    expect(parseVueMessage({ type: 'ready' }).ok).toBe(true)
    expect(parseVueMessage({ type: 'edit', files: [{ path: 'res/a.tiles.json', text: '{}', base: 3, save: false }] }).ok).toBe(true)
    expect(parseVueMessage({ type: 'edit', files: [{ path: 'res/new.tiles.json', text: '{}', base: null, save: true }] }).ok).toBe(true)
    expect(parseVueMessage({ type: 'invoke', id: 1, channel: 'fs:read', args: { path: 'res/a.json' } }).ok).toBe(true)
    // A channel with no payload: postMessage drops the undefined `args` key altogether.
    expect(parseVueMessage({ type: 'invoke', id: 2, channel: 'resources:list' }).ok).toBe(true)
  })

  it('drops anything malformed, with a reason', () => {
    for (const raw of [
      null,
      'edit',
      { type: 'nonsense' },
      { type: 'edit', files: [] },
      { type: 'edit', files: [{ path: 'res/a.json', text: '{}', base: -1, save: false }] },
      { type: 'edit', files: [{ path: 'res/a.json', text: 7, base: 0, save: false }] },
      { type: 'ready', extra: true }
    ]) {
      const result = parseVueMessage(raw)
      expect(result.ok, JSON.stringify(raw)).toBe(false)
    }
  })

  it('refuses a path that leaves the project', () => {
    for (const bad of ['/etc/passwd', 'C:/x', '../outside.json', 'res/../../x.json']) {
      expect(parseVueMessage({ type: 'openFile', path: bad }).ok, bad).toBe(false)
      expect(parseVueMessage({ type: 'edit', files: [{ path: bad, text: '', base: null, save: true }] }).ok, bad).toBe(false)
    }
  })
})
