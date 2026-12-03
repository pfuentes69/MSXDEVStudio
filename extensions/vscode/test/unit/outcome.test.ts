import { describe, expect, it } from 'vitest'
import type { BuildFinished } from '../../../../src/shared/ipc'
import { blockedOutcome, buildOutcome } from '../../src/core/outcome'

const finished = (over: Partial<BuildFinished>): BuildFinished => ({ ok: true, code: 0, artifacts: [{ path: 'emul/rom/g.rom', size: 32768 }], problems: [], message: null, ...over })

describe('buildOutcome (FR-08)', () => {
  it('a clean build with a launched emulator succeeds', () => {
    expect(buildOutcome(1, finished({}), { command: 'run', launch: 'ok' })).toMatchObject({ ok: true, status: 'succeeded', artifacts: ['emul/rom/g.rom'] })
  })

  it('an export failure fails the build even when MSXgl succeeded', () => {
    const outcome = buildOutcome(2, finished({ problems: [{ id: 'r0', severity: 'error', message: 'bad', file: 'res/a.map.json' }] }), { command: 'build' })
    expect(outcome).toMatchObject({ ok: false, status: 'failed', stages: { export: 'failed', compile: 'ok' } })
    expect(outcome.summary).toMatch(/previous export/)
  })

  it('a failed launch fails a run; a cancel and a block are their own statuses', () => {
    expect(buildOutcome(3, finished({}), { command: 'run', launch: 'failed', launchMessage: 'no openMSX' })).toMatchObject({ ok: false, stages: { launch: 'failed' } })
    expect(buildOutcome(4, finished({ ok: false, code: null, message: 'Build canceled.' }), { command: 'build' })).toMatchObject({ status: 'canceled' })
    expect(blockedOutcome(5, 'unsaved')).toMatchObject({ ok: false, status: 'blocked', stages: { compile: 'not-run' } })
  })
})
