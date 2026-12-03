/**
 * The desktop app's own Vue editors as VS Code custom text editors (R1 spike,
 * R2 design): today the sprite editor, for `*.sprites.json`.
 *
 * The webview (`src/webview-vue/`, built by Vite into `dist/vue/`) runs the
 * desktop editor unchanged behind a `window.api` bridge. This side keeps every
 * TextDocument the only authority (D1), for every file a webview holds (D7):
 *
 * - a webview's `edit` carries every file one gesture changed, and becomes one
 *   `WorkspaceEdit`, so one undo step across them (D8); files that are not open
 *   are opened in the background by the edit, as a rename refactoring does;
 * - an edit based on a text a file no longer has is refused whole (D10), and
 *   the webview is sent the current text;
 * - any change a webview did not make to a file it holds — VS Code's
 *   undo/redo, a revert, another tab, the JSON text, a write on disk — goes to
 *   it as `changed`, and the editor reloads through its outside-change path;
 * - the editor's other IPC calls are answered here when the extension has an
 *   equivalent, and refused otherwise, by name, so the gap is measurable.
 */

import * as vscode from 'vscode'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, normalize, relative } from 'node:path'
import { findResourceFiles, refreshMapMetas, refreshTileset } from '../../../../src/main/services/resources'
import { parseResource, resourceKindOf, serializeResource } from '../../../../src/shared/msx/resource'
import { normalizeMap, type MapDoc } from '../../../../src/shared/msx/map'
import { replayReorders, samePath } from '../../../../src/shared/map-editor'
import type { TilesReorderEvent } from '../../../../src/shared/tile-editor'
import type { TilesDoc } from '../../../../src/shared/msx/tile'
import type { EditedFile, HostToVue, VueEditorState, VueToHost } from '../core/vue-protocol'
import { minimalReplace } from '../core/documents'
import { parseVueMessage } from '../core/validate'
import type { BuildController } from './build'
import type { ProjectService } from './project'

export const SPRITES_VUE_VIEW_TYPE = 'msxdevstudio.spritesVue'
export const TILES_VUE_VIEW_TYPE = 'msxdevstudio.tilesVue'
export const MAP_VUE_VIEW_TYPE = 'msxdevstudio.mapVue'
export const POSES_VUE_VIEW_TYPE = 'msxdevstudio.posesVue'

/** Each desktop editor this host serves: its view type and the webview entry (`dist/vue/<entry>.js`). */
const EDITORS = [
  { viewType: SPRITES_VUE_VIEW_TYPE, entry: 'sprite' },
  { viewType: TILES_VUE_VIEW_TYPE, entry: 'tiles' },
  { viewType: MAP_VUE_VIEW_TYPE, entry: 'map' },
  { viewType: POSES_VUE_VIEW_TYPE, entry: 'poses' },
  { viewType: 'msxdevstudio.sfxVue', entry: 'sfx' },
  { viewType: 'msxdevstudio.musicVue', entry: 'music' },
  { viewType: 'msxdevstudio.screenVue', entry: 'screen' },
  { viewType: 'msxdevstudio.worldVue', entry: 'world' },
  { viewType: 'msxdevstudio.swspritesVue', entry: 'swsprites' },
  { viewType: 'msxdevstudio.btilesVue', entry: 'btiles' },
  { viewType: 'msxdevstudio.metabVue', entry: 'metab' }
] as const

/** The view type of each desktop editor, by its webview entry. */
export const VUE_VIEW_TYPES: Readonly<Record<string, string>> = Object.fromEntries(EDITORS.map((editor) => [editor.entry, editor.viewType]))

interface Attached {
  document: vscode.TextDocument
  panel: vscode.WebviewPanel
  /**
   * Every file this webview holds, by project-relative path: the text it has,
   * as far as this side knows, and that text's sequence number (see
   * core/vue-protocol.ts). Its keys are the files it is sent `changed` for.
   */
  known: Map<string, { text: string; seq: number }>
  /** Files this webview changed since it last saved its own document (see `applyEdit`). */
  touched: Set<string>
  state: VueEditorState | null
  stateWaiters: ((state: VueEditorState) => void)[]
}

