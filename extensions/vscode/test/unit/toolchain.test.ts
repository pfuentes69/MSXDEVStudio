import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultProbe, inventoryOptionalHelpers, resolveToolchain, validateToolchain, writeOverlay, type Probe } from '../../src/core/toolchain'
import { EXTENSION_ROOT, hasNativeToolchain, MSXGL, NATIVE_HEX2BIN } from './fixtures'

const fakeMac = (files: string[], path: Record<string, string> = {}): Probe => ({
  platform: 'darwin',
  arch: 'arm64',
  hostExecutable: '/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper (Plugin).app/Contents/MacOS/Code Helper (Plugin)',
  exists: (p) => files.includes(p),
  which: (name) => path[name] ?? null
})

describe('resolveToolchain (macOS)', () => {
  const files = ['/m/engine/script/js/build.js', '/opt/homebrew/share/sdcc/lib/z80', '/opt/homebrew/bin/sdcc']

  it('pins native SDCC from PATH and its share folder, and refuses to guess an MSXhex', () => {
    const resolved = resolveToolchain(
      { msxglPath: '/m', nodePath: '', sdccBinDir: '', hex2binPath: '', openmsxPath: '' },
      fakeMac(files, { node: '/opt/homebrew/bin/node', sdcc: '/opt/homebrew/bin/sdcc', openmsx: '/opt/homebrew/bin/openmsx' })
    )
    expect(resolved.node).toBe('/opt/homebrew/bin/node')
    expect(resolved.pins).toMatchObject({ Compiler: '/opt/homebrew/bin/sdcc', SDCCPath: '/opt/homebrew/share/sdcc/' })
    expect(resolved.pins?.Hex2Bin).toBeUndefined()
    expect(resolved.notes.join(' ')).toMatch(/No native MSXhex/)
  })

  it("never uses MSXgl's bundled (Linux) Node on a Mac, nor VS Code's own executable", () => {
    const probe = fakeMac([...files, '/m/tools/build/Node/node'])
    const resolved = resolveToolchain({ msxglPath: '/m', nodePath: probe.hostExecutable, sdccBinDir: '', hex2binPath: '', openmsxPath: '' }, probe)
    expect(resolved.node).toBeNull()
    expect(resolved.notes.join(' ')).toMatch(/VS Code's own executable/)
  })
})

describe('the overlay', () => {
  it('pins MSXgl globals against later assignments, in sloppy and strict code', () => {
    const dir = mkdtempSync(join(EXTENSION_ROOT, '.work', 'overlay-'))
    const wrapper = writeOverlay(dir, {
      platform: 'darwin',
      arch: 'arm64',
      msxgl: null,
      node: process.execPath,
      sdccBin: null,
      sdccPath: null,
      hex2bin: '/x/MSXhex',
      openmsx: null,
      pins: { Compiler: '/native/sdcc', Hex2Bin: '/x/MSXhex' },
      notes: []
    })!
    const script = "global.Compiler = 'bundled'; Compiler = 'config'; (function(){ 'use strict'; globalThis.Hex2Bin = 'other' })(); console.log(Compiler + ' ' + Hex2Bin)"
    const out = execFileSync(wrapper, ['-e', script], { encoding: 'utf-8' })
    expect(out).toContain('[MSXDEVStudio] native tools: Compiler=/native/sdcc Hex2Bin=/x/MSXhex')
    expect(out.trim().split('\n').pop()).toBe('/native/sdcc /x/MSXhex')
  })
})

describe.runIf(hasNativeToolchain)('this Mac (real tools, executed)', () => {
  const resolved = resolveToolchain({ msxglPath: MSXGL, nodePath: '', sdccBinDir: '', hex2binPath: NATIVE_HEX2BIN, openmsxPath: '' }, defaultProbe('/not/vscode'))

  it('every required tool runs and reports a version', async () => {
    const checks = await validateToolchain(resolved)
    for (const check of checks) expect(check, `${check.tool}: ${check.detail}`).toMatchObject({ ok: true })
  })

  it("MSXgl's bundled SDCC and Node do not execute here — the gap the overlay exists for", async () => {
    const optional = await inventoryOptionalHelpers(MSXGL)
    const bundled = optional.filter((check) => check.tool === 'SDCC (bundled)' || check.tool === 'Node (bundled)')
    expect(bundled).toHaveLength(2)
    for (const check of bundled) expect(check).toMatchObject({ ok: false, detail: expect.stringMatching(/exec format|not an executable/) })
  })
})
