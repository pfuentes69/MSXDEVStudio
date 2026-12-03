/**
 * Toolchain resolution and validation for the extension (FR-03), and the
 * native-tool overlay that lets MSXgl build on macOS (design decision D3).
 *
 * Why an overlay: MSXgl's checkout ships its SDCC, MSXtk and Node as Linux
 * x86-64 and Windows binaries. On a Mac they exist but cannot execute, so the
 * desktop app's checks (`validateMsxglRoot` tests existence only) pass and the
 * build then fails with ENOEXEC. MSXgl reads its tool paths from globals set
 * by its config chain (`setup_global.js` → `projects/default_config.js` →
 * `project_config.js`); there is no command-line override. The overlay is a
 * `node` wrapper that preloads a module pinning those globals to native tools,
 * so `BuildService` runs unchanged and the MSXgl checkout is never modified.
 *
 * "Detecting a file is insufficient": every tool here is *executed* and its
 * output checked before it is reported usable.
 */

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

export interface ToolSettings {
  msxglPath: string
  nodePath: string
  sdccBinDir: string
  hex2binPath: string
  openmsxPath: string
  /** Where Build MSXhex puts the native MSXhex (the extension's own storage); used on a Mac when hex2binPath is empty. */
  builtHex2bin?: string
}

export interface Probe {
  platform: NodeJS.Platform
  arch: string
  /** The extension host's own executable — never acceptable as MSXgl's Node. */
  hostExecutable: string
  which(name: string): string | null
  exists(path: string): boolean
}

export interface ResolvedToolchain {
  platform: NodeJS.Platform
  arch: string
  msxgl: string | null
  node: string | null
  /** Folder holding sdcc/sdasz80/sdar. */
  sdccBin: string | null
  /** MSXgl's `SDCCPath`: the folder whose `lib/z80` the linker reads. */
  sdccPath: string | null
  hex2bin: string | null
  openmsx: string | null
  /** MSXgl globals the overlay pins; null = let MSXgl use its own bundled tools. */
  pins: Record<string, string> | null
  /** Why a tool resolved the way it did, or could not. */
  notes: string[]
}

export function defaultProbe(hostExecutable: string): Probe {
  return {
    platform: process.platform,
    arch: process.arch,
    hostExecutable,
    exists: (path) => existsSync(path),
    which: (name) => {
      for (const dir of (process.env.PATH ?? '').split(delimiter)) {
        if (!dir) continue
        const candidate = join(dir, process.platform === 'win32' ? `${name}.exe` : name)
        try {
          if (statSync(candidate).isFile()) return candidate
        } catch {
          // Not in this PATH entry.
        }
      }
      return null
    }
  }
}

/** Common install locations the PATH of a GUI-launched VS Code may not include. */
const MAC_EXTRA_BINS = ['/opt/homebrew/bin', '/usr/local/bin']
const MAC_OPENMSX_APPS = ['/Applications/openMSX.app/Contents/MacOS/openmsx']

function firstExisting(probe: Probe, candidates: (string | null | undefined)[]): string | null {
  for (const candidate of candidates) if (candidate && probe.exists(candidate)) return candidate
  return null
}

function onPath(probe: Probe, name: string): string | null {
  return probe.which(name) ?? (probe.platform === 'darwin' ? firstExisting(probe, MAC_EXTRA_BINS.map((dir) => join(dir, name))) : null)
}

/**
 * The SDCC share folder MSXgl links against (`-L${SDCCPath}lib/z80`): the
 * Homebrew layout keeps it in `<prefix>/share/sdcc`, MSXgl's bundled layout in
 * the parent of `bin`.
 */
export function sdccPathFor(probe: Probe, sdccBin: string): string | null {
  let bin = sdccBin
  try {
    bin = dirname(realpathSync(join(sdccBin, 'sdcc')))
  } catch {
    // Keep the configured folder.
  }
  const candidates = [join(bin, '..', 'share', 'sdcc'), join(sdccBin, '..', 'share', 'sdcc'), join(bin, '..'), join(sdccBin, '..')]
  for (const candidate of candidates) if (probe.exists(join(candidate, 'lib', 'z80'))) return `${candidate.split('\\').join('/').replace(/\/?$/, '/')}`
  return null
}

