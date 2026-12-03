/**
 * The project's resources in VS Code: the "MSX Resources" view in the Explorer,
 * and the New Resource / New Tiled Screen commands — what the desktop app's
 * Resources panel offers, in VS Code's own controls. A resource opens in its
 * desktop editor (the default editor for its suffix); its defaults and its
 * labels are the desktop's (`shared/msx/new-resource.ts`).
 */

import * as vscode from 'vscode'
import { join } from 'node:path'
import { findResourceFiles } from '../../../../src/main/services/resources'
import { RESOURCE_SUFFIXES, resourceKindOf, type ResourceKind } from '../../../../src/shared/msx/resource'
import {
  newResourceModes,
  newResourcePath,
  newResourceText,
  newTiledScreenFiles,
  RESOURCE_KIND_HELP,
  RESOURCE_KIND_LABELS
} from '../../../../src/shared/msx/new-resource'
import { presetName, resourcePreset } from '../core/validate'
import type { BuildController } from './build'
import type { DocumentService } from './documents'
import type { ProjectService } from './project'
import type { ThumbnailCache } from './thumbnails'

const KINDS = Object.keys(RESOURCE_SUFFIXES) as ResourceKind[]

type Node = { type: 'kind'; kind: ResourceKind; paths: string[] } | { type: 'file'; path: string }

