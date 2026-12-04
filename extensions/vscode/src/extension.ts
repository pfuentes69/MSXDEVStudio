/**
 * MSXDEVStudio for VS Code — feasibility prototype (milestone M1).
 *
 * Wires the desktop app's Electron-free services into VS Code: custom editors
 * (the desktop app's own Vue editors), the build service behind commands and tasks,
 * one openMSX session, and the MCP tools. See extensions/vscode/README.md.
 */

import * as vscode from 'vscode'
import { appendFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BuildController, type HostBuildCommand } from './host/build'
import { DocumentService } from './host/documents'
import { registerResourcesView, ResourcesView } from './host/resources-view'
import { ThumbnailCache } from './host/thumbnails'
import { BuildView, registerBuildView } from './host/build-view'
import { registerNewProject } from './host/new-project'
import { MAP_VUE_VIEW_TYPE, registerVueEditors, TILES_VUE_VIEW_TYPE, VueEditorHost } from './host/vue-editors'
import { EmulatorController } from './host/emulator'
import { McpHost } from './host/mcp'
import { writeCppPropertiesCommand } from './host/cpp-properties'
import { MCP_SERVER_NAME, mcpConfigText } from './core/mcp-config'
import { ProjectService } from './host/project'
import { formatCheck, ToolchainService } from './host/toolchain'
import { BUILD_MSXHEX_TITLE, buildMsxhex } from './core/toolchain'

export interface ExtensionApi {
  documents: DocumentService
  projects: ProjectService
  toolchain: ToolchainService
  builds: BuildController
  emulator: EmulatorController
  mcp: McpHost
  output: vscode.OutputChannel
  /** The desktop app's own editors, in webviews. */
  vueEditors: VueEditorHost
  /** The "MSX Resources" view and the New Resource commands. */
  resourcesView: ResourcesView
  buildView: BuildView
}

