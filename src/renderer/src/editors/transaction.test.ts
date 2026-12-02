import { afterEach, describe, expect, it } from 'vitest'
import { beginTransaction, setTransactionHook, transaction } from './transaction'

afterEach(() => setTransactionHook(null))

describe('transaction', () => {
  it('only runs the change when no host is listening', async () => {
    expect(await transaction(async () => 42)).toBe(42)
  })

  it('brackets the whole change, awaits included, for a host', async () => {
    const calls: string[] = []
    setTransactionHook({ begin: () => calls.push('begin'), end: () => calls.push('end') })
    await transaction(async () => {
      calls.push('read')
      await Promise.resolve()
      calls.push('write')
    })
    expect(calls).toEqual(['begin', 'read', 'write', 'end'])
  })

  it('ends the bracket when the change fails', async () => {
    const calls: string[] = []
    setTransactionHook({ begin: () => calls.push('begin'), end: () => calls.push('end') })
    await expect(
      transaction(async () => {
        throw new Error('refused')
      })
    ).rejects.toThrow('refused')
    expect(calls).toEqual(['begin', 'end'])
  })
})

describe('beginTransaction', () => {
  it('does nothing without a host, and ends a host bracket exactly once', () => {
    beginTransaction()()
    const calls: string[] = []
    setTransactionHook({ begin: () => calls.push('begin'), end: () => calls.push('end') })
    const end = beginTransaction()
    end()
    end()
    expect(calls).toEqual(['begin', 'end'])
  })
})
