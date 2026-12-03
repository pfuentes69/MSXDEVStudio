import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildMsxhex, defaultProbe, inventoryOptionalHelpers, resolveToolchain, validateToolchain, writeOverlay, type Probe } from '../../src/core/toolchain'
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

  it('uses the MSXhex Build MSXhex made, and pins it, when no setting names one; a setting still wins', () => {
    const built = '/storage/native/MSXhex'
    const which = { node: '/opt/homebrew/bin/node', sdcc: '/opt/homebrew/bin/sdcc' }
    const settings = { msxglPath: '/m', nodePath: '', sdccBinDir: '', hex2binPath: '', openmsxPath: '', builtHex2bin: built }
    const resolved = resolveToolchain(settings, fakeMac([...files, built], which))
    expect(resolved.hex2bin).toBe(built)
    expect(resolved.pins?.Hex2Bin).toBe(built)
    expect(resolved.notes.join(' ')).not.toMatch(/MSXhex/)
    expect(resolveToolchain({ ...settings, hex2binPath: '/mine/MSXhex' }, fakeMac([...files, built], which)).hex2bin).toBe('/mine/MSXhex')
    // Not built yet: the note names the command.
    expect(resolveToolchain(settings, fakeMac(files, which)).notes.join(' ')).toMatch(/Build MSXhex for this Mac/)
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
    // .work/ is made by whichever test runs first; on a fresh clone that may be this one.
    mkdirSync(join(EXTENSION_ROOT, '.work'), { recursive: true })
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

describe("resolveToolchain (Linux and Windows): MSXgl's own tools", () => {
  const probe = (platform: NodeJS.Platform, files: string[], path: Record<string, string> = {}): Probe => ({
    platform,
    arch: 'x64',
    hostExecutable: '/usr/share/code/code',
    exists: (p) => files.includes(p),
    which: (name) => path[name] ?? null
  })
  const settings = { msxglPath: '/m', nodePath: '', sdccBinDir: '', hex2binPath: '', openmsxPath: '' }

  it('checks the bundled SDCC and MSXhex, which MSXgl runs itself, and pins nothing', () => {
    const linux = ['/m/engine/script/js/build.js', '/m/tools/sdcc/bin/sdcc', '/m/tools/sdcc/lib/z80', '/m/tools/MSXtk/bin/MSXhex']
    const resolved = resolveToolchain(settings, probe('linux', linux, { node: '/usr/bin/node', openmsx: '/usr/bin/openmsx' }))
    expect(resolved).toMatchObject({ sdccBin: '/m/tools/sdcc/bin', hex2bin: '/m/tools/MSXtk/bin/MSXhex', pins: null })
    expect(resolved.notes).toEqual([])
  })

  it('on Windows, the .exe of each', () => {
    const windows = ['/m/engine/script/js/build.js', '/m/tools/sdcc/bin/sdcc.exe', '/m/tools/sdcc/lib/z80', '/m/tools/MSXtk/bin/MSXhex.exe']
    const resolved = resolveToolchain(settings, probe('win32', windows, { node: 'C:/node/node.exe' }))
    expect(resolved).toMatchObject({ sdccBin: '/m/tools/sdcc/bin', hex2bin: '/m/tools/MSXtk/bin/MSXhex.exe', pins: null })
  })

  it('a setting still wins, and is pinned', () => {
    const files = ['/m/engine/script/js/build.js', '/m/tools/sdcc/bin/sdcc', '/opt/sdcc/bin/sdcc', '/opt/sdcc/share/sdcc/lib/z80', '/m/tools/MSXtk/bin/MSXhex']
    const resolved = resolveToolchain({ ...settings, sdccBinDir: '/opt/sdcc/bin', hex2binPath: '/opt/MSXhex' }, probe('linux', files, { node: '/usr/bin/node' }))
    expect(resolved.pins).toMatchObject({ Compiler: '/opt/sdcc/bin/sdcc', Hex2Bin: '/opt/MSXhex' })
  })
})

describe.runIf(hasNativeToolchain)('this Mac (real tools, executed)', () => {
  const resolved = resolveToolchain({ msxglPath: MSXGL, nodePath: '', sdccBinDir: '', hex2binPath: NATIVE_HEX2BIN, openmsxPath: '' }, defaultProbe('/not/vscode'))

  it('every required tool runs and reports a version', async () => {
    const checks = await validateToolchain(resolved)
    for (const check of checks) expect(check, `${check.tool}: ${check.detail}`).toMatchObject({ ok: true })
  })

  it('Build MSXhex compiles one from the MSXgl checkout that runs', async () => {
    mkdirSync(join(EXTENSION_ROOT, '.work'), { recursive: true })
    const out = join(mkdtempSync(join(EXTENSION_ROOT, '.work', 'msxhex-')), 'native', 'MSXhex')
    const result = await buildMsxhex(MSXGL, out)
    expect(result, result.detail).toMatchObject({ ok: true })
    const [check] = await validateToolchain({ ...resolved, hex2bin: out }).then((checks) => checks.filter((c) => c.tool === 'MSXhex'))
    expect(check, check.detail).toMatchObject({ ok: true, detail: expect.stringMatching(/^MSXhex /) })
  }, 120000)

  it('Build MSXhex says what is wrong when the folder is not an MSXgl checkout', async () => {
    expect(await buildMsxhex('/nowhere', '/tmp/x/MSXhex')).toMatchObject({ ok: false, detail: expect.stringMatching(/not there/) })
  })

  it("MSXgl's bundled SDCC and Node do not execute here — the gap the overlay exists for", async () => {
    const optional = await inventoryOptionalHelpers(MSXGL)
    const bundled = optional.filter((check) => check.tool === 'SDCC (bundled)' || check.tool === 'Node (bundled)')
    expect(bundled).toHaveLength(2)
    for (const check of bundled) expect(check).toMatchObject({ ok: false, detail: expect.stringMatching(/exec format|not an executable/) })
  })
})
