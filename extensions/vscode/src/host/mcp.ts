/**
 * The MCP server for agents (FR-16 … FR-20): the desktop app's own tools
 * (`createMcpServer` from src/main/services/mcp.ts — same names, same schemas)
 * served over Streamable HTTP on 127.0.0.1, with `McpDeps` implemented on the
 * *same* services the VS Code commands use:
 *
 * - `build` → `BuildController.run(command, 'agent')` (blocked, not saved,
 *   when the person has unsaved project files);
 * - `write_file`/`write_resource` → `DocumentCoordinator.writeText`, through
 *   the open `TextDocument` when there is one, refused when it is dirty, and
 *   refused on a stale `revision`;
 * - `emulator_*` → the one `EmulatorController` the Run command uses;
 * - the desktop renderer's calls (tabs, open, save, notify) → VS Code's
 *   documents, tabs and notifications. Nothing needs a visual editor open.
 *
 * Lifecycle: off by default; started by command or `msxdevstudio.mcp.enabled`
 * in a trusted workspace; stopped on deactivate. Identity: every tool result
 * names the project root; the server refuses requests when no project is open.
 */

import * as vscode from 'vscode'
import { readFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { FsEntry } from '../../../../src/shared/ipc'
import { defaultExport, parseResource, RESOURCE_SUFFIXES, resourceKindOf, serializeResource, type ResourceKind } from '../../../../src/shared/msx/resource'
import { RESOURCE_DIR } from '../../../../src/shared/msx/resource'
import { createMcpServer, type McpDeps, type RendererCalls, type RendererMethod, type TabInfo } from '../../../../src/main/services/mcp'
import { requestAllowed } from '../../../../src/main/services/mcp-service'
import { findResourceFiles, inspectResource } from '../../../../src/main/services/resources'
import type { BuildController } from './build'
import type { DocumentCoordinator } from './coordinator'
import type { EmulatorController } from './emulator'
import type { ProjectService } from './project'

export const MCP_SERVER_NAME = 'msxdevstudio-vscode'

export interface McpStatus {
  running: boolean
  url: string | null
  port: number
  error: string | null
  requests: number
}

export class McpHost implements vscode.Disposable {
  private server: Server | null = null
  private state: McpStatus = { running: false, url: null, port: 0, error: null, requests: 0 }
  private readonly changed = new vscode.EventEmitter<McpStatus>()
  readonly onDidChange = this.changed.event

  constructor(
    private readonly deps: {
      projects: ProjectService
      builds: BuildController
      coordinator: DocumentCoordinator
      emulator: EmulatorController
      version: string
      log: (line: string) => void
    }
  ) {}

  get status(): McpStatus {
    return { ...this.state }
  }

  async start(port: number): Promise<McpStatus> {
    await this.stop()
    if (!vscode.workspace.isTrusted) {
      this.state = { ...this.state, running: false, error: 'The workspace is not trusted.' }
      this.changed.fire(this.status)
      return this.status
    }
    const server = createServer((req, res) => void this.handle(req, res))
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => {
          server.off('error', reject)
          resolve()
        })
      })
      const actual = (server.address() as { port: number }).port
      this.server = server
      this.state = { running: true, port: actual, url: `http://127.0.0.1:${actual}/mcp`, error: null, requests: 0 }
      this.deps.log(`MCP server listening at ${this.state.url} for project ${this.deps.projects.current?.root ?? '(none)'}`)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      this.state = {
        running: false,
        port,
        url: null,
        requests: 0,
        error: code === 'EADDRINUSE' ? `Port ${port} is in use (another VS Code window or the desktop app?) — set msxdevstudio.mcp.port.` : String(error)
      }
      this.deps.log(`MCP server failed to start: ${this.state.error}`)
    }
    this.changed.fire(this.status)
    return this.status
  }

  async stop(): Promise<void> {
    const server = this.server
    this.server = null
    if (server) {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      this.deps.log('MCP server stopped.')
    }
    this.state = { ...this.state, running: false, url: null }
    this.changed.fire(this.status)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const refused = requestAllowed(req.headers, this.state.port)
    if (refused) return reply(res, 403, refused)
    if ((req.url ?? '').split('?')[0] !== '/mcp') return reply(res, 404, 'MSXDEVStudio serves MCP at /mcp')
    if (req.method !== 'POST') return reply(res, 405, 'POST only', { allow: 'POST' })
    let body: unknown
    try {
      body = JSON.parse(await readBody(req))
    } catch {
      return reply(res, 400, 'The body is not JSON')
    }
    // Stateless: a fresh server and transport per request, as the desktop app does.
    const server = createMcpServer(this.mcpDeps(), this.deps.version)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    const method = (body as { method?: string })?.method ?? '?'
    const tool = (body as { params?: { name?: string } })?.params?.name
    this.deps.log(`MCP ← ${method}${tool ? ` ${tool}` : ''}`)
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, body)
      this.deps.log(`MCP → ${method}${tool ? ` ${tool}` : ''} ${res.statusCode}`)
    } catch (error) {
      this.deps.log(`MCP ✗ ${method}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
      if (!res.headersSent) reply(res, 500, String(error))
    }
    this.state = { ...this.state, requests: this.state.requests + 1 }
  }

  /** The tools' view of VS Code. Exposed for the integration tests, which drive it over a real MCP client too. */
  mcpDeps(): McpDeps {
    const { projects, builds, coordinator, emulator } = this.deps
    const root = (): string => {
      const open = projects.current
      if (!open) throw new Error('No MSX project is open in this VS Code window.')
      return open.root
    }
    const uriOf = (path: string): vscode.Uri => vscode.Uri.file(join(root(), ...path.split('/')))
    const relative = (uri: vscode.Uri): string | null => {
      const open = projects.current
      return open && uri.fsPath.startsWith(open.root + '/') ? uri.fsPath.slice(open.root.length + 1).split('\\').join('/') : null
    }
    const dirtyPaths = (): Set<string> =>
      new Set(builds.dirtyProjectDocuments().flatMap((document) => relative(document.uri) ?? []))

    const renderer = async <M extends RendererMethod>(method: M, params: RendererCalls[M]['params']): Promise<RendererCalls[M]['result']> => {
      switch (method) {
        case 'tabs': {
          // Every open editor tab in the project, plus any unsaved document
          // without one (a tileset changed through its map): a write must be
          // refused for either.
          const tabs = new Map<string, TabInfo>()
          const active = vscode.window.tabGroups.activeTabGroup.activeTab
          for (const group of vscode.window.tabGroups.all) {
            for (const tab of group.tabs) {
              const input = tab.input
              const uri = input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : null
              const path = uri ? relative(uri) : null
              if (!path || !uri) continue
              const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
              const previous = tabs.get(path)
              tabs.set(path, {
                path,
                title: tab.label,
                dirty: (previous?.dirty ?? false) || tab.isDirty || !!document?.isDirty,
                active: (previous?.active ?? false) || tab === active
              })
            }
          }
          for (const document of builds.dirtyProjectDocuments()) {
            const path = relative(document.uri)
            if (path && !tabs.has(path)) tabs.set(path, { path, title: `${path.split('/').pop()} (no editor)`, dirty: true, active: false })
          }
          return [...tabs.values()] as RendererCalls[M]['result']
        }
        case 'open': {
          await vscode.commands.executeCommand('vscode.open', uriOf((params as { path: string }).path))
          return undefined as RendererCalls[M]['result']
        }
        case 'saveAll': {
          const dirty = builds.dirtyProjectDocuments()
          await Promise.all(dirty.map((document) => document.save()))
          return dirty.filter((document) => !document.isDirty).map((document) => relative(document.uri) ?? document.uri.fsPath) as RendererCalls[M]['result']
        }
        case 'notify': {
          const { text, level } = params as { text: string; level: 'info' | 'warning' | 'error' }
          const show = level === 'error' ? vscode.window.showErrorMessage : level === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage
          void show(`Agent: ${text}`)
          return undefined as RendererCalls[M]['result']
        }
        case 'preview':
          // Not in the prototype's scope; the tool reports "No picture".
          return null as RendererCalls[M]['result']
        case 'createResource': {
          const { kind, name } = params as { kind: ResourceKind; name: string }
          const base = name.replace(/[^A-Za-z0-9_-]/g, '')
          if (!base) throw new Error(`"${name}" has no letters or digits to name a file with`)
          if (kind === 'screen') throw new Error('Creating a screen resource is not supported by the VS Code prototype.')
          const path = `${RESOURCE_DIR}/${base}${RESOURCE_SUFFIXES[kind]}`
          try {
            await stat(join(root(), ...path.split('/')))
            return path as RendererCalls[M]['result']
          } catch {
            // Create it below.
          }
          const resource = parseResource(path, kind === 'metatiles' ? JSON.stringify({ version: 3 }) : '{}')
          resource.doc.export = defaultExport(path)
          await coordinator.writeText(uriOf(path), serializeResource(resource))
          await vscode.commands.executeCommand('vscode.open', uriOf(path))
          return path as RendererCalls[M]['result']
        }
      }
      throw new Error(`Unknown call ${method}`)
    }

    return {
      project: () => projects.current,
      listResources: () => {
        const base = root()
        return findResourceFiles(base).map((path) => {
          let out: string | null = null
          try {
            out = parseResource(path, readFileSync(join(base, path), 'utf-8')).doc.export?.out ?? null
          } catch {
            // Listed anyway; exporting it reports why.
          }
          return { path, kind: resourceKindOf(path) ?? 'tiles', out }
        })
      },
      exportOne: (path, force) => {
        if (dirtyPaths().has(path)) {
          return { kind: 'resource', input: path, out: '', status: 'failed', message: `${path} has unsaved changes in VS Code; export reads the saved file. Save it (save_all) first.` }
        }
        return builds.exportOneFromDisk(path, force)
      },
      exportAll: async (force) => {
        const dirty = [...dirtyPaths()]
        if (dirty.length) throw new Error(`Unsaved changes in VS Code (${dirty.join(', ')}); export reads saved files. Call save_all or ask the user.`)
        return builds.exportAllFromDisk(force)
      },
      build: async (command) => {
        const { outcome, finished } = await builds.run(command, 'agent')
        if (!finished) throw new Error(outcome.summary)
        return finished
      },
      buildRunning: () => builds.running,
      buildOutput: () => builds.outputLines,
      lastBuild: () => builds.lastFinished,
      listDir: async (path) => {
        const base = root()
        const dir = path ? join(base, ...path.split('/')) : base
        const entries = await readdir(dir, { withFileTypes: true })
        return entries
          .filter((entry) => !entry.name.startsWith('.'))
          .map<FsEntry>((entry) => ({
            name: entry.name,
            path: path ? `${path}/${entry.name}` : entry.name,
            isDirectory: entry.isDirectory(),
            absolutePath: join(dir, entry.name)
          }))
      },
      readFile: (path) => readFile(join(root(), ...path.split('/')), 'utf-8'),
      writeFile: (path, content) => coordinator.writeText(uriOf(path), content),
      exists: async (path) => {
        try {
          await stat(join(root(), ...path.split('/')))
          return true
        } catch {
          return false
        }
      },
      inspectResource: (path, text) => inspectResource(root(), path, text),
      renderer,
      emulatorStart: async ({ artifact }) => {
        const open = projects.current
        if (!open) throw new Error('No MSX project is open in this VS Code window.')
        return emulator.start(open, artifact)
      },
      emulatorCommand: (tcl, timeoutMs) => emulator.command(tcl, timeoutMs),
      emulatorStatus: () => emulator.status(),
      emulatorStop: () => emulator.stop(),
      emulatorScreenshot: () => emulator.screenshot(),
      emulatorLog: () => emulator.log(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    }
  }

  dispose(): void {
    void this.stop()
    this.changed.dispose()
  }
}

/** The `.mcp.json` entry Claude Code reads — the URL only, nothing machine-secret. Keeps other servers. */
export function mcpConfigText(existing: string | null, url: string): string {
  let config: { mcpServers?: Record<string, unknown> } = {}
  if (existing) {
    try {
      const parsed = JSON.parse(existing) as unknown
      if (typeof parsed === 'object' && parsed !== null) config = parsed as typeof config
    } catch {
      // A broken file is replaced rather than merged into.
    }
  }
  config.mcpServers = { ...(config.mcpServers ?? {}), [MCP_SERVER_NAME]: { type: 'http', url } }
  return `${JSON.stringify(config, null, 2)}\n`
}

function reply(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers })
  res.end(message)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 32 * 1024 * 1024) {
        reject(new Error('too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
    req.on('error', reject)
  })
}
