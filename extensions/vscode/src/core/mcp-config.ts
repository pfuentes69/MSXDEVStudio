/**
 * The MCP server's name and setup as agents meet them, without VS Code: the
 * `.mcp.json` entry Claude Code reads, and the paragraph of a new project's
 * CLAUDE.md/AGENTS.md that says where the tools come from. One name for both,
 * since Claude Code names the tools after the `.mcp.json` key
 * (`mcp__msxdevstudio-vscode__build`).
 */

import type { GuideMcp } from '../../../../src/main/services/agent-guide'

export const MCP_SERVER_NAME = 'msxdevstudio-vscode'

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

/** How a project made here tells its agent the tools are on: the desktop's guide, with VS Code's setup. */
export const VSCODE_GUIDE_MCP: GuideMcp = {
  server: MCP_SERVER_NAME,
  enabled:
    'started the MSXDEVStudio MCP server in VS Code — the `msxdevstudio.mcp.enabled` setting or ' +
    '*MSXDEVStudio: Start MCP Server* — and pointed Claude Code at it with *MSXDEVStudio: Write .mcp.json for Claude Code*'
}
