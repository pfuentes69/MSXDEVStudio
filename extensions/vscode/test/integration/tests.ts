/**
 * M1 integration tests, run inside a real VS Code (Extension Development Host)
 * against a fresh copy of demo_msx1 and the native toolchain.
 *
 * Views are driven through `DocumentCoordinator.receive` — the same entry
 * point the webviews post to — after the real webviews have loaded and asked
 * for their first snapshot. Undo, redo, save, revert, external file changes,
 * split views, diagnostics and the MCP server are VS Code's and the
 * extension's own, not stubs.
 */
import * as assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as vscode from 'vscode'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { MapDoc } from '../../../../src/shared/msx/map'
import type { TilesDoc } from '../../../../src/shared/msx/tile'
import { tilePixels } from '../../../../src/shared/msx/tile'
import { isCanonical, revisionOf } from '../../src/core/documents'
import type { Operation } from '../../src/core/operations'
import type { ViewSnapshot } from '../../src/core/protocol'
import type { ExtensionApi } from '../../src/extension'
import type { View } from '../../src/host/coordinator'
import { MAP_VUE_VIEW_TYPE, POSES_VUE_VIEW_TYPE, SPRITES_VUE_VIEW_TYPE, TILES_VUE_VIEW_TYPE } from '../../src/host/vue-editors'
import type { VueEditorState } from '../../src/core/vue-protocol'
import type { SpritesDoc } from '../../../../src/shared/msx/sprite'
import { defaultExport, parseResource, serializeResource } from '../../../../src/shared/msx/resource'
import { normalizeOwnedMeta } from '../../../../src/shared/msx/meta-owned'
import { existsSync, unlinkSync } from 'node:fs'

const WS = process.env.MSXDEVSTUDIO_TEST_WORKSPACE ?? ''
const EVIDENCE = join(process.env.MSXDEVSTUDIO_EVIDENCE ?? join(WS, '..', 'evidence'), 'integration')
const TILES = vscode.Uri.file(join(WS, 'res/tiles.tiles.json'))
const MAP = vscode.Uri.file(join(WS, 'res/level.map.json'))
const SPRITES = vscode.Uri.file(join(WS, 'res/player.sprites.json'))
const evidence: Record<string, unknown> = {}

let api: ExtensionApi
const snapshots = new Map<number, ViewSnapshot>()
let opId = 1000

function record(key: string, value: unknown): void {
  evidence[key] = value
  mkdirSync(EVIDENCE, { recursive: true })
  writeFileSync(join(EVIDENCE, 'integration-evidence.json'), JSON.stringify(evidence, null, 2))
}

