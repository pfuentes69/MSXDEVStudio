import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { encodePng, fitThumbnail } from '../../src/core/png'
import type { Thumbnail } from '../../../../src/shared/msx/thumbnail'

const RED = { r: 255, g: 0, b: 0 }
const BLUE = { r: 0, g: 0, b: 255 }

/** A 2×1 thumbnail: red, then index 0 (see-through). */
const twoByOne: Thumbnail = { width: 2, height: 1, indices: Uint8Array.from([1, 0]), rgb: [BLUE, RED] }

const pixel = (png: PNG, x: number, y: number): number[] => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)]

describe('resource thumbnails as PNG files', () => {
  it('writes a PNG another decoder reads back pixel for pixel', () => {
    const data = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 0, 0, 0, 0])
    const png = PNG.sync.read(encodePng({ width: 2, height: 2, data }))
    expect([png.width, png.height]).toEqual([2, 2])
    expect([...png.data]).toEqual([...data])
  })

  it('scales by whole pixels, centred in the square, see-through around it and at index 0', () => {
    const png = PNG.sync.read(encodePng(fitThumbnail(twoByOne, 9)))
    expect([png.width, png.height]).toEqual([9, 9])
    // ×4: 8 × 4 pixels, at (0, 2) — the red half is 4 × 4, sharp-edged.
    expect(pixel(png, 0, 2)).toEqual([255, 0, 0, 255])
    expect(pixel(png, 3, 5)).toEqual([255, 0, 0, 255])
    expect(pixel(png, 4, 2)[3]).toBe(0)
    expect(pixel(png, 0, 1)[3]).toBe(0)
    expect(pixel(png, 0, 6)[3]).toBe(0)
  })

  it('shrinks a picture bigger than the square by sampling it', () => {
    const big: Thumbnail = { width: 64, height: 32, indices: new Uint8Array(64 * 32).fill(1), rgb: [BLUE, RED] }
    const fitted = fitThumbnail(big, 16)
    expect([fitted.width, fitted.height]).toEqual([16, 16])
    const png = PNG.sync.read(encodePng(fitted))
    expect(pixel(png, 0, 4)).toEqual([255, 0, 0, 255])
    expect(pixel(png, 15, 11)).toEqual([255, 0, 0, 255])
    expect(pixel(png, 0, 3)[3]).toBe(0)
    expect(pixel(png, 0, 12)[3]).toBe(0)
  })
})
