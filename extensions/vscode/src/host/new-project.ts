/**
 * New MSX Project: the desktop's New Project dialog as VS Code questions — a
 * name, a parent folder, a machine and a target — and then the desktop's own
 * `createProject` (MSXgl's template, the `.msxproj`, `res/` and `content/`,
 * `.gitignore`, the launchers and the CLAUDE.md/AGENTS.md agent guide), so a
 * project made here is the project the desktop makes. Then it opens.
 */

import * as vscode from 'vscode'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { createProject } from '../../../../src/main/services/project'
import { defaultProject } from '../../../../src/shared/msxproj'
import { CURATED_TARGETS, MSX_MACHINES, MSX_TARGETS, type Machine } from '../../../../src/shared/msxgl-consts'
import { VSCODE_GUIDE_MCP } from '../core/mcp-config'
import { writeCppProperties } from './cpp-properties'
import { templateLabel } from '../core/new-project'
import { newProjectPreset, type NewProjectPreset } from '../core/validate'
import type { ToolchainService } from './toolchain'

/** As the desktop's dialog checks it: the name becomes a folder, a file and the ROM's name. */
const NAME = /^[A-Za-z0-9_-]+$/
/** Targets that package a disk image with msxtar, which MSXgl ships for Linux and Windows only. */
const DISK_TARGETS = new Set(['DOS1', 'DOS2', 'BIN_DISK'])

export async function newProject(toolchain: ToolchainService, arg?: unknown): Promise<string | undefined> {
  const msxgl = toolchain.resolve().msxgl
  if (!msxgl) {
    void vscode.window.showErrorMessage('MSXDEVStudio: set msxdevstudio.msxglPath to your MSXgl checkout first: a new project starts from its template.')
    return
  }
  // A preset (tests, other commands) answers every question; VS Code's own argument from a menu is not one.
  const preset = newProjectPreset(arg)
  const answers = preset ?? (await ask())
  if (!answers) return

  let root: string
  try {
    const libModules = [...defaultProject(answers.name).libModules]
    root = createProject({ name: answers.name, location: answers.location, machine: answers.machine as Machine, target: answers.target, libModules }, msxgl, VSCODE_GUIDE_MCP).root
  } catch (error) {
    void vscode.window.showErrorMessage(`MSXDEVStudio: ${error instanceof Error ? error.message : String(error)}`)
    return
  }
  // The new folder is what opens, so it is the workspace folder C/C++ reads `.vscode` from.
  await writeCppProperties({ root, target: answers.target, machine: answers.machine }, root, msxgl).catch(() => null)
  if (preset?.open === false) return root

  // Into this window when it has nothing open; otherwise the person chooses.
  const busy = (vscode.workspace.workspaceFolders?.length ?? 0) > 0
  const where = busy
    ? await vscode.window.showInformationMessage(`MSXDEVStudio: created ${root}. Open it?`, 'Open', 'Open in New Window')
    : 'Open'
  if (where) await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(root), { forceNewWindow: where === 'Open in New Window' })
  return root
}

async function ask(): Promise<NewProjectPreset | undefined> {
  const name = await vscode.window.showInputBox({
    title: 'New MSX project (1/4): name',
    value: 'mygame',
    prompt: 'Letters, digits, - and _: it names the folder, the .msxproj and the ROM',
    validateInput: (value) => (NAME.test(value.trim()) ? null : 'Use only letters, digits, - and _')
  })
  if (!name) return

  const parent = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const picked = await vscode.window.showOpenDialog({
    title: `New MSX project (2/4): the folder to create "${name.trim()}" in`,
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Create Here',
    defaultUri: vscode.Uri.file(parent ? dirname(parent) : homedir())
  })
  if (!picked?.[0]) return

  const machine = await vscode.window.showQuickPick(
    MSX_MACHINES.map((entry) => ({ label: entry.label, description: templateLabel(entry.value), value: entry.value })),
    { title: 'New MSX project (3/4): machine' }
  )
  if (!machine) return

  const mac = process.platform === 'darwin'
  const target = await vscode.window.showQuickPick(
    MSX_TARGETS.filter((entry) => (CURATED_TARGETS as string[]).includes(entry.value)).map((entry) => ({
      label: entry.label,
      description: entry.value,
      detail: mac && DISK_TARGETS.has(entry.value) ? 'Builds a disk image with msxtar, which does not run on macOS' : undefined,
      value: entry.value
    })),
    { title: 'New MSX project (4/4): target', placeHolder: 'ROM 32 KB is the simplest start' }
  )
  if (!target) return

  return { name: name.trim(), location: picked[0].fsPath, machine: machine.value, target: target.value }
}

export function registerNewProject(context: vscode.ExtensionContext, toolchain: ToolchainService): void {
  context.subscriptions.push(vscode.commands.registerCommand('msxdevstudio.newProject', (arg?: unknown) => newProject(toolchain, arg)))
}
