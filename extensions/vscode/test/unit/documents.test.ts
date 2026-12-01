import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isCanonical, minimalReplace, parseEditable, revisionOf, serializeEditable } from '../../src/core/documents'
import { DEMO_MSX1 } from './fixtures'

/** Every key and value of `part` is present, unchanged, in `whole`. */
function expectSubset(part: unknown, whole: unknown, at: string): void {
  if (Array.isArray(part)) {
    expect(Array.isArray(whole), at).toBe(true)
    expect((whole as unknown[]).length, at).toBe(part.length)
    part.forEach((item, i) => expectSubset(item, (whole as unknown[])[i], `${at}[${i}]`))
  } else if (part && typeof part === 'object') {
    for (const [key, value] of Object.entries(part)) expectSubset(value, (whole as Record<string, unknown>)[key], `${at}.${key}`)
  } else expect(whole, at).toEqual(part)
}

const demoResources = readdirSync(join(DEMO_MSX1, 'res')).filter((name) => /\.(tiles|map)\.json$/.test(name))

describe('documents', () => {
  /**
   * Finding: files saved by older releases are *not* canonical — the
   * normalizer adds keys that default (`cell`, `transparent`, `metas`,
   * `placements`). The first write normalizes them exactly as a desktop save
   * would; nothing the file held may be lost or changed by that.
   */
  it.each(demoResources)('normalizing demo_msx1/res/%s only adds defaulted keys, and is a fixed point', (name) => {
    const text = readFileSync(join(DEMO_MSX1, 'res', name), 'utf-8')
    const parsed = parseEditable(`res/${name}`, text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const canonical = serializeEditable(parsed.parsed)
    expect(isCanonical(`res/${name}`, canonical)).toBe(true)
    expectSubset(JSON.parse(text), JSON.parse(canonical), name)
  })

  it('keeps the keys editors write beside a document', () => {
    const text = `${JSON.stringify({ version: 1, mode: 'sc2', count: 1, reorderLog: [{ at: 5, mapping: [0] }] })}`
    const parsed = parseEditable('res/a.tiles.json', text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const out = JSON.parse(serializeEditable(parsed.parsed))
    expect(out.reorderLog).toEqual([{ at: 5, mapping: [0] }])
  })

  it('reports malformed JSON, non-objects and foreign kinds without throwing', () => {
    expect(parseEditable('res/a.map.json', '{ "version": 1,')).toMatchObject({ ok: false })
    expect(parseEditable('res/a.map.json', '[1,2]')).toMatchObject({ ok: false, error: 'The file must hold a JSON object.' })
    expect(parseEditable('res/a.sprites.json', '{}')).toMatchObject({ ok: false })
  })

  it('minimalReplace produces exactly the target text', () => {
    const cases: [string, string][] = [
      ['abcdef', 'abXdef'],
      ['abc', 'abcabc'],
      ['aaaa', 'aa'],
      ['', 'x'],
      ['x', ''],
      ['[\n  1,\n  1\n]', '[\n  1,\n  2,\n  1\n]']
    ]
    for (const [before, after] of cases) {
      const edit = minimalReplace(before, after)!
      expect(before.slice(0, edit.start) + edit.text + before.slice(edit.end)).toBe(after)
    }
    expect(minimalReplace('same', 'same')).toBeNull()
  })

  it('revisions change with content', () => {
    expect(revisionOf('a')).not.toBe(revisionOf('b'))
    expect(revisionOf('a')).toMatch(/^[0-9a-f]{16}$/)
  })
})