export async function activate(context: vscode.ExtensionContext): Promise<ExtensionApi> {
  const output = vscode.window.createOutputChannel('MSXDEVStudio')
  // MSXDEVSTUDIO_LOG mirrors the log to a file — how the integration tests and the evidence run read it.
  const logFile = process.env.MSXDEVSTUDIO_LOG
  const log = (line: string): void => {
    output.appendLine(line)
    if (logFile) appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`)
  }
  const version = (context.extension.packageJSON as { version: string }).version

  const documents = new DocumentService()
  const projects = new ProjectService()
  const toolchain = new ToolchainService(context.globalStorageUri)
  const emulator = new EmulatorController(() => toolchain.resolve().openmsx, join(context.globalStorageUri.fsPath, 'shots'))
  const builds = new BuildController(projects, toolchain, emulator, output)
  const mcp = new McpHost({ projects, builds, documents, emulator, version, log })
  context.subscriptions.push(output, projects, emulator, builds, mcp)
  const vueEditors = new VueEditorHost(context.extensionUri, projects, builds, log)
  registerVueEditors(context, vueEditors)
  // Per workspace, so two windows never empty each other's thumbnails.
  const storage = context.storageUri ?? context.globalStorageUri
  const resourcesView = new ResourcesView(projects, documents, builds, new ThumbnailCache(join(storage.fsPath, 'thumbnails')))
  registerResourcesView(context, resourcesView)
  const buildView = new BuildView(projects, builds, emulator)
  registerBuildView(context, buildView)
  registerNewProject(context, toolchain)

  await projects.discover()
  log(`Project: ${projects.current ? `${projects.current.root}/${projects.current.projectFile}` : '(none found)'}`)

  // ── status bar ──────────────────────────────────────────────────────────
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50)
  const refreshStatus = (): void => {
    const mcpState = mcp.status
    const emu = emulator.status()
    status.text = `$(circuit-board) MSX${projects.current ? `: ${projects.current.project.name}` : ''}${emu.running ? ' $(play) openMSX' : ''}${mcpState.running ? ` $(plug) MCP :${mcpState.port}` : ''}`
    status.tooltip = `${projects.current?.root ?? 'No project'}${mcpState.url ? `\nMCP: ${mcpState.url}` : ''}${mcpState.error ? `\nMCP error: ${mcpState.error}` : ''}`
    status.command = 'msxdevstudio.build'
    status.show()
  }
  context.subscriptions.push(status, projects.onDidChange(refreshStatus), mcp.onDidChange(refreshStatus), emulator.onDidChange(refreshStatus))
  refreshStatus()

  // ── commands ────────────────────────────────────────────────────────────
  const runBuild = async (command: HostBuildCommand): Promise<void> => {
    if (!projects.current) await projects.discover()
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `MSXDEVStudio: ${command}`, cancellable: true },
      async (_progress, token) => {
        const cancel = token.onCancellationRequested(() => builds.cancel())
        try {
          await builds.run(command, 'human')
        } finally {
          cancel.dispose()
        }
      }
    )
  }

  const register = (id: string, run: (...args: never[]) => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, run))
  }
  register('msxdevstudio.build', () => runBuild('build'))
  register('msxdevstudio.rebuild', () => runBuild('rebuild'))
  register('msxdevstudio.clean', () => runBuild('clean'))
  register('msxdevstudio.run', () => runBuild('run'))
  register('msxdevstudio.cancelBuild', () => builds.cancel())
  register('msxdevstudio.stopEmulator', () => emulator.stop())
  register('msxdevstudio.showOutput', () => output.show(true))
  register('msxdevstudio.exportResources', async () => {
    const blocked = await builds.ensureSavedSnapshot('human')
    if (blocked) return void vscode.window.showErrorMessage(`MSXDEVStudio: ${blocked}`)
    const results = await builds.exportAllFromDisk(true)
    for (const result of results) log(`${result.status.padEnd(9)} ${result.input} → ${result.out}${result.message ? `: ${result.message}` : ''}`)
    const failed = results.filter((result) => result.status === 'failed')
    builds.publishDiagnostics(failed.map((result, index) => ({ id: `r${index}`, severity: 'error', file: result.input, message: result.message ?? 'Export failed.' })))
    if (failed.length) void vscode.window.showErrorMessage(`MSXDEVStudio: ${failed.length} resource export(s) failed — see Problems.`)
    else void vscode.window.setStatusBarMessage(`$(check) Exported ${results.length} resource(s)`, 5000)
  })
  register('msxdevstudio.checkToolchain', async () => {
    const result = await toolchain.check()
    output.appendLine('── Toolchain check ──')
    for (const line of formatCheck(result)) output.appendLine(line)
    output.show(true)
    // On a Mac the one tool a person cannot install from Homebrew: offer to build it.
    if (result.toolchain.platform === 'darwin' && result.checks.some((check) => check.tool === 'MSXhex' && !check.ok)) {
      void vscode.window.showWarningMessage('MSXDEVStudio: no native MSXhex, which every ROM build needs. Build it from your MSXgl checkout now?', BUILD_MSXHEX_TITLE).then((choice) => {
        if (choice) void vscode.commands.executeCommand('msxdevstudio.buildMsxhex')
      })
    }
    return result
  })
  register('msxdevstudio.buildMsxhex', async () => {
    const msxgl = toolchain.resolve().msxgl
    if (!msxgl) return void vscode.window.showErrorMessage('MSXDEVStudio: set msxdevstudio.msxglPath to your MSXgl checkout first.')
    const out = toolchain.builtHex2bin()
    const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'MSXDEVStudio: building MSXhex…' }, () => buildMsxhex(msxgl, out))
    output.appendLine(`── ${BUILD_MSXHEX_TITLE} ──`)
    output.appendLine(result.ok ? `Built ${out} from ${msxgl}` : `Failed: ${result.detail}`)
    if (!result.ok) {
      output.show(true)
      return void vscode.window.showErrorMessage(`MSXDEVStudio: MSXhex did not build. ${result.detail.split('\n')[0]}`)
    }
    // msxdevstudio.hex2binPath, when set, still wins: say which one builds will use.
    const used = toolchain.resolve().hex2bin
    void vscode.window.showInformationMessage(used === out ? `MSXDEVStudio: MSXhex built; ROM builds will use it.` : `MSXDEVStudio: MSXhex built at ${out}, but msxdevstudio.hex2binPath names ${used}, which builds use instead.`)
    return result
  })
  register('msxdevstudio.openPrototype', async () => {
    const open = projects.current ?? (await projects.discover())
    if (!open) return void vscode.window.showErrorMessage('MSXDEVStudio: no .msxproj in this workspace.')
    const maps = await vscode.workspace.findFiles(new vscode.RelativePattern(open.root, '**/*.map.json'), '**/{out,emul}/**')
    const pick = maps.length === 1 ? maps[0] : (await vscode.window.showQuickPick(maps.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })), { placeHolder: 'Map to open beside its tileset' }))?.uri
    if (!pick) return
    await vscode.commands.executeCommand('vscode.openWith', pick, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.One)
    // The map names its tileset project-relative (`MapDoc.tileset`).
    let tileset = ''
    try {
      tileset = (JSON.parse((await vscode.workspace.openTextDocument(pick)).getText()) as { tileset?: string }).tileset ?? ''
    } catch {
      // A map whose text does not parse opens alone; its editor says why.
    }
    if (tileset) await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.joinPath(vscode.Uri.file(open.root), ...tileset.split('/')), TILES_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
    else void vscode.window.showWarningMessage(`MSXDEVStudio: ${vscode.workspace.asRelativePath(pick)} names no tileset.`)
  })
  register('msxdevstudio.showTextSource', async (uri?: vscode.Uri) => {
    const target = uri ?? (vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined)?.uri
    if (target) await vscode.commands.executeCommand('vscode.openWith', target, 'default', vscode.ViewColumn.Beside)
  })
  const mcpPort = (): number => vscode.workspace.getConfiguration('msxdevstudio').get<number>('mcp.port') ?? 47812
  register('msxdevstudio.startMcp', async (port?: number) => {
    const result = await mcp.start(port ?? mcpPort())
    if (result.running) void vscode.window.showInformationMessage(`MSXDEVStudio MCP server: ${result.url}`)
    else void vscode.window.showErrorMessage(`MSXDEVStudio MCP server: ${result.error}`)
    return result
  })
  register('msxdevstudio.stopMcp', () => mcp.stop())
  register('msxdevstudio.writeCppProperties', () => {
    const open = projects.current
    return writeCppPropertiesCommand(open && { root: open.root, target: open.project.target, machine: open.project.machine }, toolchain.resolve().msxgl)
  })
  register('msxdevstudio.writeMcpConfig', async () => {
    const open = projects.current
    if (!open) return void vscode.window.showErrorMessage('MSXDEVStudio: no project is open.')
    const url = mcp.status.url ?? `http://127.0.0.1:${mcpPort()}/mcp`
    const path = join(open.root, '.mcp.json')
    const existing = await readFile(path, 'utf-8').catch(() => null)
    await writeFile(path, mcpConfigText(existing, url), 'utf-8')
    void vscode.window.showInformationMessage(`Wrote ${path} (server "${MCP_SERVER_NAME}" → ${url}). Run claude from that folder.`)
  })

  // ── tasks: the same BuildController, from Run Task and keybindings ─────
  context.subscriptions.push(
    vscode.tasks.registerTaskProvider('msxdevstudio', {
      provideTasks: () => (['build', 'rebuild', 'clean', 'run'] as const).map((command) => buildTask(command)),
      resolveTask: (task) => {
        const command = (task.definition as { command?: HostBuildCommand }).command
        return command ? buildTask(command, task.definition) : undefined
      }
    })
  )
  function buildTask(command: HostBuildCommand, definition: vscode.TaskDefinition = { type: 'msxdevstudio', command }): vscode.Task {
    const task = new vscode.Task(
      definition,
      vscode.TaskScope.Workspace,
      command,
      'msxdevstudio',
      new vscode.CustomExecution(async () => {
        const write = new vscode.EventEmitter<string>()
        const close = new vscode.EventEmitter<number>()
        const terminal: vscode.Pseudoterminal = {
          onDidWrite: write.event,
          onDidClose: close.event,
          open: () => {
            const subscription = builds.onDidOutput(({ lines }) => write.fire(lines.map((line) => `${line}\r\n`).join('')))
            void builds.run(command, 'task').then(({ outcome }) => {
              subscription.dispose()
              write.fire(`\r\n${outcome.summary}\r\n`)
              close.fire(outcome.ok ? 0 : 1)
            })
          },
          close: () => builds.cancel()
        }
        return terminal
      })
    )
    task.group = command === 'build' ? vscode.TaskGroup.Build : undefined
    return task
  }

  // ── MCP auto-start ──────────────────────────────────────────────────────
  if (vscode.workspace.getConfiguration('msxdevstudio').get<boolean>('mcp.enabled') && vscode.workspace.isTrusted) {
    await mcp.start(mcpPort())
  }

  return { documents, projects, toolchain, builds, emulator, mcp, output, vueEditors, resourcesView, buildView }
}

export function deactivate(): void {
  // Disposables (MCP server, openMSX, a running build) are released through context.subscriptions.
}
