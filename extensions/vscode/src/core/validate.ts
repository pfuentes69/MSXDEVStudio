/**
 * Validation of the desktop editors' webview messages, on the host side
 * (`core/vue-protocol.ts`). A webview is not trusted to send well-formed data:
 * every message is checked here, and anything that fails is dropped with a
 * reason rather than reaching a document.
 */

import { z } from 'zod'
import { RESOURCE_SUFFIXES, type ResourceKind } from '../../../../src/shared/msx/resource'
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
  z.object({ type: z.literal('close') }).strict(),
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

const resourcePresetSchema = z.object({
  kind: z.enum(Object.keys(RESOURCE_SUFFIXES) as [ResourceKind, ...ResourceKind[]]),
  name: z.string(),
  mode: z.string().optional()
})

/**
 * New Resource's answers given up front (tests, other commands), or undefined
 * to ask. A command run from a view's title bar is passed VS Code's own
 * argument, which is not a preset: it must mean "ask", not a resource with no
 * name.
 */
export function resourcePreset(arg: unknown): { kind: ResourceKind; name: string; mode?: string } | undefined {
  const result = resourcePresetSchema.safeParse(arg)
  return result.success ? result.data : undefined
}

const newProjectSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]+$/),
  location: z.string().min(1),
  machine: z.string().min(1),
  target: z.string().min(1),
  /** false: create it and do not open it (tests). */
  open: z.boolean().optional()
})

export type NewProjectPreset = z.infer<typeof newProjectSchema>

/** New MSX Project's answers given up front, or undefined to ask (a menu's own argument is not a preset). */
export function newProjectPreset(arg: unknown): NewProjectPreset | undefined {
  const result = newProjectSchema.safeParse(arg)
  return result.success ? result.data : undefined
}

/** New Tiled Screen's name given up front, or undefined to ask (the same title-bar argument as above). */
export function presetName(arg: unknown): string | undefined {
  return typeof arg === 'string' ? arg : undefined
}