export class VueEditorHost implements vscode.Disposable {
  private readonly attached = new Set<Attached>()
  /**
   * Every webview message is handled after the one before it, across views.
   * An editor's Export is a save (an edit) and then an export: handled side by
   * side, the export read the disk before the save landed and wrote last
   * version's header. Two quick strokes were the same race — the second was
   * checked against a document the first had not changed yet, and refused.
   */
  private queue: Promise<void> = Promise.resolve()
  private readonly subscriptions: vscode.Disposable[] = []
  /** Test hook: when set, dialogs are answered with it instead of shown, and recorded. */
  private dialogAnswer: boolean | null = null
  private readonly dialogs: string[] = []

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly projects: ProjectService,
    private readonly builds: BuildController,
    private readonly log: (line: string) => void
  ) {
    this.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => this.documentChanged(event.document.uri)))
    // A file a webview holds but VS Code does not have open changes only on
    // disk (an agent, a checkout). An open one is reported by VS Code itself.
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.json')
    this.subscriptions.push(watcher, watcher.onDidChange((uri) => this.diskChanged(uri)), watcher.onDidCreate((uri) => this.diskChanged(uri)))
  }

  dispose(): void {
    for (const subscription of this.subscriptions) subscription.dispose()
  }

  /** The custom editor provider for one desktop editor. */
  provider(entry: string): vscode.CustomTextEditorProvider {
    return { resolveCustomTextEditor: (document, panel) => this.resolve(document, panel, entry) }
  }

  /**
   * A desktop dialog that edits no document of its own — Import image, Import
   * sheet — in a panel. It runs on the same bridge as an editor, with the
   * project file as its document (which it only reads), so the files it
   * creates are VS Code edits, refused and reported the same way. Kept alive
   * while hidden: a picture loaded and tuned is not lost to a tab switch.
   */
  async openPanel(entry: 'import-image' | 'import-sheet', title: string): Promise<vscode.WebviewPanel | undefined> {
    const project = this.projects.projectFileUri()
    if (!project) return void vscode.window.showErrorMessage('MSXDEVStudio: no project is open.')
    const document = await vscode.workspace.openTextDocument(project)
    const panel = vscode.window.createWebviewPanel(`msxdevstudio.${entry}`, title, vscode.ViewColumn.Active, { retainContextWhenHidden: true })
    this.resolve(document, panel, entry)
    return panel
  }

  private resolve(document: vscode.TextDocument, panel: vscode.WebviewPanel, entry: string): void {
    this.log(`Vue editor (${entry}): opened ${document.uri.fsPath}`)
    const root = vscode.Uri.joinPath(this.extensionUri, 'dist', 'vue')
    panel.webview.options = { enableScripts: true, localResourceRoots: [root] }
    panel.webview.html = pageHtml(panel.webview, root, entry)
    const view: Attached = { document, panel, known: new Map(), touched: new Set(), state: null, stateWaiters: [] }
    this.attached.add(view)
    panel.onDidDispose(() => this.attached.delete(view))
    panel.webview.onDidReceiveMessage((raw: unknown) => {
      // A webview is not trusted to send well-formed data (core/validate.ts).
      const parsed = parseVueMessage(raw)
      if (!parsed.ok) return this.log(`Vue editor: dropped a malformed message from ${this.pathOf(document.uri)}: ${parsed.error}`)
      const message = parsed.message
      this.queue = this.queue
        .then(() => this.received(view, message))
        .catch((error: unknown) => this.log(`Vue editor: ${message.type} from ${this.pathOf(document.uri)} failed: ${error instanceof Error ? error.message : String(error)}`))
    })
  }

  // ── test hooks ──────────────────────────────────────────────────────────

  private views(uri: vscode.Uri): Attached[] {
    return [...this.attached].filter((entry) => entry.document.uri.toString() === uri.toString())
  }

  /** How many views show `uri` (a split view is two). */
  viewsOf(uri: vscode.Uri): number {
    return this.views(uri).length
  }

  /**
   * The next state view `index` of `uri` reports, after posting `message` to
   * it (if given). Fails after `timeoutMs`: a hidden tab's webview does not
   * run (`retainContextWhenHidden: false` — VS Code rebuilds it when shown).
   */
  nextState(uri: vscode.Uri, message?: HostToVue, index = 0, timeoutMs = 20000): Promise<VueEditorState> {
    const entry = this.views(uri)[index]
    if (!entry) return Promise.reject(new Error(`No Vue editor view ${index} shows ${uri.toString()}`))
    const next = new Promise<VueEditorState>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No state from the view of ${uri.path.split('/').pop()} within ${timeoutMs} ms (is its tab hidden?)`)), timeoutMs)
      entry.stateWaiters.push((state) => {
        clearTimeout(timer)
        resolve(state)
      })
    })
    if (message) void entry.panel.webview.postMessage(message)
    return next
  }

  lastState(uri: vscode.Uri, index = 0): VueEditorState | null {
    return this.views(uri)[index]?.state ?? null
  }

  /** Answers every editor question with `answer` instead of showing it (null: show them again). */
  answerDialogs(answer: boolean | null): void {
    this.dialogAnswer = answer
  }

  /** Writes refused and reported to the person, in order (a test hook). */
  readonly refusedWrites: string[] = []

  /** The questions the editors asked, in order. */
  askedDialogs(): string[] {
    return [...this.dialogs]
  }

  // ── messages ────────────────────────────────────────────────────────────

  private async received(entry: Attached, message: VueToHost): Promise<void> {
    switch (message.type) {
      case 'ready': {
        const path = this.pathOf(entry.document.uri)
        const text = entry.document.getText()
        entry.known.clear()
        entry.known.set(path, { text, seq: 0 })
        this.post(entry, {
          type: 'init',
          path,
          title: entry.document.uri.path.split('/').pop() ?? '',
          text,
          seq: 0,
          project: this.projects.current
        })
        return
      }
      case 'edit':
        await this.applyEdit(entry, message.files)
        return
      case 'close':
        entry.panel.dispose()
        return
      case 'openFile':
        await vscode.commands.executeCommand('vscode.open', this.uriOf(message.path), { preview: false, preserveFocus: true })
        return
      case 'undo':
      case 'redo':
        this.log(`Vue editor: ${message.type} from ${this.pathOf(entry.document.uri)}`)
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
          this.post(entry, { type: 'response', id: message.id, ok: true, value: await this.invoke(message.channel, message.args, entry) })
        } catch (error) {
          this.post(entry, { type: 'response', id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) })
        }
    }
  }

  /** The desktop IPC channels the extension can answer; every other one is refused by name. */
  private async invoke(channel: string, args: unknown, entry?: Attached): Promise<unknown> {
    switch (channel) {
      // D7: a file is its TextDocument when VS Code has it open, the disk otherwise.
      case 'fs:read': {
        const { path } = args as { path: string }
        const text = this.currentText(this.uriOf(path))
        if (text === null) throw new Error(`ENOENT: ${path} does not exist`)
        const held = entry?.known.get(path)
        if (held && held.text === text) return held
        const next = { text, seq: held ? held.seq + 1 : 0 }
        entry?.known.set(path, next)
        return next
      }
      // The screen editor's source picture, decoded in the page. As a plain ArrayBuffer:
      // that is what a webview message carries as binary, while the Node Buffer
      // `readFile` returns serializes as `{ type: 'Buffer', data: [...] }`, which
      // the page then failed to decode (caught by the R2 step 6 screen test).
      case 'fs:readBinary': {
        const bytes = await vscode.workspace.fs.readFile(this.uriOf((args as { path: string }).path))
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      }
      case 'fs:stat': {
        const uri = this.uriOf((args as { path: string }).path)
        if (this.openDocument(uri)) return { isDirectory: false, size: this.openDocument(uri)!.getText().length, mtimeMs: Date.now() }
        if (!existsSync(uri.fsPath)) return null
        const stat = statSync(uri.fsPath)
        return { isDirectory: stat.isDirectory(), size: stat.size, mtimeMs: stat.mtimeMs }
      }
      case 'fs:create': {
        const { path, kind } = args as { path: string; kind: 'file' | 'directory' }
        if (kind === 'directory') await vscode.workspace.fs.createDirectory(this.uriOf(path))
        return undefined
      }
      case 'resources:exportOne': {
        const { path, force } = args as { path: string; force?: boolean }
        // The desktop reports it in its Output panel, which a webview does not have.
        const result = this.builds.exportOneFromDisk(path, force ?? true)
        this.builds.reportExport(result)
        return result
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
      // An editor's yes/no question (`editors/dialogs.ts`): a modal dialog, as `window.confirm` is on the desktop.
      case 'dialog:confirm': {
        const { message } = args as { message: string }
        this.dialogs.push(message)
        if (this.dialogAnswer !== null) return this.dialogAnswer
        return (await vscode.window.showWarningMessage(message, { modal: true }, 'OK')) === 'OK'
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

  // ── documents ───────────────────────────────────────────────────────────

  /**
   * D8 and D10: one gesture's files as one WorkspaceEdit, or none of them.
   * Each file must still have the text its base number names, or (base null)
   * not exist yet. What this webview will hold is recorded *before* the edit
   * is applied, since VS Code reports the change while applying it and this
   * webview must not hear its own edit back.
   */
  private async applyEdit(entry: Attached, files: EditedFile[]): Promise<void> {
    const stale = files.filter((file) => {
      const current = this.currentText(this.uriOf(file.path))
      // A write of a file this webview never read is the desktop's `fs:write`
      // over whatever is there — an import saved under a name already taken,
      // which the dialog asked about first. It replaces what is on disk, never
      // unsaved edits of the person's: those make it stale like any other.
      if (file.base === null) return current !== null && !(file.save && !this.openDocument(this.uriOf(file.path))?.isDirty)
      const held = entry.known.get(file.path)
      return !held || held.seq !== file.base || held.text !== current
    })
    if (stale.length) return this.refuse(entry, files, `${stale.map((file) => file.path).join(', ')} changed since this editor read ${stale.length === 1 ? 'it' : 'them'}`)
    // Text that does not parse is someone typing in the JSON editor: an edit
    // made from the last good document would throw their typing away.
    const broken = files.filter((file) => {
      const current = this.currentText(this.uriOf(file.path))
      return current !== null && !parsesAsJson(current)
    })
    if (broken.length) return this.refuse(entry, files, `${broken.map((file) => file.path).join(', ')} is not valid JSON; fix the text first`)

    // What lands: the batch, with what other files must follow (D9) worked out
    // first, since it can adjust a file of the batch itself.
    const landing = this.consequences(files)
    this.log(`Vue editor: edit from ${this.pathOf(entry.document.uri)}: ${[...landing.keys()].join(', ')}`)
    const edit = new vscode.WorkspaceEdit()
    const before = new Map(entry.known)
    const wasDirty = new Set<string>()
    let changes = 0
    for (const [path, text] of landing) {
      const uri = this.uriOf(path)
      const open = this.openDocument(uri) ?? (existsSync(uri.fsPath) ? await vscode.workspace.openTextDocument(uri) : null)
      if (open?.isDirty) wasDirty.add(path)
      if (open) {
        // Only the span that changed: VS Code keeps the replaced text of every
        // edit for undo, and a whole-document replace of a 1.7 MB map on each
        // stroke would keep 1.7 MB per stroke (measured in "R2 MVP").
        const replacement = minimalReplace(open.getText(), text)
        if (!replacement) continue
        edit.replace(uri, new vscode.Range(open.positionAt(replacement.start), open.positionAt(replacement.end)), replacement.text)
        changes++
      } else {
        // Created with its text, so it lands complete on disk — as the desktop
        // writes a new file — and the creation is still one undoable step.
        edit.createFile(uri, { ignoreIfExists: false, contents: new TextEncoder().encode(text) })
        changes++
      }
    }
    // What this webview will hold is what it sent; a file D9 adjusted differs,
    // so it hears the adjusted text back as a change, and reloads it.
    for (const file of files) entry.known.set(file.path, { text: file.text, seq: file.base === null ? 0 : file.base + 1 })
    // `edit.size` counts text edits only, not a file it creates: track it here.
    if (changes > 0 && !(await vscode.workspace.applyEdit(edit))) {
      entry.known.clear()
      for (const [path, held] of before) entry.known.set(path, held)
      this.refuse(entry, files, 'VS Code did not apply the edit')
      return
    }
    // A write lands on disk, as it does on the desktop — unless the file had
    // unsaved edits of its own before (a map open in another tab, which this
    // webview counts as closed): saving would save those too, unasked. The
    // editor's own Save always saves: that one the user asked for.
    const own = this.pathOf(entry.document.uri)
    for (const file of files) {
      if (file.save && (file.path === own || !wasDirty.has(file.path))) {
        await this.saveOrReport(this.openDocument(this.uriOf(file.path)), file.path)
      } else {
        entry.touched.add(file.path)
      }
    }
    // An editor's own Save also saves what it changed in other files and left
    // unsaved — a map's tileset, after a fork. The desktop's map saves its
    // tileset with it only when the store says it is dirty, and here the
    // store is clean once VS Code holds the change, so the pair is saved here.
    if (files.some((file) => file.save && file.path === own)) {
      for (const path of entry.touched) {
        await this.saveOrReport(this.openDocument(this.uriOf(path)), path)
      }
      entry.touched.clear()
    }
  }

  /**
   * D9: the batch's files with what other files must follow, by path — the
   * texts that land, in one WorkspaceEdit.
   *
   * A tileset in the batch whose reorder log has entries a map has not seen —
   * tiles were deleted or reordered — renumbers every map drawn with it that
   * is *open* (shown in a tab) or is itself in the batch (`replayReorders`,
   * the desktop's own replay, which also moves the map's `tilesetReorderSeen`
   * stamp). So one undo reverts the tileset and its maps together. A map in
   * the batch matters: meta removal from the tileset tab rewrites a map open
   * in another tab — "closed" to the webview that removes — without
   * renumbering it, as the desktop does for a closed map, while on the
   * desktop the open map would have renumbered itself through the event.
   * The stamp makes it idempotent: a map that already renumbered itself has
   * nothing pending. Closed maps are left alone, as on the desktop: they
   * replay the log when opened, and the exporter replays it before every
   * export. A map with no stamp is left alone too: whether it has seen the
   * log is the user's to say, and its editor asks when it opens.
   */
  private consequences(files: EditedFile[]): Map<string, string> {
    const landing = new Map(files.map((file) => [file.path, file.text]))
    // Open means shown in a tab. VS Code keeps a document loaded for a while
    // after its tab closes, and renumbering that one would leave a dirty map
    // nobody is looking at; it replays the log when it opens, like any closed map.
    const shown = new Set(
      vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .map((tab) => (tab.input instanceof vscode.TabInputText || tab.input instanceof vscode.TabInputCustom ? tab.input.uri.toString() : null))
        .filter((uri): uri is string => uri !== null)
    )
    const maps = new Map<string, string>()
    for (const document of vscode.workspace.textDocuments) {
      if (document.uri.scheme !== 'file' || !document.uri.fsPath.endsWith('.map.json') || !shown.has(document.uri.toString())) continue
      const path = this.pathOf(document.uri)
      if (!path.startsWith('..')) maps.set(path, document.getText())
    }
    for (const file of files) if (file.path.endsWith('.map.json')) maps.set(file.path, file.text)

    this.refreshFromPoses(files, landing, shown)

    for (const file of files) {
      const kind = resourceKindOf(file.path)
      if (kind !== 'tiles' && kind !== 'btiles') continue
      let log: TilesReorderEvent[]
      try {
        const raw = JSON.parse(file.text) as { reorderLog?: TilesReorderEvent[] }
        log = Array.isArray(raw.reorderLog) ? raw.reorderLog : []
      } catch {
        continue
      }
      if (!log.length) continue
      for (const [path, text] of maps) {
        let raw: MapDoc & { tilesetReorderSeen?: number }
        try {
          raw = JSON.parse(landing.get(path) ?? text) as MapDoc & { tilesetReorderSeen?: number }
        } catch {
          continue
        }
        if (typeof raw.tilesetReorderSeen !== 'number' || !samePath(raw.tileset ?? '', file.path)) continue
        const replayed = replayReorders(normalizeMap(raw), log, raw.tilesetReorderSeen)
        if (!replayed.applied) continue
        const content = { ...replayed.doc, tilesetReorderSeen: replayed.seenAt ?? raw.tilesetReorderSeen }
        landing.set(path, serializeResource({ kind: 'map', doc: content as MapDoc }))
        this.log(`Vue editor: ${path} renumbered with ${file.path} (${replayed.applied} reorder${replayed.applied === 1 ? '' : 's'})`)
      }
    }
    return landing
  }

  /**
   * D12: a pose file in the batch — an animated tile, a pattern meta-tile — is
   * copied into the tilesets it is attached to (an animation's first pose, a
   * meta's tiles) and mirrored by the maps that place it. Those copies are
   * refreshed here, in the same edit, for every tileset and map shown in a tab,
   * by the exporter's own refreshes (`refreshTileset`, `refreshMapMetas`)
   * reading what lands: one undo reverts the pose and its copies together.
   *
   * On the desktop each open editor refreshed itself when the pose was saved
   * (`emitAnimSaved`). Here every webview did, live, so one stroke made a
   * tileset edit per tab holding it, the second refused as stale and then
   * repeated (R2 step 4). Closed tilesets and maps are left alone, as on the
   * desktop: they refresh when they open, and the exporter before every export.
   */
  private refreshFromPoses(files: EditedFile[], landing: Map<string, string>, shown: Set<string>): void {
    const poses = files.map((file) => file.path).filter((path) => {
      const kind = resourceKindOf(path)
      return kind === 'anim' || kind === 'metatiles'
    })
    const root = this.projects.current?.root
    if (!poses.length || !root) return
    const read = (path: string): string | null => landing.get(path) ?? this.currentText(this.uriOf(path))
    const attached = (paths: string[]): boolean => paths.some((path) => poses.some((pose) => samePath(path, pose)))
    const open = vscode.workspace.textDocuments
      .filter((document) => document.uri.scheme === 'file' && shown.has(document.uri.toString()))
      .map((document) => this.pathOf(document.uri))
      .filter((path) => !path.startsWith('..'))
    for (const path of open.filter((candidate) => resourceKindOf(candidate) === 'tiles')) {
      const text = read(path)
      if (text === null) continue
      try {
        const raw = JSON.parse(text) as { reorderLog?: TilesReorderEvent[] }
        const parsed = parseResource(path, text)
        if (parsed.kind !== 'tiles') continue
        if (!attached([...parsed.doc.animations.map((binding) => binding.path), ...parsed.doc.metas.map((binding) => binding.path)])) continue
        const before = serializeResource({ kind: 'tiles', doc: { ...parsed.doc, ...(raw.reorderLog ? { reorderLog: raw.reorderLog } : {}) } as TilesDoc })
        const refreshed = refreshTileset(root, parsed.doc, path, read).doc
        const after = serializeResource({ kind: 'tiles', doc: { ...refreshed, ...(raw.reorderLog ? { reorderLog: raw.reorderLog } : {}) } as TilesDoc })
        if (after === before) continue
        landing.set(path, after)
        this.log(`Vue editor: ${path} refreshed from ${poses.join(', ')}`)
      } catch {
        // A tileset whose text does not parse is left as it is; its editor says so.
      }
    }
    for (const path of open.filter((candidate) => candidate.endsWith('.map.json'))) {
      const text = read(path)
      if (text === null) continue
      try {
        const raw = JSON.parse(text) as MapDoc & { tilesetReorderSeen?: number }
        const parsed = parseResource(path, text)
        if (parsed.kind !== 'map' || !attached(parsed.doc.metas.map((ref) => ref.path))) continue
        const stamp = typeof raw.tilesetReorderSeen === 'number' ? { tilesetReorderSeen: raw.tilesetReorderSeen } : {}
        const before = serializeResource({ kind: 'map', doc: { ...parsed.doc, ...stamp } as MapDoc })
        refreshMapMetas(root, parsed, read)
        const after = serializeResource({ kind: 'map', doc: { ...(parsed.doc as MapDoc), ...stamp } as MapDoc })
        if (after === before) continue
        landing.set(path, after)
        this.log(`Vue editor: ${path} mirrors refreshed from ${poses.join(', ')}`)
      } catch {
        // As above.
      }
    }
  }

  /** Tells the webview why, and sends the current text of each file so it reloads. */
  /**
   * Saves a document a write changed. VS Code declines a save when the file on
   * disk is newer than the document (someone wrote it outside VS Code), and
   * says nothing: the edit stays, unsaved, and the person is told.
   */
  private async saveOrReport(document: vscode.TextDocument | undefined, path: string): Promise<void> {
    if (!document?.isDirty || (await document.save())) return
    const message = `${path} not saved: VS Code did not save it (has it changed on disk?); the change is in its unsaved document`
    this.log(`Vue editor: ${message}`)
    this.refusedWrites.push(message)
    void vscode.window.showWarningMessage(`MSXDEVStudio: ${message}`)
  }

  private refuse(entry: Attached, files: EditedFile[], reason: string): void {
    this.log(`Vue editor: edit refused: ${reason}`)
    this.post(entry, { type: 'refused', reason })
    // A stroke that loses the race is one gesture, redrawn from the document
    // (D10). A write is a save the person asked for — an import, the editor's
    // Save — and its dialog cannot know it was refused: say so here.
    const written = files.filter((file) => file.save).map((file) => file.path)
    if (written.length) {
      const message = `${written.join(', ')} not saved: ${reason}`
      this.refusedWrites.push(message)
      void vscode.window.showWarningMessage(`MSXDEVStudio: ${message}`)
    }
    for (const file of files) {
      const text = this.currentText(this.uriOf(file.path))
      if (text === null) continue
      const held = entry.known.get(file.path)
      const seq = held ? held.seq + 1 : 0
      entry.known.set(file.path, { text, seq })
      this.post(entry, { type: 'changed', path: file.path, text, seq })
    }
  }

  /** A file changed (in VS Code, or on disk): every webview holding it, except one that already has this text, is told. */
  private documentChanged(uri: vscode.Uri): void {
    const text = this.currentText(uri)
    if (text === null) return
    const path = this.pathOf(uri)
    for (const entry of this.attached) {
      const held = entry.known.get(path)
      if (!held || held.text === text) continue
      const next = { text, seq: held.seq + 1 }
      entry.known.set(path, next)
      this.post(entry, { type: 'changed', path, ...next })
    }
  }

  private diskChanged(uri: vscode.Uri): void {
    // An open document's own change event covers it (VS Code reloads it from disk).
    if (!this.openDocument(uri)) this.documentChanged(uri)
  }

  private openDocument(uri: vscode.Uri): vscode.TextDocument | undefined {
    return vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString())
  }

  /** The text VS Code has for the file if it is open, else the disk's; null when it does not exist. */
  private currentText(uri: vscode.Uri): string | null {
    const open = this.openDocument(uri)
    if (open) return open.getText()
    try {
      return readFileSync(uri.fsPath, 'utf-8')
    } catch {
      return null
    }
  }

  /** A project-relative path from the desktop's IPC, refused if it leaves the project. */
  private uriOf(path: string): vscode.Uri {
    const root = this.projects.current?.root
    if (!root) throw new Error('No project is open')
    const clean = normalize(path).split('\\').join('/')
    if (isAbsolute(clean) || clean.startsWith('..')) throw new Error(`${path} is outside the project`)
    return vscode.Uri.file(join(root, clean))
  }

  private post(entry: Attached, message: HostToVue): void {
    void entry.panel.webview.postMessage(message)
  }

  /** Project-relative, forward slashes: the path the desktop's IPC and resource exports use. */
  private pathOf(uri: vscode.Uri): string {
    const root = this.projects.current?.root ?? vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath
    return (root ? relative(root, uri.fsPath) : uri.fsPath).split('\\').join('/')
  }
}

export function registerVueEditors(context: vscode.ExtensionContext, host: VueEditorHost): void {
  context.subscriptions.push(host)
  for (const { viewType, entry } of EDITORS) {
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(viewType, host.provider(entry), {
        webviewOptions: { retainContextWhenHidden: false },
        supportsMultipleEditorsPerDocument: true
      })
    )
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('msxdevstudio.importImage', () => host.openPanel('import-image', 'Import image')),
    vscode.commands.registerCommand('msxdevstudio.importSheet', () => host.openPanel('import-sheet', 'Import sheet'))
  )
}

function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

function pageHtml(webview: vscode.Webview, root: vscode.Uri, entry: string): string {
  const nonce = randomBytes(16).toString('base64')
  const source = webview.cspSource
  // Vue binds `style` attributes (canvas sizes, swatch colours): style-src
  // needs 'unsafe-inline' for those, as the desktop renderer has no CSP at all.
  const csp = [
    `default-src 'none'`,
    `img-src ${source} data: blob:`,
    `style-src ${source} 'unsafe-inline'`,
    `font-src ${source}`,
    // The page fetches its worker scripts once and starts them from blobs (see webview-vue/common.ts).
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
<script type="module" nonce="${nonce}" src="${asset(`${entry}.js`)}"></script>
</body>
</html>`
}
