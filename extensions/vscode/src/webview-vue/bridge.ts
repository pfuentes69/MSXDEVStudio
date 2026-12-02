/**
 * The desktop's `window.api`, answered from inside a VS Code webview (R1 spike).
 *
 * A desktop editor knows its file only through IPC: `fs:read` to load,
 * `fs:write` to save, `fs:changed` to hear that something else changed it.
 * Here those are the TextDocument the custom editor is showing:
 *
 * - `fs:read` of the editor's own file is the TextDocument's current text,
 *   which the host pushes; nothing reads the disk.
 * - `fs:write` of it is a save of the TextDocument, through VS Code.
 * - `fs:changed` fires when the host reports a change the editor did not make,
 *   so the editor reloads through the path it already has for an agent's or a
 *   checkout's write (`editors/external-changes.ts`).
 *
 * Anything else is forwarded to the host, which answers the few channels it
 * implements and refuses the rest; every refused channel is recorded, which is
 * how the spike measures what an editor actually needs.
 */

import type { FsChangeEvent, IpcApi, IpcEvents, WindowApi } from '../../../../src/shared/ipc'
import type { HostToVue, VueToHost } from '../core/vue-protocol'

interface VsCodeApi {
  postMessage(message: VueToHost): void
}
declare function acquireVsCodeApi(): VsCodeApi

const vscode = acquireVsCodeApi()

export function post(message: VueToHost): void {
  vscode.postMessage(message)
}

let ownPath = ''
/** The TextDocument's text as the bridge last knew it — what `fs:read` answers. */
let latestText = ''
const unsupported: string[] = []
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
let nextId = 1
const changeListeners = new Set<(event: FsChangeEvent) => void>()

export function unsupportedChannels(): string[] {
  return [...unsupported]
}

/** Records the editor's own commit as the document's text, so a later `fs:read` agrees with it. */
export function noteOwnText(text: string): void {
  latestText = text
}

function forward(channel: string, args: unknown): Promise<unknown> {
  const id = nextId++
  post({ type: 'invoke', id, channel, args })
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject })).catch((error: Error) => {
    if (error.message.startsWith('Unsupported channel') && !unsupported.includes(channel)) unsupported.push(channel)
    throw error
  })
}

const api: WindowApi = {
  invoke<K extends keyof IpcApi>(channel: K, payload: IpcApi[K]['req']): Promise<IpcApi[K]['res']> {
    const path = (payload as { path?: string } | undefined)?.path
    if (channel === 'fs:read' && path === ownPath) return Promise.resolve(latestText as IpcApi[K]['res'])
    if (channel === 'fs:write' && path === ownPath) {
      const content = (payload as { content: string }).content
      latestText = content
      post({ type: 'save', text: content })
      return Promise.resolve(undefined as IpcApi[K]['res'])
    }
    return forward(channel, payload) as Promise<IpcApi[K]['res']>
  },
  on<K extends keyof IpcEvents>(channel: K, handler: (payload: IpcEvents[K]) => void): () => void {
    if (channel !== 'fs:changed') return () => undefined
    const listener = handler as (event: FsChangeEvent) => void
    changeListeners.add(listener)
    return () => changeListeners.delete(listener)
  }
}

/**
 * Installs `window.api` and waits for the document. Resolves with the `init`
 * message; every later host message goes to `onMessage`.
 */
export function installBridge(onMessage: (message: HostToVue) => void): Promise<Extract<HostToVue, { type: 'init' }>> {
  ;(window as unknown as { api: WindowApi }).api = api
  return new Promise((resolve) => {
    window.addEventListener('message', (event: MessageEvent<HostToVue>) => {
      const message = event.data
      switch (message.type) {
        case 'init':
          ownPath = message.path
          latestText = message.text
          resolve(message)
          return
        case 'changed':
          latestText = message.text
          for (const listener of changeListeners) listener({ type: 'change', path: ownPath })
          return
        case 'response': {
          const waiting = pending.get(message.id)
          pending.delete(message.id)
          if (message.ok) waiting?.resolve(message.value)
          else waiting?.reject(new Error(message.error))
          return
        }
        default:
          onMessage(message)
      }
    })
    post({ type: 'ready' })
  })
}
