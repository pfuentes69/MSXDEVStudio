/**
 * `.vscode/c_cpp_properties.json` for Microsoft's C/C++ extension, so its
 * IntelliSense finds MSXgl's headers the way the build does. MSXgl compiles
 * every file with `-I<project> -I<msxgl>/engine/src -I<msxgl>/engine/content
 * -I<msxgl>/tools -DTARGET=TARGET_<target> -DMSX_VERSION=MSX_<machine>`
 * (`engine/script/js/compiler.js`); without those, `#include "msxgl.h"` and
 * `"font/font_mgl_sample8.h"` cannot be opened, though the build is fine.
 *
 * IntelliSense is not SDCC, so the configuration also defines SDCC's own
 * keywords away (`__at`, `__sfr`, the calling conventions) and gives the SDCC
 * version MSXgl's `config_validate.h` checks. What SDCC accepts and C does
 * not is still flagged: inline `__asm … __endasm`, `void main`, and two
 * inlines that return a `void` call as `u8` (`CallLToA`, `BIOS_ReadVRAM`).
 * Checked with `clang -fsyntax-only` over the template: only those remain.
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** The configuration's name; a file's other configurations are kept. */
export const CPP_CONFIGURATION = 'MSXgl'

/** SDCC keywords MSXgl's headers use, as IntelliSense can parse them. */
const SDCC_KEYWORDS = [
  '__at(x)=',
  '__sfr=volatile unsigned char',
  '__naked=',
  '__z88dk_fastcall=',
  '__z88dk_callee=',
  '__preserves_regs(...)=',
  '__sdcccall(x)='
]

/** The lowest SDCC MSXgl accepts, when the bundled one does not say. */
const MIN_SDCC: [number, number, number] = [4, 1, 12]

/** The bundled SDCC's version, from MSXgl's `tools/sdcc/version_X_Y_Z` marker. */
export function bundledSdccVersion(msxglPath: string): [number, number, number] {
  const dir = join(msxglPath, 'tools', 'sdcc')
  if (!existsSync(dir)) return MIN_SDCC
  for (const name of readdirSync(dir)) {
    const match = /^version_(\d+)_(\d+)_(\d+)$/.exec(name)
    if (match) return [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  return MIN_SDCC
}

export interface CppInput {
  /** The project folder as an include path, e.g. `${workspaceFolder}`. */
  projectDir: string
  msxglPath: string
  /** MSXgl `Target` and `Machine`, as in `project_config.js`. */
  target: string
  machine: string
  sdcc: [number, number, number]
}

export function cppConfiguration(input: CppInput): Record<string, unknown> {
  const msxgl = input.msxglPath.split('\\').join('/').replace(/\/+$/, '')
  const [major, minor, patch] = input.sdcc
  return {
    name: CPP_CONFIGURATION,
    includePath: [input.projectDir, `${msxgl}/engine/src`, `${msxgl}/engine/content`, `${msxgl}/tools`],
    defines: [
      `TARGET=TARGET_${input.target}`,
      `MSX_VERSION=MSX_${input.machine}`,
      `__SDCC_VERSION_MAJOR=${major}`,
      `__SDCC_VERSION_MINOR=${minor}`,
      `__SDCC_VERSION_PATCH=${patch}`,
      ...SDCC_KEYWORDS
    ],
    compilerPath: '',
    cStandard: 'c11',
    intelliSenseMode: 'clang-x86'
  }
}

/**
 * The file's text with the MSXgl configuration added, or replaced when one of
 * that name is there. Other configurations and keys are kept. Null when the
 * file is there but is not a JSON object (hand-edited with comments, say):
 * it is left alone rather than lose what the person wrote.
 */
export function cppPropertiesText(existing: string | null, configuration: Record<string, unknown>): string | null {
  let file: { configurations?: unknown; version?: number } & Record<string, unknown> = {}
  if (existing !== null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(existing)
    } catch {
      return null
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    file = parsed as typeof file
  }
  const others = Array.isArray(file.configurations)
    ? file.configurations.filter((entry) => (entry as { name?: unknown } | null)?.name !== CPP_CONFIGURATION)
    : []
  return `${JSON.stringify({ ...file, configurations: [configuration, ...others], version: file.version ?? 4 }, null, 2)}\n`
}
