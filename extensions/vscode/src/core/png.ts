/**
 * A resource thumbnail (`shared/msx/thumbnail.ts`) as a PNG file, for the MSX
 * Resources view: the extension host has no canvas, so it encodes the PNG
 * itself — RGBA, one IDAT, no filters, which is all a few hundred pixels need.
 *
 * Pixel art is scaled here, by whole pixels (nearest neighbour), rather than
 * by VS Code, which would smooth a 16-pixel tile into a blur.
 */

import { deflateSync } from 'node:zlib'
import type { Thumbnail } from '../../../../src/shared/msx/thumbnail'

export interface Rgba {
  width: number
  height: number
  /** Row-major, four bytes a pixel. */
  data: Uint8Array
}

/**
 * The thumbnail in a `box` × `box` square: scaled by the largest whole factor
 * that fits (shrunk by sampling when even 1:1 does not), centred, and
 * see-through around it and wherever it shows index 0, as the desktop's card
 * shows its own background there.
 */
export function fitThumbnail(thumb: Thumbnail, box: number): Rgba {
  const fit = Math.min(box / thumb.width, box / thumb.height)
  const scale = fit >= 1 ? Math.floor(fit) : fit
  const width = Math.max(1, Math.round(thumb.width * scale))
  const height = Math.max(1, Math.round(thumb.height * scale))
  const left = Math.floor((box - width) / 2)
  const top = Math.floor((box - height) / 2)
  const data = new Uint8Array(box * box * 4)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(thumb.height - 1, Math.floor(y / scale))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(thumb.width - 1, Math.floor(x / scale))
      const index = thumb.indices[sy * thumb.width + sx]
      const color = thumb.rgb[index]
      if (!index || !color) continue
      const at = ((top + y) * box + left + x) * 4
      data[at] = color.r
      data[at + 1] = color.g
      data[at + 2] = color.b
      data[at + 3] = 255
    }
  }
  return { width: box, height: box, data }
}

/** An 8-bit RGBA PNG of `image`. */
export function encodePng(image: Rgba): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(image.width, 0)
  header.writeUInt32BE(image.height, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // colour type: RGBA
  // compression, filter and interlace: 0
  const stride = image.width * 4
  const raw = Buffer.alloc((stride + 1) * image.height)
  for (let y = 0; y < image.height; y++) {
    // Each scanline starts with its filter type: 0, none.
    raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length, 0)
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed), 0)
  return Buffer.concat([length, typed, crc])
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
