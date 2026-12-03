/**
 * The one active MSX project (the prototype's scope): found in the workspace,
 * loaded and regenerated with the desktop app's own functions
 * (`src/main/services/project.ts`), so `project_config.js` is byte-identical
 * to what the desktop app writes.
 */

import * as vscode from 'vscode'
import { dirname, join } from 'node:path'
import type { OpenProject } from '../../../../src/shared/ipc'
import { loadProject, reloadProject, writeGeneratedConfig } from '../../../../src/main/services/project'
import { generatedSourceModules } from '../../../../src/main/services/resources'

export class ProjectService implements vscode.Disposable {
  private open: OpenProject | null = null
  private readonly changed = new vscode.EventEmitter<OpenProject | null>()
  readonly onDidChange = this.changed.event

  get current(): OpenProject | null {
    return this.open
  }

  get rootUri(): vscode.Uri | null {
    return this.open ? vscode.Uri.file(this.open.root) : null
  }

  /**
   * Picks the project: the one holding the active editor's file, else the
   * first `.msxproj` in the workspace. Explicit in every tool result (its root
   * and file), so an agent can see which project it is acting on.
   */
  async discover(): Promise<OpenProject | null> {
    const files = (await vscode.workspace.findFiles('**/*.msxproj', '**/{node_modules,out,emul}/**', 50)).sort((a, b) => a.fsPath.localeCompare(b.fsPath))
    const active = vscode.window.activeTextEditor?.document.uri.fsPath
    const chosen = (active && files.find((file) => active.startsWith(dirname(file.fsPath) + '/'))) || files[0]
    this.set(chosen ? loadProject(dirname(chosen.fsPath)) : null)
    return this.open
  }

  /** The `.msxproj` as it is on disk now (an agent or a text editor may have changed it). */
  refreshFromDisk(): void {
    if (!this.open) return
    const reloaded = reloadProject(this.open)
    if (reloaded) this.set(reloaded)
  }

  /** The build's `prepare` step — what the desktop app's ProjectService.regenerateConfig does. */
  regenerateConfig(): void {
    if (!this.open) return
    this.refreshFromDisk()
    writeGeneratedConfig(this.open.root, this.open.projectFile, this.open.project, generatedSourceModules(this.open.root))
  }

  projectFileUri(): vscode.Uri | null {
    return this.open ? vscode.Uri.file(join(this.open.root, this.open.projectFile)) : null
  }

  contains(uri: vscode.Uri): boolean {
    return !!this.open && uri.scheme === 'file' && uri.fsPath.startsWith(this.open.root + '/')
  }

  private set(open: OpenProject | null): void {
    this.open = open
    this.changed.fire(open)
  }

  dispose(): void {
    this.changed.dispose()
  }
}
