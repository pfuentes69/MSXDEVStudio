/**
 * Writes `.vscode/c_cpp_properties.json` (see `core/cpp-properties.ts`): for a
 * new project as it is created, and for an open one by command. The file goes
 * in the workspace folder that holds the project, because that is the only
 * place the C/C++ extension reads it from.
 */

import * as vscode from 'vscode'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { bundledSdccVersion, cppConfiguration, cppPropertiesText } from '../core/cpp-properties'

export interface CppProject {
  root: string
  target: string
  machine: string
}

/** The file it wrote, or null when an existing one is not plain JSON and was left alone. */
export async function writeCppProperties(project: CppProject, workspaceRoot: string, msxglPath: string): Promise<string | null> {
  const rel = relative(workspaceRoot, project.root).split('\\').join('/')
  const configuration = cppConfiguration({
    projectDir: rel ? `\${workspaceFolder}/${rel}` : '${workspaceFolder}',
    msxglPath,
    target: project.target,
    machine: project.machine,
    sdcc: bundledSdccVersion(msxglPath)
  })
  const dir = join(workspaceRoot, '.vscode')
  const path = join(dir, 'c_cpp_properties.json')
  const text = cppPropertiesText(await readFile(path, 'utf-8').catch(() => null), configuration)
  if (text === null) return null
  await mkdir(dir, { recursive: true })
  await writeFile(path, text, 'utf-8')
  return path
}

/** The command: the open project, in the workspace folder that holds it. */
export async function writeCppPropertiesCommand(project: CppProject | null, msxglPath: string | null): Promise<void> {
  if (!project) return void vscode.window.showErrorMessage('MSXDEVStudio: no project is open.')
  if (!msxglPath) return void vscode.window.showErrorMessage('MSXDEVStudio: set msxdevstudio.msxglPath to your MSXgl checkout first.')
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(project.root))
  if (!folder) return void vscode.window.showErrorMessage('MSXDEVStudio: the project is not inside a workspace folder.')
  const path = await writeCppProperties(project, folder.uri.fsPath, msxglPath)
  if (path) void vscode.window.showInformationMessage(`MSXDEVStudio: wrote the "MSXgl" configuration to ${vscode.workspace.asRelativePath(path)}.`)
  else void vscode.window.showWarningMessage('MSXDEVStudio: .vscode/c_cpp_properties.json is not plain JSON, so it was left alone. Remove its comments, or add the MSXgl include paths yourself.')
}