async function until<T>(probe: () => T | Promise<T>, what: string, timeout = 30000): Promise<NonNullable<T>> {
  const start = Date.now()
  for (;;) {
    const value = await probe()
    if (value) return value as NonNullable<T>
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const doc = (uri: vscode.Uri): vscode.TextDocument => {
  const found = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
  if (!found) throw new Error(`${uri.fsPath} is not open`)
  return found
}
const viewsOf = (uri: vscode.Uri): View[] => api.coordinator.listViews().filter((view) => view.document.uri.toString() === uri.toString())
const disk = (uri: vscode.Uri): string => readFileSync(uri.fsPath, 'utf-8')

async function snapshotOf(view: View): Promise<ViewSnapshot> {
  await api.coordinator.idle()
  return until(() => snapshots.get(view.id), `a snapshot for view ${view.id}`)
}

/** Sends an operation exactly as a webview would: based on the versions it rendered. */
async function send(view: View, op: Operation, base?: Record<string, number>): Promise<{ ok: boolean; message?: string }> {
  const snap = await snapshotOf(view)
  const rendered = base ?? { [snap.self.uri]: snap.self.version, ...(snap.kind === 'map' && snap.tileset ? { [snap.tileset.uri]: snap.tileset.version } : {}) }
  const outcome = (await api.coordinator.receive(view.id, { type: 'op', opId: opId++, base: rendered, op })) as { ok: boolean; message?: string }
  await api.coordinator.idle()
  return outcome
}

async function focus(uri: vscode.Uri, viewType: string, column = vscode.ViewColumn.Two): Promise<void> {
  await vscode.commands.executeCommand('vscode.openWith', uri, viewType, { viewColumn: column, preserveFocus: false })
  // `undo` acts on the *active* editor: wait until VS Code says it is this one.
  await until(() => {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
    return input instanceof vscode.TabInputCustom && input.uri.toString() === uri.toString() && input.viewType === viewType
  }, `${viewType} to become the active editor`)
  // The tab is active before its webview has keyboard focus, and VS Code
  // routes `undo` to a custom editor by focus: an undo sent at once is
  // sometimes dropped (measured: 1 run in 3 in R2 step 4). Give it a moment.
  await new Promise((resolve) => setTimeout(resolve, 300))
}

async function revert(uri: vscode.Uri, viewType: string, column: vscode.ViewColumn): Promise<void> {
  if (!doc(uri).isDirty) return
  await focus(uri, viewType, column)
  await vscode.commands.executeCommand('workbench.action.files.revert')
  await until(() => !doc(uri).isDirty, `revert of ${uri.fsPath}`)
  await api.coordinator.idle()
}

const tilesOf = (snap: ViewSnapshot): TilesDoc => (snap.kind === 'tiles' ? snap.self.doc! : snap.tileset!.doc!)
const mapOf = (snap: ViewSnapshot): MapDoc => (snap.kind === 'map' ? snap.self.doc! : (null as never))

/** A tile the level map uses in several cells, and one such cell. */
function sharedTile(map: MapDoc): { tile: number; x: number; y: number; uses: number } {
  const data = map.layers[0].data
  const counts = new Map<number, number>()
  for (const value of data) counts.set(value, (counts.get(value) ?? 0) + 1)
  const [tile, uses] = [...counts.entries()].filter(([value]) => value !== 0).sort((a, b) => b[1] - a[1])[0]
  const index = data.indexOf(tile)
  return { tile, uses, x: index % map.width, y: Math.floor(index / map.width) }
}

export function defineTests(): void {
  before(async () => {
    const extension = vscode.extensions.getExtension<ExtensionApi>('msxdevstudio-local.msxdevstudio-vscode')
    assert.ok(extension, 'the extension under development is installed in the host')
    api = await extension.activate()
    // An editor's question is a modal dialog, which a test cannot click: answer yes, and record them.
    api.vueEditors.answerDialogs(true)
    api.coordinator.onDidPost(({ view, message }) => {
      if (message.type === 'snapshot') snapshots.set(view.id, message.snapshot)
    })
    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  })

  describe('M1-B document coordination', () => {
    let mapView: View
    let tilesView: View
    let original: string

    before(async () => {
      await vscode.commands.executeCommand('vscode.openWith', MAP, 'msxdevstudio.map', vscode.ViewColumn.One)
      await vscode.commands.executeCommand('vscode.openWith', TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      mapView = await until(() => viewsOf(MAP)[0], 'the map view')
      tilesView = await until(() => viewsOf(TILES)[0], 'the tileset view')
      original = doc(TILES).getText()
    })

    it('both webviews load and render from the TextDocuments (the map from its tileset)', async () => {
      // A snapshot is only sent after the webview's script ran and posted `ready`.
      const map = await until(() => snapshots.get(mapView.id), 'the map webview to load')
      const tiles = await until(() => snapshots.get(tilesView.id), 'the tileset webview to load')
      assert.equal(map.kind, 'map')
      assert.equal(map.kind === 'map' && map.tileset?.uri, TILES.toString())
      assert.equal(tiles.self.version, doc(TILES).version)
      record('B.load', { project: api.projects.current?.root, mapView: map.self.label, tileset: map.kind === 'map' ? map.tileset?.label : null })
    })

    it('a tileset gesture is one edit, and the dependent map view sees the new tile', async () => {
      const { tile } = sharedTile(mapOf(await snapshotOf(mapView)))
      const before = { version: doc(TILES).version, pixels: tilePixels(tilesOf(await snapshotOf(mapView)), tile) }
      const color = before.pixels[0] === 6 ? 9 : 6
      const outcome = await send(tilesView, { type: 'tiles.paint', tile, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 1 }], color, role: 'fg' })
      assert.ok(outcome.ok, outcome.message)
      assert.equal(doc(TILES).version, before.version + 1, 'one gesture → one document change')
      assert.ok(doc(TILES).isDirty)
      const map = await snapshotOf(mapView)
      assert.equal(map.kind === 'map' && map.tileset?.version, doc(TILES).version, 'the map view re-rendered from the new tileset version')
      assert.notDeepEqual([...tilePixels(tilesOf(map), tile)], [...before.pixels])
      record('B.crossViewEdit', { tile, tilesVersion: [before.version, doc(TILES).version], mapViewSawVersion: map.kind === 'map' ? map.tileset?.version : null })
    })

    it('VS Code undo reverts the whole gesture, redo restores it, and both views follow', async () => {
      const edited = doc(TILES).getText()
      await focus(TILES, 'msxdevstudio.tileset')
      await vscode.commands.executeCommand('undo')
      await until(() => doc(TILES).getText() === original, 'undo')
      assert.equal(doc(TILES).isDirty, false, 'undoing to the saved text makes it clean again')
      const afterUndo = await snapshotOf(mapView)
      assert.equal(afterUndo.kind === 'map' && afterUndo.tileset?.revision, revisionOf(original))
      await vscode.commands.executeCommand('redo')
      await until(() => doc(TILES).getText() === edited, 'redo')
      assert.equal((await snapshotOf(tilesView)).self.revision, revisionOf(edited))
      await vscode.commands.executeCommand('undo')
      await until(() => doc(TILES).getText() === original, 'undo again')
      record('B.undoRedo', { undoneTo: revisionOf(original), redoneTo: revisionOf(edited) })
    })

    it("refuses an operation based on a stale version, and drops a malformed message", async () => {
      const text = doc(TILES).getText()
      const stale = await send(tilesView, { type: 'tiles.paint', tile: 1, points: [{ x: 0, y: 0 }], color: 3, role: 'fg' }, { [TILES.toString()]: doc(TILES).version - 1 })
      assert.equal(stale.ok, false)
      assert.match(stale.message ?? '', /Stale view/)
      const dropped = await api.coordinator.receive(tilesView.id, { type: 'op', opId: 1, base: {}, op: { type: 'tiles.paint', tile: 999, points: [], color: 99, role: 'x' } })
      assert.equal(dropped, undefined)
      assert.equal(doc(TILES).getText(), text)
      record('B.staleAndInvalid', { stale: stale.message, invalid: 'dropped by validation' })
    })

    it('a map pixel fork changes map and tileset in one WorkspaceEdit', async () => {
      const mapBefore = mapOf(await snapshotOf(mapView))
      const tilesBefore = tilesOf(await snapshotOf(mapView))
      const cell = sharedTile(mapBefore)
      const versions = { map: doc(MAP).version, tiles: doc(TILES).version }
      const color = tilePixels(tilesBefore, cell.tile)[0] === 13 ? 12 : 13
      const outcome = await send(mapView, { type: 'map.paintPixels', layer: 0, points: [{ x: cell.x * 8 + 1, y: cell.y * 8 + 1 }], color, role: 'fg', write: 'fork' })
      assert.ok(outcome.ok, outcome.message)
      assert.equal(doc(MAP).version, versions.map + 1)
      assert.equal(doc(TILES).version, versions.tiles + 1)
      assert.ok(doc(MAP).isDirty && doc(TILES).isDirty)
      const after = await snapshotOf(mapView)
      const newIndex = mapOf(after).layers[0].data[cell.y * mapBefore.width + cell.x]
      assert.equal(newIndex, tilesBefore.count, 'the cell points at the appended tile')
      assert.equal(tilesOf(after).count, tilesBefore.count + 1)
      assert.equal(mapOf(after).layers[0].data.filter((v, i) => v !== mapBefore.layers[0].data[i]).length, 1, 'only that cell moved')
      // The tileset view (a different webview) shows the appended tile too.
      assert.equal(tilesOf(await snapshotOf(tilesView)).count, tilesBefore.count + 1)
      record('B.fork', { cell, newIndex, note: outcome.message, versions: { before: versions, after: { map: doc(MAP).version, tiles: doc(TILES).version } } })
    })

    it('reverting only the tileset half leaves a dangling cell that the map view reports', async () => {
      const count = tilesOf(await snapshotOf(mapView)).count
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      const after = await snapshotOf(mapView)
      const dangling = mapOf(after).layers[0].data.filter((value) => value >= tilesOf(after).count).length
      assert.equal(tilesOf(after).count, count - 1)
      assert.equal(dangling, 1, 'the map still names the removed tile; the view flags it')
      await revert(MAP, 'msxdevstudio.map', vscode.ViewColumn.One)
      assert.equal(doc(MAP).getText(), disk(MAP))
      record('B.splitUndoDetected', { dangling })
    })

    it('edit-in-place from the map changes only the tileset, and every cell showing the tile', async () => {
      const map = mapOf(await snapshotOf(mapView))
      const cell = sharedTile(map)
      const outcome = await send(mapView, { type: 'map.paintPixels', layer: 0, points: [{ x: cell.x * 8, y: cell.y * 8 + 7 }], color: 15, role: 'fg', write: 'edit' })
      assert.ok(outcome.ok, outcome.message)
      assert.equal(doc(MAP).isDirty, false, 'the map text is untouched')
      assert.ok(doc(TILES).isDirty)
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      record('B.editInPlace', { tile: cell.tile, cellsShowingIt: cell.uses })
    })

    it('a second view of the same tileset (split) converges with the first', async () => {
      await vscode.commands.executeCommand('vscode.openWith', TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Three)
      const second = await until(() => viewsOf(TILES).find((view) => view.id !== tilesView.id), 'a second tileset view')
      await until(() => snapshots.get(second.id), 'the second view to load')
      const outcome = await send(second, { type: 'tiles.paint', tile: 2, points: [{ x: 4, y: 4 }], color: 8, role: 'fg' })
      assert.ok(outcome.ok, outcome.message)
      const [a, b] = [await snapshotOf(tilesView), await snapshotOf(second)]
      assert.equal(a.self.version, doc(TILES).version)
      assert.equal(a.self.revision, b.self.revision)
      second.panel.dispose()
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      record('B.splitView', { views: 2, convergedAt: a.self.version })
    })

    it('a text edit that breaks the JSON reaches the views, and an operation on it is refused', async () => {
      const edit = new vscode.WorkspaceEdit()
      edit.insert(TILES, new vscode.Position(0, 0), 'garbage')
      assert.ok(await vscode.workspace.applyEdit(edit))
      const broken = await snapshotOf(tilesView)
      assert.equal(broken.self.doc, null)
      assert.match(broken.self.error ?? '', /Invalid JSON/)
      const outcome = await send(tilesView, { type: 'tiles.paint', tile: 1, points: [{ x: 0, y: 0 }], color: 3, role: 'fg' })
      assert.equal(outcome.ok, false)
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      assert.ok((await snapshotOf(tilesView)).self.doc)
      record('B.invalidJson', { error: broken.self.error, opRefused: outcome.message })
    })

    it('save writes canonical text that matches the file on disk', async () => {
      const outcome = await send(tilesView, { type: 'tiles.paint', tile: 5, points: [{ x: 7, y: 7 }], color: 4, role: 'fg' })
      assert.ok(outcome.ok, outcome.message)
      assert.ok(await doc(TILES).save())
      assert.equal(doc(TILES).isDirty, false)
      assert.equal(disk(TILES), doc(TILES).getText())
      assert.ok(isCanonical('res/tiles.tiles.json', disk(TILES)))
      assert.equal((await snapshotOf(tilesView)).self.dirty, false)
      record('B.save', { revision: revisionOf(disk(TILES)) })
    })

    it('an external change to a clean document reloads it and every view', async () => {
      const changed = disk(TILES).replace('"count": ', '"count":  ').replace('"count":  ', '"count": ') + ' '
      writeFileSync(TILES.fsPath, changed)
      await until(() => doc(TILES).getText() === changed, 'VS Code to reload the changed file')
      assert.equal((await snapshotOf(mapView)).kind === 'map' && ((await snapshotOf(mapView)) as Extract<ViewSnapshot, { kind: 'map' }>).tileset?.revision, revisionOf(changed))
      record('B.externalClean', { reloadedRevision: revisionOf(changed) })
    })

    it('an external change to a dirty document does not overwrite the unsaved edit', async () => {
      const outcome = await send(tilesView, { type: 'tiles.paint', tile: 4, points: [{ x: 0, y: 0 }], color: 2, role: 'bg' })
      assert.ok(outcome.ok, outcome.message)
      const unsaved = doc(TILES).getText()
      const external = disk(TILES).trimEnd() + '\n\n'
      writeFileSync(TILES.fsPath, external)
      await new Promise((resolve) => setTimeout(resolve, 2000))
      assert.equal(doc(TILES).getText(), unsaved, 'the person’s unsaved text is kept')
      assert.ok(doc(TILES).isDirty)
      assert.equal(disk(TILES), external, 'and nothing was written over the external change')
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.Two)
      assert.equal(doc(TILES).getText(), external)
      record('B.externalDirty', { kept: 'unsaved text kept; revert loads the external change' })
    })

    it('close and reopen shows what was saved', async () => {
      const saved = disk(TILES)
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      await until(() => viewsOf(TILES).length === 0, 'the views to close')
      await vscode.commands.executeCommand('vscode.openWith', TILES, 'msxdevstudio.tileset', vscode.ViewColumn.One)
      const reopened = await until(() => viewsOf(TILES)[0], 'the reopened view')
      assert.equal((await snapshotOf(reopened)).self.revision, revisionOf(saved))
      record('B.closeReopen', { revision: revisionOf(saved) })
    })
  })

  describe('M1-C build and diagnostics (native toolchain)', () => {
    it('the toolchain check executes every required tool', async () => {
      const result = await api.toolchain.check()
      record('C.toolchain', result)
      for (const check of result.checks) assert.ok(check.ok, `${check.tool}: ${check.detail}`)
    })

    it('a human build saves unsaved project files first and produces a ROM', async () => {
      await vscode.commands.executeCommand('vscode.openWith', TILES, 'msxdevstudio.tileset', vscode.ViewColumn.One)
      const view = await until(() => viewsOf(TILES)[0], 'tileset view')
      assert.ok((await send(view, { type: 'tiles.paint', tile: 5, points: [{ x: 6, y: 6 }], color: 7, role: 'fg' })).ok)
      assert.ok(doc(TILES).isDirty)
      const { outcome } = await api.builds.run('build', 'human')
      assert.ok(outcome.ok, outcome.summary)
      assert.equal(doc(TILES).isDirty, false, 'saved before the build read the disk')
      assert.ok(outcome.artifacts.includes('emul/rom/demo.rom'))
      record('C.humanBuild', outcome)
    })

    it('an agent build with unsaved files is blocked, and the person’s edit is untouched', async () => {
      const view = viewsOf(TILES)[0]
      assert.ok((await send(view, { type: 'tiles.paint', tile: 5, points: [{ x: 5, y: 5 }], color: 7, role: 'fg' })).ok)
      const text = doc(TILES).getText()
      const { outcome } = await api.builds.run('build', 'agent')
      assert.equal(outcome.status, 'blocked')
      assert.equal(doc(TILES).getText(), text)
      assert.ok(doc(TILES).isDirty)
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.One)
      record('C.agentBlocked', outcome)
    })

    it('a refused export fails the build and is a diagnostic on the resource', async () => {
      const saved = disk(TILES)
      const broken = JSON.parse(saved)
      broken.animations[0].path = 'res/missing.anim-tiles.json'
      writeFileSync(TILES.fsPath, `${JSON.stringify(broken, null, 2)}\n`)
      await until(() => doc(TILES).getText() === disk(TILES), 'reload')
      const { outcome, finished } = await api.builds.run('build', 'human')
      assert.equal(outcome.ok, false)
      assert.equal(outcome.stages.export, 'failed')
      assert.equal(outcome.stages.compile, 'ok', 'MSXgl compiled the stale header')
      const diagnostics = vscode.languages.getDiagnostics(TILES)
      assert.ok(diagnostics.some((d) => d.severity === vscode.DiagnosticSeverity.Error && /missing/.test(d.message)))
      writeFileSync(TILES.fsPath, saved)
      await until(() => doc(TILES).getText() === saved, 'reload')
      record('C.exportFailure', { outcome, problems: finished?.problems })
    })

    it('a compiler error is a diagnostic at its line, and opening it lands there', async () => {
      const source = vscode.Uri.file(join(WS, 'player.c'))
      const saved = disk(source)
      const lines = saved.split('\n')
      const at = lines.findIndex((line) => /^(static )?void /.test(line)) + 1
      lines.splice(at, 0, '  this_is_not_declared = 1;')
      writeFileSync(source.fsPath, lines.join('\n'))
      const { outcome } = await api.builds.run('build', 'human')
      assert.equal(outcome.stages.compile, 'failed')
      const diagnostic = vscode.languages.getDiagnostics(source).find((d) => /this_is_not_declared/.test(d.message))
      assert.ok(diagnostic, 'a diagnostic on player.c')
      assert.equal(diagnostic.range.start.line, at, 'zero-based line of the inserted statement')
      const editor = await vscode.window.showTextDocument(source, { selection: diagnostic.range })
      assert.match(editor.document.lineAt(editor.selection.active.line).text, /this_is_not_declared/)
      writeFileSync(source.fsPath, saved)
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      record('C.compilerError', { line: at + 1, message: diagnostic.message, outcome })
    })
  })

  describe('M1-D MCP over HTTP (protocol client)', () => {
    let client: Client
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<CallToolResult> => (await client.callTool({ name, arguments: args })) as CallToolResult
    const textOf = (result: CallToolResult): string => result.content.map((part) => ('text' in part ? part.text : '')).join('\n')

    before(async () => {
      const status = await api.mcp.start(0)
      assert.ok(status.running && status.url, status.error ?? 'MCP did not start')
      client = new Client({ name: 'm1-integration', version: '1' })
      await client.connect(new StreamableHTTPClientTransport(new URL(status.url)))
    })
    after(async () => {
      await client?.close()
      await api.mcp.stop()
    })

    it('offers the desktop tool names and says which project it acts on', async () => {
      const tools = (await client.listTools()).tools.map((tool) => tool.name)
      for (const name of ['project_info', 'read_resource', 'write_resource', 'build', 'get_problems', 'emulator_start', 'emulator_wait', 'emulator_keys', 'emulator_screenshot', 'emulator_peek', 'emulator_stop']) assert.ok(tools.includes(name), name)
      const info = JSON.parse(textOf(await call('project_info')))
      assert.equal(info.root, WS)
      record('D.tools', { tools, root: info.root })
    })

    it("a write to a document with unsaved changes is refused, and the person's edit survives", async () => {
      await vscode.commands.executeCommand('vscode.openWith', TILES, 'msxdevstudio.tileset', vscode.ViewColumn.One)
      const view = await until(() => viewsOf(TILES)[0], 'tileset view')
      assert.ok((await send(view, { type: 'tiles.paint', tile: 3, points: [{ x: 1, y: 1 }], color: 5, role: 'fg' })).ok)
      const unsaved = doc(TILES).getText()
      const read = JSON.parse(textOf(await call('read_resource', { path: 'res/tiles.tiles.json' })))
      const result = await call('write_resource', { path: 'res/tiles.tiles.json', doc: read.doc, revision: read.revision })
      assert.equal(result.isError, true)
      assert.match(textOf(result), /unsaved changes/)
      assert.equal(doc(TILES).getText(), unsaved)
      await revert(TILES, 'msxdevstudio.tileset', vscode.ViewColumn.One)
      record('D.dirtyRefused', textOf(result))
    })

    it('a write based on a stale revision is refused', async () => {
      const read = JSON.parse(textOf(await call('read_resource', { path: 'res/tiles.tiles.json' })))
      writeFileSync(TILES.fsPath, disk(TILES) + '\n')
      await until(() => doc(TILES).getText() === disk(TILES), 'reload')
      const result = await call('write_resource', { path: 'res/tiles.tiles.json', doc: read.doc, revision: read.revision })
      assert.equal(result.isError, true)
      assert.match(textOf(result), /changed since revision/)
      record('D.staleRefused', textOf(result))
    })

    it('a valid write goes through the open document: views update, nothing is left unsaved', async () => {
      const read = JSON.parse(textOf(await call('read_resource', { path: 'res/tiles.tiles.json' })))
      read.doc.tiles[7].pattern = [0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81]
      const result = JSON.parse(textOf(await call('write_resource', { path: 'res/tiles.tiles.json', doc: read.doc, revision: read.revision })))
      assert.equal(doc(TILES).getText(), disk(TILES))
      assert.equal(doc(TILES).isDirty, false)
      assert.equal(result.revision, revisionOf(disk(TILES)))
      const view = viewsOf(TILES)[0]
      assert.equal((await snapshotOf(view)).self.revision, result.revision)
      assert.deepEqual(tilesOf(await snapshotOf(view)).tiles[7].pattern, [0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81])
      record('D.writeThroughDocument', { revision: result.revision, problems: result.problems })
    })

    it('build over MCP is the same controller the command uses', async () => {
      const before = api.builds.lastOutcome?.buildId ?? 0
      const result = await call('build', { command: 'build' })
      assert.ok(!result.isError, textOf(result))
      assert.match(textOf(result), /^Build succeeded\./)
      assert.equal(api.builds.lastOutcome?.buildId, before + 1)
      record('D.build', textOf(result).split('\n').slice(0, 4))
    })

    it('emulator: boot, press keys, and observe the change in screenshots and VRAM', async function () {
      this.timeout(120000)
      const start = await call('emulator_start')
      assert.ok(!start.isError, textOf(start))
      // emulator_wait, not a sleep here: the tool itself is under test, against the real openMSX clock.
      const booted = await call('emulator_wait', { ms: 12000 })
      assert.ok(!booted.isError, textOf(booted))
      const shot = async (name: string): Promise<string> => {
        const result = await call('emulator_screenshot')
        const image = result.content[0] as { type: string; data: string }
        assert.equal(image.type, 'image')
        writeFileSync(join(EVIDENCE, name), Buffer.from(image.data, 'base64'))
        return image.data
      }
      // SCREEN 2 sprite attribute table: Y, X, pattern, colour per sprite.
      const sat = async (): Promise<string> => textOf(await call('emulator_peek', { space: 'vram', address: 0x1b00, length: 16 }))
      const title = await shot('emu-1-title.png')
      assert.ok(!(await call('emulator_keys', { keys: ['SPACE'], ms: 300 })).isError)
      assert.ok(!(await call('emulator_wait', { ms: 3000 })).isError)
      const game = await shot('emu-2-game.png')
      assert.notEqual(game, title, 'SPACE left the title screen')
      const satBefore = await sat()
      assert.ok(!(await call('emulator_keys', { keys: ['RIGHT'], ms: 1500 })).isError)
      const settled = await call('emulator_wait', { ms: 300 })
      assert.ok(!settled.isError, textOf(settled))
      const satAfter = await sat()
      const moved = await shot('emu-3-moved-right.png')
      const xOf = (dump: string): number => parseInt(dump.split(':')[1].trim().split(' ')[1], 16)
      record('D.emulator', { status: JSON.parse(textOf(start)), booted: textOf(booted), settled: textOf(settled), satBefore, satAfter, xBefore: xOf(satBefore), xAfter: xOf(satAfter) })
      assert.ok(xOf(satAfter) > xOf(satBefore), `sprite 0 X moved right: ${xOf(satBefore)} → ${xOf(satAfter)}`)
      assert.notEqual(moved, game)
      assert.ok(!(await call('emulator_stop')).isError)
    })
  })

  describe('R1 the desktop Vue sprite editor in a webview', () => {
    let first: VueEditorState
    let original: string

    const vue = (): ExtensionApi['vueEditors'] => api.vueEditors
    const sprites = (text: string): SpritesDoc => JSON.parse(text) as SpritesDoc
    /** A pixel the first plane of sprite 0, frame 0 does not have set yet. */
    function blankPixel(sheet: SpritesDoc): { x: number; y: number } {
      const pattern = sheet.sprites[0].frames[0].layers[0].pattern
      for (let y = 0; y < sheet.size; y++) {
        for (let x = 0; x < sheet.size; x++) {
          const byte = sheet.size === 16 ? (x >= 8 ? 16 : 0) + y : y
          if (!(pattern[byte] & (0x80 >> (x % 8)))) return { x, y }
        }
      }
      throw new Error('sprite 0 has no blank pixel')
    }
    /** The next state the editor reports in which `test` holds. */
    async function stateWhere(test: (state: VueEditorState) => boolean, what: string): Promise<VueEditorState> {
      return until(async () => {
        const state = vue().lastState(SPRITES)
        if (state && test(state)) return state
        return null
      }, what, 15000)
    }

    before(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      original = disk(SPRITES)
      await focus(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      first = await stateWhere((state) => !state.loading, 'the Vue editor to load its document')
    })

    after(async () => {
      await revert(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    })

    it('mounts the unchanged desktop editor, which loads the TextDocument through window.api', () => {
      assert.equal(first.error, null)
      assert.equal(first.sprites, sprites(original).sprites.length)
      // What the editor holds is the file as the desktop's parser reads it
      // (defaults the demo file leaves out filled in, like a desktop save).
      assert.equal(first.text, serializeResource(parseResource('res/player.sprites.json', original)))
      record('R1.load', { sprites: first.sprites, unsupported: first.unsupported })
    })

    it("an editor commit is one TextDocument edit: dirty in VS Code, nothing written to disk", async () => {
      const { x, y } = blankPixel(sprites(first.text))
      const painted = await vue().nextState(SPRITES, { type: 'test', op: 'paint', x, y })
      assert.notEqual(painted.text, first.text, 'the stroke changed the editor document')
      await until(() => doc(SPRITES).getText() === painted.text, 'the TextDocument to hold the commit')
      assert.equal(doc(SPRITES).isDirty, true)
      assert.equal(disk(SPRITES), original, 'nothing was written to disk')
      record('R1.commit', { pixel: { x, y }, dirty: doc(SPRITES).isDirty })
    })

    it("VS Code's undo and redo drive the editor, which reloads through its outside-change path", async () => {
      const edited = doc(SPRITES).getText()
      await focus(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('undo')
      await until(() => doc(SPRITES).getText() === original, 'undo to restore the file text')
      assert.equal(doc(SPRITES).isDirty, false)
      const undone = await stateWhere((state) => state.text === first.text, 'the editor to show the undone document')
      await vscode.commands.executeCommand('redo')
      await until(() => doc(SPRITES).getText() === edited, 'redo')
      const redone = await stateWhere((state) => state.text === edited, 'the editor to show the redone document')
      record('R1.undoRedo', { undone: undone.text === first.text, redone: redone.text === edited })
    })

    it('a change from the JSON text (another editor of the same document) reaches the Vue editor', async () => {
      const sheet = sprites(doc(SPRITES).getText())
      sheet.sprites[0].name = 'renamed_in_text'
      const edit = new vscode.WorkspaceEdit()
      const text = doc(SPRITES).getText()
      edit.replace(SPRITES, new vscode.Range(doc(SPRITES).positionAt(0), doc(SPRITES).positionAt(text.length)), `${JSON.stringify(sheet, null, 2)}\n`)
      assert.ok(await vscode.workspace.applyEdit(edit))
      const seen = await stateWhere((state) => sprites(state.text).sprites[0].name === 'renamed_in_text', 'the editor to pick up the text change')
      record('R1.textChange', { name: sprites(seen.text).sprites[0].name })
    })

    it("the editor's own Save saves the TextDocument through VS Code", async () => {
      await vue().nextState(SPRITES, { type: 'test', op: 'save' })
      await until(() => !doc(SPRITES).isDirty, 'the save')
      assert.equal(disk(SPRITES), doc(SPRITES).getText())
      assert.equal(sprites(disk(SPRITES)).sprites[0].name, 'renamed_in_text')
      const state = vue().lastState(SPRITES)
      record('R1.save', { saved: true, unsupported: state?.unsupported ?? [] })
      // Put the fixture back for whatever runs after this group.
      writeFileSync(SPRITES.fsPath, original)
      await until(() => doc(SPRITES).getText() === original, 'the restored file to reload')
    })

    it("the editor's own Undo and Redo buttons are VS Code's undo and redo, not new edits", async () => {
      assert.equal(doc(SPRITES).isDirty, false)
      const clean = doc(SPRITES).getText()
      const loaded = await stateWhere((state) => sprites(state.text).sprites[0].name === sprites(clean).sprites[0].name, 'the editor to show the restored file')
      const painted = await vue().nextState(SPRITES, { type: 'test', op: 'paint', ...blankPixel(sprites(loaded.text)) })
      await until(() => doc(SPRITES).getText() === painted.text, 'the stroke to reach the TextDocument')
      await vue().nextState(SPRITES, { type: 'test', op: 'undoButton' })
      // An undo, not a forward edit: the text is the saved text again, and the tab is clean.
      await until(() => doc(SPRITES).getText() === clean, 'the Undo button to undo the stroke')
      assert.equal(doc(SPRITES).isDirty, false, 'undoing to the saved text leaves nothing unsaved')
      await stateWhere((state) => state.text === loaded.text, 'the editor to show the undone document')
      await vue().nextState(SPRITES, { type: 'test', op: 'redoButton' })
      await until(() => doc(SPRITES).getText() === painted.text, 'the Redo button to redo it')
      await stateWhere((state) => state.text === painted.text, 'the editor to show the redone document')
      record('R1.undoButtons', { undoClean: true, redone: true })
    })

    it("takes its colours from the user's VS Code theme, and follows a theme change", async () => {
      const ask = (): Promise<VueEditorState> => vue().nextState(SPRITES, { type: 'test', op: 'state' })
      const before = (await ask()).colors
      assert.ok(before.vscodeForeground, 'VS Code sets its theme variables on the webview')
      assert.equal(before.text, before.vscodeForeground)
      assert.equal(before.accent, before.vscodeButton)
      const workbench = vscode.workspace.getConfiguration('workbench')
      const previous = workbench.inspect<string>('colorTheme')?.globalValue
      const other = before.theme === 'light' ? 'Default Dark Modern' : 'Default Light Modern'
      await workbench.update('colorTheme', other, vscode.ConfigurationTarget.Global)
      try {
        const after = await until(async () => {
          const now = (await ask()).colors
          return now.vscodeForeground !== before.vscodeForeground ? now : null
        }, 'the webview to receive the new theme')
        assert.equal(after.text, after.vscodeForeground)
        assert.equal(after.accent, after.vscodeButton)
        assert.notEqual(after.theme, before.theme, 'color-scheme follows the kind of theme')
        record('R1.theme', { before, after })
      } finally {
        await workbench.update('colorTheme', previous, vscode.ConfigurationTarget.Global)
      }
    })

    it("the desktop's image import (its quantize worker) runs in the webview", async () => {
      const state = await vue().nextState(SPRITES, { type: 'test', op: 'imageImport' })
      record('R1.imageImport', state.imageImport)
      assert.ok(state.imageImport?.ok, state.imageImport?.error)
      assert.equal(state.imageImport.width, 16)
      assert.equal(state.imageImport.colors, 2)
    })

    it('the sheet-import dialog opens from the sprite list on this file, free to pick another (R2 step 4)', async () => {
      const state = await vue().nextState(SPRITES, { type: 'test', op: 'openSheetImport' })
      record('R1.sheetDialog', { dialog: state.sheetDialog, unsupported: state.unsupported })
      assert.ok(state.sheetDialog?.open, 'the dialog is showing')
      assert.ok(!state.sheetDialog.destinationLocked && !state.sheetDialog.targetLocked, 'both pickers are free')
      assert.equal(state.sheetDialog.target, 'res/player.sprites.json')
      assert.deepEqual(state.unsupported, [], 'the dialog asked for nothing the host cannot answer')
    })

    it("the dialog's import lands in this document as a VS Code edit", async () => {
      const before = doc(SPRITES).getText()
      const onDisk = disk(SPRITES)
      // The import commits mid-way, and each commit reports a state: wait for the one carrying its outcome.
      void vue().nextState(SPRITES, { type: 'test', op: 'sheetImport' })
      const state = await stateWhere((candidate) => candidate.sheetImport !== undefined, 'the import outcome')
      record('R1.sheetImport', state.sheetImport)
      assert.equal(state.sheetImport?.failed, false, state.sheetImport?.status)
      await until(() => doc(SPRITES).getText() !== before, 'the import to reach the TextDocument')
      assert.equal(doc(SPRITES).isDirty, true)
      const names = sprites(doc(SPRITES).getText()).sprites.map((sprite) => sprite.name)
      assert.ok(names.includes('imported'), `a character named "imported" in ${names.join(', ')}`)
      assert.equal(disk(SPRITES), onDisk, 'nothing written to disk')
    })

    it("the editor's Ctrl+Z handler does not undo a second time beside VS Code's keybinding", async () => {
      const before = doc(SPRITES).getText()
      await vue().nextState(SPRITES, { type: 'test', op: 'ctrlZ' })
      // Give a stray undo time to arrive.
      await new Promise((resolve) => setTimeout(resolve, 500))
      assert.equal(doc(SPRITES).getText(), before)
      record('R1.keyboardGuard', { unchanged: true })
    })
    describe('R2 step 1: the files an editor touches beyond its own', () => {
      const OTHER = vscode.Uri.file(join(WS, 'res/intro.map.json'))
      const other = (): vscode.TextDocument => doc(OTHER)
      const readOther = async (): Promise<string> => {
        const state = await vue().nextState(SPRITES, { type: 'test', op: 'readOther', path: 'res/intro.map.json' })
        assert.ok(state.readOther?.ok, state.readOther?.error)
        return state.readOther.text!
      }
      const replaceAll = async (uri: vscode.Uri, text: string): Promise<void> => {
        const edit = new vscode.WorkspaceEdit()
        edit.replace(uri, new vscode.Range(doc(uri).positionAt(0), doc(uri).positionAt(doc(uri).getText().length)), text)
        assert.ok(await vscode.workspace.applyEdit(edit))
      }

      before(async () => {
        await vscode.workspace.openTextDocument(OTHER)
        await revert(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      })

      after(async () => {
        for (const uri of [OTHER, SPRITES]) {
          if (!doc(uri).isDirty) continue
          await vscode.window.showTextDocument(uri)
          await vscode.commands.executeCommand('workbench.action.files.revert')
        }
        await focus(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      })

      it("reading another file gets its unsaved text in VS Code, and later changes to it reach the webview", async () => {
        const unsaved = `${other().getText()} `
        await replaceAll(OTHER, unsaved)
        assert.equal(await readOther(), unsaved, 'the TextDocument, not the disk')
        const later = `${unsaved} `
        await replaceAll(OTHER, later)
        // `fs:read` answers from what the webview holds: kept current by the host's `changed`.
        await until(async () => (await readOther()) === later, 'the change to reach the webview')
        record('R2.read', { unsavedSeen: true, laterSeen: true })
      })

      it('a gesture that changes two files is one edit, and one undo reverts both', async () => {
        const spritesBefore = doc(SPRITES).getText()
        const otherBefore = await readOther()
        const state = vue().lastState(SPRITES)!
        await vue().nextState(SPRITES, { type: 'test', op: 'paintAndWrite', ...blankPixel(sprites(state.text)), path: 'res/intro.map.json', text: `${otherBefore}\n` })
        await until(() => doc(SPRITES).getText() !== spritesBefore && other().getText() === `${otherBefore}\n`, 'both files to change')
        await focus(SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
        await vscode.commands.executeCommand('undo')
        await until(() => doc(SPRITES).getText() === spritesBefore && other().getText() === otherBefore, 'one undo to revert both files')
        record('R2.twoFiles', { oneUndoRevertedBoth: true })
      })

      it('an edit based on a text the file no longer has is refused, and the webview gets the current text', async () => {
        const based = await readOther()
        // The webview builds its edit from `based`; the file changes before the host sees it.
        void vue().nextState(SPRITES, { type: 'test', op: 'writeOther', path: 'res/intro.map.json', text: `${based}\n\n` })
        const meanwhile = `${based}  `
        await replaceAll(OTHER, meanwhile)
        const refusal = await until(async () => {
          if (other().getText() !== meanwhile) return 'applied'
          const reason = (await vue().nextState(SPRITES, { type: 'test', op: 'state' })).lastRefusal ?? ''
          return reason.includes('intro.map.json') ? reason : null
        }, 'the host to refuse the stale edit')
        assert.equal(other().getText(), meanwhile, 'the stale write did not land')
        assert.match(refusal, /intro\.map\.json changed since/)
        await until(async () => (await readOther()) === meanwhile, 'the webview to hold the current text')
        record('R2.stale', { refusal })
      })
    })

  })

  describe('R2 step 2: the desktop tileset editor (ported from M1-B)', () => {
    let original: string
    /** The document once the editor has opened it: opening can refresh derived data (below). */
    let opened: string
    let first: VueEditorState
    const vue = (): ExtensionApi['vueEditors'] => api.vueEditors
    const tiles = (text: string): TilesDoc & { reorderLog?: unknown[] } => JSON.parse(text) as TilesDoc & { reorderLog?: unknown[] }
    /** Paper at (0,0) of tile 0, which is solid ink in the demo: one real change. */
    const stroke = (index = 0): Promise<VueEditorState> => vue().nextState(TILES, { type: 'test', op: 'paint', x: 0, y: 0, role: 'bg' }, index)
    const stateWhere = (test: (state: VueEditorState) => boolean, what: string, index = 0): Promise<VueEditorState> =>
      until(() => {
        const state = vue().lastState(TILES, index)
        return state && test(state) ? state : null
      }, what, 15000)
    const ask = async (index = 0): Promise<VueEditorState> => vue().nextState(TILES, { type: 'test', op: 'state' }, index)
    /**
     * Reverts, then waits for the editor to show the file again. The desktop's
     * outside-change path coalesces changes for 80 ms, so a change made right
     * after a revert would otherwise be what the editor reloads.
     */
    const revertAndSettle = async (): Promise<void> => {
      await revert(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await until(async () => (await ask()).text === first.text, 'the editor to show the reverted file')
    }
    const replaceAll = async (text: string): Promise<void> => {
      const edit = new vscode.WorkspaceEdit()
      edit.replace(TILES, new vscode.Range(doc(TILES).positionAt(0), doc(TILES).positionAt(doc(TILES).getText().length)), text)
      assert.ok(await vscode.workspace.applyEdit(edit))
    }

    before(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      original = disk(TILES)
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      first = await stateWhere((state) => !state.loading, 'the tileset editor to load')
      // Opening refreshes what the tileset copies from other files (an
      // attached animation's first pose), as the desktop does, and that is an
      // edit when the file held stale copies. Wait for it to land.
      opened = doc(TILES).getText()
    })

    after(async () => {
      await revert(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      writeFileSync(TILES.fsPath, original)
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    })

    it('loads the TextDocument through the tileset store, reorder log and all', () => {
      assert.equal(first.error, null)
      assert.equal(first.tiles, tiles(original).count)
      assert.deepEqual(tiles(first.text).reorderLog, tiles(original).reorderLog, 'the store keeps the sibling key a save must write')
      record('R2s2.load', { tiles: first.tiles, unsupported: first.unsupported })
    })

    it('a stroke is one TextDocument edit: dirty in VS Code, nothing written to disk', async () => {
      const painted = await stroke()
      assert.notEqual(painted.text, first.text)
      await until(() => doc(TILES).getText() === painted.text, 'the stroke to reach the TextDocument')
      assert.equal(doc(TILES).isDirty, true)
      assert.equal(disk(TILES), original)
      assert.deepEqual(tiles(doc(TILES).getText()).reorderLog, tiles(original).reorderLog, 'the reorder log survives an edit')
    })

    it("VS Code's undo and redo drive the editor", async () => {
      const edited = doc(TILES).getText()
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('undo')
      await until(() => doc(TILES).getText() === opened, 'undo')
      // The editor's text is the parsed file, defaults filled in, so it is compared with what it first showed.
      await stateWhere((state) => state.text === first.text, 'the editor to show the undone tileset')
      await vscode.commands.executeCommand('redo')
      await until(() => doc(TILES).getText() === edited, 'redo')
      await stateWhere((state) => state.text === edited, 'the editor to show the redone tileset')
    })

    it("the editor's own Undo button is VS Code's undo", async () => {
      await vue().nextState(TILES, { type: 'test', op: 'undoButton' })
      await until(() => doc(TILES).getText() === opened, 'the Undo button to undo the stroke')
      // The editor reloads 80 ms after an outside change; the next test paints on what it shows.
      await until(async () => (await ask()).text === first.text, 'the editor to show the undone tileset')
    })

    it('a second view of the same tileset (split) follows the first', async () => {
      await vscode.commands.executeCommand('vscode.openWith', TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await until(() => vue().viewsOf(TILES) === 2, 'the second view')
      await stateWhere((state) => !state.loading, 'the second view to load', 1)
      const painted = await stroke(0)
      await stateWhere((state) => state.text === painted.text, 'the second view to show the stroke', 1)
      await vscode.commands.executeCommand('workbench.action.closeEditorsInGroup', vscode.ViewColumn.Two)
      await revertAndSettle()
      record('R2s2.split', { converged: true })
    })

    it('broken JSON from the text editor is shown, and refuses edits until the text is fixed', async () => {
      await replaceAll('{ "version": 1, "mode": ')
      const shown = await until(async () => {
        const state = await ask()
        return state.fileProblem ? state : null
      }, 'the editor to say the file does not parse')
      await stroke()
      await new Promise((resolve) => setTimeout(resolve, 500))
      assert.equal(doc(TILES).getText(), '{ "version": 1, "mode": ', 'the typing in progress was not overwritten')
      const refused = (await ask()).lastRefusal ?? ''
      assert.match(refused, /not valid JSON/)
      await replaceAll(opened)
      await until(async () => {
        const state = await ask()
        return !state.fileProblem && state.text === first.text
      }, 'the editor to reload the fixed text')
      await revertAndSettle()
      record('R2s2.invalidJson', { problem: shown.fileProblem, refused })
    })

    it("the editor's own Save writes the TextDocument, reorder log included", async () => {
      const painted = await stroke()
      await until(() => doc(TILES).getText() === painted.text, 'the stroke')
      await vue().nextState(TILES, { type: 'test', op: 'save' })
      await until(() => !doc(TILES).isDirty, 'the save')
      assert.equal(disk(TILES), doc(TILES).getText())
      assert.deepEqual(tiles(disk(TILES)).reorderLog, tiles(original).reorderLog)
      writeFileSync(TILES.fsPath, original)
      await until(() => doc(TILES).getText() === original, 'the restored file to reload')
    })

    it('a change on disk to a clean document reloads the editor', async () => {
      const outside = { ...tiles(original), count: tiles(original).count - 1 }
      outside.tiles = outside.tiles.slice(0, outside.count)
      const text = `${JSON.stringify(outside, null, 2)}\n`
      writeFileSync(TILES.fsPath, text)
      await until(() => doc(TILES).getText() === text, 'VS Code to reload the file')
      await stateWhere((state) => state.tiles === outside.count, 'the editor to show the file as changed on disk')
      writeFileSync(TILES.fsPath, original)
      await until(() => doc(TILES).getText() === original, 'the restored file')
      await stateWhere((state) => state.tiles === tiles(original).count, 'the editor to show it restored')
    })

    it('a change on disk to a dirty document leaves the unsaved edit in place', async () => {
      const painted = await stroke()
      await until(() => doc(TILES).getText() === painted.text && doc(TILES).isDirty, 'an unsaved stroke')
      const outside = `${original}\n`
      writeFileSync(TILES.fsPath, outside)
      await new Promise((resolve) => setTimeout(resolve, 2000))
      assert.equal(doc(TILES).getText(), painted.text, 'VS Code keeps the unsaved edit')
      assert.equal(vue().lastState(TILES)?.text, painted.text, 'and so does the editor')
      writeFileSync(TILES.fsPath, original)
      await revertAndSettle()
    })

    it('closing and reopening shows what was saved', async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      await until(() => vue().viewsOf(TILES) === 0, 'the editor to close')
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      const reopened = await stateWhere((state) => !state.loading, 'the editor to reopen')
      assert.equal(reopened.text, first.text)
    })
  })

  describe('R2 step 3: the desktop map editor with its tileset in another tab', () => {
    const BACKGROUND = vscode.Uri.file(join(WS, 'res/background.map.json'))
    const originals = new Map<string, string>()
    let tilesFirst: VueEditorState
    let mapFirst: VueEditorState
    const vue = (): ExtensionApi['vueEditors'] => api.vueEditors
    const ask = (uri: vscode.Uri): Promise<VueEditorState> => vue().nextState(uri, { type: 'test', op: 'state' })
    const settleOn = (uri: vscode.Uri, test: (state: VueEditorState) => boolean, what: string): Promise<VueEditorState> =>
      until(async () => {
        // A view that VS Code has not created yet is simply not there yet.
        if (!vue().viewsOf(uri)) return null
        const state = await ask(uri)
        return test(state) ? state : null
      }, what, 20000)
    const json = <T>(uri: vscode.Uri): T => JSON.parse(doc(uri).getText()) as T
    const mapCells = (uri: vscode.Uri): number[] => json<MapDoc>(uri).layers[0].data
    /** A role that changes pixel (0,0) of tile `index`: paper over ink, ink over paper. */
    const roleFor = (index: number): 'fg' | 'bg' => ((json<TilesDoc>(TILES).tiles[index].pattern[0] & 0x80) ? 'bg' : 'fg')
    /**
     * Puts the three files back, on disk and in VS Code, without touching the
     * UI: an editor shown, reverted and closed as the "active" one closes
     * whichever tab happens to be active when focus does not move.
     */
    const restoreAll = async (): Promise<void> => {
      for (const uri of [TILES, MAP, BACKGROUND]) {
        const original = originals.get(uri.fsPath)!
        const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
        if (!open) {
          if (disk(uri) !== original) writeFileSync(uri.fsPath, original)
          continue
        }
        if (open.getText() !== original) {
          const edit = new vscode.WorkspaceEdit()
          edit.replace(uri, new vscode.Range(open.positionAt(0), open.positionAt(open.getText().length)), original)
          assert.ok(await vscode.workspace.applyEdit(edit))
        }
        if (open.isDirty) await open.save()
        if (disk(uri) !== original) writeFileSync(uri.fsPath, original)
      }
      // Only the tabs that are open: a test may have closed one.
      if (vue().viewsOf(TILES)) await settleOn(TILES, (state) => state.text === tilesFirst.text, 'the tileset tab to show the restored file')
      if (vue().viewsOf(MAP)) await settleOn(MAP, (state) => state.text === mapFirst.text && state.tilesetText === tilesFirst.text, 'the map tab to show the restored files')
    }

    before(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      for (const uri of [TILES, MAP, BACKGROUND]) originals.set(uri.fsPath, disk(uri))
      await vscode.commands.executeCommand('vscode.openWith', TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('vscode.openWith', MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      tilesFirst = await settleOn(TILES, (state) => !state.loading, 'the tileset tab to load')
      mapFirst = await settleOn(MAP, (state) => !state.loading && Boolean(state.tilesetText), 'the map tab to load with its tileset')
    })

    after(async () => {
      await restoreAll()
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    })

    it("a desktop confirm() in a webview returns false at once, showing nothing (the sandbox has no allow-modals)", async () => {
      const state = await vue().nextState(MAP, { type: 'test', op: 'confirmProbe' })
      record('R2s3.confirm', state.confirmProbe)
      assert.equal(state.confirmProbe?.result, false)
    })

    it("so the editors ask through ask(), which VS Code answers with a modal dialog", async () => {
      const asked = vue().askedDialogs().length
      void vue().nextState(MAP, { type: 'test', op: 'askProbe' })
      const state = await settleOn(MAP, (candidate) => candidate.askProbe !== undefined, 'the answer')
      assert.equal(state.askProbe, true, 'the answer the dialog gave')
      assert.deepEqual(vue().askedDialogs().slice(asked), ['ask probe (integration test)'])
    })

    it('the map opens with its tileset, read through the bridge', () => {
      assert.equal(mapFirst.error, null)
      assert.equal(mapFirst.tileset, 'res/tiles.tiles.json')
      assert.equal(mapFirst.tiles, json<TilesDoc>(TILES).count)
      assert.equal(mapFirst.tilesetText, tilesFirst.text, 'the same tileset the tileset tab shows')
      assert.equal(mapFirst.dangling, 0)
      record('R2s3.open', { tiles: mapFirst.tiles, unsupported: [...tilesFirst.unsupported, ...mapFirst.unsupported] })
    })

    it('a stroke in the tileset tab reaches the map tab', async () => {
      const painted = await vue().nextState(TILES, { type: 'test', op: 'paint', x: 0, y: 0, role: roleFor(0) })
      await settleOn(MAP, (state) => state.tilesetText === painted.text, 'the map tab to draw with the changed tileset')
      await restoreAll()
    })

    it('a fork from the map tab is one edit across the map and its tileset, and one undo reverts both', async () => {
      const tilesBefore = doc(TILES).getText()
      const mapBefore = doc(MAP).getText()
      const count = json<TilesDoc>(TILES).count
      await vue().nextState(MAP, { type: 'test', op: 'paint', x: 0, y: 0, role: roleFor(mapCells(MAP)[0]), write: 'fork' })
      await until(() => json<TilesDoc>(TILES).count === count + 1 && doc(MAP).getText() !== mapBefore, 'the fork to reach both documents')
      assert.equal(mapCells(MAP)[0], count, 'the cell points at the new tile')
      await settleOn(TILES, (state) => state.tiles === count + 1, 'the tileset tab to show the new tile')
      await focus(MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await vscode.commands.executeCommand('undo')
      await until(() => doc(TILES).getText() === tilesBefore && doc(MAP).getText() === mapBefore, 'one undo to revert both files')
      await settleOn(TILES, (state) => state.tiles === count, 'the tileset tab to follow the undo')
      record('R2s3.fork', { newTile: count, oneUndo: true })
    })

    it('an edit in place from the map changes only the tileset, and every view follows', async () => {
      const tilesBefore = doc(TILES).getText()
      const mapBefore = json<MapDoc>(MAP)
      await vue().nextState(MAP, { type: 'test', op: 'paint', x: 0, y: 0, role: roleFor(mapCells(MAP)[0]), write: 'edit' })
      await until(() => doc(TILES).getText() !== tilesBefore, 'the edit to reach the tileset')
      // The map's text may change once — its first edit writes it in the form a
      // desktop save does (M1 finding 3) — but nothing it says moves.
      assert.deepEqual(json<MapDoc>(MAP).layers.map((layer) => layer.data), mapBefore.layers.map((layer) => layer.data), 'no cell of the map changed')
      assert.equal(json<MapDoc>(MAP).tileset, mapBefore.tileset)
      const edited = doc(TILES).getText()
      await settleOn(TILES, (state) => state.text === edited, 'the tileset tab to show the edited tile')
      await focus(MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await vscode.commands.executeCommand('undo')
      await until(() => doc(TILES).getText() === tilesBefore, 'undo from the map tab')
      await restoreAll()
    })

    it("undoing only the tileset's half of a fork leaves cells the map reports as missing", async () => {
      const count = json<TilesDoc>(TILES).count
      await vue().nextState(MAP, { type: 'test', op: 'paint', x: 0, y: 0, role: roleFor(mapCells(MAP)[0]), write: 'fork' })
      await until(() => json<TilesDoc>(TILES).count === count + 1, 'the fork')
      // A change to the map alone after the fork: VS Code can no longer undo the fork in both files.
      await vue().nextState(MAP, { type: 'test', op: 'setCell', x: 5, y: 0, tile: 3 })
      await until(() => mapCells(MAP)[5] === 3, 'the map-only edit')
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('undo')
      await until(() => json<TilesDoc>(TILES).count === count, "the tileset's half to be undone")
      assert.equal(mapCells(MAP)[0], count, 'the map still points at the forked tile')
      const reported = await settleOn(MAP, (state) => (state.dangling ?? 0) > 0, 'the map tab to report the missing tile')
      record('R2s3.splitUndo', { dangling: reported.dangling })
      await restoreAll()
    })

    it('a reorder in the tileset tab renumbers every open map in the same edit, and one undo reverts all', async () => {
      await vscode.window.showTextDocument(BACKGROUND, { preview: false, viewColumn: vscode.ViewColumn.Three, preserveFocus: true })
      const before = new Map([TILES, MAP, BACKGROUND].map((uri) => [uri.toString(), doc(uri).getText()]))
      const level35 = mapCells(MAP).filter((tile) => tile === 35).length
      const background36 = mapCells(BACKGROUND).filter((tile) => tile === 36).length
      // Moving 35 to 36 swaps them: the level map's 35s become 36, the background's 36s become 35.
      await vue().nextState(TILES, { type: 'test', op: 'reorder', from: 35, to: 36 })
      await until(() => [TILES, MAP, BACKGROUND].every((uri) => doc(uri).getText() !== before.get(uri.toString())), 'the reorder to reach all three files')
      // The level map uses no 36 of its own, so its 36s are exactly its old 35s.
      assert.equal(mapCells(MAP).filter((tile) => tile === 36).length, level35)
      assert.equal(mapCells(MAP).filter((tile) => tile === 35).length, 0, "no level cell still names the old 35")
      assert.equal(mapCells(BACKGROUND).filter((tile) => tile === 35).length, background36, 'the background map followed')
      const log = json<{ reorderLog: { at: number }[] }>(TILES).reorderLog
      assert.equal(json<{ tilesetReorderSeen: number }>(MAP).tilesetReorderSeen, log.at(-1)!.at, 'the map is stamped with the reorder it has seen')
      await settleOn(MAP, (state) => state.text === doc(MAP).getText(), 'the map tab to show the renumbered map')
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('undo')
      await until(() => [TILES, MAP, BACKGROUND].every((uri) => doc(uri).getText() === before.get(uri.toString())), 'one undo to revert the tileset and both maps')
      record('R2s3.reorder', { levelCellsMoved: level35, backgroundCellsMoved: background36, oneUndo: true })
      await restoreAll()
    })

    it('a map that is closed is not touched by a reorder', async () => {
      // Close the map's own tab(s): group numbers shift as tabs come and go.
      const mapTabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.toString() === MAP.toString())
      await vscode.window.tabGroups.close(mapTabs)
      await until(() => vue().viewsOf(MAP) === 0, 'the map tab to close')
      const mapOnDisk = disk(MAP)
      await vue().nextState(TILES, { type: 'test', op: 'reorder', from: 35, to: 36 })
      await until(() => (json<{ reorderLog: unknown[] }>(TILES).reorderLog?.length ?? 0) > 1, 'the reorder')
      await new Promise((resolve) => setTimeout(resolve, 500))
      const lingering = vscode.workspace.textDocuments.find((d) => d.uri.toString() === MAP.toString())
      assert.ok(!lingering || lingering.getText() === mapOnDisk, 'the closed map is not renumbered behind the user')
      assert.equal(disk(MAP), mapOnDisk)
      await restoreAll()
      await vscode.commands.executeCommand('vscode.openWith', MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await settleOn(MAP, (state) => !state.loading && state.text === mapFirst.text, 'the map tab to reopen')
    })

    it('a closed map asks, then replays the reorder when it opens', async () => {
      const mapTabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.toString() === MAP.toString())
      await vscode.window.tabGroups.close(mapTabs)
      await until(() => vue().viewsOf(MAP) === 0, 'the map tab to close')
      const mapOnDisk = disk(MAP)
      const level35 = (JSON.parse(mapOnDisk) as MapDoc).layers[0].data.filter((tile) => tile === 35).length
      await vue().nextState(TILES, { type: 'test', op: 'reorder', from: 35, to: 36 })
      await until(() => (json<{ reorderLog: unknown[] }>(TILES).reorderLog?.length ?? 0) > 1, 'the reorder')
      await vue().nextState(TILES, { type: 'test', op: 'save' })
      await until(() => !doc(TILES).isDirty, 'the tileset save')
      const asked = vue().askedDialogs().length
      await vscode.commands.executeCommand('vscode.openWith', MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await until(() => doc(MAP).getText() !== mapOnDisk, 'the map to replay the reorder on open')
      assert.match(vue().askedDialogs().slice(asked).join('\n'), /reorganized 1 time since this map was last opened/, 'it asked first, as on the desktop')
      assert.equal(mapCells(MAP).filter((tile) => tile === 36).length, level35, 'its 35s became 36')
      assert.equal(mapCells(MAP).filter((tile) => tile === 35).length, 0)
      assert.equal(doc(MAP).isDirty, true, 'the renumbering is an unsaved edit')
      record('R2s3.closedReplay', { asked: true, renumbered: level35 })
      await restoreAll()
    })

    it("the map's own Save writes the map and its tileset together", async () => {
      const count = json<TilesDoc>(TILES).count
      await vue().nextState(MAP, { type: 'test', op: 'paint', x: 0, y: 0, role: roleFor(mapCells(MAP)[0]), write: 'fork' })
      await until(() => json<TilesDoc>(TILES).count === count + 1 && doc(MAP).isDirty && doc(TILES).isDirty, 'an unsaved fork')
      await vue().nextState(MAP, { type: 'test', op: 'save' })
      await until(() => !doc(MAP).isDirty && !doc(TILES).isDirty, 'both files saved')
      assert.equal(disk(MAP), doc(MAP).getText())
      assert.equal(disk(TILES), doc(TILES).getText())
      record('R2s3.pairSave', { saved: true })
      await restoreAll()
    })
  })

  describe('R2 step 4: meta-tiles across the tileset, the map and the pose editor', () => {
    const BACKGROUND = vscode.Uri.file(join(WS, 'res/background.map.json'))
    const META_PATH = 'res/rock.meta-tiles.json'
    const META = vscode.Uri.file(join(WS, META_PATH))
    const NEW_TILES = vscode.Uri.file(join(WS, 'res/r2import.tiles.json'))
    const originals = new Map<string, string>()
    const vue = (): ExtensionApi['vueEditors'] => api.vueEditors
    const ask = (uri: vscode.Uri): Promise<VueEditorState> => vue().nextState(uri, { type: 'test', op: 'state' })
    const settleOn = (uri: vscode.Uri, test: (state: VueEditorState) => boolean, what: string): Promise<VueEditorState> =>
      until(async () => {
        if (!vue().viewsOf(uri)) return null
        const state = await ask(uri)
        return test(state) ? state : null
      }, what, 20000)
    const json = <T>(uri: vscode.Uri): T => JSON.parse(doc(uri).getText()) as T
    const metasOf = (uri: vscode.Uri): string[] => json<{ metas?: { path: string }[] }>(uri).metas?.map((meta) => meta.path) ?? []
    const placements = (uri: vscode.Uri): number => json<MapDoc>(uri).layers.reduce((n, layer) => n + (layer.placements?.length ?? 0), 0)
    /** A 2×2 meta-tile whose art the demo tileset does not have, so attaching it adds tiles. */
    const rock = (): string => {
      const tile = { pattern: [0x7e, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x7e], color: new Array(8).fill(0xf1) }
      return serializeResource({
        kind: 'metatiles',
        doc: normalizeOwnedMeta({ version: 3, mode: 'sc2', width: 2, height: 2, holes: [], frames: [{ tiles: [tile, tile, tile, tile], duration: 8 }], flags: 0, export: defaultExport(META_PATH) })
      })
    }

    before(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      for (const uri of [TILES, MAP, BACKGROUND]) originals.set(uri.fsPath, disk(uri))
      writeFileSync(META.fsPath, rock())
      await vscode.commands.executeCommand('vscode.openWith', TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('vscode.openWith', MAP, MAP_VUE_VIEW_TYPE, vscode.ViewColumn.Two)
      await settleOn(TILES, (state) => !state.loading, 'the tileset tab')
      await settleOn(MAP, (state) => !state.loading && Boolean(state.tilesetText), 'the map tab')
    })

    after(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      for (const uri of [TILES, MAP, BACKGROUND]) {
        const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
        const original = originals.get(uri.fsPath)!
        if (open && open.getText() !== original) {
          const edit = new vscode.WorkspaceEdit()
          edit.replace(uri, new vscode.Range(open.positionAt(0), open.positionAt(open.getText().length)), original)
          await vscode.workspace.applyEdit(edit)
        }
        if (open?.isDirty) await open.save()
        writeFileSync(uri.fsPath, original)
      }
      for (const uri of [META, NEW_TILES]) if (existsSync(uri.fsPath)) unlinkSync(uri.fsPath)
    })

    it('a meta-tile is attached in the tileset tab and placed in the map tab', async () => {
      const count = json<TilesDoc>(TILES).count
      await vue().nextState(TILES, { type: 'test', op: 'attachMeta', path: META_PATH })
      await until(() => metasOf(TILES).includes(META_PATH), 'the tileset to attach it')
      assert.ok(json<TilesDoc>(TILES).count > count, 'its art became tiles')
      await settleOn(MAP, (state) => state.tilesetText === doc(TILES).getText(), 'the map tab to hold the tileset with it')
      await vue().nextState(MAP, { type: 'test', op: 'placeMeta', path: META_PATH, x: 2, y: 2 })
      await until(() => metasOf(MAP).includes(META_PATH) && placements(MAP) === 1, 'the map to place it')
      record('R2s4.attach', { tilesAdded: json<TilesDoc>(TILES).count - count })
    })

    it('removing it from the tileset tab takes it off the map in the other tab too, as one undo step', async () => {
      const before = { tiles: doc(TILES).getText(), map: doc(MAP).getText() }
      const count = json<TilesDoc>(TILES).count
      const asked = vue().askedDialogs().length
      await vue().nextState(TILES, { type: 'test', op: 'removeMeta', path: META_PATH })
      await until(() => !metasOf(TILES).includes(META_PATH) && !metasOf(MAP).includes(META_PATH), 'the meta to leave the tileset and the map')
      assert.match(vue().askedDialogs().slice(asked).join('\n'), /Remove rock\.meta-tiles\.json from tiles\.tiles\.json\?/, 'it asked first, naming the map')
      assert.equal(placements(MAP), 0, 'its placement went with it')
      assert.ok(json<TilesDoc>(TILES).count < count, 'its tiles left the tileset')
      const map = await settleOn(MAP, (state) => state.text === doc(MAP).getText(), 'the map tab to show the map without it')
      assert.equal(map.dangling, 0, 'every cell still names a tile the tileset has (the map was renumbered with it)')
      const removedText = { tiles: doc(TILES).getText(), map: doc(MAP).getText() }
      await focus(TILES, TILES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await vscode.commands.executeCommand('undo')
      try {
        await until(() => doc(TILES).getText() === before.tiles && doc(MAP).getText() === before.map, 'one undo to bring the meta back to both', 10000)
      } catch (error) {
        const which = (uri: vscode.Uri, b: string, r: string): string => (doc(uri).getText() === b ? 'BEFORE' : doc(uri).getText() === r ? 'REMOVED' : 'OTHER')
        record('R2s4.undoFailure', { tiles: which(TILES, before.tiles, removedText.tiles), map: which(MAP, before.map, removedText.map) })
        throw error
      }
      record('R2s4.remove', { tilesRemoved: count - json<TilesDoc>(TILES).count, oneUndo: true })
    })

    it('the pose editor opens the meta-tile; a stroke is one edit, and the tileset follows it live', async () => {
      await vscode.commands.executeCommand('vscode.openWith', META, POSES_VUE_VIEW_TYPE, vscode.ViewColumn.Three)
      const first = await settleOn(META, (state) => !state.loading, 'the pose editor to load')
      assert.equal(first.poseKind, 'metatiles')
      assert.equal(first.frames, 1)
      const tilesBefore = doc(TILES).getText()
      const painted = await vue().nextState(META, { type: 'test', op: 'paint', x: 0, y: 0, role: 'fg' })
      await until(() => doc(META).getText() === painted.text && doc(META).isDirty, 'the stroke to reach the meta-tile')
      // The tileset it is attached to re-resolves its art (the desktop does this on save; here, live).
      await until(() => doc(TILES).getText() !== tilesBefore, 'the tileset to take the new art')
      await focus(META, POSES_VUE_VIEW_TYPE, vscode.ViewColumn.Three)
      await vscode.commands.executeCommand('undo')
      await until(() => doc(META).getText() !== painted.text, 'undo in the pose editor')
      record('R2s4.poses', { kind: first.poseKind, liveRefresh: true })
    })

    it('the sheet import can make a new file, which is saved and opens in VS Code', async () => {
      await vscode.commands.executeCommand('vscode.openWith', SPRITES, SPRITES_VUE_VIEW_TYPE, vscode.ViewColumn.One)
      await settleOn(SPRITES, (state) => !state.loading, 'the sprite editor')
      void vue().nextState(SPRITES, { type: 'test', op: 'sheetImportNew', destination: 'tiles', name: 'r2import' })
      await until(() => existsSync(NEW_TILES.fsPath), 'the new tileset to be written')
      await until(() => vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.toString() === NEW_TILES.toString())), 'a tab for it')
      const written = JSON.parse(disk(NEW_TILES)) as TilesDoc
      assert.ok(written.count > 0)
      // Its tab may be up before VS Code lists its document: ask for it.
      assert.equal((await vscode.workspace.openTextDocument(NEW_TILES)).isDirty, false, 'written, so saved')
      // The sprite tab is hidden behind the new one now, and a hidden webview does not run, so no status is asked of it.
      record('R2s4.sheetNew', { tiles: written.count, openedInTab: true })
    })
  })
}
