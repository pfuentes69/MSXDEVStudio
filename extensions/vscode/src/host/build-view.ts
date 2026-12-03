/**
 * The "MSX Build" view in the Explorer: what the desktop's Run panel shows —
 * the machine and target, the build buttons, the files the build made with
 * their sizes — plus how the last build went and whether openMSX is running.
 * The buttons are the commands the status bar, the palette and the tasks use;
 * this view only shows them where the desktop does.
 */

import * as vscode from 'vscode'
import { basename, join } from 'node:path'
import { resolveArtifacts } from '../../../../src/main/services/build'
import { MSX_MACHINES, MSX_TARGETS } from '../../../../src/shared/msxgl-consts'
import type { BuildController } from './build'
import type { EmulatorController } from './emulator'
import type { ProjectService } from './project'

export type BuildNode =
  | { type: 'project' }
  | { type: 'status' }
  | { type: 'emulator' }
  | { type: 'artifacts' }
  | { type: 'artifact'; path: string; size: number }
  | { type: 'none' }

export class BuildView implements vscode.TreeDataProvider<BuildNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  private readonly subscriptions: vscode.Disposable[] = []

  constructor(
    private readonly projects: ProjectService,
    private readonly builds: BuildController,
    private readonly emulator: EmulatorController
  ) {
    const refresh = (): void => this.refresh()
    this.subscriptions.push(this.changed, projects.onDidChange(refresh), builds.onDidChangeState(refresh), emulator.onDidChange(refresh))
    this.syncContext()
  }

  dispose(): void {
    for (const subscription of this.subscriptions) subscription.dispose()
  }

  refresh(): void {
    this.syncContext()
    this.changed.fire()
  }

  /** The title bar shows Cancel while a build runs, and Stop openMSX while it runs. */
  private syncContext(): void {
    void vscode.commands.executeCommand('setContext', 'msxdevstudio.building', this.builds.running)
    void vscode.commands.executeCommand('setContext', 'msxdevstudio.emulatorRunning', this.emulator.status().running)
  }

  /** The files a build made, as they are on disk now (the desktop lists the last build's). */
  artifacts(): { path: string; size: number }[] {
    const open = this.projects.current
    return open ? resolveArtifacts(open.root, open.project) : []
  }

  /** A project-relative path as a file URI, or null with no project open. */
  uriOf(path: string): vscode.Uri | null {
    const open = this.projects.current
    return open ? vscode.Uri.file(join(open.root, ...path.split('/'))) : null
  }

  getChildren(node?: BuildNode): BuildNode[] {
    if (!this.projects.current) return []
    if (!node) {
      const rows: BuildNode[] = [{ type: 'project' }]
      if (this.builds.running || this.builds.lastOutcome) rows.push({ type: 'status' })
      if (this.emulator.status().running) rows.push({ type: 'emulator' })
      rows.push({ type: 'artifacts' })
      return rows
    }
    if (node.type !== 'artifacts') return []
    const files = this.artifacts()
    return files.length ? files.map((file) => ({ type: 'artifact', ...file })) : [{ type: 'none' }]
  }

  getTreeItem(node: BuildNode): vscode.TreeItem {
    const open = this.projects.current
    switch (node.type) {
      case 'project': {
        const project = open!.project
        const machine = MSX_MACHINES.find((m) => m.value === project.machine)?.label ?? project.machine
        const target = MSX_TARGETS.find((t) => t.value === project.target)?.label ?? project.target
        const item = new vscode.TreeItem(project.name || basename(open!.projectFile, '.msxproj'))
        item.description = `${machine} · ${target}`
        item.iconPath = new vscode.ThemeIcon('circuit-board')
        item.tooltip = `${join(open!.root, open!.projectFile)}\n${machine} · ${target}`
        item.command = { command: 'vscode.open', title: 'Open project file', arguments: [vscode.Uri.file(join(open!.root, open!.projectFile))] }
        return item
      }
      case 'status': {
        if (this.builds.running) {
          const item = new vscode.TreeItem('Building…')
          item.iconPath = new vscode.ThemeIcon('loading~spin')
          item.command = { command: 'msxdevstudio.showOutput', title: 'Show output' }
          return item
        }
        const outcome = this.builds.lastOutcome!
        const label = outcome.ok ? 'Last build succeeded' : outcome.status === 'canceled' ? 'Last build canceled' : outcome.status === 'blocked' ? 'Last build did not start' : 'Last build failed'
        const item = new vscode.TreeItem(label)
        item.description = outcome.ok ? (outcome.warnings ? `${outcome.warnings} warning(s)` : '') : outcome.summary
        item.tooltip = outcome.summary
        item.iconPath = new vscode.ThemeIcon(outcome.ok ? 'pass' : outcome.status === 'canceled' ? 'circle-slash' : 'error')
        // Failures are in Problems with their file and line; the output has the rest.
        item.command = outcome.ok ? { command: 'msxdevstudio.showOutput', title: 'Show output' } : { command: 'workbench.actions.view.problems', title: 'Show problems' }
        return item
      }
      case 'emulator': {
        const status = this.emulator.status()
        const item = new vscode.TreeItem('openMSX running')
        item.description = [status.machine, status.media].filter(Boolean).join(' · ')
        item.iconPath = new vscode.ThemeIcon('play-circle')
        item.contextValue = 'msxEmulator'
        return item
      }
      case 'artifacts': {
        const item = new vscode.TreeItem('Built files', vscode.TreeItemCollapsibleState.Expanded)
        item.iconPath = new vscode.ThemeIcon('package')
        return item
      }
      case 'artifact': {
        const uri = this.uriOf(node.path)!
        const item = new vscode.TreeItem(basename(node.path))
        item.resourceUri = uri
        item.description = `${node.path.split('/').slice(0, -1).join('/')} · ${formatSize(node.size)}`
        item.tooltip = `${node.path} — ${node.size} bytes`
        item.contextValue = 'msxArtifact'
        item.command = { command: 'revealInExplorer', title: 'Reveal in Explorer', arguments: [uri] }
        return item
      }
      case 'none': {
        const item = new vscode.TreeItem(this.builds.running ? 'Building…' : 'Nothing built yet.')
        item.iconPath = new vscode.ThemeIcon('blank')
        return item
      }
    }
  }
}

/** As the desktop's Run panel writes sizes. */
export function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 1024 * 100 ? 1 : 0)} KB`
}

export function registerBuildView(context: vscode.ExtensionContext, view: BuildView): void {
  context.subscriptions.push(
    view,
    vscode.window.registerTreeDataProvider('msxdevstudio.build', view),
    vscode.commands.registerCommand('msxdevstudio.refreshBuild', () => view.refresh()),
    // The desktop's Reveal: the file in Finder, Explorer or the file manager.
    vscode.commands.registerCommand('msxdevstudio.revealArtifact', (node: BuildNode) => {
      const uri = node?.type === 'artifact' ? view.uriOf(node.path) : null
      if (uri) void vscode.commands.executeCommand('revealFileInOS', uri)
    })
  )
}
