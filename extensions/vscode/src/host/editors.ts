/**
 * The two custom editors. `CustomTextEditorProvider`, so VS Code owns the
 * document lifecycle — dirty state, save, Save All, revert, hot exit, undo and
 * redo — and the views only ever render what the coordinator sends them.
 */

import * as vscode from 'vscode'
import { randomBytes } from 'node:crypto'
import type { EditableKind } from '../core/documents'
import type { DocumentCoordinator } from './coordinator'

export const TILESET_VIEW_TYPE = 'msxdevstudio.tileset'
export const MAP_VIEW_TYPE = 'msxdevstudio.map'

class ResourceEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly coordinator: DocumentCoordinator,
    private readonly kind: EditableKind
  ) {}

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const media = vscode.Uri.joinPath(this.extensionUri, 'dist')
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] }
    panel.webview.html = viewHtml(panel.webview, vscode.Uri.joinPath(media, 'webview.js'), this.kind)
    this.coordinator.attach(panel, document, this.kind)
  }
}

export function registerEditors(context: vscode.ExtensionContext, coordinator: DocumentCoordinator): void {
  const options = { webviewOptions: { retainContextWhenHidden: false }, supportsMultipleEditorsPerDocument: true }
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(TILESET_VIEW_TYPE, new ResourceEditorProvider(context.extensionUri, coordinator, 'tiles'), options),
    vscode.window.registerCustomEditorProvider(MAP_VIEW_TYPE, new ResourceEditorProvider(context.extensionUri, coordinator, 'map'), options)
  )
}

function viewHtml(webview: vscode.Webview, script: vscode.Uri, kind: EditableKind): string {
  const nonce = randomBytes(16).toString('base64')
  const csp = [`default-src 'none'`, `img-src ${webview.cspSource} data:`, `style-src 'nonce-${nonce}'`, `script-src 'nonce-${nonce}'`].join('; ')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-editor-background); margin: 0; padding: 8px 12px; }
  header { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
  header .label { font-weight: 600; }
  .meta { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  .dirty { color: var(--vscode-gitDecoration-modifiedResourceForeground, orange); }
  button, select { font: inherit; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: 1px solid var(--vscode-button-border, transparent); padding: 2px 8px; border-radius: 2px; cursor: pointer; }
  button[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button:focus-visible, select:focus-visible, canvas:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .row { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
  .scroll { overflow: auto; max-width: 100%; border: 1px solid var(--vscode-panel-border); }
  canvas { image-rendering: pixelated; display: block; }
  .palette { display: grid; grid-template-columns: repeat(8, 22px); gap: 3px; }
  .swatch { width: 22px; height: 22px; padding: 0; border: 1px solid var(--vscode-panel-border); }
  .swatch[aria-pressed="true"] { outline: 2px solid var(--vscode-focusBorder); }
  .status { min-height: 1.4em; margin-top: 6px; }
  .status.error, .error { color: var(--vscode-errorForeground); }
  .note { color: var(--vscode-descriptionForeground); max-width: 60em; }
  h3 { font-size: 1em; margin: 6px 0; }
</style>
</head>
<body data-kind="${kind}">
<div id="app">Loading…</div>
<script nonce="${nonce}" src="${webview.asWebviewUri(script)}"></script>
</body>
</html>`
}
