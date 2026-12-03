/**
 * One structured result per build (FR-08), separating the three things a
 * "build" does: export resources, compile with MSXgl, and launch.
 *
 * `BuildFinished.ok` (src/main/services/build-service.ts) is MSXgl's exit code
 * alone. A resource export that fails does not stop MSXgl, and MSXgl then
 * compiles the header the last good export left — so `ok: true` over a failed
 * export reads as success while the ROM does not contain the new art. Here
 * that build is a failure.
 */

import type { BuildFinished, BuildProblem } from '../../../../src/shared/ipc'

export type StageStatus = 'ok' | 'failed' | 'skipped' | 'canceled' | 'blocked' | 'not-run'

export interface BuildOutcome {
  /** True only when every stage that ran succeeded. */
  ok: boolean
  status: 'succeeded' | 'failed' | 'canceled' | 'blocked'
  stages: { export: StageStatus; compile: StageStatus; launch: StageStatus }
  exportFailures: number
  errors: number
  warnings: number
  artifacts: string[]
  summary: string
  /** Increments per build in this window, so a client can tell runs apart. */
  buildId: number
}

/** `conversionProblems` (src/main/services/resources.ts) numbers export failures `r<n>`. */
export const isExportFailure = (problem: BuildProblem): boolean => /^r\d+$/.test(problem.id)

export function blockedOutcome(buildId: number, reason: string): BuildOutcome {
  return {
    ok: false,
    status: 'blocked',
    stages: { export: 'not-run', compile: 'not-run', launch: 'not-run' },
    exportFailures: 0,
    errors: 0,
    warnings: 0,
    artifacts: [],
    summary: `Build blocked: ${reason}`,
    buildId
  }
}

export function buildOutcome(
  buildId: number,
  finished: BuildFinished,
  options: { command: string; launch?: 'ok' | 'failed' | 'not-run'; launchMessage?: string } = { command: 'build' }
): BuildOutcome {
  const exportFailures = finished.problems.filter(isExportFailure).length
  const errors = finished.problems.filter((problem) => problem.severity === 'error').length
  const warnings = finished.problems.filter((problem) => problem.severity === 'warning').length
  const canceled = finished.code === null && finished.message === 'Build canceled.'
  const compile: StageStatus = canceled ? 'canceled' : finished.ok ? 'ok' : 'failed'
  const exportStage: StageStatus = options.command === 'clean' ? 'skipped' : exportFailures ? 'failed' : 'ok'
  const launch: StageStatus = options.launch ?? 'not-run'
  const ok = compile === 'ok' && exportStage !== 'failed' && launch !== 'failed'
  const status: BuildOutcome['status'] = canceled ? 'canceled' : ok ? 'succeeded' : 'failed'

  let summary: string
  if (canceled) summary = 'Build canceled.'
  else if (compile === 'failed' && exportFailures) summary = `Build failed: ${finished.message ?? 'MSXgl reported errors'}; ${exportFailures} resource export(s) failed before it.`
  else if (compile === 'failed') summary = `Build failed: ${finished.message ?? 'MSXgl reported errors'}`
  else if (exportFailures) summary = `Build failed: ${exportFailures} resource export(s) failed. MSXgl compiled, but the ROM may hold the previous export's data.`
  else if (launch === 'failed') summary = `Built, but the emulator did not start${options.launchMessage ? `: ${options.launchMessage}` : '.'}`
  else summary = launch === 'ok' ? 'Build succeeded; openMSX started.' : 'Build succeeded.'

  return {
    ok,
    status,
    stages: { export: exportStage, compile, launch },
    exportFailures,
    errors,
    warnings,
    artifacts: finished.artifacts.map((artifact) => artifact.path),
    summary,
    buildId
  }
}
