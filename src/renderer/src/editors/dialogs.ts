/**
 * How an editor asks the user a yes/no question.
 *
 * In this app it is `window.confirm`, as it always was. A host where that does
 * not work installs its own: in a VS Code webview `window.confirm` returns
 * false at once and shows nothing (the sandbox has no `allow-modals`), so
 * every question would answer "no" by itself — a map opened after its tileset
 * was reorganized would never be renumbered, and every confirmed action would
 * be cancelled. The VS Code extension shows a modal dialog instead.
 *
 * Asynchronous for that reason: a host's dialog cannot block. Call it with
 * `await` before the change it guards, so the change still happens in one go
 * once the answer is in.
 */

export interface DialogHost {
  confirm(message: string): Promise<boolean>
}

let host: DialogHost | null = null

/** Installs (or, with null, removes) the host. */
export function setDialogHost(next: DialogHost | null): void {
  host = next
}

/** True when the user agrees. */
export function ask(message: string): Promise<boolean> {
  return host ? host.confirm(message) : Promise.resolve(window.confirm(message))
}
