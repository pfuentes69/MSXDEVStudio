/**
 * Export/build/run for the VS Code host — the desktop app's `BuildService`
 * (unchanged) behind a small adapter. Human commands, VS Code tasks and the
 * MCP `build` tool all call `BuildController.run` (FR-20).
 *
 * Around BuildService this adds what the proposal asks of the host:
 * - **Saved snapshot (D5).** The build reads only disk. Before it starts,
 *   unsaved project documents are saved for a human or task build; an agent
 *   build is *blocked* instead (an agent must not save a person's work behind
 *   their back — it can call `save_all` explicitly).
 * - **One outcome (FR-08).** `buildOutcome` fails a build whose resource
 *   export failed even when MSXgl compiled a stale header.
 * - **Diagnostics (FR-06).** Problems become VS Code diagnostics on the file
 *   and line, so the Problems panel navigates to them.
 * - **Cancellation (FR-07).** One build at a time (BuildService's lock);
 *   cancel kills the whole process tree.
 */

import * as vscode from 'vscode'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import type { BuildFinished, BuildProblem, ConversionResult } from '../../../../src/shared/ipc'
import { BuildService } from '../../../../src/main/services/build-service'
import { exportAll, exportResourceFile } from '../../../../src/main/services/resources'
import { blockedOutcome, buildOutcome, type BuildOutcome } from '../core/outcome'
import { BUILD_MSXHEX_TITLE } from '../core/toolchain'
import type { EmulatorController } from './emulator'
import type { ProjectService } from './project'
import type { ToolchainService } from './toolchain'

export type BuildOrigin = 'human' | 'task' | 'agent'
export type HostBuildCommand = 'build' | 'rebuild' | 'clean' | 'run'

const OUTPUT_LINES = 2000

export class BuildController implements vscode.Disposable {
  readonly diagnostics = vscode.languages.createDiagnosticCollection('msxdevstudio')
  private readonly service: BuildService
  private lines: string[] = []
  private finished: BuildFinished | null = null
  private outcome: BuildOutcome | null = null
  private buildId = 0
  private readonly lineEmitter = new vscode.EventEmitter<{ channel: string; lines: string[] }>()
  readonly onDidOutput = this.lineEmitter.event
  private readonly done = new vscode.EventEmitter<BuildOutcome>()
  readonly onDidFinish = this.done.event
  private readonly stateChanged = new vscode.EventEmitter<void>()
  /** A build started, or one ended (finished, failed, canceled or blocked): `running` and `lastOutcome` changed. */
  readonly onDidChangeState = this.stateChanged.event

  constructor(
    private readonly projects: ProjectService,
    private readonly toolchain: ToolchainService,
    private readonly emulator: EmulatorController,
    private readonly output: vscode.OutputChannel
  ) {
    this.service = new BuildService({
      getProject: () => this.projects.current,
      prepare: () => this.projects.regenerateConfig(),
      exportResources: () => this.exportAllFromDisk(false),
      msxglPath: () => this.toolchain.resolve().msxgl,
      nodeOverride: () => this.toolchain.buildNode(),
      openmsxPath: () => this.toolchain.resolve().openmsx,
      emit: (channel, payload) => this.observe(channel, payload),
      openExternal: async (url) => void (await vscode.env.openExternal(vscode.Uri.parse(url)))
    })
  }

  get running(): boolean {
    return this.service.running
  }
  get outputLines(): string[] {
    return [...this.lines]
  }
  get lastFinished(): BuildFinished | null {
    return this.finished
  }
  get lastOutcome(): BuildOutcome | null {
    return this.outcome
  }

  cancel(): void {
    this.service.kill()
  }

  /** Unsaved documents in the open project. */
  dirtyProjectDocuments(): vscode.TextDocument[] {
    return vscode.workspace.textDocuments.filter((document) => document.isDirty && this.projects.contains(document.uri))
  }

  /** Brings disk up to date, or says why it cannot. Null when the snapshot is ready. */
  async ensureSavedSnapshot(origin: BuildOrigin): Promise<string | null> {
    let dirty = this.dirtyProjectDocuments()
    if (!dirty.length) return null
    if (origin === 'agent') {
      return `${dirty.length} file(s) have unsaved changes in VS Code: ${dirty.map((d) => vscode.workspace.asRelativePath(d.uri)).join(', ')}. Save them (save_all) or ask the user, then build again.`
    }
    await Promise.all(dirty.map((document) => document.save()))
    dirty = this.dirtyProjectDocuments()
    return dirty.length ? `Could not save ${dirty.map((d) => vscode.workspace.asRelativePath(d.uri)).join(', ')}.` : null
  }

