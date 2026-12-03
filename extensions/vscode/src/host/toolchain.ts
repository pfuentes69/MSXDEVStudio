/** Settings → a resolved, validated toolchain, and the overlay BuildService runs. */

import * as vscode from 'vscode'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  defaultProbe,
  inventoryOptionalHelpers,
  resolveToolchain,
  validateToolchain,
  writeOverlay,
  type ResolvedToolchain,
  type ToolCheck,
  type ToolSettings
} from '../core/toolchain'

/** Where an MSXgl clone usually is when the setting is empty (as the desktop tests look). */
const MSXGL_CANDIDATES = [join(homedir(), 'MSXgl'), join(homedir(), 'Development', 'MSX', 'MSXgl'), join(homedir(), 'Development', 'msx', 'MSXgl')]

export class ToolchainService {
  constructor(private readonly storage: vscode.Uri) {}

  settings(): ToolSettings {
    const config = vscode.workspace.getConfiguration('msxdevstudio')
    const msxglPath = config.get<string>('msxglPath') || MSXGL_CANDIDATES.find((dir) => existsSync(join(dir, 'engine/script/js/build.js'))) || ''
    return {
      msxglPath,
      nodePath: config.get<string>('nodePath') ?? '',
      sdccBinDir: config.get<string>('sdccBinDir') ?? '',
      hex2binPath: config.get<string>('hex2binPath') ?? '',
      openmsxPath: config.get<string>('openmsxPath') ?? '',
      builtHex2bin: this.builtHex2bin()
    }
  }

  /** Where Build MSXhex puts the native MSXhex: the extension's own storage, the same for every project. */
  builtHex2bin(): string {
    return join(this.storage.fsPath, 'native', 'MSXhex')
  }

  resolve(): ResolvedToolchain {
    return resolveToolchain(this.settings(), defaultProbe(process.execPath))
  }

  /** The Node BuildService spawns: the overlay wrapper on macOS. Null when unusable. */
  buildNode(toolchain = this.resolve()): string | null {
    return writeOverlay(join(this.storage.fsPath, 'overlay'), toolchain)
  }

  async check(): Promise<{ toolchain: ResolvedToolchain; checks: ToolCheck[]; optional: ToolCheck[] }> {
    const toolchain = this.resolve()
    const [checks, optional] = await Promise.all([validateToolchain(toolchain), inventoryOptionalHelpers(toolchain.msxgl)])
    return { toolchain, checks, optional }
  }
}

export function formatCheck(result: Awaited<ReturnType<ToolchainService['check']>>): string[] {
  const { toolchain, checks, optional } = result
  return [
    `Platform: ${toolchain.platform}/${toolchain.arch}`,
    `MSXgl: ${toolchain.msxgl ?? '(not found)'}`,
    ...checks.map((c) => `${c.ok ? 'OK  ' : 'FAIL'} ${c.tool}: ${c.detail}${c.path ? ` [${c.path}]` : ''}${c.ok ? '' : ` — needed for ${c.affects}`}`),
    'Optional MSXgl helpers:',
    ...optional.map((c) => `  ${c.ok ? 'OK  ' : 'n/a '} ${c.tool}: ${c.detail}${c.ok ? '' : ` — affects ${c.affects}`}`),
    ...(toolchain.pins ? ['Native overlay pins:', ...Object.entries(toolchain.pins).map(([k, v]) => `  ${k} = ${v}`)] : []),
    ...toolchain.notes.map((note) => `Note: ${note}`)
  ]
}
