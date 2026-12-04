import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundledSdccVersion, cppConfiguration, cppPropertiesText } from '../../src/core/cpp-properties'

const input = { projectDir: '${workspaceFolder}', msxglPath: '/home/me/MSXgl/', target: 'ROM_32K', machine: '122P', sdcc: [4, 6, 0] as [number, number, number] }

describe('C/C++ IntelliSense settings', () => {
  it("has MSXgl's own include paths and defines, from compiler.js", () => {
    const configuration = cppConfiguration(input)
    expect(configuration.name).toBe('MSXgl')
    expect(configuration.includePath).toEqual([
      '${workspaceFolder}',
      '/home/me/MSXgl/engine/src',
      '/home/me/MSXgl/engine/content',
      '/home/me/MSXgl/tools'
    ])
    expect(configuration.defines).toEqual(
      expect.arrayContaining(['TARGET=TARGET_ROM_32K', 'MSX_VERSION=MSX_122P', '__SDCC_VERSION_MAJOR=4', '__SDCC_VERSION_MINOR=6', '__at(x)=', '__sfr=volatile unsigned char'])
    )
  })

  it('writes forward slashes for a Windows MSXgl path', () => {
    expect(cppConfiguration({ ...input, msxglPath: 'C:\\MSXgl' }).includePath).toContain('C:/MSXgl/engine/src')
  })

  it('adds itself to a file, replaces its own older entry and keeps the rest', () => {
    const first = cppPropertiesText(null, cppConfiguration(input)) as string
    expect(JSON.parse(first)).toMatchObject({ version: 4, configurations: [{ name: 'MSXgl' }] })

    const theirs = JSON.stringify({ configurations: [{ name: 'Mac', includePath: [] }, { name: 'MSXgl', defines: ['OLD'] }], version: 4, env: { a: 1 } })
    const merged = JSON.parse(cppPropertiesText(theirs, cppConfiguration({ ...input, machine: '2' })) as string)
    expect(merged.configurations.map((c: { name: string }) => c.name)).toEqual(['MSXgl', 'Mac'])
    expect(merged.configurations[0].defines).toContain('MSX_VERSION=MSX_2')
    expect(merged.env).toEqual({ a: 1 })
  })

  it('leaves a file that is not plain JSON alone', () => {
    expect(cppPropertiesText('{ // mine\n "configurations": [] }', cppConfiguration(input))).toBeNull()
    expect(cppPropertiesText('[]', cppConfiguration(input))).toBeNull()
  })

  it("reads the bundled SDCC's version, or falls back to the lowest MSXgl accepts", () => {
    const msxgl = mkdtempSync(join(tmpdir(), 'cpp-msxgl-'))
    expect(bundledSdccVersion(msxgl)).toEqual([4, 1, 12])
    mkdirSync(join(msxgl, 'tools', 'sdcc', 'version_4_6_0'), { recursive: true })
    expect(bundledSdccVersion(msxgl)).toEqual([4, 6, 0])
  })
})
