/**
 * Validation of the desktop editors' webview messages, on the host side
 * (`core/vue-protocol.ts`). A webview is not trusted to send well-formed data:
 * every message is checked here, and anything that fails is dropped with a
 * reason rather than reaching a document.
 */

import { z } from 'zod'
import type { VueToHost } from './vue-protocol'

/** Project-relative, forward slashes, inside the project (the host checks again when it resolves it). */
const path = z.string().min(1).max(1024).refine((value) => !value.startsWith('/') && !/^[a-zA-Z]:/.test(value) && !value.split('/').includes('..'), 'a project-relative path')
/** A resource file: generous, but bounded. */
const text = z.string().max(16 * 1024 * 1024)

const editedFile = z.object({ path, text, base: z.number().int().min(0).nullable(), save: z.boolean() }).strict()

const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }).strict(),
  z.object({ type: z.literal('edit'), files: z.array(editedFile).min(1).max(256) }).strict(),
  z.object({ type: z.literal('openFile'), path }).strict(),
  z.object({ type: z.literal('undo') }).strict(),
  z.object({ type: z.literal('redo') }).strict(),
  // `args` may be absent: postMessage drops an undefined payload (`resources:list` has none).
  z.object({ type: z.literal('invoke'), id: z.number().int().min(0), channel: z.string().min(1).max(128), args: z.unknown().optional() }).strict(),
  // A test hook's report; its shape is the webview's business, the host only stores it.
  z.object({ type: z.literal('state'), state: z.record(z.string(), z.unknown()) }).strict()
])

export function parseVueMessage(raw: unknown): { ok: true; message: VueToHost } | { ok: false; error: string } {
  const result = message.safeParse(raw)
  if (result.success) return { ok: true, message: result.data as VueToHost }
  return { ok: false, error: result.error.issues.map((issue) => `${issue.path.join('.') || 'message'}: ${issue.message}`).join('; ') }
}
