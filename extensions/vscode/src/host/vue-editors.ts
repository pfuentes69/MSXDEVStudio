/**
 * R1 spike: the desktop app's own Vue sprite editor as a VS Code custom text
 * editor for `*.sprites.json`.
 *
 * The webview (`src/webview-vue/`, built by Vite into `dist/vue/`) runs the
 * desktop editor unchanged behind a `window.api` bridge. This side keeps the
 * TextDocument the only authority (D1):
 *
 * - an `edit` from the editor becomes one `WorkspaceEdit` (dirty state, undo,
 *   redo, hot exit and Save All are VS Code's);
 * - any change the editor did not send — VS Code's undo/redo, a revert, the
 *   JSON text editor, a write on disk — goes back as `changed`, and the editor
 *   reloads through its own outside-change path;
 * - the editor's other IPC calls are answered here when the extension has an
 *   equivalent, and refused otherwise, by name, so the gap is measurable.
 */

import * as vscode from 'vscode'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { findResourceFiles } from '../../../../src/main/services/resources'
import { parseResource, resourceKindOf } from '../../../../src/shared/msx/resource'
import type { HostToVue, VueEditorState, VueToHost } from '../core/vue-protocol'
import type { BuildController } from './build'
import type { ProjectService } from './project'

export const SPRITES_VUE_VIEW_TYPE = 'msxdevstudio.spritesVue'

interface Attached {
  document: vscode.TextDocument
  panel: vscode.WebviewPanel
  /** The text the editor holds, as far as this side knows: what it sent, or what it was last sent. */
  viewText: string
  state: VueEditorState | null
  stateWaiters: ((state: VueEditorState) => void)[]
}