  /** Precondition check shared by every entry point. Null when the build may start. */
  private blocker(): string | null {
    if (!vscode.workspace.isTrusted) return 'the workspace is not trusted; building runs project scripts and tools.'
    if (!this.projects.current) return 'no .msxproj project is open in this workspace.'
    const toolchain = this.toolchain.resolve()
    if (!toolchain.msxgl) return 'MSXgl is not configured (msxdevstudio.msxglPath). Run "MSXDEVStudio: Check Toolchain".'
    if (!toolchain.node) return 'no Node.js for MSXgl (msxdevstudio.nodePath). Run "MSXDEVStudio: Check Toolchain".'
    if (toolchain.platform === 'darwin' && (!toolchain.pins?.Compiler || !toolchain.pins?.Hex2Bin)) {
      return `the native macOS toolchain is incomplete: ${toolchain.notes.join(' ')}`
    }
    if (this.service.running) return 'a build is already running.'
    return null
  }

  async run(command: HostBuildCommand, origin: BuildOrigin): Promise<{ outcome: BuildOutcome; finished: BuildFinished | null }> {
    const id = ++this.buildId
    const blocked = this.blocker() ?? (command === 'clean' ? null : await this.ensureSavedSnapshot(origin))
    if (blocked) {
      const outcome = blockedOutcome(id, blocked)
      this.outcome = outcome
      this.report(outcome, origin, this.missingOnlyMsxhex() ? () => this.buildMsxhexThenRetry(command, origin) : undefined)
      return { outcome, finished: null }
    }
    this.output.appendLine(`── Build #${id}: ${command} (${origin}) ──`)
    // `run` never reaches MSXgl's own run step: build, then the shared session.
    let finished: BuildFinished
    try {
      finished = await this.service.start(command === 'run' ? 'build' : command)
    } catch (error) {
      // BuildService's own lock (another build started while this one saved) or a setup error.
      const outcome = blockedOutcome(id, error instanceof Error ? error.message : String(error))
      this.outcome = outcome
      this.report(outcome, origin)
      return { outcome, finished: null }
    }
    let launch: 'ok' | 'failed' | 'not-run' = 'not-run'
    let launchMessage: string | undefined
    const exportFailed = finished.problems.some((problem) => /^r\d+$/.test(problem.id))
    if (command === 'run' && finished.ok && !exportFailed) {
      try {
        await this.emulator.start(this.projects.current!)
        launch = 'ok'
      } catch (error) {
        launch = 'failed'
        launchMessage = error instanceof Error ? error.message : String(error)
      }
    }
    const outcome = buildOutcome(id, finished, { command, launch, launchMessage })
    this.outcome = outcome
    this.report(outcome, origin)
    this.done.fire(outcome)
    return { outcome, finished }
  }

  // ── Exports (also what MCP export_resources calls) ───────────────────────

  private configMtime(): number {
    const open = this.projects.current
    if (!open) return 0
    try {
      return statSync(join(open.root, open.projectFile)).mtimeMs
    } catch {
      return 0
    }
  }

  exportAllFromDisk(force: boolean): Promise<ConversionResult[]> {
    const open = this.projects.current
    if (!open) return Promise.resolve([])
    return exportAll(open.root, open.project, { force, msxglPath: this.toolchain.resolve().msxgl, configMtimeMs: this.configMtime() })
  }

  /** The last single export `reportExport` announced (a test hook). */
  lastExportReport: string | null = null

  /** Says how one export went: the status bar, or an error message when it failed; and the output channel. */
  reportExport(result: ConversionResult): void {
    const message = `${result.input} → ${result.out || '(no output)'}: ${result.status}${result.message ? ` — ${result.message}` : ''}`
    this.lastExportReport = message
    this.output.appendLine(`Export ${message}`)
    if (result.status === 'failed') void vscode.window.showErrorMessage(`MSXDEVStudio: ${message}`)
    else void vscode.window.setStatusBarMessage(`$(check) ${message}`, 5000)
  }

