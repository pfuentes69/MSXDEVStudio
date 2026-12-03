/**
 * Real MSXgl builds on this Mac through the native overlay, with the desktop
 * app's BuildService wired exactly as the VS Code adapter wires it
 * (src/host/build.ts) minus VS Code itself. These are the claims the M1
 * evidence makes about the toolchain, so they run the real compiler — a mock
 * would prove nothing about them.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BuildCommand, BuildFinished, OpenProject } from '../../../../src/shared/ipc'
import { BuildService } from '../../../../src/main/services/build-service'
import { loadProject, writeGeneratedConfig } from '../../../../src/main/services/project'
import { exportAll, generatedSourceModules } from '../../../../src/main/services/resources'
import { buildOutcome } from '../../src/core/outcome'
import { defaultProbe, resolveToolchain, writeOverlay } from '../../src/core/toolchain'
import { demoCopy, EXTENSION_ROOT, hasNativeToolchain, MSXGL, NATIVE_HEX2BIN } from './fixtures'

function harness(root: string): { service: BuildService; output: string[]; build: (command: BuildCommand) => Promise<BuildFinished> } {
  const toolchain = resolveToolchain({ msxglPath: MSXGL, nodePath: '', sdccBinDir: '', hex2binPath: NATIVE_HEX2BIN, openmsxPath: '' }, defaultProbe('/not/vscode'))
  const node = writeOverlay(join(EXTENSION_ROOT, '.work', 'overlay-unit'), toolchain)
  const project = loadProject(root) as OpenProject
  const output: string[] = []
  const service = new BuildService({
    getProject: () => project,
    prepare: () => writeGeneratedConfig(project.root, project.projectFile, project.project, generatedSourceModules(project.root)),
    exportResources: () => exportAll(project.root, project.project, { msxglPath: MSXGL }),
    msxglPath: () => MSXGL,
    nodeOverride: () => node,
    openmsxPath: () => null,
    emit: (channel, payload) => {
      if (channel === 'build:output') output.push(...(payload as { lines: string[] }).lines)
    },
    openExternal: async () => undefined
  })
  return { service, output, build: (command) => service.start(command) }
}

describe.runIf(hasNativeToolchain)('native macOS builds of demo_msx1', () => {
  it('exports, compiles and packages a 32 KB ROM with native tools only', async () => {
    const root = demoCopy('build-ok')
    const { build, output } = harness(root)
    const finished = await build('build')
    const outcome = buildOutcome(1, finished, { command: 'build' })
    expect(outcome, output.slice(-20).join('\n')).toMatchObject({ ok: true, status: 'succeeded', stages: { export: 'ok', compile: 'ok' } })
    expect(statSync(join(root, 'emul/rom/demo.rom')).size).toBe(32768)
    // The log names the native tools that ran, so the evidence is in the output itself.
    expect(output.join('\n')).toMatch(/\[MSXDEVStudio\] native tools: .*Compiler=\/.*sdcc.*Hex2Bin=.*MSXhex/)
  })

  it('a refused export fails the build even though MSXgl compiles the stale header (FR-08)', async () => {
    const root = demoCopy('build-export-fail')
    // Parses fine, so its generated module stays in the link; the exporter refuses
    // it (the attached animation is missing), so content/tiles.c is last time's.
    const tiles = JSON.parse(readFileSync(join(root, 'res/tiles.tiles.json'), 'utf-8'))
    tiles.animations[0].path = 'res/missing.anim-tiles.json'
    writeFileSync(join(root, 'res/tiles.tiles.json'), JSON.stringify(tiles, null, 2))
    const { build } = harness(root)
    const finished = await build('build')
    expect(finished.ok, JSON.stringify({ m: finished.message, p: finished.problems })).toBe(true) // MSXgl's verdict alone — what BuildFinished.ok reports
    const outcome = buildOutcome(2, finished, { command: 'build' })
    expect(outcome).toMatchObject({ ok: false, status: 'failed', stages: { export: 'failed', compile: 'ok' }, exportFailures: 1 })
    expect(finished.problems.find((problem) => problem.id === 'r0')).toMatchObject({ file: 'res/tiles.tiles.json', severity: 'error', message: expect.stringMatching(/missing/) })
  })

  it('an unreadable resource fails both stages and says so', async () => {
    const root = demoCopy('build-export-corrupt')
    writeFileSync(join(root, 'res/level.map.json'), '{ "version": 1, "tileset": ')
    const finished = await harness(root).build('build')
    const outcome = buildOutcome(5, finished, { command: 'build' })
    expect(outcome).toMatchObject({ ok: false, stages: { export: 'failed', compile: 'failed' } })
    expect(outcome.summary).toMatch(/resource export\(s\) failed before it/)
  })

  it('a compiler error becomes a problem on the right file and line', async () => {
    const root = demoCopy('build-compile-fail')
    const lines = readFileSync(join(root, 'player.c'), 'utf-8').split('\n')
    const line = lines.findIndex((text) => text.startsWith('void ') || text.startsWith('static void ')) + 1
    lines.splice(line, 0, '  this_is_not_declared = 1;')
    writeFileSync(join(root, 'player.c'), lines.join('\n'))
    const { build } = harness(root)
    const finished = await build('build')
    const outcome = buildOutcome(3, finished, { command: 'build' })
    expect(outcome).toMatchObject({ ok: false, stages: { compile: 'failed' } })
    const problem = finished.problems.find((p) => p.severity === 'error' && p.file === 'player.c')
    expect(problem, JSON.stringify(finished.problems)).toBeDefined()
    expect(problem!.line).toBe(line + 1)
    expect(problem!.message).toMatch(/this_is_not_declared/)
  })

  it('cancel stops the whole process tree, and the next build succeeds (FR-07)', async () => {
    const root = demoCopy('build-cancel')
    const { service, build, output } = harness(root)
    const running = build('rebuild')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    service.kill()
    const finished = await running
    expect(buildOutcome(4, finished, { command: 'rebuild' })).toMatchObject({ status: 'canceled', ok: false })
    await new Promise((resolve) => setTimeout(resolve, 2500))
    // No compiler left behind working in this project.
    const leftovers = (() => {
      try {
        return execFileSync('pgrep', ['-fl', `${root}/`], { encoding: 'utf-8' }).trim()
      } catch {
        return ''
      }
    })()
    expect(leftovers).toBe('')
    const cancelled = output.length
    const next = await build('build')
    expect(next.ok, `${next.message}\n${output.slice(cancelled).slice(-40).join('\n')}`).toBe(true)
  })
})
