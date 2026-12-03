/**
 * Writing a project file the way VS Code expects, for callers that are not an
 * editor — the MCP tools (`write_file`, `write_resource`).
 *
 * A file VS Code has open is written through its TextDocument (a minimal
 * edit, then a save), so every editor showing it updates and VS Code's undo
 * covers it; one with unsaved changes is refused, so an agent never overwrites
 * the person's work. A file that is not open is written on disk.
 */

import * as vscode from 'vscode'
import { dirname } from 'node:path'
import { minimalReplace } from '../core/documents'

export class DocumentService {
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