  exportOneFromDisk(path: string, force: boolean): ConversionResult {
    const open = this.projects.current
    if (!open) throw new Error('No project is open.')
    return exportResourceFile(open.root, path, { force, configMtimeMs: this.configMtime() })
  }

  // ── Output and diagnostics ──────────────────────────────────────────────

  private observe(channel: string, payload: unknown): void {
    if (channel === 'build:started') {
      this.lines = []
      this.diagnostics.clear()
      this.stateChanged.fire()
    } else if (channel === 'build:output') {
      const { channel: stream, lines } = payload as { channel: string; lines: string[] }
      for (const line of lines) this.output.appendLine(line)
      this.lines.push(...lines)
      if (this.lines.length > OUTPUT_LINES) this.lines.splice(0, this.lines.length - OUTPUT_LINES)
      this.lineEmitter.fire({ channel: stream, lines })
    } else if (channel === 'build:finished') {
      this.finished = payload as BuildFinished
      this.publishDiagnostics(this.finished.problems)
    }
  }

  publishDiagnostics(problems: readonly BuildProblem[]): void {
    const open = this.projects.current
    if (!open) return
    const byFile = new Map<string, vscode.Diagnostic[]>()
    for (const problem of problems) {
      // A problem outside the project (an engine file) is listed on the project file.
      const file = problem.file ? join(open.root, ...problem.file.split('/')) : join(open.root, open.projectFile)
      const line = Math.max(0, (problem.line ?? 1) - 1)
      const severity =
        problem.severity === 'error' ? vscode.DiagnosticSeverity.Error : problem.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information
      const diagnostic = new vscode.Diagnostic(new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER), problem.message, severity)
      diagnostic.source = /^r\d+$/.test(problem.id) ? 'MSXDEVStudio export' : 'MSXgl'
      const list = byFile.get(file) ?? []
      list.push(diagnostic)
      byFile.set(file, list)
    }
    this.diagnostics.clear()
    for (const [file, list] of byFile) this.diagnostics.set(vscode.Uri.file(file), list)
  }

  /**
   * On a Mac, the one blocker a click can clear: everything is in place but a
   * native MSXhex, which the extension builds from the MSXgl checkout. A new
   * profile always starts here, because the built one lives in the
   * extension's global storage.
   */
  private missingOnlyMsxhex(): boolean {
    if (!vscode.workspace.isTrusted || !this.projects.current || this.service.running) return false
    const toolchain = this.toolchain.resolve()
    return toolchain.platform === 'darwin' && !!toolchain.msxgl && !!toolchain.node && !!toolchain.pins?.Compiler && !toolchain.pins?.Hex2Bin
  }

  /** Builds MSXhex, then runs the build or run that was blocked, if it now can start. */
  private async buildMsxhexThenRetry(command: HostBuildCommand, origin: BuildOrigin): Promise<void> {
    const built = await vscode.commands.executeCommand<{ ok: boolean } | undefined>('msxdevstudio.buildMsxhex')
    if (built?.ok && !this.missingOnlyMsxhex() && !this.service.running) await this.run(command, origin)
  }

  private report(outcome: BuildOutcome, origin: BuildOrigin, fix?: () => Promise<void>): void {
    this.stateChanged.fire()
    this.output.appendLine(`Result #${outcome.buildId}: ${outcome.summary} [export ${outcome.stages.export}, compile ${outcome.stages.compile}, launch ${outcome.stages.launch}]`)
    if (origin === 'agent') return
    if (outcome.ok) void vscode.window.setStatusBarMessage(`$(check) MSXDEVStudio: ${outcome.summary}`, 8000)
    else if (outcome.status !== 'canceled') {
      const actions = fix ? [BUILD_MSXHEX_TITLE, 'Show Output'] : ['Show Output']
      void vscode.window.showErrorMessage(`MSXDEVStudio: ${outcome.summary}`, ...actions).then((choice) => {
        if (choice === BUILD_MSXHEX_TITLE && fix) void fix()
        else if (choice) this.output.show(true)
      })
    }
  }

  dispose(): void {
    this.service.dispose()
    this.diagnostics.dispose()
    this.lineEmitter.dispose()
    this.done.dispose()
    this.stateChanged.dispose()
  }
}