export function resolveToolchain(settings: ToolSettings, probe: Probe): ResolvedToolchain {
  const notes: string[] = []
  const mac = probe.platform === 'darwin'
  const msxgl = settings.msxglPath && probe.exists(join(settings.msxglPath, 'engine', 'script', 'js', 'build.js')) ? settings.msxglPath : null
  if (!settings.msxglPath) notes.push('msxdevstudio.msxglPath is not set.')
  else if (!msxgl) notes.push(`${settings.msxglPath} is not an MSXgl checkout (engine/script/js/build.js is missing).`)

  // Node: the setting, else PATH. MSXgl's bundled Node only where it can run.
  let node: string | null = settings.nodePath || onPath(probe, 'node')
  if (node && node === probe.hostExecutable) {
    notes.push(`${node} is VS Code's own executable, not a Node.js runtime; set msxdevstudio.nodePath.`)
    node = null
  }
  if (!node && msxgl && !mac) node = firstExisting(probe, [join(msxgl, 'tools', 'build', 'Node', probe.platform === 'win32' ? 'node.exe' : 'node')])
  if (!node) notes.push('No Node.js found: install it (brew install node) or set msxdevstudio.nodePath.')

  // Elsewhere MSXgl compiles with the tools it ships. They are what Check
  // Toolchain runs then, and nothing is pinned: MSXgl finds them on its own.
  const exe = probe.platform === 'win32' ? '.exe' : ''
  const bundled = (...path: string[]): string | null => {
    if (mac || !msxgl) return null
    const file = join(msxgl, 'tools', ...path)
    return probe.exists(`${file}${exe}`) ? file : null
  }

  // SDCC: the setting; on a Mac, PATH (MSXgl's bundled one is Linux/Windows only); elsewhere MSXgl's own.
  let sdccBin: string | null = settings.sdccBinDir || null
  if (!sdccBin && mac) {
    const sdcc = onPath(probe, 'sdcc')
    sdccBin = sdcc ? dirname(sdcc) : null
    if (!sdccBin) notes.push('No native SDCC found: brew install sdcc, or set msxdevstudio.sdccBinDir.')
  }
  const sdccBundled = !sdccBin && bundled('sdcc', 'bin', 'sdcc') !== null
  if (sdccBundled) sdccBin = join(msxgl!, 'tools', 'sdcc', 'bin')
  const sdccPath = sdccBin ? sdccPathFor(probe, sdccBin) : null
  if (sdccBin && !sdccPath) notes.push(`No SDCC library folder (lib/z80) found near ${sdccBin}.`)

  // MSXhex: the setting; on a Mac there is no native default; elsewhere MSXgl's own.
  const hex2binBundled = !settings.hex2binPath ? bundled('MSXtk', 'bin', 'MSXhex') : null
  // On a Mac: the one Build MSXhex made, else one on PATH.
  const hex2binNative = !settings.hex2binPath && mac ? (settings.builtHex2bin && probe.exists(settings.builtHex2bin) ? settings.builtHex2bin : onPath(probe, 'MSXhex')) : null
  const hex2bin = settings.hex2binPath || hex2binNative || (hex2binBundled ? `${hex2binBundled}${exe}` : null)
  if (!hex2bin && mac) {
    notes.push(`No native MSXhex: run "MSXDEVStudio: ${BUILD_MSXHEX_TITLE}" (needs Xcode's command line tools), or set msxdevstudio.hex2binPath.`)
  }

  const openmsx = settings.openmsxPath || onPath(probe, 'openmsx') || (mac ? firstExisting(probe, MAC_OPENMSX_APPS) : null)
  if (!openmsx) notes.push('openMSX not found: install it or set msxdevstudio.openmsxPath.')

  const pins: Record<string, string> = {}
  if (sdccBin && sdccPath && !sdccBundled) {
    pins.SDCCPath = sdccPath
    pins.Compiler = join(sdccBin, 'sdcc')
    pins.Assembler = join(sdccBin, 'sdasz80')
    pins.Linker = join(sdccBin, 'sdcc')
    pins.MakeLib = join(sdccBin, 'sdar')
  }
  if (hex2bin && !hex2binBundled) pins.Hex2Bin = hex2bin

  return {
    platform: probe.platform,
    arch: probe.arch,
    msxgl,
    node,
    sdccBin,
    sdccPath,
    hex2bin,
    openmsx,
    pins: Object.keys(pins).length ? pins : null,
    notes
  }
}

// ── A native MSXhex ────────────────────────────────────────────────────────

