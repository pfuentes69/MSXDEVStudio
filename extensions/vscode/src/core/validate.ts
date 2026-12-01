/**
 * Validation of webview messages, on the host side. A webview is not trusted
 * to send well-formed data: every message is checked here, and anything that
 * fails is dropped with a reason rather than reaching the documents.
 */

import { z } from 'zod'
import type { ViewMessage } from './protocol'

/** Bounds generous enough for any real map (255 × 255 cells) and gesture. */
const MAX_POINTS = 65536
const coord = z.number().int().min(0).max(255 * 8)
const point = z.object({ x: coord, y: coord }).strict()
const points = z.array(point).min(1).max(MAX_POINTS)
const color = z.number().int().min(0).max(15)
const role = z.enum(['fg', 'bg'])

const operation = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tiles.paint'), tile: z.number().int().min(0).max(255), points, color, role }).strict(),
  z.object({ type: z.literal('map.setCells'), layer: z.number().int().min(0).max(15), cells: points, tile: z.number().int().min(0).max(255) }).strict(),
  z
    .object({
      type: z.literal('map.paintPixels'),
      layer: z.number().int().min(0).max(15),
      points,
      color,
      role,
      write: z.enum(['fork', 'edit'])
    })
    .strict()
])

const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }).strict(),
  z.object({ type: z.literal('op'), opId: z.number().int().min(0), base: z.record(z.string(), z.number().int()), op: operation }).strict(),
  z.object({ type: z.literal('undo') }).strict(),
  z.object({ type: z.literal('redo') }).strict(),
  z.object({ type: z.literal('openText') }).strict(),
  z.object({ type: z.literal('openTileset') }).strict()
])

export function parseViewMessage(raw: unknown): { ok: true; message: ViewMessage } | { ok: false; error: string } {
  const result = message.safeParse(raw)
  if (result.success) return { ok: true, message: result.data as ViewMessage }
  return { ok: false, error: result.error.issues.map((issue) => `${issue.path.join('.') || '(message)'}: ${issue.message}`).join('; ') }
}
