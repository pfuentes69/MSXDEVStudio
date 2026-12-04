import { describe, expect, it } from 'vitest'
import { agentGuideFiles } from '../../../../src/main/services/agent-guide'
import { normalizeProject } from '../../../../src/shared/msxproj'
import { MCP_SERVER_NAME, VSCODE_GUIDE_MCP, mcpConfigText } from '../../src/core/mcp-config'

describe('the MCP server as agents meet it', () => {
  it('names the tools in the guide after the .mcp.json key', () => {
    const key = Object.keys(JSON.parse(mcpConfigText(null, 'http://127.0.0.1:47812/mcp')).mcpServers)[0]
    expect(key).toBe(MCP_SERVER_NAME)
    const guide = agentGuideFiles(normalizeProject({ name: 'g', machine: '1' }, 'g'), '/home/me/MSXgl', undefined, VSCODE_GUIDE_MCP)[0].content
    expect(guide).toContain(`tools named \`mcp__${key}__*\``)
    expect(guide).toContain('`msxdevstudio.mcp.enabled`')
    expect(guide).toContain('*MSXDEVStudio: Write .mcp.json for Claude Code*')
    expect(guide).not.toContain('Preferences ▸ Claude (MCP)')
  })

  it('keeps the other servers in .mcp.json', () => {
    const text = mcpConfigText(JSON.stringify({ mcpServers: { other: { type: 'stdio' } } }), 'http://127.0.0.1:1/mcp')
    expect(Object.keys(JSON.parse(text).mcpServers)).toEqual(['other', MCP_SERVER_NAME])
  })
})