/** The command that builds it, as the Command Palette names it. */
export const BUILD_MSXHEX_TITLE = 'Build MSXhex for this Mac'

/**
 * Compiles MSXhex from the MSXgl checkout's own source (MSXtk), as
 * `scripts/build-native-tools.sh` does, into `out`. MSXgl ships it for Linux
 * and Windows only, and every ROM build packages through it. Needs a C++
 * compiler: on a Mac, Xcode's command line tools (`xcode-select --install`).
 */
export function buildMsxhex(msxgl: string, out: string): Promise<{ ok: boolean; detail: string }> {
  const src = join(msxgl, 'tools', 'MSXtk', 'src')
  if (!existsSync(join(src, 'MSXhex.cpp'))) return Promise.resolve({ ok: false, detail: `${join(src, 'MSXhex.cpp')} is not there: is ${msxgl} an MSXgl checkout?` })
  mkdirSync(dirname(out), { recursive: true })
  return new Promise((resolve) => {
    execFile('c++', ['-std=c++17', '-O2', '-I', src, '-o', out, join(src, 'MSXhex.cpp')], { timeout: 120000, encoding: 'utf-8' }, (error, stdout, stderr) => {
      if (!error) return resolve({ ok: true, detail: out })
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      resolve({ ok: false, detail: missing ? 'No C++ compiler (c++) found: install Xcode\'s command line tools with `xcode-select --install`.' : `${stderr || stdout || error.message}`.trim() })
    })
  })
}

// ── Overlay ────────────────────────────────────────────────────────────────

/**
 * The preload module: pins each MSXgl global to its native tool. A getter with
 * a setter that ignores assignments, so the later `global.X = …` in
 * `setup_global.js` and plain `X = …` in the config files cannot undo it in
 * either strict or sloppy code. Prints one line so the build log records
 * exactly which tools ran.
 */
export function overlayPreloadSource(pins: Record<string, string>): string {
  return `// GENERATED by MSXDEVStudio for VS Code — pins MSXgl's tool globals to native tools.
'use strict';
const pins = ${JSON.stringify(pins, null, 2)};
for (const [name, value] of Object.entries(pins)) {
  Object.defineProperty(globalThis, name, { get: () => value, set: () => {}, enumerable: true, configurable: false });
}
process.stdout.write('[MSXDEVStudio] native tools: ' + Object.entries(pins).map(([k, v]) => k + '=' + v).join(' ') + '\\n');
`
}

const shQuote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

/** The `node` wrapper BuildService spawns: the real Node, with the preload. */
export function overlayWrapperSource(node: string, preload: string): string {
  return `#!/bin/sh\n# GENERATED by MSXDEVStudio for VS Code.\nexec ${shQuote(node)} --require ${shQuote(preload)} "$@"\n`
}

/**
 * Writes the overlay into `dir` and returns the wrapper to use as BuildService's
 * Node, or the plain Node when nothing needs pinning (or on Windows, where a
 * shell wrapper cannot be spawned directly).
 */
export function writeOverlay(dir: string, toolchain: ResolvedToolchain): string | null {
  if (!toolchain.node) return null
  if (!toolchain.pins || toolchain.platform === 'win32') return toolchain.node
  mkdirSync(dir, { recursive: true })
  const preload = join(dir, 'msxgl-pins.cjs')
  const wrapper = join(dir, 'msxgl-node')
  writeFileSync(preload, overlayPreloadSource(toolchain.pins), 'utf-8')
  writeFileSync(wrapper, overlayWrapperSource(toolchain.node, preload), 'utf-8')
  chmodSync(wrapper, 0o755)
  return wrapper
}

// ── Validation by execution ────────────────────────────────────────────────

export interface ToolCheck {
  tool: string
  path: string | null
  ok: boolean
  /** The version or banner the tool printed, or why it failed. */
  detail: string
  /** Features that do not work without it. */
  affects: string
}

function run(file: string, args: string[], timeout = 10000): Promise<{ code: number | null; out: string; error?: string }> {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { timeout, encoding: 'utf-8' }, (error, stdout, stderr) => {
        const out = `${stdout ?? ''}${stderr ?? ''}`
        const code = error && typeof (error as NodeJS.ErrnoException).code === 'string' ? null : error ? ((error as { code?: number }).code ?? 1) : 0
        resolve({ code, out, error: error && code === null ? (error as NodeJS.ErrnoException).code : undefined })
      })
    } catch (error) {
      resolve({ code: null, out: '', error: (error as NodeJS.ErrnoException).code ?? String(error) })
    }
  })
}

