/**
 * The desktop's `window.api`, answered from inside a VS Code webview, for every
 * file the editor touches (docs/R2-CROSS-FILE-DESIGN.md, D7, D8, D10).
 *
 * A desktop editor knows files only through IPC: `fs:read`, `fs:write`,
 * `fs:changed`. Here each file is a mirror of its TextDocument:
 *
 * - `fs:read` of a file: the host's text for it (the open TextDocument, unsaved
 *   edits included, else the disk), held here and kept current by `changed`.
 * - `fs:changed`: fired for a held file whenever the host reports a change this
 *   webview did not make, so the editor reloads through its existing
 *   outside-change path (`editors/external-changes.ts`).
 * - Changes: each `tabsStore.setDirty(path, true)` the glue reports, and each
 *   `fs:write`, joins the current batch. At the end of the task — or of a
 *   `transaction` — the batch goes to the host as one edit, so one undo step
 *   across every file in it, and each document is marked clean here: its
 *   unsaved state is VS Code's now.
 * - A dirty mark is an unsaved edit. An `fs:write` is what it is on the
 *   desktop, a write: the host applies it and then saves the document — the
 *   editor's own Save, a map saving its tileset with it, meta removal
 *   rewriting a closed map.
 *
 * Anything else is forwarded to the host, which answers what it can and
 * refuses the rest by name; refused channels are recorded.
 */

import { ref } from 'vue'
import type { FsChangeEvent, IpcApi, IpcEvents, WindowApi } from '../../../../src/shared/ipc'
import { watchedResourcesAt } from '../../../../src/renderer/src/editors/external-changes'
import { setTransactionHook } from '../../../../src/renderer/src/editors/transaction'
import type { EditedFile, HostToVue, VueToHost } from '../core/vue-protocol'

interface VsCodeApi {
  postMessage(message: VueToHost): void
}
declare function acquireVsCodeApi(): VsCodeApi

const vscode = acquireVsCodeApi()

export function post(message: VueToHost): void {
  vscode.postMessage(message)
}

let ownPath = ''
/** Each file's text as this webview holds it, and the sequence number of that text. */
const held = new Map<string, { text: string; seq: number }>()
/** Paths an editor marked dirty in this task (or transaction), to serialize at the flush. */
const dirty = new Set<string>()
/** `fs:write`s of files waiting for the flush; they win over a serializer, and are saved. */
const written = new Map<string, string>()
let flushQueued = false
let transactions = 0
let lastRefusal: string | undefined
const unsupported: string[] = []
const unregistered = new Set<string>()
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
let nextId = 1
const changeListeners = new Set<(event: FsChangeEvent) => void>()
/** Told when another file this webview holds changes (see `onOtherFileChanged`). */
const otherListeners = new Set<(path: string, text: string) => void>()

/** Hears every change to a file this webview holds other than its own. */
export function onOtherFileChanged(listener: (path: string, text: string) => void): void {
  otherListeners.add(listener)
}

/**
 * Why the editor's own file cannot be shown as it now stands: its text does
 * not parse (someone is typing in the JSON editor). The editor keeps showing
 * the last good document, and the host refuses edits until the text parses.
 */
export const ownFileProblem = ref<string | null>(null)

function checkOwnText(text: string): void {
  try {
    JSON.parse(text)
    ownFileProblem.value = null
  } catch (error) {
    ownFileProblem.value = `The file is not valid JSON (${error instanceof Error ? error.message : String(error)}). Fix it in the text editor; this editor shows the last valid version and changes nothing until then.`
  }
}

/** A yes/no question for the user, shown by VS Code as a modal dialog (`editors/dialogs.ts`). */
export async function askHost(message: string): Promise<boolean> {
  return (await forward('dialog:confirm', { message })) === true
}

export function unsupportedChannels(): string[] {
  return [...unsupported]
}

export function lastRefusalReason(): string | undefined {
  return lastRefusal
}

/** Paths that were marked dirty but that no open editor had registered, so could not be serialized. */
export function unregisteredPaths(): string[] {
  return [...unregistered]
}

