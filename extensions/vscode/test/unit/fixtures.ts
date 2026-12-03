import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXTENSION_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const REPO_ROOT = resolve(EXTENSION_ROOT, '..', '..')
export const DEMO_MSX1 = join(REPO_ROOT, 'demo_msx1')

/**
 * A fresh copy of `demo_msx1` under `extensions/vscode/.work/` — beside the
 * MSXgl checkout's filesystem (MSXgl renames `.rel` files across directories,
 * which fails across devices) and outside the tracked demo, which the tests
 * must never modify.
 */
export function demoCopy(name: string): string {
  const dir = join(EXTENSION_ROOT, '.work', 'unit', name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dirname(dir), { recursive: true })
  cpSync(DEMO_MSX1, dir, { recursive: true, filter: (src) => !/[\\/](out|emul)([\\/]|$)/.test(src.slice(DEMO_MSX1.length)) })
  return dir
}

/** Native toolchain on this machine, from the environment or the usual places. */
export const MSXGL = process.env.MSXGL_PATH ?? join(process.env.HOME ?? '', 'Development', 'MSX', 'MSXgl')
export const NATIVE_HEX2BIN = process.env.MSXDEVSTUDIO_HEX2BIN ?? join(EXTENSION_ROOT, '.native', 'bin', 'MSXhex')
export const hasNativeToolchain =
  process.platform === 'darwin' && existsSync(join(MSXGL, 'engine/script/js/build.js')) && existsSync(NATIVE_HEX2BIN)
