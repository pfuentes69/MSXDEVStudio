/**
 * The document coordinator (design decisions D1, D2, D4).
 *
 * - **Authority.** VS Code's `TextDocument` is the only copy of a resource.
 *   VS Code guarantees one per URI, which is what the desktop app's Pinia
 *   `tilesetStore` had to build by hand inside one renderer. Webviews never
 *   hold a document: they render snapshots taken here.
 * - **Keys.** Views and dependencies are keyed by full URI string.
 * - **Dependencies.** A map view depends on its tileset's URI (resolved from
 *   `MapDoc.tileset` against the project root); any change to either document
 *   — from a view, the JSON text editor, an undo, a revert or a change on disk
 *   — refreshes every view showing or depending on it, split views included.
 * - **Mutations.** Views send operations naming the versions they rendered
 *   (`base`). Stale bases are refused. Each operation becomes exactly one
 *   `WorkspaceEdit`, across every file it changes, so VS Code records one undo
 *   element. VS Code itself refuses that edit if a document changed between
 *   reading and applying (the edit carries the document version).
 * - **History.** None here. Undo/redo are VS Code's, on the text documents.
 */

import * as vscode from 'vscode'
import { dirname } from 'node:path'
import { editableKindOf, minimalReplace, parseEditable, revisionOf, serializeEditable, type EditableKind, type ParsedDoc, type ParsedMap, type ParsedTiles } from '../core/documents'
import { applyOperation, type Operation } from '../core/operations'
import { findProjectRoot, projectRelative, resolveInProject } from '../core/project'
import type { DocSnapshot, HostMessage, ViewSnapshot } from '../core/protocol'
import { parseViewMessage } from '../core/validate'

export interface View {
  readonly id: number
  readonly kind: EditableKind
  readonly document: vscode.TextDocument
  readonly panel: vscode.WebviewPanel
}

export interface OpOutcome {
  ok: boolean
  message?: string
  changed: string[]
}

export class DocumentCoordinator implements vscode.Disposable {
  private nextId = 1
  private readonly views = new Map<number, View>()
  private readonly stale = new Set<number>()
  private flushing: Promise<void> | null = null
  private readonly disposables: vscode.Disposable[] = []
  private readonly posted = new vscode.EventEmitter<{ view: View; message: HostMessage }>()
  /** Every message sent to a view — what the integration tests observe. */
  readonly onDidPost = this.posted.event