/** Reported by the glue: an editor marked `path` dirty (its `tabsStore.setDirty(path, true)`). */
export function noteDirty(path: string): void {
  dirty.add(path)
  queueFlush()
}

function queueFlush(): void {
  if (flushQueued || transactions > 0) return
  flushQueued = true
  queueMicrotask(() => {
    flushQueued = false
    flush()
  })
}

/** Sends everything this task (or transaction) changed as one edit. */
function flush(): void {
  if (transactions > 0) return
  const files: EditedFile[] = []
  const cleaned: (() => void)[] = []
  const paths = new Set([...dirty, ...written.keys()])
  for (const path of paths) {
    let text = written.get(path)
    const resources = watchedResourcesAt(path)
    if (text === undefined) {
      if (!resources.length) {
        unregistered.add(path)
        continue
      }
      text = resources[0].serialize()
    }
    for (const resource of resources) if (resource.markClean) cleaned.push(resource.markClean)
    const before = held.get(path)
    const save = written.has(path)
    // Unchanged and not written: nothing to send. Unchanged but written: still a save.
    if (before?.text === text && !save) continue
    files.push({ path, text, base: before?.seq ?? null, save })
    // The host counts the same way: a changed file is the next number, an unchanged one keeps its own.
    if (before?.text !== text) held.set(path, { text, seq: (before?.seq ?? 0) + (before ? 1 : 0) })
  }
  dirty.clear()
  written.clear()
  for (const markClean of cleaned) markClean()
  if (files.length) post({ type: 'edit', files })
}

function forward(channel: string, args: unknown): Promise<unknown> {
  const id = nextId++
  post({ type: 'invoke', id, channel, args })
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject })).catch((error: Error) => {
    if (error.message.startsWith('Unsupported channel') && !unsupported.includes(channel)) unsupported.push(channel)
    throw error
  })
}

async function read(path: string): Promise<string> {
  const waiting = written.get(path)
  if (waiting !== undefined) return waiting
  const known = held.get(path)
  if (known) return known.text
  const answer = (await forward('fs:read', { path })) as { text: string; seq: number }
  // A `changed` may have arrived while the read was in flight; the higher number wins.
  const now = held.get(path)
  if (!now || now.seq < answer.seq) held.set(path, answer)
  return held.get(path)!.text
}

const api: WindowApi = {
  invoke<K extends keyof IpcApi>(channel: K, payload: IpcApi[K]['req']): Promise<IpcApi[K]['res']> {
    const path = (payload as { path?: string } | undefined)?.path
    if (channel === 'fs:read' && path) return read(path) as Promise<IpcApi[K]['res']>
    if (channel === 'fs:write' && path) {
      written.set(path, (payload as { content: string }).content)
      queueFlush()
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
 * Installs `window.api` and the transaction hook, and waits for the document.
 * Resolves with the `init` message; test messages go to `onMessage`.
 */
export function installDocuments(onMessage: (message: HostToVue) => void): Promise<Extract<HostToVue, { type: 'init' }>> {
  ;(window as unknown as { api: WindowApi }).api = api
  setTransactionHook({
    begin: () => {
      transactions++
    },
    end: () => {
      transactions = Math.max(0, transactions - 1)
      if (transactions === 0) flush()
    }
  })
  return new Promise((resolve) => {
    window.addEventListener('message', (event: MessageEvent<HostToVue>) => {
      const message = event.data
      switch (message.type) {
        case 'init':
          ownPath = message.path
          held.set(message.path, { text: message.text, seq: message.seq })
          checkOwnText(message.text)
          resolve(message)
          return
        case 'changed':
          held.set(message.path, { text: message.text, seq: message.seq })
          if (message.path === ownPath) checkOwnText(message.text)
          for (const listener of changeListeners) listener({ type: 'change', path: message.path })
          if (message.path !== ownPath) for (const listener of otherListeners) listener(message.path, message.text)
          return
        case 'refused':
          lastRefusal = message.reason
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
