import { describe, expect, it } from 'vitest'
import { minimalReplace, revisionOf } from '../../src/core/documents'
import { contentRevision } from '../../../../src/main/services/mcp'

describe('minimalReplace', () => {
  it('is null for equal texts', () => {
    expect(minimalReplace('abc', 'abc')).toBeNull()
  })

  it('replaces only the part that changed', () => {
    expect(minimalReplace('{"a": 1, "b": 2}', '{"a": 1, "b": 3}')).toEqual({ start: 14, end: 15, text: '3' })
    expect(minimalReplace('abc', 'abXc')).toEqual({ start: 2, end: 2, text: 'X' })
    expect(minimalReplace('abXc', 'abc')).toEqual({ start: 2, end: 3, text: '' })
  })

  it('applied to the old text gives the new one', () => {
    const before = 'line one\nline two\nline three\n'
    const after = 'line one\nline 2\nline three\nline four\n'
    const r = minimalReplace(before, after)!
    expect(before.slice(0, r.start) + r.text + before.slice(r.end)).toBe(after)
  })
})

describe('revisionOf', () => {
  it('is the revision the MCP tools report', () => {
    expect(revisionOf('{"x": 1}\n')).toBe(contentRevision('{"x": 1}\n'))
  })
})