  constructor(private readonly log: (line: string) => void = () => undefined) {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((event) => this.invalidate(event.document.uri)),
      vscode.workspace.onDidSaveTextDocument((document) => this.invalidate(document.uri)),
      vscode.workspace.onDidOpenTextDocument((document) => this.invalidate(document.uri)),
      this.posted
    )
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose()
    this.views.clear()
  }

  /** Registers a webview showing `document`; returns its id. The view asks for its first snapshot with `ready`. */
  attach(panel: vscode.WebviewPanel, document: vscode.TextDocument, kind: EditableKind): View {
    const view: View = { id: this.nextId++, kind, document, panel }
    this.views.set(view.id, view)
    const subscription = panel.webview.onDidReceiveMessage((raw) => void this.receive(view.id, raw))
    panel.onDidDispose(() => {
      subscription.dispose()
      this.views.delete(view.id)
    })
    return view
  }

  listViews(): View[] {
    return [...this.views.values()]
  }

  /** The entry point for every webview message — and for tests, which send the same messages. */
  async receive(viewId: number, raw: unknown): Promise<OpOutcome | void> {
    const view = this.views.get(viewId)
    if (!view) return
    const parsed = parseViewMessage(raw)
    if (!parsed.ok) {
      this.log(`Ignored an invalid message from view ${viewId}: ${parsed.error}`)
      return
    }
    const message = parsed.message
    switch (message.type) {
      case 'ready':
        this.stale.add(view.id)
        return this.flush()
      case 'op': {
        const outcome = await this.apply(view, message.op, message.base)
        this.post(view, { type: 'opResult', opId: message.opId, ok: outcome.ok, message: outcome.message })
        if (!outcome.ok) this.stale.add(view.id)
        await this.flush()
        return outcome
      }
      case 'undo':
      case 'redo':
        // The webview has focus, so its custom editor is the active one, and
        // VS Code's own command undoes the text document behind it.
        view.panel.reveal(undefined, false)
        await vscode.commands.executeCommand(message.type)
        return
      case 'openText':
        await vscode.commands.executeCommand('vscode.openWith', view.document.uri, 'default', vscode.ViewColumn.Beside)
        return
      case 'openTileset': {
        const tileset = this.tilesetUriOf(view.document)
        if (tileset.uri) await vscode.commands.executeCommand('vscode.openWith', tileset.uri, 'msxdevstudio.tileset', vscode.ViewColumn.Beside)
        return
      }
    }
  }

  /** Resolves once every pending refresh has been posted. */
  async idle(): Promise<void> {
    while (this.flushing) await this.flushing
    if (this.stale.size) await this.flush()
  }

  // ── Dependencies ────────────────────────────────────────────────────────

  /** A map's tileset as a URI, or why it has none. */
  tilesetUriOf(map: vscode.TextDocument): { uri: vscode.Uri | null; error?: string } {
    const key = map.uri.toString()
    const cached = this.tilesetCache.get(key)
    if (cached && cached.version === map.version) return cached.result
    const result = this.resolveTileset(map)
    this.tilesetCache.set(key, { version: map.version, result })
    return result
  }

  private readonly tilesetCache = new Map<string, { version: number; result: { uri: vscode.Uri | null; error?: string } }>()

  private resolveTileset(map: vscode.TextDocument): { uri: vscode.Uri | null; error?: string } {
    const parsed = parseEditable(map.uri.fsPath, map.getText())
    if (!parsed.ok || parsed.parsed.kind !== 'map') return { uri: null, error: parsed.ok ? 'Not a map.' : parsed.error }
    const root = findProjectRoot(dirname(map.uri.fsPath))
    if (!root) return { uri: null, error: 'The map is not inside an MSX project (no .msxproj above it).' }
    const path = parsed.parsed.doc.tileset
    if (editableKindOf(path) !== 'tiles') return { uri: null, error: `The tileset "${path}" is not a pattern tileset (*.tiles.json); this prototype edits only those.` }
    const absolute = resolveInProject(root, path)
    if (!absolute) return { uri: null, error: `The tileset path "${path}" is not inside the project.` }
    return { uri: vscode.Uri.file(absolute) }
  }

  private invalidate(uri: vscode.Uri): void {
    const key = uri.toString()
    let any = false
    for (const view of this.views.values()) {
      if (view.document.uri.toString() === key) {
        this.stale.add(view.id)
        any = true
      } else if (view.kind === 'map') {
        const tileset = this.tilesetUriOf(view.document).uri
        if (tileset?.toString() === key) {
          this.stale.add(view.id)
          any = true
        }
      }
    }
    if (any) void this.flush()
  }

  private flush(): Promise<void> {
    if (this.flushing) return this.flushing.then(() => (this.stale.size ? this.flush() : undefined))
    this.flushing = (async () => {
      // Let a burst of change events (an edit to two files, a save) settle into one snapshot.
      await new Promise((resolve) => setTimeout(resolve, 0))
      while (this.stale.size) {
        const ids = [...this.stale]
        this.stale.clear()
        for (const id of ids) {
          const view = this.views.get(id)
          if (view) this.post(view, { type: 'snapshot', snapshot: await this.snapshot(view) })
        }
      }
    })().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private post(view: View, message: HostMessage): void {
    void view.panel.webview.postMessage(message)
    this.posted.fire({ view, message })
  }

  // ── Snapshots ───────────────────────────────────────────────────────────

  private docSnapshot<D>(document: vscode.TextDocument): DocSnapshot<D> {
    const text = document.getText()
    const parsed = parseEditable(document.uri.fsPath, text)
    const root = findProjectRoot(dirname(document.uri.fsPath))
    return {
      uri: document.uri.toString(),
      label: (root && projectRelative(root, document.uri.fsPath)) || document.uri.path.split('/').pop() || document.uri.toString(),
      version: document.version,
      dirty: document.isDirty,
      revision: revisionOf(text),
      doc: parsed.ok ? (parsed.parsed.doc as D) : null,
      ...(parsed.ok ? {} : { error: parsed.error })
    }
  }

  async snapshot(view: View): Promise<ViewSnapshot> {
    if (view.kind === 'tiles') return { kind: 'tiles', self: this.docSnapshot(view.document) }
    const self = this.docSnapshot<ParsedMap['doc']>(view.document)
    const tileset = this.tilesetUriOf(view.document)
    if (!tileset.uri) return { kind: 'map', self, tileset: null, tilesetError: tileset.error }
    try {
      const document = await vscode.workspace.openTextDocument(tileset.uri)
      return { kind: 'map', self, tileset: this.docSnapshot(document) }
    } catch (error) {
      return { kind: 'map', self, tileset: null, tilesetError: `Cannot open ${tileset.uri.fsPath}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  // ── Mutations ───────────────────────────────────────────────────────────

  /**
   * Applies one gesture. Refused, with nothing changed, when a document it
   * reads is at a different version than the view rendered, cannot be
   * parsed, or the shared editing rules refuse it.
   */
  async apply(view: View, op: Operation, base: Record<string, number>): Promise<OpOutcome> {
    const self = view.document
    let tilesetDoc: vscode.TextDocument | null = null
    if (view.kind === 'map') {
      const tileset = this.tilesetUriOf(self)
      if (tileset.uri) tilesetDoc = await vscode.workspace.openTextDocument(tileset.uri)
      else if (op.type === 'map.paintPixels') return { ok: false, message: tileset.error, changed: [] }
    }
    const involved = [self, ...(tilesetDoc ? [tilesetDoc] : [])]
    for (const document of involved) {
      const expected = base[document.uri.toString()]
      if (expected !== undefined && expected !== document.version) {
        return { ok: false, message: `Stale view: ${document.uri.path.split('/').pop()} changed (version ${expected} → ${document.version}). Refreshed; repeat the edit.`, changed: [] }
      }
      if (expected === undefined && document === self) return { ok: false, message: 'The operation did not name the document version it was based on.', changed: [] }
    }

    const parse = (document: vscode.TextDocument): ParsedDoc | string => {
      const outcome = parseEditable(document.uri.fsPath, document.getText())
      return outcome.ok ? outcome.parsed : `${document.uri.path.split('/').pop()}: ${outcome.error}`
    }
    const parsedSelf = parse(self)
    if (typeof parsedSelf === 'string') return { ok: false, message: parsedSelf, changed: [] }
    const parsedTileset = tilesetDoc ? parse(tilesetDoc) : undefined
    if (typeof parsedTileset === 'string' && op.type === 'map.paintPixels') return { ok: false, message: parsedTileset, changed: [] }

    const result = applyOperation(op, {
      self: parsedSelf as ParsedTiles | ParsedMap,
      tileset: parsedTileset && typeof parsedTileset !== 'string' && parsedTileset.kind === 'tiles' ? parsedTileset : undefined
    })
    if (result.refused) return { ok: false, message: result.refused, changed: [] }

    const edit = new vscode.WorkspaceEdit()
    const changed: string[] = []
    const stage = (document: vscode.TextDocument, next: ParsedDoc | undefined): void => {
      if (!next) return
      const before = document.getText()
      const replacement = minimalReplace(before, serializeEditable(next))
      if (!replacement) return
      edit.replace(document.uri, new vscode.Range(document.positionAt(replacement.start), document.positionAt(replacement.end)), replacement.text)
      changed.push(document.uri.toString())
    }
    stage(self, result.self)
    if (tilesetDoc) stage(tilesetDoc, result.tileset)
    if (!changed.length) return { ok: true, message: result.note ?? 'No change.', changed }
    const applied = await vscode.workspace.applyEdit(edit)
    if (!applied) return { ok: false, message: 'VS Code refused the edit (a document changed meanwhile). Refreshed; repeat the edit.', changed: [] }
    return { ok: true, message: result.note, changed }
  }

  /**
   * Writes a whole file's text on behalf of a tool (MCP), through the open
   * `TextDocument` when there is one, so an open editor and its views follow
   * and the write is undoable. Refused when that document has unsaved
   * changes: neither copy may overwrite the other.
   */
  async writeText(uri: vscode.Uri, text: string): Promise<void> {
    const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString())
    if (open) {
      if (open.isDirty) throw new Error(`${uri.fsPath} has unsaved changes in VS Code; save or revert it first.`)
      const replacement = minimalReplace(open.getText(), text)
      if (replacement) {
        const edit = new vscode.WorkspaceEdit()
        edit.replace(uri, new vscode.Range(open.positionAt(replacement.start), open.positionAt(replacement.end)), replacement.text)
        if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`VS Code refused the edit to ${uri.fsPath}.`)
      }
      if (!(await open.save())) throw new Error(`VS Code could not save ${uri.fsPath}.`)
      return
    }
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(dirname(uri.fsPath)))
    await vscode.workspace.fs.writeFile(uri, Buffer.from(text, 'utf-8'))
  }
}