export class VueEditorHost implements vscode.CustomTextEditorProvider, vscode.Disposable {
  private readonly attached = new Set<Attached>()
  private readonly subscriptions: vscode.Disposable[] = []

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly projects: ProjectService,
    private readonly builds: BuildController,
    private readonly log: (line: string) => void
  ) {
    this.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => this.documentChanged(event.document)))
  }

  dispose(): void {
    for (const subscription of this.subscriptions) subscription.dispose()
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    this.log(`Vue editor: opened ${document.uri.fsPath}`)
    const root = vscode.Uri.joinPath(this.extensionUri, 'dist', 'vue')
    panel.webview.options = { enableScripts: true, localResourceRoots: [root] }
    panel.webview.html = pageHtml(panel.webview, root)
    const entry: Attached = { document, panel, viewText: document.getText(), state: null, stateWaiters: [] }
    this.attached.add(entry)
    panel.onDidDispose(() => this.attached.delete(entry))
    panel.webview.onDidReceiveMessage((message: VueToHost) => void this.received(entry, message))
  }

  // ── test hooks ──────────────────────────────────────────────────────────

  /** The views showing `uri`. */
  viewsOf(uri: vscode.Uri): number {
    return [...this.attached].filter((entry) => entry.document.uri.toString() === uri.toString()).length
  }

  /** The next state a view of `uri` reports, after posting `message` to it (if given). */
  nextState(uri: vscode.Uri, message?: HostToVue): Promise<VueEditorState> {
    const entry = [...this.attached].find((candidate) => candidate.document.uri.toString() === uri.toString())
    if (!entry) return Promise.reject(new Error(`No Vue editor shows ${uri.toString()}`))
    const next = new Promise<VueEditorState>((resolve) => entry.stateWaiters.push(resolve))
    if (message) void entry.panel.webview.postMessage(message)
    return next
  }

  lastState(uri: vscode.Uri): VueEditorState | null {
    return [...this.attached].find((entry) => entry.document.uri.toString() === uri.toString())?.state ?? null
  }

  // ── messages ────────────────────────────────────────────────────────────

  private async received(entry: Attached, message: VueToHost): Promise<void> {
    switch (message.type) {
      case 'ready':
        entry.viewText = entry.document.getText()
        this.post(entry, {
          type: 'init',
          path: this.pathOf(entry.document),
          title: entry.document.uri.path.split('/').pop() ?? '',
          text: entry.viewText,
          project: this.projects.current
        })
        return
      case 'edit':
        entry.viewText = message.text
        await this.replaceText(entry.document, message.text)
        return
      case 'save':
        entry.viewText = message.text
        await this.replaceText(entry.document, message.text)
        await entry.document.save()
        return
      case 'undo':
      case 'redo':
        // `undo`/`redo` act on the active editor: the click was in this one, but make sure.
        if (!entry.panel.active) entry.panel.reveal(undefined, false)
        await vscode.commands.executeCommand(message.type)
        return
      case 'state': {
        entry.state = message.state
        const waiters = entry.stateWaiters.splice(0)
        for (const resolve of waiters) resolve(message.state)
        return
      }
      case 'invoke':
        try {
          this.post(entry, { type: 'response', id: message.id, ok: true, value: await this.invoke(message.channel, message.args) })
        } catch (error) {
          this.post(entry, { type: 'response', id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) })
        }
    }
  }

  /** The desktop IPC channels the extension can answer; every other one is refused by name. */
  private async invoke(channel: string, args: unknown): Promise<unknown> {
    switch (channel) {
      case 'resources:exportOne': {
        const { path, force } = args as { path: string; force?: boolean }
        return this.builds.exportOneFromDisk(path, force ?? true)
      }
      // The sheet-import dialog lists the project's resources for its file picker.
      case 'resources:list': {
        const root = this.projects.current?.root
        if (!root) return []
        return findResourceFiles(root).map((path) => {
          let out: string | null = null
          try {
            out = parseResource(path, readFileSync(join(root, path), 'utf-8')).doc.export?.out ?? null
          } catch {
            // Listed anyway, as the desktop lists it.
          }
          return { path, kind: resourceKindOf(path), out }
        })
      }
      // MSXimg's help text: the tool does not run on macOS (M1-EVIDENCE.md finding 9).
      case 'resources:msximgHelp':
        return null
      // The desktop's tab set is persisted per project; here VS Code owns the tabs.
      case 'project:getIdeState':
        return null
      case 'project:setIdeState':
        return undefined
      default:
        this.log(`Vue editor: unsupported channel ${channel}`)
        throw new Error(`Unsupported channel ${channel} in VS Code`)
    }
  }

  private documentChanged(document: vscode.TextDocument): void {
    for (const entry of this.attached) {
      if (entry.document !== document) continue
      const text = document.getText()
      if (text === entry.viewText) continue
      entry.viewText = text
      this.post(entry, { type: 'changed', text })
    }
  }

  private async replaceText(document: vscode.TextDocument, text: string): Promise<void> {
    if (document.getText() === text) return
    const edit = new vscode.WorkspaceEdit()
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), text)
    if (!(await vscode.workspace.applyEdit(edit))) this.log(`Vue editor: edit to ${document.uri.fsPath} was not applied`)
  }

  private post(entry: Attached, message: HostToVue): void {
    void entry.panel.webview.postMessage(message)
  }

  /** Project-relative, forward slashes: the path the desktop's IPC and resource exports use. */
  private pathOf(document: vscode.TextDocument): string {
    const root = this.projects.current?.root ?? vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath
    return (root ? relative(root, document.uri.fsPath) : document.uri.fsPath).split('\\').join('/')
  }
}

export function registerVueEditors(context: vscode.ExtensionContext, host: VueEditorHost): void {
  context.subscriptions.push(
    host,
    vscode.window.registerCustomEditorProvider(SPRITES_VUE_VIEW_TYPE, host, {
      webviewOptions: { retainContextWhenHidden: false },
      supportsMultipleEditorsPerDocument: true
    })
  )
}

function pageHtml(webview: vscode.Webview, root: vscode.Uri): string {
  const nonce = randomBytes(16).toString('base64')
  const source = webview.cspSource
  // Vue binds `style` attributes (canvas sizes, swatch colours): style-src
  // needs 'unsafe-inline' for those, as the desktop renderer has no CSP at all.
  const csp = [
    `default-src 'none'`,
    `img-src ${source} data: blob:`,
    `style-src ${source} 'unsafe-inline'`,
    `font-src ${source}`,
    // The page fetches its worker scripts once and starts them from blobs (see webview-vue/sprite.ts).
    `connect-src ${source}`,
    `script-src 'nonce-${nonce}' ${source}`,
    `worker-src ${source} blob:`
  ].join('; ')
  const asset = (name: string): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(root, name))
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('editor.css')}">
<style nonce="${nonce}">
  html, body, #app, .vue-host { height: 100%; margin: 0; padding: 0; }
</style>
</head>
<body>
<div id="app"></div>
<script type="module" nonce="${nonce}" src="${asset('sprite.js')}"></script>
</body>
</html>`
}
