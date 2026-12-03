/**
 * The one openMSX the prototype manages, shared by the Run command and the
 * MCP `emulator_*` tools (FR-15, FR-18, FR-20). It is the desktop app's
 * controllable session (`OpenMsxSession`, `-control stdio`) and boot sequence
 * (`bootControlled`), so a human Run and an agent's emulator_start launch the
 * same way and either can inspect or stop it.
 *
 * Deviation from the desktop app, recorded in the evidence report: its Run
 * button hands the ROM to MSXgl's `run` step, which blocks until openMSX is
 * closed and cannot be inspected. Here Run builds, then starts this session.
 */

import * as vscode from 'vscode'
import { mkdirSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { OpenProject } from '../../../../src/shared/ipc'
import { resolveArtifacts, runnableArtifact } from '../../../../src/main/services/build'
import { launchArgs, OpenMsxSession, openmsxMachine, type EmulatorStatus } from '../../../../src/main/services/emulator'
import { bootControlled } from '../../../../src/main/services/mcp-service'
import { openmsxSystemDataDir } from '../../../../src/main/services/toolchain'

export class EmulatorController implements vscode.Disposable {
  private readonly session = new OpenMsxSession()
  private readonly changed = new vscode.EventEmitter<EmulatorStatus>()
  readonly onDidChange = this.changed.event
  /**
   * The session does not say when openMSX goes away on its own (its window
   * closed, a crash): while it runs, this looks once a second, so the status
   * bar and the MSX Build view do not go on showing it.
   */
  private watching: ReturnType<typeof setInterval> | undefined

  constructor(
    private readonly openmsx: () => string | null,
    private readonly scratch: string
  ) {}

  async start(open: OpenProject, artifact?: string): Promise<EmulatorStatus> {
    const binary = this.openmsx()
    if (!binary) throw new Error('openMSX is not configured — set msxdevstudio.openmsxPath.')
    const media = artifact ?? runnableArtifact(resolveArtifacts(open.root, open.project))?.artifact.path
    if (!media) throw new Error('Nothing built to run — build first.')
    const share = openmsxSystemDataDir(binary)
    const env = share && !process.env.OPENMSX_SYSTEM_DATA ? { ...process.env, OPENMSX_SYSTEM_DATA: share } : process.env
    this.session.start(binary, launchArgs(open.project, join(open.root, ...media.split('/'))), env, { machine: openmsxMachine(open.project), media })
    try {
      await bootControlled((tcl) => this.session.command(tcl))
    } catch (error) {
      this.session.stop()
      throw new Error(`openMSX did not start: ${error instanceof Error ? error.message : String(error)}. Log: ${this.session.log.slice(-5).join(' | ')}`, { cause: error })
    }
    this.changed.fire(this.status())
    clearInterval(this.watching)
    this.watching = setInterval(() => {
      if (this.status().running) return
      clearInterval(this.watching)
      this.changed.fire(this.status())
    }, 1000)
    return this.status()
  }

  command(tcl: string, timeoutMs?: number): Promise<string> {
    return this.session.command(tcl, timeoutMs)
  }

  status(): EmulatorStatus {
    return this.session.current
  }

  log(): string[] {
    return [...this.session.log]
  }

  stop(): void {
    clearInterval(this.watching)
    this.session.stop()
    this.changed.fire(this.status())
  }

  /** PNG bytes of what the MSX shows now (`screenshot -raw`: no OSD, native resolution). */
  async screenshot(): Promise<Buffer> {
    mkdirSync(this.scratch, { recursive: true })
    const file = join(this.scratch, `shot-${process.pid}-${Date.now()}.png`)
    await this.session.command(`screenshot -raw {${file}}`)
    try {
      return await readFile(file)
    } finally {
      await rm(file, { force: true })
    }
  }

  dispose(): void {
    clearInterval(this.watching)
    this.session.stop()
    this.changed.dispose()
  }
}