function explainSpawnError(error: string | undefined): string {
  if (error === 'ENOEXEC' || error === 'EBADARCH') return 'not an executable for this platform (exec format error)'
  if (error === 'ENOENT') return 'not found'
  if (error === 'EACCES') return 'not executable (permission denied)'
  return error ?? 'failed to run'
}

async function check(
  tool: string,
  path: string | null,
  args: string[],
  accept: RegExp,
  affects: string
): Promise<ToolCheck> {
  if (!path) return { tool, path, ok: false, detail: 'not configured or not found', affects }
  const result = await run(path, args)
  if (result.error) return { tool, path, ok: false, detail: explainSpawnError(result.error), affects }
  const match = accept.exec(result.out)
  if (!match) return { tool, path, ok: false, detail: `unexpected output: ${result.out.trim().split('\n')[0] ?? '(none)'}`, affects }
  return { tool, path, ok: true, detail: (match[1] ?? match[0]).trim(), affects }
}

/** Executes every tool the prototype relies on and reports what it printed. */
export async function validateToolchain(toolchain: ResolvedToolchain): Promise<ToolCheck[]> {
  const exe = toolchain.platform === 'win32' ? '.exe' : ''
  const bin = (name: string): string | null => (toolchain.sdccBin ? join(toolchain.sdccBin, `${name}${exe}`) : null)
  const checks = await Promise.all([
    check('Node.js', toolchain.node, ['--version'], /^(v\d+\.\d+\.\d+)/m, 'every build (runs MSXgl build.js)'),
    check('SDCC', bin('sdcc'), ['--version'], /(SDCC[^\n]*\d+\.\d+\.\d+[^\n]*)/, 'compile and link'),
    check('sdasz80', bin('sdasz80'), ['-h'], /(sdas Assembler[^\n]*|ASxxxx[^\n]*|Z80[^\n]*)/i, 'assembling crt0 and .asm modules'),
    check('sdar', bin('sdar'), ['--version'], /(\d+\.\d+[^\n]*)/, 'library builds (BuildLibrary)'),
    check('MSXhex', toolchain.hex2bin, [], /(MSXhex [\d.]+)/, 'IHX → ROM/BIN packaging (every ROM build)'),
    check('openMSX', toolchain.openmsx, ['-v'], /(openMSX [\w.+-]+)/, 'Run and the inspectable emulator (MCP emulator_*)')
  ])
  return checks
}

/**
 * MSXgl's other bundled helpers, executed to see whether this machine can run
 * them, and what is lost without them. None of these is needed by the
 * prototype's ROM workflow.
 */
export async function inventoryOptionalHelpers(msxgl: string | null): Promise<ToolCheck[]> {
  if (!msxgl) return []
  const t = (rel: string): string => join(msxgl, 'tools', ...rel.split('/'))
  const items: [string, string, string[], RegExp, string][] = [
    ['MSXimg (bundled)', t('MSXtk/bin/MSXimg'), [], /(MSXimg[^\n]*)/, 'imgRules (PNG → C via MSXimg); editor resources do not need it'],
    ['msxtar (bundled)', t('build/msxtar/msxtar'), [], /(msxtar[^\n]*|usage[^\n]*)/i, 'DSK images for BIN/DOS targets'],
    ['MSXbin (bundled)', t('MSXtk/bin/MSXbin'), [], /(MSXbin[^\n]*)/, 'raw data → C header conversion'],
    ['MSXzip (bundled)', t('MSXtk/bin/MSXzip'), [], /(MSXzip[^\n]*)/, 'MSXzip compression of raw files'],
    ['Node (bundled)', t(`build/Node/${process.platform === 'win32' ? 'node.exe' : 'node'}`), ['--version'], /^(v\d+[^\n]*)/m, "MSXgl's own build.sh launchers in generated projects"],
    ['SDCC (bundled)', t('sdcc/bin/sdcc'), ['--version'], /(SDCC[^\n]*)/, 'replaced by the native SDCC through the overlay']
  ]
  return Promise.all(items.map(([tool, path, args, accept, affects]) => (existsSync(path) ? check(tool, path, args, accept, affects) : Promise.resolve({ tool, path, ok: false, detail: 'not present', affects }))))
}