export class ResourcesView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  private readonly subscriptions: vscode.Disposable[] = []
  private pending: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly projects: ProjectService,
    private readonly documents: DocumentService,
    private readonly builds: BuildController,
    private readonly thumbnails: ThumbnailCache
  ) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.json')
    this.subscriptions.push(
      this.changed,
      watcher,
      watcher.onDidCreate(() => this.refresh()),
      watcher.onDidDelete(() => this.refresh()),
      // A save changes a thumbnail; saves come in bursts (a map and its tileset), so once for the burst.
      watcher.onDidChange(() => this.refreshSoon()),
      projects.onDidChange(() => this.refresh())
    )
  }

  dispose(): void {
    clearTimeout(this.pending)
    for (const subscription of this.subscriptions) subscription.dispose()
  }

  private refreshSoon(): void {
    clearTimeout(this.pending)
    this.pending = setTimeout(() => this.refresh(), 300)
  }

  refresh(): void {
    this.changed.fire()
  }

  /** Every resource of the open project, by kind, in the order the desktop lists kinds. */
  groups(): Extract<Node, { type: 'kind' }>[] {
    const root = this.projects.current?.root
    if (!root) return []
    const byKind = new Map<ResourceKind, string[]>()
    for (const path of findResourceFiles(root)) {
      const kind = resourceKindOf(path)
      if (kind) byKind.set(kind, [...(byKind.get(kind) ?? []), path])
    }
    return KINDS.filter((kind) => byKind.has(kind)).map((kind) => ({ type: 'kind', kind, paths: byKind.get(kind)!.sort() }))
  }

  getChildren(node?: Node): Node[] {
    if (!node) return this.groups()
    return node.type === 'kind' ? node.paths.map((path) => ({ type: 'file', path })) : []
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.type === 'kind') {
      const item = new vscode.TreeItem(RESOURCE_KIND_LABELS[node.kind], vscode.TreeItemCollapsibleState.Expanded)
      item.description = String(node.paths.length)
      item.tooltip = RESOURCE_KIND_HELP[node.kind]
      item.contextValue = 'msxResourceKind'
      return item
    }
    const uri = this.uriOf(node.path)
    const item = new vscode.TreeItem(node.path.split('/').pop() ?? node.path, vscode.TreeItemCollapsibleState.None)
    item.resourceUri = uri
    item.description = node.path.split('/').slice(0, -1).join('/')
    item.contextValue = 'msxResource'
    item.command = { command: 'vscode.open', title: 'Open', arguments: [uri] }
    // Its picture, as the desktop's card shows it; a sound or a file that does not read keeps its file icon.
    const thumbnail = this.thumbnails.get(this.projects.current!.root, node.path)
    if (thumbnail) {
      item.iconPath = thumbnail.icon
      const tooltip = new vscode.MarkdownString(`**${node.path}**\n\n![${node.path}](${thumbnail.preview.toString()})`)
      tooltip.supportHtml = false
      item.tooltip = tooltip
    }
    return item
  }

  /**
   * New Resource: a kind (with the desktop's labels and help), a name, and a
   * mode for the kinds that have one — then the file, written through VS Code,
   * and opened in its editor. `preset` skips the questions (tests, other commands).
   */
  async newResource(arg?: unknown): Promise<string | undefined> {
    const root = this.projects.current?.root
    if (!root) return void vscode.window.showErrorMessage('MSXDEVStudio: no project is open.')
    let choice = resourcePreset(arg)
    if (!choice) {
      const picked = await vscode.window.showQuickPick(
        // `resourceKind`, not `kind`: a quick-pick item's `kind` is VS Code's own (separator or item).
        KINDS.map((kind) => ({ label: RESOURCE_KIND_LABELS[kind], detail: RESOURCE_KIND_HELP[kind], resourceKind: kind })),
        { title: 'New resource', placeHolder: 'What kind of resource?', matchOnDetail: true }
      )
      if (!picked) return
      const name = await vscode.window.showInputBox({
        title: `New ${RESOURCE_KIND_LABELS[picked.resourceKind]}`,
        prompt: `Creates res/<name>${RESOURCE_SUFFIXES[picked.resourceKind]}`,
        validateInput: (value) => {
          try {
            newResourcePath(picked.resourceKind, value)
            return null
          } catch (error) {
            return error instanceof Error ? error.message : String(error)
          }
        }
      })
      if (!name) return
      const modes = newResourceModes(picked.resourceKind)
      const mode = modes.length ? await vscode.window.showQuickPick([...modes], { title: 'Mode', placeHolder: 'Which screen mode?' }) : undefined
      if (modes.length && !mode) return
      choice = { kind: picked.resourceKind, name, mode }
    }
    const path = newResourcePath(choice.kind, choice.name)
    const uri = this.uriOf(path)
    // An existing file is opened, not overwritten — as the desktop's New finds one already there.
    const exists = await vscode.workspace.fs.stat(uri).then(() => true, () => false)
    if (!exists) await this.documents.writeText(uri, newResourceText(choice.kind, path, choice.mode))
    await vscode.commands.executeCommand('vscode.open', uri)
    this.refresh()
    return path
  }

  /** New Tiled Screen: a tileset with tile 0 reserved and a one-screen map over it, the map opened. */
  async newTiledScreen(arg?: unknown): Promise<{ tileset: string; map: string } | undefined> {
    if (!this.projects.current) return void vscode.window.showErrorMessage('MSXDEVStudio: no project is open.')
    const name = presetName(arg) ?? (await vscode.window.showInputBox({ title: 'New tiled screen', prompt: 'Creates res/<name>.tiles.json and res/<name>.map.json' }))
    if (!name) return
    const base = newResourcePath('map', name).replace(/\.map\.json$/, '')
    const files = newTiledScreenFiles(base)
    for (const file of [files.tileset, files.map]) {
      if (await vscode.workspace.fs.stat(this.uriOf(file.path)).then(() => true, () => false)) {
        return void vscode.window.showErrorMessage(`MSXDEVStudio: ${file.path} already exists.`)
      }
    }
    await this.documents.writeText(this.uriOf(files.tileset.path), files.tileset.text)
    await this.documents.writeText(this.uriOf(files.map.path), files.map.text)
    await vscode.commands.executeCommand('vscode.open', this.uriOf(files.map.path))
    this.refresh()
    return { tileset: files.tileset.path, map: files.map.path }
  }

  /**
   * Exports one resource, as the desktop panel's Export does, and says how it
   * went. The export reads the disk, so unsaved changes are saved first, as
   * Export Resources and Build save them: a file being edited, or a tileset a
   * map mirrors, would otherwise export as it was at its last save.
   */
  async exportResource(node: Node | vscode.Uri): Promise<string> {
    const path = node instanceof vscode.Uri ? vscode.workspace.asRelativePath(node, false) : node.type === 'file' ? node.path : ''
    const blocked = await this.builds.ensureSavedSnapshot('human')
    if (blocked) {
      void vscode.window.showErrorMessage(`MSXDEVStudio: ${blocked}`)
      return 'failed'
    }
    const result = this.builds.exportOneFromDisk(path, true)
    this.builds.reportExport(result)
    return result.status
  }

  private uriOf(path: string): vscode.Uri {
    return vscode.Uri.file(join(this.projects.current!.root, ...path.split('/')))
  }
}

export function registerResourcesView(context: vscode.ExtensionContext, view: ResourcesView): void {
  context.subscriptions.push(
    view,
    vscode.window.registerTreeDataProvider('msxdevstudio.resources', view),
    vscode.commands.registerCommand('msxdevstudio.newResource', (arg?: unknown) => view.newResource(arg)),
    vscode.commands.registerCommand('msxdevstudio.newTiledScreen', (arg?: unknown) => view.newTiledScreen(arg)),
    vscode.commands.registerCommand('msxdevstudio.refreshResources', () => view.refresh()),
    vscode.commands.registerCommand('msxdevstudio.exportResource', (node: Node | vscode.Uri) => view.exportResource(node))
  )
}
